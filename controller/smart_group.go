package controller

import (
	"encoding/json"
	"net/http"
	"sort"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

type smartGroupSettingsRequest struct {
	Value          string  `json:"value" binding:"required"`
	AllowDeletions bool    `json:"allow_deletions"`
	ExpectedValue  *string `json:"expected_value"`
}

func GetSmartGroupSettings(c *gin.Context) {
	raw, err := common.Marshal(model.GetSmartGroups())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	groupRatios := ratio_setting.GetGroupRatioCopy()
	groupNames := make([]string, 0, len(groupRatios))
	for name := range groupRatios {
		groupNames = append(groupNames, name)
	}
	sort.Strings(groupNames)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"smart_groups":   string(raw),
			"pricing_groups": groupNames,
		},
	})
}

func UpdateSmartGroupSettings(c *gin.Context) {
	var req smartGroupSettingsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorMsg(c, "invalid smart group settings")
		return
	}
	if req.AllowDeletions && c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorMsg(c, "root permission required to delete smart groups")
		return
	}
	if err := model.SaveSmartGroupSettings(req.Value, req.AllowDeletions, req.ExpectedValue, 0); err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}

func PreviewSmartGroup(c *gin.Context) {
	var req struct {
		Name      string           `json:"name" binding:"required"`
		Group     model.SmartGroup `json:"group"`
		Body      json.RawMessage  `json:"body" binding:"required"`
		Protocol  string           `json:"protocol"`
		SavedName string           `json:"saved_name"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
	if err := c.ShouldBindJSON(&req); err != nil || (req.Protocol != "json" && req.Protocol != "doubao") {
		common.ApiErrorMsg(c, "Invalid routing preview request")
		return
	}
	raw, err := common.Marshal(model.SmartGroupMap{req.Name: req.Group})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.ValidateSmartGroups(string(raw)); err != nil {
		common.ApiError(c, err)
		return
	}
	input, err := middleware.SmartGroupPreviewInput(req.Body, req.Protocol == "doubao")
	if err != nil {
		common.ApiErrorMsg(c, "The request body is invalid for the selected API format")
		return
	}
	draft, err := model.EvaluateSmartGroup(req.Group, input)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	data := gin.H{"draft": draft}
	if req.SavedName != "" {
		if savedGroup, ok := model.GetSmartGroups()[req.SavedName]; ok {
			saved, err := model.EvaluateSmartGroup(savedGroup, input)
			if err != nil {
				common.ApiError(c, err)
				return
			}
			data["saved"] = saved
		}
	}
	common.ApiSuccess(c, data)
}

// MutateSmartGroup updates one persisted group without submitting routing drafts.
func MutateSmartGroup(c *gin.Context) {
	var req struct {
		Name          string  `json:"name" binding:"required"`
		UserID        int     `json:"user_id"`
		Action        string  `json:"action" binding:"required"`
		ExpectedValue *string `json:"expected_value" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorMsg(c, "invalid smart group settings")
		return
	}
	if req.Action == "delete" && c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorMsg(c, "root permission required to delete smart groups")
		return
	}
	var option model.Option
	if err := model.DB.Where(&model.Option{Key: model.SmartGroupsOption}).First(&option).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	groups := model.SmartGroupMap{}
	if err := common.UnmarshalJsonStr(option.Value, &groups); err != nil {
		common.ApiError(c, err)
		return
	}
	group, ok := groups[req.Name]
	if !ok {
		common.ApiErrorMsg(c, "Smart group not found. Save the group first.")
		return
	}
	if req.Action == "delete" {
		req.UserID = 0
		delete(groups, req.Name)
	} else {
		if group.IsUserSelectable() || req.UserID <= 0 || (req.Action != "add" && req.Action != "remove") {
			common.ApiErrorMsg(c, "invalid smart group settings")
			return
		}
		var count int64
		if err := model.DB.Model(&model.User{}).Where("id = ?", req.UserID).Count(&count).Error; err != nil {
			common.ApiError(c, err)
			return
		}
		if count != 1 {
			common.ApiErrorMsg(c, "User not found")
			return
		}
		ids := make([]int, 0, len(group.UserIDs)+1)
		for _, id := range group.UserIDs {
			if id != req.UserID {
				ids = append(ids, id)
			}
		}
		if req.Action == "add" {
			ids = append(ids, req.UserID)
		}
		sort.Ints(ids)
		group.UserIDs = ids
		groups[req.Name] = group
	}
	raw, err := common.Marshal(groups)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.SaveSmartGroupSettings(string(raw), req.Action == "delete", req.ExpectedValue, req.UserID); err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"smart_groups": string(raw), "user_ids": group.UserIDs}})
}
