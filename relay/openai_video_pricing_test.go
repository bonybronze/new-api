package relay

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

// Represents an already reserved request; the relay must return the exact
// seconds charge for the controller's final settlement.
type reservedVideoBilling struct{}

func (reservedVideoBilling) Settle(int) error         { return nil }
func (reservedVideoBilling) Refund(*gin.Context)      {}
func (reservedVideoBilling) NeedsRefund() bool        { return false }
func (reservedVideoBilling) GetPreConsumedQuota() int { return 1000000 }
func (reservedVideoBilling) Reserve(int) error        { return nil }

func TestOpenAIVideoResolutionPriceOverridesLegacyTaskRatios(t *testing.T) {
	saved := ratio_setting.OpenAIVideoResolutionPricing2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateOpenAIVideoResolutionPricingByJSONString(saved)) })
	require.NoError(t, ratio_setting.UpdateOpenAIVideoResolutionPricingByJSONString(`{"video-seconds-test":{"1080p":0.3}}`))
	service.InitHttpClient()
	var received []byte
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "/v1/videos", r.URL.Path)
		require.Equal(t, "Bearer upstream-key", r.Header.Get("Authorization"))
		var err error
		received, err = io.ReadAll(r.Body)
		require.NoError(t, err)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"upstream-task","status":"queued","seconds":"9","size":"1792x1024"}`))
	}))
	defer server.Close()
	body := `{"model":"video-seconds-test","content":[{"type":"text","text":"sunset"}],"resolution":"1080P","duration":5,"size":"1792x1024","generate_audio":false}`
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/videos", strings.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	t.Cleanup(func() { common.CleanupBodyStorage(c) })
	common.SetContextKey(c, constant.ContextKeyChannelType, constant.ChannelTypeOpenAI)
	common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, server.URL)
	common.SetContextKey(c, constant.ContextKeyChannelKey, "upstream-key")
	c.Set("model_mapping", `{"video-seconds-test":"mapped-upstream-model"}`)
	info := &relaycommon.RelayInfo{
		OriginModelName: "video-seconds-test", TaskRelayInfo: &relaycommon.TaskRelayInfo{},
		UserGroup: "default", UsingGroup: "default", Billing: reservedVideoBilling{},
	}
	result, taskErr := RelayTaskSubmit(c, info)
	require.Nil(t, taskErr)
	require.NotNil(t, result)
	require.Equal(t, int(1.5*common.QuotaPerUnit), result.Quota, "duration and the legacy high-resolution size multiplier must not be applied twice")
	require.Equal(t, "upstream-task", result.UpstreamTaskID)
	require.NotNil(t, info.OpenAIVideoSecondBilling)
	require.Empty(t, info.PriceData.OtherRatios)
	require.JSONEq(t, strings.Replace(body, "video-seconds-test", "mapped-upstream-model", 1), string(received))
}
