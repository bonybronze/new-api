package controller

import (
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/channel/task/doubao"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

type pricingResponseModel struct {
	model.Pricing
	DoubaoVideoOutputPricing []doubao.VideoOutputPricingTier      `json:"doubao_video_output_pricing,omitempty"`
	SeedanceLowestResolution string                               `json:"seedance_lowest_resolution,omitempty"`
	HappyWanPricing          *ratio_setting.HappyWanModelPricing  `json:"happywan_pricing,omitempty"`
	SeedAudioPricing         *ratio_setting.SeedAudioModelPricing `json:"seedaudio_pricing,omitempty"`
}

func toPricingResponse(item model.Pricing) pricingResponseModel {
	var happyWanPricing *ratio_setting.HappyWanModelPricing
	var seedAudioPricing *ratio_setting.SeedAudioModelPricing
	if item.ModelName == "happywan" || item.ModelName == "happywan-prime" {
		if pricing, ok := ratio_setting.GetHappyWanPricing(item.ModelName); ok {
			happyWanPricing = &pricing
		}
	}
	if _, pricing, ok := ratio_setting.GetSeedAudioPricing(item.ModelName); ok {
		seedAudioPricing = &pricing
	}
	return pricingResponseModel{
		Pricing:                  item,
		DoubaoVideoOutputPricing: doubao.GetVideoOutputPricing(item.ModelName),
		SeedanceLowestResolution: doubao.GetSeedanceLowestResolution(item.ModelName),
		HappyWanPricing:          happyWanPricing,
		SeedAudioPricing:         seedAudioPricing,
	}
}

func restrictGroupChannelTypes(item *model.Pricing) {
	if item == nil {
		return
	}
	visible := make(map[string]struct{}, len(item.EnableGroup))
	for _, group := range item.EnableGroup {
		visible[group] = struct{}{}
	}
	visibleChannelTypes := make(map[string][]int, len(item.GroupChannelTypes))
	for group, channelTypes := range item.GroupChannelTypes {
		if _, ok := visible[group]; ok {
			visibleChannelTypes[group] = channelTypes
		}
	}
	item.GroupChannelTypes = visibleChannelTypes
}

func GetPricingModel(c *gin.Context) {
	modelName := c.Query("model")
	for _, item := range model.GetPricing() {
		if item.ModelName != modelName {
			continue
		}
		if userId := c.GetInt("id"); userId > 0 {
			if user, err := model.GetUserCache(userId); err == nil {
				userSetting := user.GetSetting()
				usable := service.GetUserUsableGroupsWithSmartGroups(user.Group, userSetting.RestrictedPublicGroups, userSetting.SmartGroupPricingGroups)
				visible := make([]string, 0, len(item.EnableGroup))
				for _, g := range item.EnableGroup {
					if g == "all" { for group := range usable { visible = append(visible, group) }; break }
					if _, ok := usable[g]; ok { visible = append(visible, g) }
				}
				item.EnableGroup = visible
				restrictGroupChannelTypes(&item)
				if len(visible) == 0 { c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "model metadata not found"}); return }
			}
		}
		var vendor *model.PricingVendor
		for _, itemVendor := range model.GetVendors() {
			if itemVendor.ID == item.VendorID {
				matched := itemVendor
				vendor = &matched
				break
			}
		}
		c.JSON(http.StatusOK, gin.H{"success": true, "data": toPricingResponse(item), "vendor": vendor})
		return
	}
	c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "model metadata not found"})
}

func filterPricingByUsableGroups(pricing []model.Pricing, usableGroup map[string]string) []model.Pricing {
	if len(pricing) == 0 {
		return pricing
	}
	if len(usableGroup) == 0 {
		return []model.Pricing{}
	}

	filtered := make([]model.Pricing, 0, len(pricing))
	for _, item := range pricing {
		if common.StringsContains(item.EnableGroup, "all") {
			if len(usableGroup) > 0 { filtered = append(filtered, item) }
			continue
		}
		for _, group := range item.EnableGroup {
			if _, ok := usableGroup[group]; ok {
				filtered = append(filtered, item)
				break
			}
		}
	}
	return filtered
}

