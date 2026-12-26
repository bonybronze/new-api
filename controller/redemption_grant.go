package controller

import (
	"errors"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func GetMyRedemptionGrants(c *gin.Context) {
	grants, err := model.MyRedemptionGrants(c.GetInt("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"grants": grants, "as_of": common.GetTimestamp()})
}

func GetRedemptionRecovery(c *gin.Context) {
	enabled, err := model.RecoveryEnabled()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	preview, err := model.ScanRedemptionRecovery(false, 100)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var review []model.RedemptionGrant
	if err := model.DB.Where("status = ?", "review").Order("id DESC").Limit(100).Find(&review).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	for _, g := range review {
		preview = append(preview, model.GrantRecovery{ID: g.ID, UserID: g.UserID, Action: "review"})
	}
	common.ApiSuccess(c, gin.H{"enabled": enabled, "preview": preview})
}

func SetRedemptionRecovery(c *gin.Context) {
	var req struct {
		Enabled *bool `json:"enabled" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.UpdateOptionsBulk(map[string]string{model.RecoveryOption: strconv.FormatBool(*req.Enabled)}); err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "redemption.recovery", map[string]any{"enabled": *req.Enabled})
	common.ApiSuccess(c, nil)
}

func ResolveRedemptionGrant(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "invalid grant id")
		return
	}
	var req struct {
		Action string `json:"action"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	now := common.GetTimestamp()
	if req.Action != "retry" && req.Action != "waive" {
		common.ApiErrorMsg(c, "action must be retry or waive")
		return
	}
	var grant model.RedemptionGrant
	err = model.DB.Transaction(func(tx *gorm.DB) error {
		// Recovery locks the user before its grant rows; keep the same lock order
		// so a Root decision cannot race an automatic settlement.
		var target model.RedemptionGrant
		if err := tx.First(&target, id).Error; err != nil {
			return err
		}
		var user model.User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").First(&user, target.UserID).Error; err != nil {
			return err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&grant, id).Error; err != nil {
			return err
		}
		if grant.Status != "review" {
			return errors.New("grant is not awaiting review")
		}
		updates := map[string]any{"status": "active", "review_reason": ""}
		if req.Action == "waive" {
			var window int64
			if err := tx.Model(&model.RedemptionGrant{}).Where("user_id = ? AND settled_at > 0", grant.UserID).Count(&window).Error; err != nil {
				return err
			}
			updates = map[string]any{"status": "waived", "settled_at": now, "closed_window": window + 1, "review_reason": "root waived recovery"}
		}
		result := tx.Model(&model.RedemptionGrant{}).Where("id = ? AND status = ? AND settled_at = 0", id, "review").Updates(updates)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return errors.New("grant changed during recovery review")
		}
		return nil
	})
	if err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAuditFor(c, grant.UserID, "redemption.grant.resolve", map[string]any{"grant_id": id, "action": req.Action})
	common.ApiSuccess(c, nil)
}

// Keep any existing (possibly earlier) deadline. Never revive expired or used codes.
func SetLegacyRedemptionTerms(c *gin.Context) {
	var req struct {
		Days     int   `json:"valid_days"`
		Deadline int64 `json:"expired_time"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	if !model.ValidGrantTerms(1, req.Days) {
		common.ApiErrorI18n(c, i18n.MsgRedemptionTermsInvalid)
		return
	}
	now := common.GetTimestamp()
	if req.Deadline <= now {
		common.ApiErrorI18n(c, i18n.MsgRedemptionExpireTimeInvalid)
		return
	}
	res := model.DB.Model(&model.Redemption{}).
		Where("redeemed_time = 0 AND used_user_id = 0 AND status <> ? AND (valid_days = 0 OR valid_days IS NULL) AND (expired_time = 0 OR expired_time > ?)", common.RedemptionCodeStatusUsed, now).
		Updates(map[string]any{"valid_days": req.Days, "expired_time": gorm.Expr("CASE WHEN expired_time = 0 THEN ? ELSE expired_time END", req.Deadline)})
	if res.Error != nil {
		common.ApiError(c, res.Error)
		return
	}
	recordManageAudit(c, "redemption.legacy", map[string]any{"count": res.RowsAffected, "days": req.Days, "deadline": req.Deadline})
	common.ApiSuccess(c, res.RowsAffected)
}
