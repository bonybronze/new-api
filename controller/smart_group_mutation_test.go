package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSmartGroupImmediateMembershipAndDeletion(t *testing.T) {
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousMain, previousLog := common.MainDatabaseType(), common.LogDatabaseType()
	previousRedis := common.RedisEnabled
	previousRatios := ratio_setting.GroupRatio2JSONString()
	common.OptionMapRWMutex.Lock()
	previousOptions := common.OptionMap
	common.OptionMap = map[string]string{}
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.SetDatabaseTypes(previousMain, previousLog)
		common.RedisEnabled = previousRedis
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(previousRatios))
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
	})
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Option{}, &model.Token{}, &model.GroupIdentifier{}))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"membership-target":1}`))
	private := false
	groups := model.SmartGroupMap{
		"private": {Description: "original routing", Parameter: "resolution", DefaultGroup: "membership-target", UserSelectable: &private},
	}
	raw, err := common.Marshal(groups)
	require.NoError(t, err)
	require.NoError(t, db.Create(&model.Option{Key: model.SmartGroupsOption, Value: string(raw)}).Error)
	require.NoError(t, db.Create(&model.User{Id: 7, Username: "assigned", AffCode: "assigned", Setting: `{"authorized_groups":["manual-target"]}`}).Error)
	require.NoError(t, db.Create(&model.User{Id: 8, Username: "unrelated", AffCode: "unrelated", Setting: `{"smart_group_pricing_groups":["untouched"]}`}).Error)

	type response struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
		Data    struct {
			SmartGroups string `json:"smart_groups"`
			UserIDs     []int  `json:"user_ids"`
		} `json:"data"`
	}
	mutate := func(action string, role int, expected string) response {
		body, err := common.Marshal(map[string]interface{}{"name": "private", "action": action, "user_id": 7, "expected_value": expected})
		require.NoError(t, err)
		writer := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(writer)
		ctx.Set("role", role)
		ctx.Request = httptest.NewRequest(http.MethodPost, "/api/group/smart/mutate", strings.NewReader(string(body)))
		ctx.Request.Header.Set("Content-Type", "application/json")
		MutateSmartGroup(ctx)
		var result response
		require.NoError(t, common.Unmarshal(writer.Body.Bytes(), &result))
		return result
	}

	added := mutate("add", common.RoleAdminUser, string(raw))
	require.True(t, added.Success, added.Message)
	assert.Equal(t, []int{7}, added.Data.UserIDs)
	var persisted model.SmartGroupMap
	require.NoError(t, common.UnmarshalJsonStr(added.Data.SmartGroups, &persisted))
	assert.Equal(t, "original routing", persisted["private"].Description)
	assert.Equal(t, "membership-target", persisted["private"].DefaultGroup)
	var user model.User
	require.NoError(t, db.First(&user, 7).Error)
	assert.Contains(t, user.GetSetting().SmartGroupPricingGroups, "membership-target")
	assert.Contains(t, user.GetSetting().AuthorizedGroups, "manual-target")
	var unrelated model.User
	require.NoError(t, db.First(&unrelated, 8).Error)
	assert.Equal(t, []string{"untouched"}, unrelated.GetSetting().SmartGroupPricingGroups)

	// A stale whole-page save cannot undo an immediate membership update.
	expectedRaw := string(raw)
	err = model.SaveSmartGroupSettings(string(raw), true, &expectedRaw, 0)
	assert.EqualError(t, err, "Smart group settings changed. Reload before saving.")
	duplicate := mutate("add", common.RoleAdminUser, added.Data.SmartGroups)
	require.True(t, duplicate.Success, duplicate.Message)
	assert.Equal(t, []int{7}, duplicate.Data.UserIDs)
	removed := mutate("remove", common.RoleAdminUser, duplicate.Data.SmartGroups)
	require.True(t, removed.Success, removed.Message)
	assert.Empty(t, removed.Data.UserIDs)
	require.NoError(t, db.First(&user, 7).Error)
	assert.NotContains(t, user.GetSetting().SmartGroupPricingGroups, "membership-target")
	assert.Contains(t, user.GetSetting().AuthorizedGroups, "manual-target")

	denied := mutate("delete", common.RoleAdminUser, removed.Data.SmartGroups)
	assert.False(t, denied.Success)
	assert.Contains(t, denied.Message, "root permission")
	err = model.SaveSmartGroupSettings(`{}`, false, &removed.Data.SmartGroups, 0)
	assert.EqualError(t, err, "root permission required to delete smart groups")
	// Root can delete even with existing keys, which remain stored for auditing.
	require.NoError(t, db.Create(&model.Token{UserId: 7, Key: "smart-membership-test", Group: "private"}).Error)
	deleted := mutate("delete", common.RoleRootUser, removed.Data.SmartGroups)
	require.True(t, deleted.Success, deleted.Message)
	assert.JSONEq(t, `{}`, deleted.Data.SmartGroups)
	var keyCount int64
	require.NoError(t, db.Model(&model.Token{}).Where("user_id = ?", 7).Count(&keyCount).Error)
	assert.EqualValues(t, 1, keyCount)
}
