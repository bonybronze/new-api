package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

type listModelsResponse struct {
	Success bool               `json:"success"`
	Data    []dto.OpenAIModels `json:"data"`
	Object  string             `json:"object"`
}

type userModelsResponse struct {
	Success bool     `json:"success"`
	Data    []string `json:"data"`
}

func setupModelListControllerTestDB(t *testing.T) *gorm.DB {
	t.Helper()

	initModelListColumnNames(t)

	gin.SetMode(gin.TestMode)
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.RedisEnabled = false

	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	model.DB = db
	model.LOG_DB = db

	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Channel{}, &model.Ability{}, &model.Model{}, &model.Vendor{}))

	t.Cleanup(func() {
		sqlDB, err := db.DB()
		if err == nil {
			_ = sqlDB.Close()
		}
	})

	return db
}

func initModelListColumnNames(t *testing.T) {
	t.Helper()

	originalIsMasterNode := common.IsMasterNode
	originalSQLitePath := common.SQLitePath
	originalMainDatabaseType := common.MainDatabaseType()
	originalLogDatabaseType := common.LogDatabaseType()
	originalSQLDSN, hadSQLDSN := os.LookupEnv("SQL_DSN")
	defer func() {
		common.IsMasterNode = originalIsMasterNode
		common.SQLitePath = originalSQLitePath
		common.SetDatabaseTypes(originalMainDatabaseType, originalLogDatabaseType)
		if hadSQLDSN {
			require.NoError(t, os.Setenv("SQL_DSN", originalSQLDSN))
		} else {
			require.NoError(t, os.Unsetenv("SQL_DSN"))
		}
	}()

	common.IsMasterNode = false
	common.SQLitePath = fmt.Sprintf("file:%s_init?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	require.NoError(t, os.Setenv("SQL_DSN", "local"))

	require.NoError(t, model.InitDB())
	if model.DB != nil {
		sqlDB, err := model.DB.DB()
		if err == nil {
			_ = sqlDB.Close()
		}
	}
}

func withTieredBillingConfig(t *testing.T, modes map[string]string, exprs map[string]string) {
	t.Helper()

	saved := map[string]string{}
	require.NoError(t, config.GlobalConfig.SaveToDB(func(key, value string) error {
		if strings.HasPrefix(key, "billing_setting.") {
			saved[key] = value
		}
		return nil
	}))
	t.Cleanup(func() {
		require.NoError(t, config.GlobalConfig.LoadFromDB(saved))
		model.InvalidatePricingCache()
	})

	modeBytes, err := common.Marshal(modes)
	require.NoError(t, err)
	exprBytes, err := common.Marshal(exprs)
	require.NoError(t, err)

	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"billing_setting.billing_mode": string(modeBytes),
		"billing_setting.billing_expr": string(exprBytes),
	}))
	model.InvalidatePricingCache()
}

func withSelfUseModeDisabled(t *testing.T) {
	t.Helper()

	original := operation_setting.SelfUseModeEnabled
	operation_setting.SelfUseModeEnabled = false
	t.Cleanup(func() {
		operation_setting.SelfUseModeEnabled = original
	})
}

func decodeListModelsResponse(t *testing.T, recorder *httptest.ResponseRecorder) map[string]struct{} {
	t.Helper()

	require.Equal(t, http.StatusOK, recorder.Code)
	var payload listModelsResponse
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &payload))
	require.True(t, payload.Success)
	require.Equal(t, "list", payload.Object)

	ids := make(map[string]struct{}, len(payload.Data))
	for _, item := range payload.Data {
		ids[item.Id] = struct{}{}
	}
	return ids
}

func pricingByModelName(pricings []model.Pricing) map[string]model.Pricing {
	byName := make(map[string]model.Pricing, len(pricings))
	for _, pricing := range pricings {
		byName[pricing.ModelName] = pricing
	}
	return byName
}

func decodeUserModelsResponse(t *testing.T, recorder *httptest.ResponseRecorder) []string {
	t.Helper()

	require.Equal(t, http.StatusOK, recorder.Code)
	var payload userModelsResponse
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &payload))
	require.True(t, payload.Success)
	return payload.Data
}

