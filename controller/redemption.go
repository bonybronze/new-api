package controller

import (
	"net/http"
	"strconv"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

func GetAllRedemptions(c *gin.Context) {
	page := common.GetPageQuery(c)
	org := -1
	if raw := c.Query("organization_id"); raw != "" {
		id, err := strconv.Atoi(raw)
		if err != nil || id < 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		org = id
	}
	assignedUser := -1
	if raw := c.Query("assigned_user_id"); raw != "" {
		id, err := strconv.Atoi(raw)
		if err != nil || id < 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		assignedUser = id
	}
	rows, total, err := model.ListRedemptions(c.GetInt("role") == common.RoleRootUser, org, assignedUser, c.Query("keyword"), c.Query("status"), page.GetStartIdx(), page.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	page.SetTotal(int(total))
	page.SetItems(rows)
	common.ApiSuccess(c, page)
}

func GetRedemption(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	redemption, err := model.GetRedemptionById(id, c.GetInt("role") == common.RoleRootUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    redemption,
	})
	return
}

func AddRedemption(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": "root permission required to issue quota"})
		return
	}
	if !operation_setting.IsPaymentComplianceConfirmed() {
		common.ApiErrorI18n(c, i18n.MsgPaymentComplianceRequired)
		return
	}

	redemption := model.Redemption{}
	err := c.ShouldBindJSON(&redemption)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if utf8.RuneCountInString(redemption.Name) == 0 || utf8.RuneCountInString(redemption.Name) > 20 {
		common.ApiErrorI18n(c, i18n.MsgRedemptionNameLength)
		return
	}
	if redemption.Count <= 0 {
		common.ApiErrorI18n(c, i18n.MsgRedemptionCountPositive)
		return
	}
	if redemption.Count > 100 {
		common.ApiErrorI18n(c, i18n.MsgRedemptionCountMax)
		return
	}
	if !model.ValidGrantTerms(redemption.Quota, redemption.ValidDays) {
		common.ApiErrorI18n(c, i18n.MsgRedemptionTermsInvalid)
		return
	}
	if redemption.AssignedUserID < 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if redemption.AssignedUserID > 0 {
		if _, err := model.GetUserById(redemption.AssignedUserID, false); err != nil {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	}
	if valid, msg := validateExpiredTime(c, redemption.ExpiredTime); !valid {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": msg})
		return
	}
	keys := make([]string, redemption.Count)
	codes := make([]model.Redemption, redemption.Count)
	for i := range codes {
		keys[i] = common.GetUUID()
		codes[i] = model.Redemption{
			UserId: c.GetInt("id"), AssignedUserID: redemption.AssignedUserID, OrganizationID: redemption.OrganizationID,
			Name: redemption.Name, Key: keys[i], CreatedTime: common.GetTimestamp(),
			Quota: redemption.Quota, ExpiredTime: redemption.ExpiredTime, ValidDays: redemption.ValidDays,
		}
	}
	if err := model.IssueRedemptions(codes); err != nil {
		common.SysError("failed to insert redemptions: " + err.Error())
		common.ApiErrorI18n(c, i18n.MsgRedemptionCreateFailed)
		return
	}
	recordManageAudit(c, "redemption.create", map[string]interface{}{
		"organization_id":  redemption.OrganizationID,
		"assigned_user_id": redemption.AssignedUserID,
		"name":             redemption.Name,
		"count":            redemption.Count,
		"quota":            logger.LogQuota(redemption.Quota),
		"valid_days":       redemption.ValidDays,
		"expired_time":     redemption.ExpiredTime,
	})
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    keys,
	})
	return
}

func DeleteRedemption(c *gin.Context) {
	id, _ := strconv.Atoi(c.Param("id"))
	err := model.DeleteRedemptionById(id, c.GetInt("role") == common.RoleRootUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
	})
	return
}

func UpdateRedemption(c *gin.Context) {
	statusOnly := c.Query("status_only")
	redemption := model.Redemption{}
	err := c.ShouldBindJSON(&redemption)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	cleanRedemption, err := model.GetRedemptionById(redemption.Id, c.GetInt("role") == common.RoleRootUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if statusOnly == "" {
		if c.GetInt("role") != common.RoleRootUser {
			c.JSON(http.StatusForbidden, gin.H{"success": false, "message": "root permission required to edit redemption quota"})
			return
		}
		if !model.ValidGrantTerms(redemption.Quota, redemption.ValidDays) {
			common.ApiErrorI18n(c, i18n.MsgRedemptionTermsInvalid)
			return
		}
		if redemption.AssignedUserID < 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		if redemption.AssignedUserID > 0 {
			if _, err := model.GetUserById(redemption.AssignedUserID, false); err != nil {
				common.ApiErrorI18n(c, i18n.MsgInvalidParams)
				return
			}
		}
		if valid, msg := validateExpiredTime(c, redemption.ExpiredTime); !valid {
			c.JSON(http.StatusOK, gin.H{"success": false, "message": msg})
			return
		}
		// If you add more fields, please also update redemption.Update()
		cleanRedemption.Name = redemption.Name
		cleanRedemption.Quota = redemption.Quota
		cleanRedemption.ExpiredTime = redemption.ExpiredTime
		cleanRedemption.ValidDays = redemption.ValidDays
		cleanRedemption.AssignedUserID = redemption.AssignedUserID
	}
	if statusOnly != "" {
		if redemption.Status != common.RedemptionCodeStatusEnabled && redemption.Status != common.RedemptionCodeStatusDisabled {
			common.ApiErrorI18n(c, i18n.MsgRedemptionInvalid)
			return
		}
		cleanRedemption.Status = redemption.Status
	}
	err = cleanRedemption.Update(statusOnly != "")
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if statusOnly == "" {
		recordManageAudit(c, "redemption.update", map[string]interface{}{
			"id":              cleanRedemption.Id,
			"assigned_user_id": cleanRedemption.AssignedUserID,
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    cleanRedemption,
	})
	return
}

func GetMyAssignedRedemptions(c *gin.Context) {
	page := common.GetPageQuery(c)
	rows, total, err := model.ListMyAssignedRedemptions(c.GetInt("id"), c.Query("keyword"), c.Query("status"), page.GetStartIdx(), page.GetPageSize())
	if err != nil {
		common.ApiError(c, err)
		return
	}
	page.SetTotal(int(total))
	page.SetItems(rows)
	common.ApiSuccess(c, page)
}

func DeleteInvalidRedemption(c *gin.Context) {
	rows, err := model.DeleteInvalidRedemptions(c.GetInt("role") == common.RoleRootUser)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    rows,
	})
	return
}

func validateExpiredTime(c *gin.Context, expired int64) (bool, string) {
	if expired <= common.GetTimestamp() {
		return false, i18n.T(c, i18n.MsgRedemptionExpireTimeInvalid)
	}
	return true, ""
}
