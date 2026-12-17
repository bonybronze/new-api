package helper

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestOpenAIVideoSecondPricing(t *testing.T) {
	saved := ratio_setting.OpenAIVideoResolutionPricing2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateOpenAIVideoResolutionPricingByJSONString(saved)) })
	require.NoError(t, ratio_setting.UpdateOpenAIVideoResolutionPricingByJSONString(`{"kling-4.5-preview":{"480p":0.1,"1080P":0.3}}`))
	require.True(t, HasModelBillingConfig("kling-4.5-preview"), "the model list must recognize standalone video pricing")
	for _, tc := range []struct {
		name, body             string
		wantError              bool
		wantSeconds, wantPrice float64
	}{
		{"content request", `{"model":"kling-4.5-preview","content":[{"type":"text","text":"sunset"}],"resolution":" 1080P ","duration":5,"generate_audio":false}`, false, 5, 0.3},
		{"fractional duration", `{"model":"kling-4.5-preview","prompt":"sunset","resolution":"480P","duration":2.5}`, false, 2.5, 0.1},
		{"numeric seconds", `{"model":"kling-4.5-preview","prompt":"sunset","resolution":"480p","seconds":5}`, false, 5, 0.1},
		{"string seconds", `{"model":"kling-4.5-preview","prompt":"sunset","resolution":"480p","seconds":"5","duration":"5"}`, false, 5, 0.1},
		{"conflicting duration", `{"prompt":"x","resolution":"480p","duration":5,"seconds":"6"}`, true, 0, 0},
		{"missing resolution", `{"prompt":"x","duration":5}`, true, 0, 0},
		{"unknown resolution", `{"prompt":"x","resolution":"4k","duration":5}`, true, 0, 0},
		{"missing duration", `{"prompt":"x","resolution":"480p"}`, true, 0, 0},
		{"negative duration", `{"prompt":"x","resolution":"480p","duration":-1}`, true, 0, 0},
		{"non-finite duration", `{"prompt":"x","resolution":"480p","seconds":"NaN"}`, true, 0, 0},
		{"empty content", `{"content":[],"resolution":"480p","duration":5}`, true, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/videos", strings.NewReader(tc.body))
			c.Request.Header.Set("Content-Type", "application/json")
			t.Cleanup(func() { common.CleanupBodyStorage(c) })
			info := &relaycommon.RelayInfo{TaskRelayInfo: &relaycommon.TaskRelayInfo{}, OriginModelName: "kling-4.5-preview", ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeOpenAI}}
			err := PrepareOpenAIVideoSecondBilling(c, info)
			if tc.wantError {
				require.Error(t, err)
				return
			}
			require.NoError(t, err)
			require.NotNil(t, info.OpenAIVideoSecondBilling)
			require.Equal(t, tc.wantSeconds, info.OpenAIVideoSecondBilling.Seconds)
			require.Equal(t, tc.wantPrice, info.OpenAIVideoSecondBilling.UnitPrice)
			storage, err := common.GetBodyStorage(c)
			require.NoError(t, err)
			body, err := storage.Bytes()
			require.NoError(t, err)
			require.JSONEq(t, tc.body, string(body), "billing must not rewrite forwarded parameters")
		})
	}
}

func TestOpenAIVideoPricingLeavesOtherProtocolsAndModelsUntouched(t *testing.T) {
	saved := ratio_setting.OpenAIVideoResolutionPricing2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateOpenAIVideoResolutionPricingByJSONString(saved)) })
	require.NoError(t, ratio_setting.UpdateOpenAIVideoResolutionPricingByJSONString(`{"shared-model":{"480p":0.1}}`))
	for _, tc := range []struct {
		path, model string
		channel     int
	}{
		{"/api/v3/contents/generations/tasks", "shared-model", constant.ChannelTypeDoubaoVideo},
		{"/api/v1/services/aigc/video-generation/video-synthesis", "shared-model", constant.ChannelTypeHappyWan},
		{"/v1/videos/task_1/remix", "shared-model", constant.ChannelTypeSora},
		{"/v1/videos", "unconfigured-model", constant.ChannelTypeSora},
		{"/v1/videos", "shared-model", constant.ChannelTypeDoubaoVideo},
	} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader(`{}`))
		info := &relaycommon.RelayInfo{OriginModelName: tc.model, ChannelMeta: &relaycommon.ChannelMeta{ChannelType: tc.channel}}
		require.NoError(t, PrepareOpenAIVideoSecondBilling(c, info))
		require.Nil(t, info.OpenAIVideoSecondBilling)
	}
}

func TestOpenAIVideoQuotaUsesEffectiveGroupRatio(t *testing.T) {
	saved := ratio_setting.GroupGroupRatio2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(saved)) })
	require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(`{"customer":{"video":0.55}}`))
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	info := &relaycommon.RelayInfo{UserGroup: "customer", UsingGroup: "video", OpenAIVideoSecondBilling: &relaycommon.OpenAIVideoSecondBilling{Resolution: "1080p", UnitPrice: 0.3, Seconds: 5}}
	price, err := OpenAIVideoSecondPriceData(c, info)
	require.NoError(t, err)
	require.Equal(t, int(0.825*common.QuotaPerUnit), price.Quota)
	require.Equal(t, 0.55, price.GroupRatioInfo.GroupRatio)
	require.True(t, price.UsePrice)
	require.Empty(t, price.OtherRatios)
}
