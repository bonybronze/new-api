package controller

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/helper"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

type seedAudioRequest struct {
	dto.BaseRequest
	Model string `json:"model"`
}

func (r *seedAudioRequest) SetModelName(name string) { r.Model = name }

func SeedAudioGenerate(c *gin.Context) {
	performanceStartedAt := time.Now()
	var performanceInfo *relaycommon.RelayInfo
	performanceSucceeded := false
	defer func() {
		if performanceInfo == nil {
			return
		}
		if err := model.RecordRecentGenerationRequest("audio", performanceInfo.OriginModelName, performanceInfo.UsingGroup, performanceSucceeded, time.Since(performanceStartedAt).Milliseconds()); err != nil {
			common.SysError("failed to record recent SeedAudio performance: " + err.Error())
		}
	}()
	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 128<<20))
	service.EnableSeedAudioGenerationResultTracking(c)
	if err != nil {
		recordSeedAudioFailure(c, nil, http.StatusBadRequest, "invalid request body", nil)
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "invalid request body", "type": "invalid_request_error"}})
		return
	}
	var req seedAudioRequest
	if err = json.Unmarshal(body, &req); err != nil || strings.TrimSpace(req.Model) == "" {
		recordSeedAudioFailure(c, nil, http.StatusBadRequest, "model is required", nil)
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "model is required", "type": "invalid_request_error"}}); return
	}
	mode, err := seedAudioMode(body)
	if err != nil {
		recordSeedAudioFailure(c, nil, http.StatusBadRequest, err.Error(), nil)
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": err.Error(), "type": "invalid_request_error"}})
		return
	}
	settings, prices, ok := ratio_setting.GetSeedAudioPricing(req.Model)
	if !ok {
		recordSeedAudioFailure(c, nil, http.StatusBadRequest, "SeedAudio pricing is not configured for this model", nil)
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "SeedAudio pricing is not configured for this model", "type": "invalid_request_error"}})
		return
	}
	rate := seedAudioRate(mode, prices)
	if rate <= 0 {
		recordSeedAudioFailure(c, nil, http.StatusBadRequest, "SeedAudio price for this task type must be configured", nil)
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "SeedAudio price for this task type must be configured", "type": "invalid_request_error"}})
		return
	}
	if operation_setting.USDExchangeRate <= 0 {
		recordSeedAudioFailure(c, nil, http.StatusInternalServerError, "invalid USD/CNY exchange rate", nil)
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": "invalid USD/CNY exchange rate", "type": "server_error"}})
		return
	}

	info, err := relaycommon.GenRelayInfo(c, types.RelayFormatOpenAI, &req, nil)
	if err != nil {
		recordSeedAudioFailure(c, nil, http.StatusInternalServerError, err.Error(), nil)
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": err.Error(), "type": "server_error"}})
		return
	}
	performanceInfo = info
	info.InitChannelMeta(c)
	if info.ChannelType != constant.ChannelTypeSeedAudio {
		recordSeedAudioFailure(c, info, http.StatusBadRequest, "request must be routed to a SeedAudio channel", nil)
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "request must be routed to a SeedAudio channel", "type": "invalid_request_error"}})
		return
	}
	groupRatio := helper.HandleGroupRatio(c, info).GroupRatio
	if groupRatio < 0 {
		recordSeedAudioFailure(c, info, http.StatusBadRequest, "invalid group price multiplier", nil)
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "invalid group price multiplier", "type": "invalid_request_error"}})
		return
	}
	info.ForcePreConsume = true
	info.PriceData.GroupRatioInfo.GroupRatio = groupRatio
	info.PriceData.UsePrice = true
	info.PriceData.ModelPrice = rate / operation_setting.USDExchangeRate
	preQuota := seedAudioQuota(settings.PreConsumeSeconds, rate, groupRatio)
	if apiErr := service.PreConsumeBilling(c, preQuota, info); apiErr != nil {
		recordSeedAudioFailure(c, info, apiErr.StatusCode, apiErr.Error(), nil)
		c.JSON(apiErr.StatusCode, gin.H{"error": apiErr.ToOpenAIError()})
		return
	}
	settled := false
	defer func() { if !settled && info.Billing != nil { info.Billing.Refund(c) } }()

	baseURL := strings.TrimRight(info.ChannelBaseUrl, "/")
	u, err := url.JoinPath(baseURL, "/api/v3/contents/generations")
	if err != nil {
		recordSeedAudioFailure(c, info, http.StatusInternalServerError, "invalid upstream URL", nil)
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": "invalid upstream URL", "type": "server_error"}})
		return
	}
	upstreamReq, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, u, bytes.NewReader(body))
	if err != nil {
		recordSeedAudioFailure(c, info, http.StatusInternalServerError, err.Error(), nil)
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": err.Error(), "type": "server_error"}})
		return
	}
	upstreamReq.Header.Set("Content-Type", "application/json")
	upstreamReq.Header.Set("Authorization", "Bearer "+info.ApiKey)
	client := service.GetHttpClient()
	if proxy := info.ChannelSetting.Proxy; proxy != "" {
		client, err = service.NewProxyHttpClient(proxy)
		if err != nil {
			recordSeedAudioFailure(c, info, http.StatusBadGateway, "invalid SeedAudio channel proxy", nil)
			c.JSON(http.StatusBadGateway, gin.H{"error": gin.H{"message": "invalid SeedAudio channel proxy", "type": "api_error"}})
			return
		}
	}
	resp, err := client.Do(upstreamReq)
	if err != nil {
		recordSeedAudioFailure(c, info, http.StatusBadGateway, "SeedAudio upstream request failed", nil)
		c.JSON(http.StatusBadGateway, gin.H{"error": gin.H{"message": "SeedAudio upstream request failed", "type": "api_error"}})
		return
	}
	defer resp.Body.Close()
	respBody, readErr := io.ReadAll(resp.Body)
	if readErr != nil {
		recordSeedAudioFailure(c, info, http.StatusBadGateway, "failed to read SeedAudio response", nil)
		c.JSON(http.StatusBadGateway, gin.H{"error": gin.H{"message": "failed to read SeedAudio response", "type": "api_error"}})
		return
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		recordSeedAudioFailure(c, info, resp.StatusCode, fmt.Sprintf("SeedAudio upstream returned HTTP %d", resp.StatusCode), respBody)
		c.Data(resp.StatusCode, "application/json", respBody)
		return
	}
	duration := gjson.GetBytes(respBody, "usage.duration_ms")
	if !duration.Exists() || duration.Type != gjson.Number || duration.Float() < 0 {
		recordSeedAudioFailure(c, info, http.StatusBadGateway, "SeedAudio response does not contain a valid usage.duration_ms", respBody)
		if settleErr := service.SettleBilling(c, info, preQuota); settleErr != nil { common.SysLog("SeedAudio fallback billing settlement failed: "+settleErr.Error()) }
		settled = true
		c.Data(http.StatusBadGateway, "application/json", respBody)
		return
	}
	actualQuota := seedAudioQuota(duration.Float()/1000, rate, groupRatio)
	if err := service.SettleBilling(c, info, actualQuota); err != nil { common.SysLog("SeedAudio billing settlement failed: "+err.Error()) }
	settled = true
	model.UpdateChannelUsedQuota(info.ChannelId, actualQuota)
	resultID := service.RecordSeedAudioGenerationResult(c, info, "success", resp.StatusCode, respBody, respBody, nil)
	other := map[string]interface{}{
		"generation_result_id":     resultID,
		"generation_result_type":   service.GetGenerationResultType(c),
		"generation_result_status": service.GetImageGenerationResultStatus(c),
	}
	model.RecordConsumeLog(c, info.UserId, model.RecordConsumeLogParams{
		ChannelId: info.ChannelId, ModelName: info.OriginModelName, TokenName: c.GetString("token_name"),
		Quota: actualQuota, Content: fmt.Sprintf("SeedAudio %s, duration %.3fs", mode, duration.Float()/1000),
		UseTimeSeconds: int(time.Since(info.StartTime).Seconds()), Group: info.UsingGroup,
		TokenId: info.TokenId, Other: other,
	})
	performanceSucceeded = true
	c.Data(resp.StatusCode, "application/json", respBody)
}

