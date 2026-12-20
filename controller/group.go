package controller

import (
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

type RenameGroupRequest struct {
	OldName string `json:"old_name"`
	NewName string `json:"new_name"`
}

type DeleteGroupRequest struct {
	Name string `json:"name"`
}

func RenameGroup(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorMsg(c, "root permission required")
		return
	}
	var req RenameGroupRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.OldName) == "" || strings.TrimSpace(req.NewName) == "" {
		common.ApiErrorMsg(c, "invalid group rename")
		return
	}
	if err := model.RenameGroup(req.OldName, req.NewName); err != nil {
		common.ApiErrorMsg(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}

func DeleteGroup(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorMsg(c, "root permission required")
		return
	}
	var req DeleteGroupRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		common.ApiErrorMsg(c, "invalid group name")
		return
	}
	if err := model.DeleteGroupSettings(req.Name); err != nil {
		common.ApiErrorMsg(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}

func GetGroups(c *gin.Context) {
	groupNames := make([]string, 0)
	for groupName := range ratio_setting.GetGroupRatioCopy() {
		groupNames = append(groupNames, groupName)
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    groupNames,
	})
}

func GetUserGroups(c *gin.Context) {
	getUserGroups(c, false)
}

func GetSelfUserGroups(c *gin.Context) {
	getUserGroups(c, c.GetInt("id") > 0 && c.Query("include_smart") == "true")
}

type smartGroupCustomerTarget struct {
	Available bool     `json:"available"`
	Ratio     *float64 `json:"ratio,omitempty"`
}

func groupModelResolutions(models []string, pricingByModel map[string]pricingResponseModel, group string, filterLowest bool) map[string][]string {
	resolutions := make(map[string][]string)
	for _, name := range models {
		if supported := pricingByModel[name].groupResolutions(group, filterLowest); len(supported) > 0 {
			resolutions[name] = supported
		}
	}
	return resolutions
}

