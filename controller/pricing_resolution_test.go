package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHappyWanGroupResolutionDisplay(t *testing.T) {
	previous := ratio_setting.HappyWanPricing2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateHappyWanPricingByJSONString(previous)) })
	require.NoError(t, ratio_setting.UpdateHappyWanPricingByJSONString(`{
		"happywan":{"resolutions":{"1080P":{"input_price":1,"output_price":1},"480P":{"input_price":1,"output_price":1},"720P":{"input_price":1,"output_price":1}}},
		"happywan-prime":{"resolutions":{"1080P":{"input_price":0.6,"output_price":1},"720P":{"input_price":0.3,"output_price":0.5}}}
	}`))
	models := []string{"happywan", "happywan-prime", "doubao-seedance-2-6-261215"}
	pricing := make(map[string]pricingResponseModel, len(models))
	for _, name := range models {
		pricing[name] = toPricingResponse(model.Pricing{ModelName: name, GroupChannelTypes: map[string][]int{
			"seconds": {constant.ChannelTypeHappyWan}, "tokens": {constant.ChannelTypeDoubaoVideo},
		}})
	}
	assert.Equal(t, "480P", pricing["happywan"].LowestResolutions[resolutionHappyWan])
	assert.Equal(t, "720P", pricing["happywan-prime"].LowestResolutions[resolutionHappyWan])
	assert.Equal(t, "480p", pricing["happywan-prime"].LowestResolutions[resolutionDoubao])
	assert.Equal(t, map[string][]string{"happywan": {"720p", "1080p"}, "happywan-prime": {"1080p"}},
		groupModelResolutions(models[:2], pricing, "seconds", true))
	assert.Equal(t, map[string][]string{"happywan": {"720p", "1080p"}, "happywan-prime": {"720p", "1080p"}, "doubao-seedance-2-6-261215": {"1080p", "4k"}},
		groupModelResolutions(models, pricing, "tokens", true))
	assert.Equal(t, []string{"480p", "720p", "1080p"}, groupModelResolutions(models, pricing, "", false)["happywan-prime"])
	assert.Equal(t, []string{"720p", "1080p"}, groupModelResolutions(models[:2], pricing, "seconds", false)["happywan-prime"])
}

func TestConfiguredModelResolutionDisplay(t *testing.T) {
	response := toPricingResponse(model.Pricing{
		ModelName:                    "future-model",
		OpenAIVideoResolutionPricing: map[string]float64{"4k": 1, "1080p": 2, "720p": 3},
		ImageResolutionPricing:       map[string]float64{"1024X1024": 3, "2048X2048": 1},
	})
	assert.Equal(t, map[string]string{"openai_video": "720p", "image": "1024X1024"}, response.LowestResolutions)
	assert.Equal(t, []string{"1080p", "2048x2048", "4k"}, response.groupResolutions("", true))

	response = toPricingResponse(model.Pricing{
		ModelName:                    "future-single-tier",
		OpenAIVideoResolutionPricing: map[string]float64{"4k": 1},
		ImageResolutionPricing:       map[string]float64{"SQUARE": 1, "WIDE": 2},
	})
	assert.Empty(t, response.LowestResolutions)
	assert.ElementsMatch(t, []string{"4k", "square", "wide"}, response.groupResolutions("", true))
}