func recordSeedAudioFailure(c *gin.Context, info *relaycommon.RelayInfo, statusCode int, message string, responseBody []byte) {
	if c == nil || c.Request == nil || c.Request.URL == nil || c.Request.URL.Path != "/api/v3/contents/generations" {
		return
	}
	apiErr := types.NewOpenAIError(errors.New(message), types.ErrorCodeBadResponse, statusCode)
	resultID := service.RecordSeedAudioGenerationResult(c, info, "failed", statusCode, nil, responseBody, apiErr)
	if resultID == 0 || !constant.ErrorLogEnabled {
		return
	}
	startTime := common.GetContextKeyTime(c, constant.ContextKeyRequestStartTime)
	if startTime.IsZero() {
		startTime = time.Now()
	}
	model.RecordErrorLog(c, c.GetInt("id"), c.GetInt("channel_id"), c.GetString("original_model"), c.GetString("token_name"), apiErr.MaskSensitiveErrorWithStatusCode(), c.GetInt("token_id"), int(time.Since(startTime).Seconds()), false, c.GetString("group"), map[string]interface{}{
		"request_path":                 c.Request.URL.Path,
		"generation_result_id":         resultID,
		"generation_result_type":       "audio",
		"generation_result_status":     "failed",
		"image_generation_result_id":   resultID,
		"image_generation_result_status": "failed",
	})
}

