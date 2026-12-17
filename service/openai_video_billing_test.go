package service

import (
	"context"
	"testing"

	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/stretchr/testify/require"
)

func TestOpenAIVideoSecondBillingKeepsChargeAndRefundsFailure(t *testing.T) {
	truncate(t)
	seedUser(t, 1, 587500)
	seedToken(t, 1, 1, "openai-video-test-token", 587500)
	seedChannel(t, 1)
	task := makeTask(1, 1, 412500, 1, BillingSourceWallet, 0)
	task.PrivateData.BillingContext.OpenAIVideoSecondBilling = &relaycommon.OpenAIVideoSecondBilling{
		Resolution: "1080p", UnitPrice: 0.3, Seconds: 5,
	}
	task.PrivateData.BillingContext.GroupRatio = 0.55
	// Even a stale conflicting token configuration cannot replace the snapshot.
	saved := ratio_setting.ModelRatio2JSONString()
	t.Cleanup(func() { require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(saved)) })
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"test-model":99}`))
	settleTaskBillingOnComplete(context.Background(), nil, task, &relaycommon.TaskInfo{TotalTokens: 999999})
	RecalculateTaskQuotaByTokens(context.Background(), task, 999999)
	require.Equal(t, 412500, task.Quota)
	require.Equal(t, 587500, getUserQuota(t, 1))
	require.Equal(t, "openai_video_seconds", taskBillingOther(task)["billing_mode"])
	// Simulate an already charged task failing asynchronously.
	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", 1).Updates(map[string]any{"used_quota": task.Quota}).Error)
	require.NoError(t, model.DB.Model(&model.Token{}).Where("id = ?", 1).Update("used_quota", task.Quota).Error)
	RefundTaskQuota(context.Background(), task, "upstream failed")
	require.Equal(t, 1000000, getUserQuota(t, 1))
	require.Equal(t, 1000000, getTokenRemainQuota(t, 1))
	var user model.User
	require.NoError(t, model.DB.First(&user, 1).Error)
	require.Equal(t, 0, user.UsedQuota)
}