func TestGetUserModelsFiltersByRequestedGroup(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.Create(&model.User{
		Id:       1002,
		Username: "playground-model-user",
		Password: "password",
		Group:    "default",
		Status:   common.UserStatusEnabled,
	}).Error)
	require.NoError(t, db.Create(&[]model.Ability{
		{Group: "default", Model: "zz-default-only-model", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "zz-disabled-model", ChannelId: 1, Enabled: false},
	}).Error)

	defaultRecorder := httptest.NewRecorder()
	defaultContext, _ := gin.CreateTestContext(defaultRecorder)
	defaultContext.Request = httptest.NewRequest(http.MethodGet, "/api/user/models?group=default", nil)
	defaultContext.Set("id", 1002)

	GetUserModels(defaultContext)

	defaultModels := decodeUserModelsResponse(t, defaultRecorder)
	require.ElementsMatch(t, []string{"zz-default-only-model"}, defaultModels)

	vipRecorder := httptest.NewRecorder()
	vipContext, _ := gin.CreateTestContext(vipRecorder)
	vipContext.Request = httptest.NewRequest(http.MethodGet, "/api/user/models?group=vip", nil)
	vipContext.Set("id", 1002)

	GetUserModels(vipContext)

	require.Empty(t, decodeUserModelsResponse(t, vipRecorder))
}

func TestListModelsIncludesTieredBillingModel(t *testing.T) {
	withSelfUseModeDisabled(t)
	withTieredBillingConfig(t, map[string]string{
		"zz-tiered-visible-model":      "tiered_expr",
		"zz-tiered-empty-expr-model":   "tiered_expr",
		"zz-tiered-missing-expr-model": "tiered_expr",
	}, map[string]string{
		"zz-tiered-visible-model":    `tier("base", p * 1 + c * 2)`,
		"zz-tiered-empty-expr-model": "   ",
	})

	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.Create(&model.User{
		Id:       1001,
		Username: "model-list-user",
		Password: "password",
		Group:    "default",
		Status:   common.UserStatusEnabled,
	}).Error)
	require.NoError(t, db.Create(&[]model.Ability{
		{Group: "default", Model: "zz-tiered-visible-model", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "zz-tiered-empty-expr-model", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "zz-tiered-missing-expr-model", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "zz-unpriced-model", ChannelId: 1, Enabled: true},
	}).Error)

	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/v1/models", nil)
	ctx.Set("id", 1001)

	ListModels(ctx, constant.ChannelTypeOpenAI)

	ids := decodeListModelsResponse(t, recorder)
	require.Contains(t, ids, "zz-tiered-visible-model")
	require.NotContains(t, ids, "zz-tiered-empty-expr-model")
	require.NotContains(t, ids, "zz-tiered-missing-expr-model")
	require.NotContains(t, ids, "zz-unpriced-model")

	pricingByName := pricingByModelName(model.GetPricing())
	visiblePricing, ok := pricingByName["zz-tiered-visible-model"]
	require.True(t, ok)
	require.Equal(t, "tiered_expr", visiblePricing.BillingMode)
	require.NotEmpty(t, visiblePricing.BillingExpr)

	emptyExprPricing, ok := pricingByName["zz-tiered-empty-expr-model"]
	require.True(t, ok)
	require.Empty(t, emptyExprPricing.BillingMode)
	require.Empty(t, emptyExprPricing.BillingExpr)

	missingExprPricing, ok := pricingByName["zz-tiered-missing-expr-model"]
	require.True(t, ok)
	require.Empty(t, missingExprPricing.BillingMode)
	require.Empty(t, missingExprPricing.BillingExpr)
}

func TestListModelsTokenLimitIncludesTieredBillingModel(t *testing.T) {
	withSelfUseModeDisabled(t)
	withTieredBillingConfig(t, map[string]string{
		"zz-token-tiered-visible-model":      "tiered_expr",
		"zz-token-tiered-empty-expr-model":   "tiered_expr",
		"zz-token-tiered-missing-expr-model": "tiered_expr",
	}, map[string]string{
		"zz-token-tiered-visible-model":    `tier("base", p * 1 + c * 2)`,
		"zz-token-tiered-empty-expr-model": "",
	})
	setupModelListControllerTestDB(t)

	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodGet, "/v1/models", nil)
	common.SetContextKey(ctx, constant.ContextKeyUserGroup, "default")
	common.SetContextKey(ctx, constant.ContextKeyTokenModelLimitEnabled, true)
	common.SetContextKey(ctx, constant.ContextKeyTokenModelLimit, map[string]bool{
		"zz-token-tiered-visible-model":      true,
		"zz-token-tiered-empty-expr-model":   true,
		"zz-token-tiered-missing-expr-model": true,
		"zz-token-unpriced-model":            true,
	})

	ListModels(ctx, constant.ChannelTypeOpenAI)

	ids := decodeListModelsResponse(t, recorder)
	require.Contains(t, ids, "zz-token-tiered-visible-model")
	require.NotContains(t, ids, "zz-token-tiered-empty-expr-model")
	require.NotContains(t, ids, "zz-token-tiered-missing-expr-model")
	require.NotContains(t, ids, "zz-token-unpriced-model")
}

