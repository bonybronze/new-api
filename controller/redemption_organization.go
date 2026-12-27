package controller

import (
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

func ListRedemptionOrganizations(c *gin.Context) {
	var rows []model.RedemptionOrganization
	if err := model.DB.Unscoped().Order("name").Find(&rows).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, rows)
}

func SaveRedemptionOrganization(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
	}
	if c.ShouldBindJSON(&req) != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || utf8.RuneCountInString(name) > 80 || name == "默认" || strings.EqualFold(name, "default") {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	org := model.RedemptionOrganization{Name: name}
	if raw := c.Param("id"); raw != "" {
		id, err := strconv.Atoi(raw)
		if err != nil || id <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		org.ID = id
		res := model.DB.Model(&org).Update("name", name)
		if res.Error != nil || res.RowsAffected != 1 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
	} else if err := model.DB.Create(&org).Error; err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	recordManageAudit(c, "redemption.organization.save", map[string]any{"id": org.ID, "name": name})
	common.ApiSuccess(c, org)
}

func ArchiveRedemptionOrganization(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	res := model.DB.Delete(&model.RedemptionOrganization{}, id)
	if res.Error != nil || res.RowsAffected != 1 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	recordManageAudit(c, "redemption.organization.archive", map[string]any{"id": id})
	common.ApiSuccess(c, nil)
}

func RedemptionOrganizationStats(c *gin.Context) {
	id := 0
	if raw := c.Param("id"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 {
			common.ApiErrorI18n(c, i18n.MsgInvalidParams)
			return
		}
		id = parsed
	}
	rows, users, err := model.OrganizationReport(id, c.Query("keyword"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if id == 0 {
		common.ApiSuccess(c, rows)
		return
	}
	page := common.GetPageQuery(c)
	start := min(max(page.GetStartIdx(), 0), len(users))
	end := min(start+max(page.GetPageSize(), 1), len(users))
	common.ApiSuccess(c, gin.H{"summary": rows[0], "total": len(users), "items": users[start:end]})
}

func RevokeOrganizationCodes(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	var req struct {
		All    bool  `json:"all"`
		IDs    []int `json:"ids"`
		Count  int   `json:"count"`
		Amount int64 `json:"amount"`
	}
	if err != nil || id <= 0 || c.ShouldBindJSON(&req) != nil || req.All != (len(req.IDs) == 0) || len(req.IDs) > 500 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if err := model.RevokeOrganizationCodes(id, req.IDs, req.Count, req.Amount); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	recordManageAudit(c, "redemption.organization.revoke", map[string]any{"id": id, "count": req.Count, "amount": req.Amount, "ids": req.IDs})
	common.ApiSuccess(c, nil)
}