func getUserGroups(c *gin.Context, includeSmart bool) {
	usableGroups := make(map[string]map[string]interface{})
	userGroup := ""
	userId := c.GetInt("id")
	userGroup, _ = model.GetUserGroup(userId, false)
	var restricted []string
	var additionalAuthorizedGroups []string
	if user, err := model.GetUserCache(userId); err == nil {
		userSettings := user.GetSetting()
		restricted = userSettings.RestrictedPublicGroups
		additionalAuthorizedGroups = userSettings.AuthorizedGroups
	}
	var smartGroupPricingGroups []string
	if user, err := model.GetUserCache(userId); err == nil {
		smartGroupPricingGroups = user.GetSetting().SmartGroupPricingGroups
	}
	userUsableGroups := service.GetUserUsableGroupsWithSmartGroups(userGroup, restricted, smartGroupPricingGroups)
	authorized := service.GetUserAuthorizedGroups(userGroup, append(additionalAuthorizedGroups, smartGroupPricingGroups...))
	authorizationRequiredGroups := setting.GetAuthorizationRequiredGroupsCopy()
	filterLowestByGroup := setting.GetSeedanceFilterLowestResolutionGroups()
	pricingGroups := ratio_setting.GetGroupRatioCopy()
	groupCategories, err := model.GetActiveGroupCategoryMap()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	keyCounts, err := model.CountUserTokensByGroup(userId)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	modelGroups := make([]string, 0, len(userUsableGroups))
	for groupName := range userUsableGroups {
		modelGroups = append(modelGroups, groupName)
	}
	selectableSmartGroups := make(map[string]model.SmartGroup)
	if includeSmart {
		for groupName, smartGroup := range model.GetSmartGroups() {
			if !smartGroup.CanBeSelectedBy(userId) {
				continue
			}
			selectableSmartGroups[groupName] = smartGroup
			modelGroups = append(modelGroups, smartGroup.TargetPricingGroups()...)
		}
	}
	autoGroups := []string{}
	if _, canUseAutoGroup := userUsableGroups["auto"]; canUseAutoGroup {
		autoGroups = setting.GetAutoGroups()
		modelGroups = append(modelGroups, autoGroups...)
	}
	modelsByGroup, err := model.GetEnabledModelsByGroups(modelGroups)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	pricingByModel := make(map[string]pricingResponseModel)
	if len(modelsByGroup) > 0 {
		for _, item := range model.GetPricing() {
			pricingByModel[item.ModelName] = toPricingResponse(item)
		}
	}
	collectModels := func(groups []string) []string {
		unique := make(map[string]struct{})
		for _, groupName := range groups {
			for _, modelName := range modelsByGroup[groupName] {
				unique[modelName] = struct{}{}
			}
		}
		models := make([]string, 0, len(unique))
		for modelName := range unique {
			models = append(models, modelName)
		}
		sort.Strings(models)
		return models
	}
	for groupName := range pricingGroups {
		if desc, ok := userUsableGroups[groupName]; ok {
			groupID, idErr := model.GetGroupIdentifier(model.GroupIdentifierPricing, groupName)
			if idErr != nil {
				common.ApiError(c, idErr)
				return
			}
			_, hasAuthorization := authorized[groupName]
			models := collectModels([]string{groupName})
			groupInfo := map[string]interface{}{
				"smart_group_assigned":   common.StringsContains(smartGroupPricingGroups, groupName),
				"id":                     groupID,
				"ratio":                  service.GetUserGroupRatio(userGroup, groupName),
				"desc":                   desc,
				"authorization_required": authorizationRequiredGroups[groupName],
				"authorized":             !authorizationRequiredGroups[groupName] || hasAuthorization,
				"key_count":              keyCounts[groupName],
				"models":                 models,
				"model_resolutions":      groupModelResolutions(models, pricingByModel, groupName, filterLowestByGroup[groupName]),
			}
			if category, ok := groupCategories[groupID]; ok {
				groupInfo["category"] = category
			}
			usableGroups[groupName] = groupInfo
		}
	}
	for groupName, group := range selectableSmartGroups {
		groupID, idErr := model.GetGroupIdentifier(model.GroupIdentifierSmart, groupName)
		if idErr != nil {
			common.ApiError(c, idErr)
			return
		}
		targetGroups := group.TargetPricingGroups()
		targets := make(map[string]smartGroupCustomerTarget, len(targetGroups))
		for _, target := range targetGroups {
			_, usable := userUsableGroups[target]
			_, hasAuthorization := authorized[target]
			baseRatio, exists := pricingGroups[target]
			available := exists && usable && (!authorizationRequiredGroups[target] || hasAuthorization)
			details := smartGroupCustomerTarget{Available: available}
			if available {
				ratio, hasSpecialRatio := ratio_setting.GetGroupGroupRatio(userGroup, target)
				if !hasSpecialRatio {
					ratio = baseRatio
				}
				details.Ratio = &ratio
			}
			targets[target] = details
		}
		models := collectModels(targetGroups)
		info := map[string]interface{}{
			"id":                groupID,
			"type":              "smart",
			"desc":              group.Description,
			"user_selectable":   group.IsUserSelectable(),
			"key_count":         keyCounts[groupName],
			"models":            models,
			"model_resolutions": groupModelResolutions(models, pricingByModel, "", false),
			"routing":           group.RoutingTree(),
			"routing_targets":   targets,
		}
		if category, ok := groupCategories[groupID]; ok {
			info["category"] = category
		}
		if group.Tree == nil {
			info["parameter"] = group.Parameter
			info["routes"] = group.Routes
			info["default_group"] = group.DefaultGroup
			if group.DefaultPresence != nil {
				info["default_presence"] = group.DefaultPresence
			}
		}
		usableGroups[groupName] = info
	}
	if _, ok := userUsableGroups["auto"]; ok {
		groupID, idErr := model.GetGroupIdentifier(model.GroupIdentifierAuto, "auto")
		if idErr != nil {
			common.ApiError(c, idErr)
			return
		}
		models := collectModels(autoGroups)
		groupInfo := map[string]interface{}{
			"id":                groupID,
			"type":              "auto",
			"ratio":             "自动",
			"desc":              setting.GetUsableGroupDescription("auto"),
			"key_count":         keyCounts["auto"],
			"models":            models,
			"model_resolutions": groupModelResolutions(models, pricingByModel, "", false),
		}
		if category, ok := groupCategories[groupID]; ok {
			groupInfo["category"] = category
		}
		usableGroups["auto"] = groupInfo
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    usableGroups,
	})
}

func SearchSmartGroupUsers(c *gin.Context) {
	if !authz.Can(c.GetInt("id"), c.GetInt("role"), authz.SmartGroupManage) {
		common.ApiErrorMsg(c, "smart group management permission required")
		return
	}
	type userOption struct {
		Id          int    `json:"id"`
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
	}
	query := model.DB.Model(&model.User{}).Select("id, username, display_name").Where("deleted_at IS NULL")
	if idsValue := strings.TrimSpace(c.Query("ids")); idsValue != "" {
		ids := make([]int, 0)
		for _, rawID := range strings.Split(idsValue, ",") {
			id, err := strconv.Atoi(strings.TrimSpace(rawID))
			if err != nil || id <= 0 {
				common.ApiErrorMsg(c, "invalid user ids")
				return
			}
			ids = append(ids, id)
		}
		if len(ids) > 200 {
			common.ApiErrorMsg(c, "too many user ids")
			return
		}
		query = query.Where("id IN ?", ids)
	} else {
		keyword := strings.TrimSpace(c.Query("keyword"))
		if keyword == "" {
			c.JSON(http.StatusOK, gin.H{"success": true, "data": []userOption{}})
			return
		}
		like := "%" + keyword + "%"
		if id, err := strconv.Atoi(keyword); err == nil {
			query = query.Where("id = ? OR username LIKE ? OR display_name LIKE ?", id, like, like)
		} else {
			query = query.Where("username LIKE ? OR display_name LIKE ?", like, like)
		}
	}
	var users []userOption
	if err := query.Order("id DESC").Limit(200).Find(&users).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": users})
}