func TestListModelsSmartGroupRoutes(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	withSelfUseModeDisabled(t)
	withTieredBillingConfig(t, map[string]string{
		"zz-default": "tiered_expr", "zz-route": "tiered_expr",
		"zz-present": "tiered_expr", "zz-absent": "tiered_expr",
		"zz-default-present": "tiered_expr", "zz-default-absent": "tiered_expr",
		"zz-shared": "tiered_expr", "zz-private": "tiered_expr",
		"zz-protected": "tiered_expr", "zz-granted": "tiered_expr",
		"zz-removed": "tiered_expr", "zz-disabled": "tiered_expr",
	}, map[string]string{
		"zz-default": `tier("base", p)`, "zz-route": `tier("base", p)`,
		"zz-present": `tier("base", p)`, "zz-absent": `tier("base", p)`,
		"zz-default-present": `tier("base", p)`, "zz-default-absent": `tier("base", p)`,
		"zz-shared": `tier("base", p)`, "zz-private": `tier("base", p)`,
		"zz-protected": `tier("base", p)`, "zz-granted": `tier("base", p)`,
		"zz-removed": `tier("base", p)`, "zz-disabled": `tier("base", p)`,
	})

	savedRatios := ratio_setting.GroupRatio2JSONString()
	savedUsable := setting.UserUsableGroups2JSONString()
	savedAuthorization := setting.AuthorizationRequiredGroups2JSONString()
	common.OptionMapRWMutex.Lock()
	if common.OptionMap == nil {
		common.OptionMap = make(map[string]string)
	}
	savedSmartGroups, hadSmartGroups := common.OptionMap[model.SmartGroupsOption]
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(savedRatios))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(savedUsable))
		require.NoError(t, setting.UpdateAuthorizationRequiredGroupsByJSONString(savedAuthorization))
		common.OptionMapRWMutex.Lock()
		defer common.OptionMapRWMutex.Unlock()
		if hadSmartGroups {
			common.OptionMap[model.SmartGroupsOption] = savedSmartGroups
		} else {
			delete(common.OptionMap, model.SmartGroupsOption)
		}
	})
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"route":1,"present":1,"absent":1,"default-present":1,"default-absent":1,"private":1,"protected":1,"granted":1}`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"","route":"","present":"","absent":"","default-present":"","default-absent":"","protected":""}`))
	require.NoError(t, setting.UpdateAuthorizationRequiredGroupsByJSONString(`{"protected":true,"granted":true}`))
	userSetting, err := common.Marshal(dto.UserSetting{SmartGroupPricingGroups: []string{"granted"}})
	require.NoError(t, err)
	require.NoError(t, db.Create(&model.User{
		Id: 1020, Username: "smart-model-user", Password: "password",
		Group: "default", Status: common.UserStatusEnabled, Setting: string(userSetting),
	}).Error)
	abilities := []model.Ability{}
	for _, group := range []string{"default", "route", "present", "absent", "default-present", "default-absent", "private", "protected", "granted", "removed"} {
		abilities = append(abilities, model.Ability{Group: group, Model: "zz-" + group, ChannelId: 1, Enabled: true})
	}
	abilities = append(abilities,
		model.Ability{Group: "route", Model: "zz-shared", ChannelId: 1, Enabled: true},
		model.Ability{Group: "present", Model: "zz-shared", ChannelId: 2, Enabled: true},
		model.Ability{Group: "route", Model: "zz-unpriced", ChannelId: 1, Enabled: true},
		model.Ability{Group: "route", Model: "zz-disabled", ChannelId: 1, Enabled: false},
	)
	require.NoError(t, db.Create(&abilities).Error)

	smart := model.SmartGroup{
		Parameter: "resolution", DefaultGroup: "default",
		Routes: []model.SmartGroupRoute{
			{Values: []string{"480p"}, Group: "route"},
			{Values: []string{"720p"}, Presence: &model.SmartGroupPresenceRoute{Parameter: "video_url", PresentGroup: "present", AbsentGroup: "absent"}},
			{Values: []string{"1080p"}, Group: "private"},
			{Values: []string{"4k"}, Group: "protected"},
			{Values: []string{"granted"}, Group: "granted"},
			{Values: []string{"removed"}, Group: "removed"},
		},
	}
	tests := []struct {
		name          string
		defaultBranch *model.SmartGroupPresenceRoute
		limit         map[string]bool
		noPermissions bool
		want          []string
	}{
		{name: "all routes with permissions and deduplication", want: []string{"zz-default", "zz-route", "zz-present", "zz-absent", "zz-shared", "zz-granted"}},
		{name: "secondary default includes both branches", defaultBranch: &model.SmartGroupPresenceRoute{Parameter: "video_url", PresentGroup: "default-present", AbsentGroup: "default-absent"}, want: []string{"zz-default-present", "zz-default-absent", "zz-route", "zz-present", "zz-absent", "zz-shared", "zz-granted"}},
		{name: "token limits intersect reachable permitted models", limit: map[string]bool{"zz-route": true, "zz-present": false, "zz-private": true, "zz-protected": true, "zz-removed": true}, want: []string{"zz-route"}},
		{name: "empty token limit returns empty list", limit: map[string]bool{}, want: []string{}},
		{name: "no permitted targets returns empty list", noPermissions: true, want: []string{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			configured := smart
			configured.DefaultPresence = tt.defaultBranch
			if tt.noPermissions {
				configured.DefaultGroup = "private"
				configured.Routes = nil
			}
			raw, err := common.Marshal(model.SmartGroupMap{"smart": configured})
			require.NoError(t, err)
			common.OptionMapRWMutex.Lock()
			common.OptionMap[model.SmartGroupsOption] = string(raw)
			common.OptionMapRWMutex.Unlock()
			recorder := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(recorder)
			ctx.Request = httptest.NewRequest(http.MethodGet, "/v1/models", nil)
			ctx.Set("id", 1020)
			common.SetContextKey(ctx, constant.ContextKeyTokenGroup, "smart")
			if tt.limit != nil {
				common.SetContextKey(ctx, constant.ContextKeyTokenModelLimitEnabled, true)
				common.SetContextKey(ctx, constant.ContextKeyTokenModelLimit, tt.limit)
			}
			ListModels(ctx, constant.ChannelTypeOpenAI)
			var payload listModelsResponse
			require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &payload))
			require.True(t, payload.Success)
			require.NotNil(t, payload.Data)
			ids := make([]string, 0, len(payload.Data))
			for _, item := range payload.Data {
				ids = append(ids, item.Id)
			}
			require.ElementsMatch(t, tt.want, ids)
			if len(tt.want) == 0 {
				anthropicRecorder := httptest.NewRecorder()
				anthropicContext, _ := gin.CreateTestContext(anthropicRecorder)
				anthropicContext.Request = ctx.Request
				anthropicContext.Set("id", 1020)
				common.SetContextKey(anthropicContext, constant.ContextKeyTokenGroup, "smart")
				common.SetContextKey(anthropicContext, constant.ContextKeyTokenModelLimitEnabled, true)
				common.SetContextKey(anthropicContext, constant.ContextKeyTokenModelLimit, tt.limit)
				require.NotPanics(t, func() { ListModels(anthropicContext, constant.ChannelTypeAnthropic) })
				var anthropicPayload struct {
					Data    []dto.AnthropicModel `json:"data"`
					FirstID string               `json:"first_id"`
					LastID  string               `json:"last_id"`
				}
				require.NoError(t, common.Unmarshal(anthropicRecorder.Body.Bytes(), &anthropicPayload))
				require.NotNil(t, anthropicPayload.Data)
				require.Empty(t, anthropicPayload.Data)
				require.Empty(t, anthropicPayload.FirstID)
				require.Empty(t, anthropicPayload.LastID)
			}
		})
	}
}

func TestFetchModelsEmptyUpstreamList(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/models", r.URL.Path)
		assert.Equal(t, "Bearer test-key", r.Header.Get("Authorization"))
		w.Header().Set("Content-Type", "application/json")
		_, err := w.Write([]byte(`{"object":"list","data":[]}`))
		assert.NoError(t, err)
	}))
	defer upstream.Close()
	body, err := common.Marshal(gin.H{"type": constant.ChannelTypeOpenAI, "key": "test-key", "base_url": upstream.URL})
	require.NoError(t, err)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/api/channel/fetch_models", strings.NewReader(string(body)))
	ctx.Request.Header.Set("Content-Type", "application/json")
	FetchModels(ctx)
	var payload userModelsResponse
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &payload))
	require.True(t, payload.Success)
	require.NotNil(t, payload.Data)
	require.Empty(t, payload.Data)
}
