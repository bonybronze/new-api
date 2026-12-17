package sora

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestVideoResponsesAcceptCompatibleSeconds(t *testing.T) {
	for _, seconds := range []string{`5`, `"5"`, `5.5`, `null`, ``} {
		t.Run("seconds="+seconds, func(t *testing.T) {
			body := `{"id":"upstream-task","status":"completed","progress":100,"usage":{"total_tokens":1500}`
			if seconds != "" {
				body += `,"seconds":` + seconds
			}
			body += `}`
			adaptor := &TaskAdaptor{}
			result, err := adaptor.ParseTaskResult([]byte(body))
			require.NoError(t, err)
			assert.Equal(t, model.TaskStatusSuccess, result.Status)
			assert.Equal(t, 1500, result.TotalTokens)

			recorder := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(recorder)
			upstreamID, stored, taskErr := adaptor.DoResponse(ctx, &http.Response{
				Body: io.NopCloser(strings.NewReader(body)),
			}, &relaycommon.RelayInfo{TaskRelayInfo: &relaycommon.TaskRelayInfo{PublicTaskID: "public-task"}})
			require.Nil(t, taskErr)
			assert.Equal(t, "upstream-task", upstreamID)
			assert.JSONEq(t, string(stored), recorder.Body.String())
			var response map[string]any
			require.NoError(t, common.Unmarshal(stored, &response))
			assert.Equal(t, "public-task", response["id"])
			assert.Equal(t, "public-task", response["task_id"])
			if seconds != "" {
				var expected any
				require.NoError(t, common.Unmarshal([]byte(seconds), &expected))
				assert.Equal(t, expected, response["seconds"])
			} else {
				assert.NotContains(t, response, "seconds")
			}
		})
	}
}

func TestConvertToOpenAIVideoUsesPublicIDsAndPreservesPayload(t *testing.T) {
	body, err := (&TaskAdaptor{}).ConvertToOpenAIVideo(&model.Task{
		TaskID: "public-task",
		Data:   []byte(`{"id":"upstream-task","task_id":"upstream-task","status":"completed","seconds":5,"video_url":"https://example.com/video.mp4","usage":{"billing_seconds":5}}`),
	})
	require.NoError(t, err)
	assert.JSONEq(t, `{"id":"public-task","task_id":"public-task","status":"completed","seconds":5,"video_url":"https://example.com/video.mp4","usage":{"billing_seconds":5}}`, string(body))
}

func TestParseTaskResultReadsUsageOnSuccess(t *testing.T) {
	result, err := (&TaskAdaptor{}).ParseTaskResult([]byte(`{
		"id":"upstream-task",
		"status":"completed",
		"usage":{"completion_tokens":1200,"total_tokens":1500}
	}`))

	require.NoError(t, err)
	assert.Equal(t, model.TaskStatusSuccess, result.Status)
	assert.Equal(t, 1200, result.CompletionTokens)
	assert.Equal(t, 1500, result.TotalTokens)
}

func TestParseTaskResultIgnoresSubmitBillingMultiplier(t *testing.T) {
	result, err := (&TaskAdaptor{}).ParseTaskResult([]byte(`{
		"id":"upstream-task",
		"status":"completed",
		"billing_multiplier":2.5
	}`))

	require.NoError(t, err)
	assert.Equal(t, model.TaskStatusSuccess, result.Status)
	assert.Zero(t, result.TotalTokens)
}
