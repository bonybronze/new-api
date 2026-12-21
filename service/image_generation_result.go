package service

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
)

const (
	imageGenerationTrackingKey    = "image_generation_tracking_enabled"
	generationResultIDKey         = "generation_result_id"
	generationResultStatusKey     = "generation_result_status"
	generationResultTypeKey       = "generation_result_type"
	generationUpstreamBodyKey     = "generation_upstream_body"
	maxImageResultTextBytes       = 256 * 1024
)

var mediaDataURIRegexp = regexp.MustCompile(`(?is)data:[^,\s]+;base64,[a-z0-9+/=]+`)

// EnableImageGenerationResultTracking enables result recording only for the
// synchronous /v1/images/generations and /v1/images/edits paths.
func EnableImageGenerationResultTracking(c *gin.Context, request *dto.ImageRequest) bool {
	if c == nil || c.Request == nil || c.Request.URL == nil {
		return false
	}
	path := c.Request.URL.Path
	if path != "/v1/images/generations" && path != "/v1/images/edits" {
		return false
	}
	if request != nil && request.IsStream(c) {
		return false
	}
	// ImageHelper can be retried against another channel using the same Gin
	// context. Each attempt needs its own result so the final usage log points
	// to the response that actually reached the client.
	resetGenerationResultContext(c)
	c.Set(imageGenerationTrackingKey, true)
	c.Set(generationResultTypeKey, "image")
	return true
}

// EnableSeedAudioGenerationResultTracking enables tracking only for the
// synchronous SeedAudio endpoint. The exact path check intentionally excludes
// all /api/v3/contents/generations/tasks routes used by Seedance tasks.
func EnableSeedAudioGenerationResultTracking(c *gin.Context) bool {
	if c == nil || c.Request == nil || c.Request.URL == nil || c.Request.Method != "POST" {
		return false
	}
	if c.Request.URL.Path != "/api/v3/contents/generations" {
		return false
	}
	resetGenerationResultContext(c)
	c.Set(imageGenerationTrackingKey, true)
	c.Set(generationResultTypeKey, "audio")
	return true
}

func resetGenerationResultContext(c *gin.Context) {
	c.Set(generationResultIDKey, 0)
	c.Set(generationResultStatusKey, "")
	c.Set(generationResultTypeKey, "image")
	c.Set(generationUpstreamBodyKey, nil)
}

func imageGenerationTrackingEnabled(c *gin.Context) bool {
	return c != nil && c.GetBool(imageGenerationTrackingKey)
}

func GetImageGenerationResultID(c *gin.Context) int {
	if c == nil {
		return 0
	}
	return c.GetInt(generationResultIDKey)
}

func GetImageGenerationResultStatus(c *gin.Context) string {
	if c == nil {
		return ""
	}
	return c.GetString(generationResultStatusKey)
}

func GetGenerationResultType(c *gin.Context) string {
	if c == nil {
		return ""
	}
	return c.GetString(generationResultTypeKey)
}

func SetImageGenerationUpstreamBody(c *gin.Context, body []byte) {
	if c == nil || !imageGenerationTrackingEnabled(c) || len(body) == 0 {
		return
	}
	c.Set(generationUpstreamBodyKey, append([]byte(nil), body...))
}

func getImageGenerationUpstreamBody(c *gin.Context) []byte {
	if c == nil {
		return nil
	}
	body, _ := c.Get(generationUpstreamBodyKey)
	result, _ := body.([]byte)
	return result
}

// RecordImageGenerationResult stores a sanitized response for the current
// synchronous image request. It intentionally ignores streaming and all other
// relay paths. The client response is never modified by this function.
func RecordImageGenerationResult(c *gin.Context, info *relaycommon.RelayInfo, status string, httpStatus int, responseBody []byte, upstreamBody []byte, err *types.NewAPIError) int {
	return recordGenerationResult(c, info, "image", status, httpStatus, responseBody, upstreamBody, err)
}

// RecordSeedAudioGenerationResult stores a sanitized synchronous SeedAudio
// response without changing the response sent to the client.
func RecordSeedAudioGenerationResult(c *gin.Context, info *relaycommon.RelayInfo, status string, httpStatus int, responseBody []byte, upstreamBody []byte, err *types.NewAPIError) int {
	return recordGenerationResult(c, info, "audio", status, httpStatus, responseBody, upstreamBody, err)
}

