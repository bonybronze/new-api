package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOrganizationConsumptionAcrossGrants(t *testing.T) {
	db := grantDB(t)
	require.NoError(t, db.AutoMigrate(&model.RedemptionOrganization{}))
	a, b := model.RedemptionOrganization{Name: "A"}, model.RedemptionOrganization{Name: "B"}
	require.NoError(t, db.Create(&a).Error)
	require.NoError(t, db.Create(&b).Error)
	issue(t, db, "default", 20, 2)
	for _, code := range []model.Redemption{
		{OrganizationID: a.ID, Key: "a", Quota: 100, ValidDays: 3},
		{OrganizationID: b.ID, Key: "b", Quota: 200, ValidDays: 5},
	} {
		code.ExpiredTime = common.GetTimestamp() + 500
		require.NoError(t, model.IssueRedemptions([]model.Redemption{code}))
		_, err := model.RedeemGrant(code.Key, 1)
		require.NoError(t, err)
	}
	require.NoError(t, model.ChangeWalletCharge(1, "video", 180))
	require.NoError(t, model.ChangeWalletCharge(1, "video", -10))
	require.NoError(t, db.Model(&b).Update("name", "New B").Error)
	_, err := model.DeleteInvalidRedemptions(true)
	require.NoError(t, err)
	rows, users, err := model.OrganizationReport(b.ID, "tes")
	require.NoError(t, err)
	require.Len(t, rows, 1)
	require.Len(t, users, 1)
	assert.Equal(t, "New B", rows[0].Name)
	assert.Equal(t, int64(200), rows[0].Issued)
	assert.Equal(t, int64(50), rows[0].Consumed)
	assert.Equal(t, int64(150), users[0].Remaining)
	assert.Equal(t, 1, users[0].UserID)
	require.NoError(t, db.Model(&model.RedemptionGrant{}).Where("organization_id = ?", b.ID).Updates(map[string]any{"status": "waived", "settled_at": common.GetTimestamp(), "closed_window": 1}).Error)
	rows, _, err = model.OrganizationReport(0, "")
	require.NoError(t, err)
	require.Len(t, rows, 2)
	assert.Equal(t, int64(100), rows[0].Consumed)
	assert.Equal(t, int64(50), rows[1].Consumed)
	assert.Equal(t, int64(150), rows[1].Waived)
	assert.Zero(t, rows[1].Remaining)
}

func TestOrganizationIssuanceAndRecovery(t *testing.T) {
	db := grantDB(t)
	require.NoError(t, db.AutoMigrate(&model.RedemptionOrganization{}))
	org := model.RedemptionOrganization{Name: "Partner"}
	require.NoError(t, db.Create(&org).Error)
	const unit = 500000
	now := common.GetTimestamp()
	codes := []model.Redemption{
		{OrganizationID: org.ID, Key: "trial", Quota: 1000 * unit, ValidDays: 1, ExpiredTime: now + 500},
		{OrganizationID: org.ID, Key: "rest", Quota: 79000 * unit, ValidDays: 1, ExpiredTime: now + 500},
	}
	require.NoError(t, model.IssueRedemptions(codes))
	g, err := model.RedeemGrant("trial", 1)
	require.NoError(t, err)
	require.Error(t, model.RevokeOrganizationCodes(org.ID, nil, 2, 80000*unit))
	require.NoError(t, model.ChangeWalletCharge(1, "charge", 250*unit))
	require.NoError(t, db.Model(g).Update("expires_at", now-90000).Error)
	require.NoError(t, db.Model(&model.RedemptionUsage{}).Where("user_id = ?", 1).Update("charged_at", 1).Error)
	require.NoError(t, db.Create(&model.Option{Key: model.RecoveryOption, Value: "true"}).Error)
	_, err = model.ScanRedemptionRecovery(true, 0)
	require.NoError(t, err)
	rows, users, err := model.OrganizationReport(org.ID, "1")
	require.NoError(t, err)
	require.Len(t, rows, 1)
	require.Len(t, users, 1)
	assert.Equal(t, int64(80000*unit), rows[0].Issued)
	assert.Equal(t, int64(79000*unit), rows[0].Available)
	assert.Equal(t, int64(250*unit), rows[0].Consumed)
	assert.Equal(t, int64(750*unit), users[0].Recovered)
	assert.Zero(t, rows[0].Remaining)
}

func TestOrganizationVisibilityAndRevocation(t *testing.T) {
	db := grantDB(t)
	require.NoError(t, db.AutoMigrate(&model.RedemptionOrganization{}))
	org := model.RedemptionOrganization{Name: "Acme"}
	require.NoError(t, db.Create(&org).Error)
	now := common.GetTimestamp()
	codes := []model.Redemption{
		{OrganizationID: org.ID, Key: "unused", Quota: 100, ValidDays: 1, ExpiredTime: now + 500},
		{OrganizationID: org.ID, Key: "expired", Quota: 500, ValidDays: 1, ExpiredTime: now - 500},
		{OrganizationID: org.ID, Key: "disabled", Quota: 200, ValidDays: 1, ExpiredTime: now + 500, Status: common.RedemptionCodeStatusDisabled},
	}
	require.NoError(t, model.IssueRedemptions(codes))
	_, n, err := model.ListRedemptions(false, -1, -1, "", "", 0, 10)
	require.NoError(t, err)
	assert.Zero(t, n)
	_, err = model.GetRedemptionById(codes[0].Id, false)
	require.Error(t, err)
	require.Error(t, model.DeleteRedemptionById(codes[0].Id, false))
	removed, err := model.DeleteInvalidRedemptions(false)
	require.NoError(t, err)
	assert.Zero(t, removed)
	require.Error(t, model.RevokeOrganizationCodes(org.ID, nil, 2, 200))
	require.NoError(t, model.RevokeOrganizationCodes(org.ID, []int{codes[0].Id}, 1, 100))
	require.NoError(t, model.RevokeOrganizationCodes(org.ID, nil, 1, 200))
	_, err = model.DeleteInvalidRedemptions(true)
	require.NoError(t, err)
	require.NoError(t, db.Delete(&org).Error)
	require.Error(t, model.IssueRedemptions([]model.Redemption{{OrganizationID: org.ID, Key: "blocked"}}))
	rows, _, err := model.OrganizationReport(0, "")
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, int64(800), rows[0].Issued)
	assert.Equal(t, int64(500), rows[0].ExpiredUnused)
	assert.Equal(t, int64(300), rows[0].Revoked)
	assert.Zero(t, rows[0].RevokeCount)
}
