package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestUserGroupsSmartRoutingVisibility(t *testing.T) {
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousMain, previousLog := common.MainDatabaseType(), common.LogDatabaseType()
	previousRedis := common.RedisEnabled
	previousRatios := ratio_setting.GroupRatio2JSONString()
	previousSpecialRatios := ratio_setting.GroupGroupRatio2JSONString()
	previousUsable := setting.UserUsableGroups2JSONString()
	previousRequired := setting.AuthorizationRequiredGroups2JSONString()
	common.OptionMapRWMutex.Lock()
	previousOptions := common.OptionMap
	common.OptionMap = map[string]string{}
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.SetDatabaseTypes(previousMain, previousLog)
		common.RedisEnabled = previousRedis
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(previousRatios))
		require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(previousSpecialRatios))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(previousUsable))
		require.NoError(t, setting.UpdateAuthorizationRequiredGroupsByJSONString(previousRequired))
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
	})

	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Token{}, &model.GroupIdentifier{}))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"standard":2,"protected":3}`))
	require.NoError(t, ratio_setting.UpdateGroupGroupRatioByJSONString(`{"default":{"standard":1.5}}`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default","standard":"Standard","protected":"Protected"}`))
	require.NoError(t, setting.UpdateAuthorizationRequiredGroupsByJSONString(`{"protected":true}`))
	require.NoError(t, db.Create(&model.User{Id: 7, Username: "with-smart-routes", AffCode: "with-smart-routes", Group: "default"}).Error)
	require.NoError(t, db.Create(&model.User{Id: 8, Username: "without-smart-routes", AffCode: "without-smart-routes", Group: "default"}).Error)
	require.NoError(t, db.Create(&[]model.GroupIdentifier{
		{ID: "0001", GroupType: model.GroupIdentifierPricing, GroupName: "default", Active: true},
		{ID: "0002", GroupType: model.GroupIdentifierPricing, GroupName: "standard", Active: true},
		{ID: "0003", GroupType: model.GroupIdentifierPricing, GroupName: "protected", Active: true},
		{ID: "0004", GroupType: model.GroupIdentifierSmart, GroupName: "public-route", Active: true},
		{ID: "0005", GroupType: model.GroupIdentifierSmart, GroupName: "member-route", Active: true},
	}).Error)
	require.NoError(t, db.Create(&model.Token{UserId: 7, Key: "member-route-test", Group: "member-route"}).Error)

	private := false
	groups := model.SmartGroupMap{
		"public-route": {
			Parameter: "resolution",
			DefaultPresence: &model.SmartGroupPresenceRoute{
				Parameter:    "content[].video_url",
				PresentGroup: "standard",
				AbsentGroup:  "protected",
			},
		},
		"member-route": {
			UserSelectable: &private,
			UserIDs:        []int{7},
			Tree: &model.SmartGroupNode{
				Parameter: "model",
				Mode:      model.SmartGroupModeValue,
				Routes: []model.SmartGroupNodeRoute{
					{Values: []string{"example-video-model"}, Target: model.SmartGroupTarget{Node: &model.SmartGroupNode{
						Parameter: "resolution",
						Mode:      model.SmartGroupModeValue,
						Default:   &model.SmartGroupTarget{Group: "standard"},
					}}},
				},
				Default: &model.SmartGroupTarget{Group: "protected"},
			},
		},
	}
	raw, err := common.Marshal(groups)
	require.NoError(t, err)
	common.OptionMapRWMutex.Lock()
	common.OptionMap[model.SmartGroupsOption] = string(raw)
	common.OptionMapRWMutex.Unlock()

	read := func(userID int, handler gin.HandlerFunc, path string) map[string]map[string]any {
		t.Helper()
		writer := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(writer)
		ctx.Set("id", userID)
		ctx.Request = httptest.NewRequest(http.MethodGet, path, nil)
		handler(ctx)
		var response struct {
			Success bool                      `json:"success"`
			Data    map[string]map[string]any `json:"data"`
		}
		require.Equal(t, http.StatusOK, writer.Code)
		require.NoError(t, common.Unmarshal(writer.Body.Bytes(), &response))
		require.True(t, response.Success, writer.Body.String())
		return response.Data
	}

	anonymous := read(0, GetUserGroups, "/api/user/groups?include_smart=true")
	assert.NotContains(t, anonymous, "public-route")
	assert.NotContains(t, anonymous, "member-route")

	noOptIn := read(7, GetSelfUserGroups, "/api/user/self/groups")
	assert.NotContains(t, noOptIn, "public-route")
	assert.NotContains(t, noOptIn, "member-route")

	member := read(7, GetSelfUserGroups, "/api/user/self/groups?include_smart=true")
	require.Contains(t, member, "public-route")
	require.Contains(t, member, "member-route")
	assert.EqualValues(t, 1, member["member-route"]["key_count"])
	assert.NotContains(t, member["member-route"], "user_ids")
	assert.Equal(t, "resolution", member["public-route"]["parameter"])
	assert.Contains(t, member["public-route"], "default_presence")
	legacyTree, err := common.Marshal(member["public-route"]["routing"])
	require.NoError(t, err)
	assert.JSONEq(t, `{"parameter":"resolution","mode":"value","legacy_source":true,"default":{"node":{"parameter":"content[].video_url","mode":"presence","legacy_source":true,"present":{"group":"standard"},"absent":{"group":"protected"}}}}`, string(legacyTree))
	memberTree, err := common.Marshal(member["member-route"]["routing"])
	require.NoError(t, err)
	assert.JSONEq(t, `{"parameter":"model","mode":"value","routes":[{"values":["example-video-model"],"target":{"node":{"parameter":"resolution","mode":"value","default":{"group":"standard"}}}}],"default":{"group":"protected"}}`, string(memberTree))
	targets, err := common.Marshal(member["member-route"]["routing_targets"])
	require.NoError(t, err)
	assert.JSONEq(t, `{"standard":{"available":true,"ratio":1.5},"protected":{"available":false}}`, string(targets))

	otherUser := read(8, GetSelfUserGroups, "/api/user/self/groups?include_smart=true")
	assert.Contains(t, otherUser, "public-route")
	assert.NotContains(t, otherUser, "member-route")
}
