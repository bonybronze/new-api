package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"testing"
)

func grantDB(t *testing.T) *gorm.DB {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	oldDB, oldLog, redis, batch := model.DB, model.LOG_DB, common.RedisEnabled, common.BatchUpdateEnabled
	model.DB, model.LOG_DB, common.RedisEnabled, common.BatchUpdateEnabled = db, db, false, false
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled, common.BatchUpdateEnabled = oldDB, oldLog, redis, batch
		sqlDB.Close()
	})
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Task{}, &model.Midjourney{}, &model.Option{}, &model.Redemption{}, &model.RedemptionGrant{}, &model.RedemptionUsage{}, &model.Log{}))
	require.NoError(t, db.Create(&model.User{Id: 1, Username: "test", Quota: 1000, UsedQuota: 5000}).Error)
	return db
}

func issue(t *testing.T, db *gorm.DB, key string, quota, days int) *model.RedemptionGrant {
	require.NoError(t, db.Create(&model.Redemption{Key: key, Name: "trial", Quota: quota, ValidDays: days, ExpiredTime: common.GetTimestamp() + 86400}).Error)
	g, err := model.RedeemGrant(key, 1)
	require.NoError(t, err)
	return g
}

func TestGrantOverlapRecovery(t *testing.T) {
	db := grantDB(t)
	a := issue(t, db, "first", 100, 30)
	assert.Equal(t, 1000, a.QuotaBefore)
	assert.Equal(t, 5000, a.UsedQuotaBefore)
	_, err := model.RedeemGrant("first", 1)
	require.Error(t, err)
	require.NoError(t, model.ChangeWalletCharge(1, "first-request", 30))
	b := issue(t, db, "second", 50, 3)
	require.NoError(t, model.IncreaseUserQuota(1, 500, true))
	require.NoError(t, model.ChangeWalletCharge(1, "video", 60))
	require.NoError(t, model.ChangeWalletCharge(1, "video", -20))
	c := issue(t, db, "third", 200, 7)
	_, err = model.DeleteInvalidRedemptions(true)
	require.NoError(t, err)
	rows, err := model.MyRedemptionGrants(1)
	require.NoError(t, err)
	require.Len(t, rows, 3)
	assert.Equal(t, 40, rows[0].ConsumedQuota)
	assert.Equal(t, 0, rows[1].ConsumedQuota)
	assert.Equal(t, 30, rows[2].ConsumedQuota)
	assert.Error(t, model.DebitTransferableBalance(1, 1501))
	require.NoError(t, db.Model(&model.RedemptionUsage{}).Where("user_id=1").Update("charged_at", 1).Error)
	now := common.GetTimestamp()
	require.NoError(t, db.Model(b).Update("expires_at", now-3600).Error)
	preview, err := model.ScanRedemptionRecovery(false, 100)
	require.NoError(t, err)
	assert.Empty(t, preview)
	require.NoError(t, db.Model(b).Update("expires_at", now-90000).Error)
	preview, err = model.ScanRedemptionRecovery(false, 100)
	require.NoError(t, err)
	require.Len(t, preview, 1)
	assert.Equal(t, 10, preview[0].Amount)
	_, err = model.ScanRedemptionRecovery(true, 0)
	require.NoError(t, err)
	var u model.User
	require.NoError(t, db.First(&u, 1).Error)
	assert.Equal(t, 1780, u.Quota)
	require.NoError(t, db.Create(&model.Option{Key: model.RecoveryOption, Value: "true"}).Error)
	for i := 0; i < 2; i++ {
		_, err = model.ScanRedemptionRecovery(true, 0)
		require.NoError(t, err)
	}
	require.NoError(t, db.First(&u, 1).Error)
	assert.Equal(t, 1770, u.Quota)
	require.NoError(t, db.Model(c).Update("expires_at", now-87000).Error)
	_, err = model.ScanRedemptionRecovery(true, 0)
	require.NoError(t, err)
	require.NoError(t, db.Model(a).Update("expires_at", now-86500).Error)
	_, err = model.ScanRedemptionRecovery(true, 0)
	require.NoError(t, err)
	require.NoError(t, db.First(&u, 1).Error)
	assert.Equal(t, 1500, u.Quota)
	assert.Equal(t, 5000, u.UsedQuota)
}

func TestGrantLateRefundAndPendingTask(t *testing.T) {
	db := grantDB(t)
	require.NoError(t, model.ChangeWalletCharge(1, "old", 100))
	a := issue(t, db, "trial", 100, 1)
	require.NoError(t, model.ChangeWalletCharge(1, "old", -100))
	require.NoError(t, model.ChangeWalletCharge(1, "video", 80))
	require.NoError(t, model.ChangeWalletCharge(1, "text", 60))
	require.NoError(t, model.ChangeWalletCharge(1, "video", -80))
	require.NoError(t, db.Model(a).Update("expires_at", common.GetTimestamp()-90000).Error)
	task := &model.Task{TaskID: "running", UserId: 1, Status: model.TaskStatusInProgress}
	require.NoError(t, db.Create(task).Error)
	require.NoError(t, db.Create(&model.Option{Key: model.RecoveryOption, Value: "true"}).Error)
	rows, err := model.ScanRedemptionRecovery(true, 100)
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, "defer", rows[0].Action)
	assert.Equal(t, 40, rows[0].Amount)
	require.NoError(t, db.Model(&model.RedemptionUsage{}).Where("user_id=1").Update("charged_at", 1).Error)
	require.NoError(t, db.Model(task).Update("status", model.TaskStatusSuccess).Error)
	require.NoError(t, db.Model(&model.User{}).Where("id = 1").Update("quota", 20).Error)
	rows, err = model.ScanRedemptionRecovery(true, 100)
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, "insufficient_balance", rows[0].Action)
	require.NoError(t, model.IncreaseUserQuota(1, 100, true))
	_, err = model.ScanRedemptionRecovery(true, 0)
	require.NoError(t, err)
	var u model.User
	require.NoError(t, db.First(&u, 1).Error)
	assert.Equal(t, 120, u.Quota)
}
