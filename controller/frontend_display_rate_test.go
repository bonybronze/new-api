package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFrontendDisplayRateRejectsInvalidValues(t *testing.T) {
	gin.SetMode(gin.TestMode)
	original := operation_setting.GetGeneralSetting().FrontendUSDCNYExchangeRate
	for _, value := range []string{"0", "-1", "NaN", "+Inf", "1e999", "invalid"} {
		t.Run(value, func(t *testing.T) {
			body, err := common.Marshal(OptionUpdateRequest{Key: "general_setting.frontend_usd_cny_exchange_rate", Value: value})
			require.NoError(t, err)
			recorder := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(recorder)
			ctx.Request = httptest.NewRequest(http.MethodPut, "/api/option", strings.NewReader(string(body)))
			ctx.Request.Header.Set("Content-Type", "application/json")
			UpdateOption(ctx)
			var response struct {
				Success bool   `json:"success"`
				Message string `json:"message"`
			}
			require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &response))
			assert.False(t, response.Success)
			assert.NotEmpty(t, response.Message)
			assert.Equal(t, original, operation_setting.GetGeneralSetting().FrontendUSDCNYExchangeRate)
		})
	}
}