func GetPricing(c *gin.Context) {
	pricing := model.GetPricing()
	userId, exists := c.Get("id")
	usableGroup := map[string]string{}
	authorizedGroups := map[string]bool{}
	groupRatio := map[string]float64{}
	usableGroupResolved := false
	for s, f := range ratio_setting.GetGroupRatioCopy() {
		groupRatio[s] = f
	}
	var group string
	var restricted []string
	var smartGroupPricingGroups []string
	if exists {
		user, err := model.GetUserCache(userId.(int))
		if err == nil {
			group = user.Group
			userSetting := user.GetSetting()
			smartGroupPricingGroups = userSetting.SmartGroupPricingGroups
			restricted = userSetting.RestrictedPublicGroups
			usableGroup = service.GetUserUsableGroupsWithSmartGroups(group, restricted, userSetting.SmartGroupPricingGroups)
			for authorizedGroup := range service.GetUserAuthorizedGroups(user.Group, append(userSetting.AuthorizedGroups, userSetting.SmartGroupPricingGroups...)) {
				authorizedGroups[authorizedGroup] = true
			}
			usableGroupResolved = true
			for g := range groupRatio {
				groupRatio[g] = service.GetUserGroupRatio(group, g)
			}
		}
	}
	if !usableGroupResolved { usableGroup = service.GetUserUsableGroups(group) }
	if !usableGroupResolved {
		for groupName := range usableGroup {
			authorizedGroups[groupName] = true
		}
	}
	pricing = filterPricingByUsableGroups(pricing, usableGroup)
	pricingResponse := make([]pricingResponseModel, 0, len(pricing))
	for _, item := range pricing {
		restrictGroupChannelTypes(&item)
		pricingResponse = append(pricingResponse, toPricingResponse(item))
	}
	// check groupRatio contains usableGroup
	for group := range ratio_setting.GetGroupRatioCopy() {
		if _, ok := usableGroup[group]; !ok {
			delete(groupRatio, group)
		}
	}

	usableGroupResponse := make(map[string]gin.H, len(usableGroup))
	filterLowestByGroup := setting.GetSeedanceFilterLowestResolutionGroups()
	for groupName, desc := range usableGroup {
		protected := setting.GetAuthorizationRequiredGroupsCopy()[groupName]
		usableGroupResponse[groupName] = gin.H{
			"smart_group_assigned":     common.StringsContains(smartGroupPricingGroups, groupName),
			"desc":                     desc,
			"ratio":                    groupRatio[groupName],
			"authorization_required":   protected,
			"authorized":               !protected || authorizedGroups[groupName],
			"filter_lowest_resolution": groupName != "auto" && filterLowestByGroup[groupName],
		}
	}
	c.JSON(200, gin.H{
		"success":            true,
		"data":               pricingResponse,
		"vendors":            model.GetVendors(),
		"group_ratio":        groupRatio,
		"usable_group":       usableGroupResponse,
		"supported_endpoint": model.GetSupportedEndpointMap(),
		"auto_groups":        service.GetUserAutoGroupWithRestrictions(group, restricted),
		"pricing_version":    "a42d372ccf0b5dd13ecf71203521f9d2",
	})
}

func ResetModelRatio(c *gin.Context) {
	defaultStr := ratio_setting.DefaultModelRatio2JSONString()
	err := model.UpdateOption("ModelRatio", defaultStr)
	if err != nil {
		c.JSON(200, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}
	err = ratio_setting.UpdateModelRatioByJSONString(defaultStr)
	if err != nil {
		c.JSON(200, gin.H{
			"success": false,
			"message": err.Error(),
		})
		return
	}
	c.JSON(200, gin.H{
		"success": true,
		"message": "重置模型倍率成功",
	})
}
