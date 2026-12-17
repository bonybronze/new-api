package helper

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

// PrepareOpenAIVideoSecondBilling only opts explicitly configured /v1/videos
// requests into seconds billing. The original body remains intact for forwarding.
func PrepareOpenAIVideoSecondBilling(c *gin.Context, info *relaycommon.RelayInfo) error {
	info.OpenAIVideoSecondBilling = nil
	if c.Request.Method != http.MethodPost || c.Request.URL.Path != "/v1/videos" ||
		(info.ChannelType != constant.ChannelTypeOpenAI && info.ChannelType != constant.ChannelTypeSora) {
		return nil
	}
	prices, configured := ratio_setting.GetOpenAIVideoResolutionPricing(info.OriginModelName)
	if !configured {
		return nil
	}
	var fields map[string]json.RawMessage
	if err := common.UnmarshalBodyReusable(c, &fields); err != nil {
		return err
	}
	var resolution string
	if err := common.Unmarshal(fields["resolution"], &resolution); err != nil || strings.TrimSpace(resolution) == "" {
		return fmt.Errorf("resolution is required for OpenAI video second-based billing")
	}
	resolution = strings.ToLower(strings.TrimSpace(resolution))
	price, ok := prices[resolution]
	if !ok {
		return fmt.Errorf("resolution %q has no configured price for model %s", resolution, info.OriginModelName)
	}
	var duration float64
	for _, field := range []string{"duration", "seconds"} {
		raw, present := fields[field]
		if !present {
			continue
		}
		value := strings.TrimSpace(string(raw))
		if strings.HasPrefix(value, `"`) {
			if err := common.Unmarshal(raw, &value); err != nil {
				return fmt.Errorf("%s must be a positive duration", field)
			}
		}
		n, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
		if err != nil || n <= 0 || math.IsNaN(n) || math.IsInf(n, 0) {
			return fmt.Errorf("%s must be a finite positive duration", field)
		}
		if duration > 0 && duration != n {
			return fmt.Errorf("duration and seconds must have the same value")
		}
		duration = n
	}
	if duration <= 0 {
		return fmt.Errorf("duration or seconds is required for OpenAI video second-based billing")
	}
	// The legacy DTO has integer duration/string seconds. Pricing is parsed
	// separately so fractional seconds and numeric seconds are never truncated.
	delete(fields, "duration")
	delete(fields, "seconds")
	body, err := common.Marshal(fields)
	if err != nil {
		return err
	}
	var req relaycommon.TaskSubmitReq
	if err := common.Unmarshal(body, &req); err != nil {
		return err
	}
	if strings.TrimSpace(req.Prompt) == "" {
		var content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		}
		if err := common.Unmarshal(fields["content"], &content); err != nil || len(content) == 0 {
			return fmt.Errorf("prompt or non-empty content is required")
		}
		for _, item := range content {
			if strings.TrimSpace(item.Type) == "" || (item.Type == "text" && strings.TrimSpace(item.Text) == "") {
				return fmt.Errorf("content items require a type and text items require non-empty text")
			}
		}
	}
	if req.InputReference != "" {
		req.Images = []string{req.InputReference}
	} else if len(req.Images) == 0 && strings.TrimSpace(req.Image) != "" {
		req.Images = []string{req.Image}
	}
	info.Action = constant.TaskActionTextGenerate
	if req.HasImage() {
		info.Action = constant.TaskActionGenerate
	}
	c.Set("task_request", req)
	info.OpenAIVideoSecondBilling = &relaycommon.OpenAIVideoSecondBilling{
		Resolution: resolution, Seconds: duration, UnitPrice: price,
	}
	return nil
}

func OpenAIVideoSecondPriceData(c *gin.Context, info *relaycommon.RelayInfo) (types.PriceData, error) {
	pricing := info.OpenAIVideoSecondBilling
	group := HandleGroupRatio(c, info)
	quota := decimal.NewFromFloat(pricing.UnitPrice).
		Mul(decimal.NewFromFloat(pricing.Seconds)).
		Mul(decimal.NewFromFloat(group.GroupRatio)).
		Mul(decimal.NewFromFloat(common.QuotaPerUnit)).Round(0)
	maxInt := int64(^uint(0) >> 1)
	if quota.IsNegative() || quota.GreaterThan(decimal.NewFromInt(maxInt)) {
		return types.PriceData{}, fmt.Errorf("OpenAI video charge is out of range")
	}
	amount := int(quota.IntPart())
	return types.PriceData{
		ModelPrice: pricing.UnitPrice, UsePrice: true,
		GroupRatioInfo: group, Quota: amount, FreeModel: amount == 0,
	}, nil
}