func seedAudioMode(body []byte) (string, error) {
	content := gjson.GetBytes(body, "content")
	if !content.IsArray() { return "", fmt.Errorf("content must be an array") }
	mode := "audio_generation"
	mediaRoles := make([]string, 0, len(content.Array()))
	for _, item := range content.Array() {
		role := item.Get("role").String()
		contentType := item.Get("type").String()
		if contentType == "text" { continue }
		mediaRoles = append(mediaRoles, role)
		candidate := ""
		switch role {
		case "separate_audio": candidate = "audio_separation"
		case "dubbing_video": candidate = "video_dubbing"
		case "reference_video": candidate = "video_reference"
		case "reference_audio", "reference_image", "text":
		default: return "", fmt.Errorf("unsupported SeedAudio content role %q", role)
		}
		if candidate == "" { continue }
		if candidate == "audio_generation" { continue }
		if mode != "audio_generation" && mode != candidate { return "", fmt.Errorf("mixed SeedAudio task types are not supported") }
		mode = candidate
	}
	if mode == "audio_separation" && len(mediaRoles) != 1 { return "", fmt.Errorf("audio separation cannot be mixed with other media") }
	if mode == "video_dubbing" && len(mediaRoles) != 1 { return "", fmt.Errorf("video dubbing cannot be mixed with other media") }
	return mode, nil
}

func seedAudioRate(mode string, p ratio_setting.SeedAudioModelPricing) float64 {
	switch mode {
	case "audio_generation": return p.AudioGeneration
	case "audio_separation": return p.AudioSeparation
	case "video_reference": return p.VideoReference
	case "video_dubbing": return p.VideoDubbing
	default: return 0
	}
}

func seedAudioQuota(seconds, rate, groupRatio float64) int {
	if seconds <= 0 || rate <= 0 || groupRatio <= 0 || operation_setting.USDExchangeRate <= 0 { return 0 }
	costCNY := seconds * rate / 60
	return int(math.Ceil(costCNY / operation_setting.USDExchangeRate * groupRatio * common.QuotaPerUnit))
}

