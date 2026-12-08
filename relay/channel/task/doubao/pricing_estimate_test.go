package doubao

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTokenBillingEstimatePreservesResolutionPriceMultiplier(t *testing.T) {
	for _, test := range []struct {
		model  string
		base   float64
		prices []float64
	}{
		{"happywan", 33, []float64{33, 28, 25}},
		{"happywan-prime", 49, []float64{49, 42, 38}},
	} {
		for i, resolution := range []string{"480p", "720p", "1080p"} {
			t.Run(test.model+"/"+resolution, func(t *testing.T) {
				for _, hasVideo := range []bool{false, true} {
					content := []any{map[string]any{"type": "text", "text": "animate"}}
					if hasVideo {
						content = append(content, map[string]any{
							"type": "video_url", "video_url": map[string]any{"url": "https://example.com/reference.mp4"},
						})
					}
					body, err := common.Marshal(relaycommon.TaskSubmitReq{
						Model: test.model, Prompt: "animate", Duration: 10,
						Metadata: map[string]any{"resolution": resolution, "content": content},
					})
					require.NoError(t, err)
					c, _ := gin.CreateTestContext(httptest.NewRecorder())
					c.Request = httptest.NewRequest(http.MethodPost, "/v1/video/generations", strings.NewReader(string(body)))
					c.Request.Header.Set("Content-Type", "application/json")
					info := &relaycommon.RelayInfo{OriginModelName: test.model, TaskRelayInfo: &relaycommon.TaskRelayInfo{}}
					adaptor := &TaskAdaptor{}
					require.Nil(t, adaptor.ValidateRequestAndSetAction(c, info))
					ratios := adaptor.EstimateBilling(c, info)
					ratio := 1.0
					if value, ok := ratios["video_input"]; ok {
						ratio = value
					}
					assert.InDelta(t, test.prices[i]/test.base, ratio, 1e-9)
					assert.NotContains(t, ratios, "seconds", "token settlement must not multiply by duration again")
				}
			})
		}
	}
}