func recordGenerationResult(c *gin.Context, info *relaycommon.RelayInfo, resultType string, status string, httpStatus int, responseBody []byte, upstreamBody []byte, err *types.NewAPIError) int {
	if !imageGenerationTrackingEnabled(c) || (info != nil && info.IsStream) || GetImageGenerationResultID(c) != 0 {
		return GetImageGenerationResultID(c)
	}
	if !common.LogConsumeEnabled && !constant.ErrorLogEnabled {
		return 0
	}
	if len(upstreamBody) == 0 {
		upstreamBody = getImageGenerationUpstreamBody(c)
	}
	responseSummary, responseFiltered, responseFields := sanitizeGenerationResponse(responseBody)
	upstreamSummary, upstreamFiltered, upstreamFields := sanitizeGenerationResponse(upstreamBody)
	filteredFields := append(responseFields, upstreamFields...)
	result := &model.ImageGenerationResult{
		RequestId:       c.GetString(common.RequestIdKey),
		UserId:          c.GetInt("id"),
		Endpoint:        c.Request.URL.Path,
		ResultType:      resultType,
		ModelName:       c.GetString("original_model"),
		ChannelId:       c.GetInt("channel_id"),
		Status:          status,
		HttpStatus:      httpStatus,
		ResultCount:     countGenerationResults(responseSummary),
		ResponseSummary: responseSummary,
		UpstreamResponse: upstreamSummary,
		Base64Filtered:  responseFiltered || upstreamFiltered,
		FilteredFields:  marshalStringSlice(uniqueStrings(filteredFields)),
	}
	if err != nil {
		result.ErrorCode = string(err.GetErrorCode())
		result.ErrorMessage = sanitizeGenerationText(err.MaskSensitiveErrorWithStatusCode())
	}
	if info != nil {
		result.ModelName = info.OriginModelName
		result.ChannelId = info.ChannelId
	}
	if createErr := model.CreateImageGenerationResult(result); createErr != nil {
		common.SysError("failed to record image generation result: " + createErr.Error())
		return 0
	}
	c.Set(generationResultIDKey, result.Id)
	c.Set(generationResultStatusKey, result.Status)
	c.Set(generationResultTypeKey, resultType)
	return result.Id
}

func countGenerationResults(summary string) int {
	var payload struct {
		Data []json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal([]byte(summary), &payload); err != nil {
		return 0
	}
	return len(payload.Data)
}

func marshalStringSlice(values []string) string {
	if len(values) == 0 {
		return ""
	}
	data, _ := json.Marshal(values)
	return string(data)
}

func uniqueStrings(values []string) []string {
	seen := make(map[string]struct{}, len(values))
	result := make([]string, 0, len(values))
	for _, value := range values {
		if value == "" {
			continue
		}
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		result = append(result, value)
	}
	return result
}

func sanitizeGenerationResponse(body []byte) (string, bool, []string) {
	if len(body) == 0 {
		return "", false, nil
	}
	var value any
	if err := json.Unmarshal(body, &value); err == nil {
		fields := make([]string, 0)
		filtered := sanitizeGenerationValue(value, "$", &fields)
		data, marshalErr := json.Marshal(filtered)
		if marshalErr == nil {
			return truncateImageResultText(string(data)), len(fields) > 0, fields
		}
	}
	text := mediaDataURIRegexp.ReplaceAllString(string(body), "[base64 filtered]")
	return truncateImageResultText(text), strings.Contains(text, "[base64 filtered]"), nil
}

func sanitizeGenerationValue(value any, path string, fields *[]string) any {
	switch current := value.(type) {
	case map[string]any:
		for key, child := range current {
			childPath := path + "." + key
			lowerKey := strings.ToLower(key)
			if strings.Contains(lowerKey, "base64") || strings.HasPrefix(lowerKey, "b64") {
				current[key] = "[base64 filtered]"
				*fields = append(*fields, childPath)
				continue
			}
			current[key] = sanitizeGenerationValue(child, childPath, fields)
		}
	case []any:
		for index, child := range current {
			current[index] = sanitizeGenerationValue(child, fmt.Sprintf("%s[%d]", path, index), fields)
		}
	case string:
		if mediaDataURIRegexp.MatchString(current) {
			*fields = append(*fields, path)
			return "[base64 filtered]"
		}
	}
	return value
}

func truncateImageResultText(value string) string {
	if len(value) <= maxImageResultTextBytes {
		return value
	}
	return value[:maxImageResultTextBytes] + "\n[response truncated]"
}

func sanitizeGenerationText(value string) string {
	value = mediaDataURIRegexp.ReplaceAllString(value, "[base64 filtered]")
	return truncateImageResultText(value)
}
