package controller

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// AffiliateUser is the deliberately small, non-admin representation exposed
// to an inviter. Keep this DTO separate from model.User to prevent accidental
// exposure of credentials, bindings, settings, or admin permissions.
type AffiliateUser struct {
	Id          int    `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Status      int    `json:"status"`
	Role        int    `json:"role"`
	Quota       int    `json:"quota"`
	UsedQuota   int    `json:"used_quota"`
	Group       string `json:"group"`
	InviterId   int    `json:"inviter_id"`
	AffCount    int    `json:"aff_count"`
	AffHistoryQuota int `json:"aff_history_quota"`
	CreatedAt   int64  `json:"created_at"`
	LastLoginAt int64  `json:"last_login_at"`
	SalesRemark string `json:"sales_remark"`
	SettlementAppliedToday bool `json:"settlement_applied_today"`
	SettlementNextAvailableAt int64 `json:"settlement_next_available_at"`
}

func affiliateDTO(u *model.User) AffiliateUser {
	return AffiliateUser{Id: u.Id, Username: u.Username, DisplayName: u.DisplayName,
		Status: u.Status, Role: u.Role, Quota: u.Quota, UsedQuota: u.UsedQuota,
		Group: u.Group, InviterId: u.InviterId, AffCount: u.AffCount,
		AffHistoryQuota: u.AffHistoryQuota, CreatedAt: u.CreatedAt, LastLoginAt: u.LastLoginAt}
}

func parseAffiliateTarget(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "invalid user id")
		return 0, false
	}
	var count int64
	linkedUsers := model.DB.Table("affiliate_sales_links").Select("user_id").Where("sales_id = ?", c.GetInt("id"))
	if err := model.DB.Model(&model.User{}).Where("id = ? AND deleted_at IS NULL", id).Where("(inviter_id = ? OR id IN (?))", c.GetInt("id"), linkedUsers).Count(&count).Error; err != nil {
		common.ApiError(c, err)
		return 0, false
	}
	if count == 0 {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": "target is not your direct subordinate"})
		return 0, false
	}
	return id, true
}

func GetAffiliateUsers(c *gin.Context) {
	page := common.GetPageQuery(c)
	page.PageSize = 50
	salesID := c.GetInt("id")
	linkedUsers := model.DB.Table("affiliate_sales_links").Select("user_id").Where("sales_id = ?", salesID)
	query := model.DB.Model(&model.User{}).Where("deleted_at IS NULL").Where("(inviter_id = ? OR id IN (?))", salesID, linkedUsers)
	if keyword := strings.TrimSpace(c.Query("keyword")); keyword != "" {
		like := "%" + keyword + "%"
		noteUsers := model.DB.Model(&model.AffiliateUserNote{}).Select("target_user_id").Where("sales_id = ? AND remark LIKE ?", salesID, like)
		if userID, err := strconv.Atoi(keyword); err == nil && userID > 0 {
			query = query.Where("(username LIKE ? OR display_name LIKE ? OR id = ? OR id IN (?))", like, like, userID, noteUsers)
		} else {
			query = query.Where("(username LIKE ? OR display_name LIKE ? OR id IN (?))", like, like, noteUsers)
		}
	}
	if group := strings.TrimSpace(c.Query("group")); group != "" {
		query = query.Where("(`group` = ? OR `group` LIKE ? OR `group` LIKE ? OR `group` LIKE ?)", group, group+",%", "%,"+group, "%,"+group+",%")
	}
	var total int64
	if err := query.Count(&total).Error; err != nil { common.ApiError(c, err); return }
	var users []*model.User
	if err := query.Omit("password", "access_token").Order("id DESC").Limit(page.GetPageSize()).Offset(page.GetStartIdx()).Find(&users).Error; err != nil { common.ApiError(c, err); return }
	userIDs := make([]int, 0, len(users))
	for _, user := range users { userIDs = append(userIDs, user.Id) }
	var notes []model.AffiliateUserNote
	if len(userIDs) > 0 {
		if err := model.DB.Where("sales_id = ? AND target_user_id IN ?", salesID, userIDs).Find(&notes).Error; err != nil { common.ApiError(c, err); return }
	}
	noteByUser := make(map[int]string, len(notes))
	for _, note := range notes { noteByUser[note.TargetUserId] = note.Remark }
	todayStart, todayEnd := model.AffiliateSettlementDayBounds(time.Now())
	settlementTargetIDs := make(map[int]bool, len(userIDs))
	if len(userIDs) > 0 {
		var appliedRows []struct { TargetUserId int `gorm:"column:target_user_id"` }
		if err := model.DB.Model(&model.AffiliateSettlementApplication{}).
			Select("DISTINCT target_user_id").Where("target_user_id IN ? AND created_at >= ? AND created_at < ?", userIDs, todayStart, todayEnd).
			Scan(&appliedRows).Error; err != nil { common.ApiError(c, err); return }
		for _, row := range appliedRows { settlementTargetIDs[row.TargetUserId] = true }
	}
	items := make([]AffiliateUser, 0, len(users))
	for _, u := range users {
		item := affiliateDTO(u)
		item.SalesRemark = noteByUser[u.Id]
		item.SettlementAppliedToday = settlementTargetIDs[u.Id]
		item.SettlementNextAvailableAt = todayEnd
		items = append(items, item)
	}
	page.SetTotal(int(total)); page.SetItems(items)
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"items": items, "total": total, "page": page.Page, "page_size": page.PageSize}})
}

func GetAffiliateStats(c *gin.Context) {
	salesIDs := []int{c.GetInt("id")}
	if c.GetInt("role") == common.RoleRootUser {
		if rawSalesID := strings.TrimSpace(c.Query("sales_id")); rawSalesID != "" && rawSalesID != "all" {
			salesID, err := strconv.Atoi(rawSalesID)
			if err != nil || salesID <= 0 {
				common.ApiErrorMsg(c, "invalid sales id")
				return
			}
			var count int64
			if err := model.DB.Model(&model.AffiliateSettlementApplication{}).Where("sales_id = ?", salesID).Count(&count).Error; err != nil {
				common.ApiError(c, err)
				return
			}
			if count == 0 {
				common.ApiErrorMsg(c, "sales user has no settlement applications")
				return
			}
			salesIDs = []int{salesID}
		} else {
			salesIDs = nil
			if err := model.DB.Model(&model.AffiliateSettlementApplication{}).Distinct("sales_id").Pluck("sales_id", &salesIDs).Error; err != nil {
				common.ApiError(c, err)
				return
			}
		}
	}
	var stats struct {
		DirectSubordinates int64 `json:"direct_subordinates"`
		TotalConsumption int64 `json:"total_consumption"`
		TotalSettledCommission int64 `json:"total_settled_commission"`
		PaidCommission int64 `json:"paid_commission"`
		PendingCommission int64 `json:"pending_commission"`
		ApprovedCommission int64 `json:"approved_commission"`
	}
	if len(salesIDs) > 0 {
		linkedUsers := model.DB.Table("affiliate_sales_links").Select("user_id").Where("sales_id IN ?", salesIDs)
		attributedUsers := model.DB.Model(&model.User{}).Where("deleted_at IS NULL").Where("(inviter_id IN ? OR id IN (?))", salesIDs, linkedUsers)
		if err := attributedUsers.Count(&stats.DirectSubordinates).Error; err != nil { common.ApiError(c, err); return }
		if err := model.DB.Model(&model.User{}).Select("COALESCE(SUM(used_quota), 0)").Where("deleted_at IS NULL").Where("(inviter_id IN ? OR id IN (?))", salesIDs, linkedUsers).Scan(&stats.TotalConsumption).Error; err != nil { common.ApiError(c, err); return }
		settlementQuery := func() *gorm.DB {
			return model.DB.Model(&model.AffiliateSettlementApplication{}).Where("sales_id IN ?", salesIDs)
		}
		if err := settlementQuery().Where("status IN ?", []string{model.AffiliateSettlementApproved, model.AffiliateSettlementPaid}).Select("COALESCE(SUM(total_commission), 0)").Scan(&stats.TotalSettledCommission).Error; err != nil { common.ApiError(c, err); return }
		if err := settlementQuery().Where("status = ?", model.AffiliateSettlementPaid).Select("COALESCE(SUM(total_commission), 0)").Scan(&stats.PaidCommission).Error; err != nil { common.ApiError(c, err); return }
		if err := settlementQuery().Where("status = ?", model.AffiliateSettlementPending).Select("COALESCE(SUM(total_commission), 0)").Scan(&stats.PendingCommission).Error; err != nil { common.ApiError(c, err); return }
		if err := settlementQuery().Where("status = ?", model.AffiliateSettlementApproved).Select("COALESCE(SUM(total_commission), 0)").Scan(&stats.ApprovedCommission).Error; err != nil { common.ApiError(c, err); return }
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": stats})
}

func GetAffiliateSettlementSales(c *gin.Context) {
	if c.GetInt("role") != common.RoleRootUser {
		common.ApiErrorMsg(c, "root permission required")
		return
	}
	var sales []struct {
		Id          int    `json:"id"`
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
	}
	err := model.DB.Table("affiliate_settlement_applications AS a").
		Select("DISTINCT u.id, u.username, u.display_name").
		Joins("JOIN users AS u ON u.id = a.sales_id").
		Where("u.deleted_at IS NULL").
		Order("u.id DESC").
		Scan(&sales).Error
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": sales})
}

func GetAffiliateGroups(c *gin.Context) {
	u, err := model.GetUserById(c.GetInt("id"), false)
	if err != nil { common.ApiError(c, err); return }
	groups := service.SplitUserGroups(u.Group)
	c.JSON(http.StatusOK, gin.H{"success": true, "data": groups})
}

func GetAffiliateUser(c *gin.Context) {
	id, ok := parseAffiliateTarget(c); if !ok { return }
	u, err := model.GetUserById(id, false); if err != nil { common.ApiError(c, err); return }
	item := affiliateDTO(u)
	var note model.AffiliateUserNote
	if err := model.DB.Where("sales_id = ? AND target_user_id = ?", c.GetInt("id"), id).First(&note).Error; err == nil { item.SalesRemark = note.Remark } else if !errors.Is(err, gorm.ErrRecordNotFound) { common.ApiError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"success": true, "data": item})
}

type AffiliateTaskDTO struct {
	ID         int64  `json:"id"`
	Platform   string `json:"platform"`
	TaskID     string `json:"task_id"`
	Action     string `json:"action"`
	ModelName  string `json:"model_name"`
	Status     string `json:"status"`
	SubmitTime int64  `json:"submit_time"`
	StartTime  int64  `json:"start_time"`
	FinishTime int64  `json:"finish_time"`
	Progress   string `json:"progress"`
	FailReason string `json:"fail_reason"`
}

func GetAffiliateUserTasks(c *gin.Context) {
	targetID, ok := parseAffiliateTarget(c)
	if !ok {
		return
	}

	page := common.GetPageQuery(c)
	startTimestamp, _ := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, _ := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	queryParams := model.SyncTaskQueryParams{
		Platform:       constant.TaskPlatform(c.Query("platform")),
		TaskID:         c.Query("task_id"),
		ModelName:      c.Query("model_name"),
		Status:         c.Query("status"),
		Action:         c.Query("action"),
		StartTimestamp: startTimestamp,
		EndTimestamp:   endTimestamp,
	}

	user, err := model.GetUserById(targetID, false)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	tasks := model.TaskGetAllUserTask(targetID, page.GetStartIdx(), page.GetPageSize(), queryParams)
	total := model.TaskCountAllUserTask(targetID, queryParams)
	items := make([]AffiliateTaskDTO, 0, len(tasks))
	for _, task := range tasks {
		items = append(items, AffiliateTaskDTO{
			ID: task.ID, Platform: string(task.Platform), TaskID: task.TaskID,
			Action: task.Action, ModelName: task.ModelName, Status: string(task.Status),
			SubmitTime: task.SubmitTime, StartTime: task.StartTime, FinishTime: task.FinishTime,
			Progress: task.Progress, FailReason: task.FailReason,
		})
	}
	page.SetTotal(int(total))
	page.SetItems(items)
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"items": items, "total": total, "page": page.Page, "page_size": page.PageSize,
		"user": gin.H{"id": user.Id, "username": user.Username, "display_name": user.DisplayName},
	}})
}

func UpdateAffiliateUserRemark(c *gin.Context) {
	targetID, ok := parseAffiliateTarget(c)
	if !ok { return }
	var req struct { Remark string `json:"remark"` }
	if err := common.DecodeJson(c.Request.Body, &req); err != nil { common.ApiError(c, err); return }
	remark := strings.TrimSpace(req.Remark)
	if len([]rune(remark)) > 500 { common.ApiErrorMsg(c, "remark must not exceed 500 characters"); return }
	salesID := c.GetInt("id")
	if remark == "" {
		if err := model.DB.Where("sales_id = ? AND target_user_id = ?", salesID, targetID).Delete(&model.AffiliateUserNote{}).Error; err != nil { common.ApiError(c, err); return }
		c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"remark": ""}})
		return
	}
	var note model.AffiliateUserNote
	err := model.DB.Where("sales_id = ? AND target_user_id = ?", salesID, targetID).First(&note).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		note = model.AffiliateUserNote{SalesId: salesID, TargetUserId: targetID, Remark: remark}
		err = model.DB.Create(&note).Error
	} else if err == nil {
		err = model.DB.Model(&note).Update("remark", remark).Error
	}
	if err != nil { common.ApiError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"remark": remark}})
}

func GetAffiliateConsumption(c *gin.Context) {
	id, ok := parseAffiliateTarget(c); if !ok { return }
	u, err := model.GetUserById(id, false); if err != nil { common.ApiError(c, err); return }
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"quota": u.Quota, "used_quota": u.UsedQuota, "total_quota": u.Quota + u.UsedQuota,
		"request_count": u.RequestCount,
	}})
}

func GetAffiliateConsumptionData(c *gin.Context) {
	id, ok := parseAffiliateTarget(c)
	if !ok {
		return
	}
	startTimestamp, _ := strconv.ParseInt(c.Query("start_timestamp"), 10, 64)
	endTimestamp, _ := strconv.ParseInt(c.Query("end_timestamp"), 10, 64)
	dates, err := model.GetQuotaDataByUserId(id, startTimestamp, endTimestamp, true)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": dates})
}

type affiliateTransferRequest struct { Quota int `json:"quota" binding:"required,gt=0"` }

func TransferAffiliateQuota(c *gin.Context) {
	id, ok := parseAffiliateTarget(c); if !ok { return }
	var req affiliateTransferRequest
	if err := c.ShouldBindJSON(&req); err != nil { common.ApiErrorMsg(c, "quota must be a positive integer"); return }
	sourceID := c.GetInt("id")
	err := model.DB.Transaction(func(tx *gorm.DB) error {
		var source, target model.User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&source, "id = ? AND deleted_at IS NULL", sourceID).Error; err != nil { return err }
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, "id = ? AND inviter_id = ? AND deleted_at IS NULL", id, sourceID).Error; err != nil { return fmt.Errorf("target is not your direct subordinate") }
		if source.Quota < req.Quota { return fmt.Errorf("insufficient quota") }
		if err := tx.Model(&model.User{}).Where("id = ? AND quota >= ?", sourceID, req.Quota).Update("quota", gorm.Expr("quota - ?", req.Quota)).Error; err != nil { return err }
		return tx.Model(&model.User{}).Where("id = ?", id).Update("quota", gorm.Expr("quota + ?", req.Quota)).Error
	})
	if err != nil { common.ApiError(c, err); return }
	_ = model.InvalidateUserCache(sourceID); _ = model.InvalidateUserCache(id)
	model.RecordLog(sourceID, model.LogTypeManage, fmt.Sprintf("affiliate quota transfer: %d -> %d (%d)", sourceID, id, req.Quota))
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"quota": req.Quota}})
}

type affiliateGroupsRequest struct { Groups []string `json:"groups" binding:"required,min=1"` }

func AddAffiliateGroups(c *gin.Context) {
	id, ok := parseAffiliateTarget(c); if !ok { return }
	var req affiliateGroupsRequest
	if err := c.ShouldBindJSON(&req); err != nil { common.ApiErrorMsg(c, "groups must not be empty"); return }
	operator, err := model.GetUserById(c.GetInt("id"), false); if err != nil { common.ApiError(c, err); return }
	assignable := map[string]bool{}
	for _, group := range service.SplitUserGroups(operator.Group) { assignable[group] = true }
	requested := make([]string, 0, len(req.Groups)); seen := map[string]bool{}
	for _, g := range req.Groups { g = strings.TrimSpace(g); if g == "" || seen[g] { continue }; seen[g] = true; if !assignable[g] { common.ApiErrorMsg(c, "group is not assignable by you"); return }; requested = append(requested, g) }
	if len(requested) == 0 { common.ApiErrorMsg(c, "groups must not be empty"); return }
	var target model.User
	if err := model.DB.First(&target, "id = ? AND inviter_id = ? AND deleted_at IS NULL", id, operator.Id).Error; err != nil { common.ApiError(c, err); return }
	groups := service.SplitUserGroups(target.Group); have := map[string]bool{}; for _, g := range groups { have[g] = true }
	for _, g := range requested { if !have[g] { groups = append(groups, g) } }
	newGroup := strings.Join(groups, ",")
	if err := model.DB.Model(&model.User{}).Where("id = ? AND inviter_id = ?", id, operator.Id).Update("group", newGroup).Error; err != nil { common.ApiError(c, err); return }
	_ = model.InvalidateUserCache(id)
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"group": newGroup}})
}
