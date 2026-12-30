package model

import (
	"errors"
	"fmt"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Redemption struct {
	OrganizationID   int            `json:"organization_id" gorm:"not null;default:0;index"`
	Id               int            `json:"id"`
	UserId           int            `json:"user_id"`
	AssignedUserID   int            `json:"assigned_user_id" gorm:"not null;default:0;index"`
	Key              string         `json:"key" gorm:"type:char(32);uniqueIndex"`
	Status           int            `json:"status" gorm:"default:1"`
	Name             string         `json:"name" gorm:"index"`
	Quota            int            `json:"quota" gorm:"default:100"`
	CreatedTime      int64          `json:"created_time" gorm:"bigint"`
	RedeemedTime     int64          `json:"redeemed_time" gorm:"bigint"`
	Count            int            `json:"count" gorm:"-:all"` // only for api request
	UsedUserId       int            `json:"used_user_id"`
	DeletedAt        gorm.DeletedAt `gorm:"index"`
	ExpiredTime      int64          `json:"expired_time" gorm:"bigint"` // 兑换截止时间
	ValidDays        int            `json:"valid_days" gorm:"default:0"`
	OrganizationName string         `json:"organization_name,omitempty" gorm:"-"`
	UsedUsername     string         `json:"used_username,omitempty" gorm:"-"`
	UsedDisplayName  string         `json:"used_display_name,omitempty" gorm:"-"`
}

func visibleCodes(root bool) *gorm.DB {
	q := DB.Model(&Redemption{})
	if !root {
		q = q.Where("organization_id = 0")
	}
	return q
}

func ListRedemptions(root bool, organization int, assignedUser int, keyword, status string, start, size int) ([]Redemption, int64, error) {
	q := visibleCodes(root)
	if organization >= 0 {
		q = q.Where("organization_id = ?", organization)
	}
	if assignedUser >= 0 {
		q = q.Where("assigned_user_id = ?", assignedUser)
	}
	if keyword != "" {
		if id, err := strconv.Atoi(keyword); err == nil {
			q = q.Where("(id = ? OR name LIKE ?)", id, "%"+keyword+"%")
		} else {
			q = q.Where("name LIKE ?", "%"+keyword+"%")
		}
	}
	now := common.GetTimestamp()
	switch status {
	case "expired":
		q = q.Where("status = ? AND expired_time > 0 AND expired_time <= ?", common.RedemptionCodeStatusEnabled, now)
	case "1":
		q = q.Where("status = ? AND (expired_time = 0 OR expired_time > ?)", common.RedemptionCodeStatusEnabled, now)
	case "2", "3":
		q = q.Where("status = ?", status)
	}
	var rows []Redemption
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := q.Order("id DESC").Offset(start).Limit(size).Find(&rows).Error
	return rows, total, err
}

func GetRedemptionById(id int, root bool) (*Redemption, error) {
	var row Redemption
	err := visibleCodes(root).Where("id = ?", id).First(&row).Error
	return &row, err
}

func ListMyAssignedRedemptions(userID int, keyword, status string, start, size int) ([]Redemption, int64, error) {
	q := DB.Model(&Redemption{}).Where("assigned_user_id = ?", userID)
	if keyword != "" {
		if id, err := strconv.Atoi(keyword); err == nil {
			q = q.Where("(id = ? OR name LIKE ? OR "+commonKeyCol+" LIKE ?)", id, "%"+keyword+"%", "%"+keyword+"%")
		} else {
			q = q.Where("(name LIKE ? OR "+commonKeyCol+" LIKE ?)", "%"+keyword+"%", "%"+keyword+"%")
		}
	}
	now := common.GetTimestamp()
	switch status {
	case "expired":
		q = q.Where("status = ? AND expired_time > 0 AND expired_time <= ?", common.RedemptionCodeStatusEnabled, now)
	case "1":
		q = q.Where("status = ? AND (expired_time = 0 OR expired_time > ?)", common.RedemptionCodeStatusEnabled, now)
	case "2", "3":
		q = q.Where("status = ?", status)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []Redemption
	if err := q.Order("id DESC").Offset(start).Limit(size).Find(&rows).Error; err != nil {
		return nil, 0, err
	}
	if len(rows) == 0 {
		return rows, total, nil
	}
	orgIDs := make([]int, 0, len(rows))
	usedIDs := make([]int, 0, len(rows))
	for _, row := range rows {
		if row.OrganizationID > 0 {
			orgIDs = append(orgIDs, row.OrganizationID)
		}
		if row.UsedUserId > 0 {
			usedIDs = append(usedIDs, row.UsedUserId)
		}
	}
	orgNames := make(map[int]string)
	if len(orgIDs) > 0 {
		var orgs []RedemptionOrganization
		if err := DB.Unscoped().Select("id", "name").Where("id IN ?", orgIDs).Find(&orgs).Error; err != nil {
			return nil, 0, err
		}
		for _, org := range orgs {
			orgNames[org.ID] = org.Name
		}
	}
	type assignedRedemptionUser struct {
		ID          int
		Username    string
		DisplayName string
	}
	usedUsers := make(map[int]assignedRedemptionUser)
	if len(usedIDs) > 0 {
		var users []assignedRedemptionUser
		if err := DB.Model(&User{}).Select("id, username, display_name").Where("id IN ?", usedIDs).Find(&users).Error; err != nil {
			return nil, 0, err
		}
		for _, user := range users {
			usedUsers[user.ID] = user
		}
	}
	for i := range rows {
		if rows[i].OrganizationID > 0 {
			rows[i].OrganizationName = orgNames[rows[i].OrganizationID]
		}
		if user, ok := usedUsers[rows[i].UsedUserId]; ok {
			rows[i].UsedUsername = user.Username
			rows[i].UsedDisplayName = user.DisplayName
		}
	}
	return rows, total, nil
}

func Redeem(key string, userId int) (int, error) {
	grant, err := RedeemGrant(key, userId)
	if err != nil {
		return 0, err
	}
	return grant.Quota, nil
}

func RedeemGrant(key string, userId int) (*RedemptionGrant, error) {
	if key == "" || userId <= 0 {
		return nil, ErrRedeemFailed
	}
	var grant RedemptionGrant
	common.RandomSleep()
	err := DB.Transaction(func(tx *gorm.DB) error {
		var redemption Redemption
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where(&Redemption{Key: key}).First(&redemption).Error; err != nil {
			return ErrRedeemFailed
		}
		user, err := lockGrantUser(tx, userId)
		if err != nil {
			return err
		}
		now := common.GetTimestamp()
		if redemption.Status != common.RedemptionCodeStatusEnabled || redemption.RedeemedTime != 0 || redemption.UsedUserId != 0 ||
			redemption.ExpiredTime <= now || !ValidGrantTerms(redemption.Quota, redemption.ValidDays) {
			return ErrRedeemFailed
		}
		claim := tx.Model(&redemption).Where("status = ? AND redeemed_time = 0 AND used_user_id = 0", common.RedemptionCodeStatusEnabled).
			Updates(map[string]any{"status": common.RedemptionCodeStatusUsed, "used_user_id": userId, "redeemed_time": now})
		if claim.Error != nil {
			return claim.Error
		}
		if claim.RowsAffected != 1 {
			return ErrRedeemFailed
		}
		grant = RedemptionGrant{OrganizationID: redemption.OrganizationID, UserID: userId, RedemptionID: redemption.Id, Name: redemption.Name,
			Quota: redemption.Quota, QuotaBefore: user.Quota, UsedQuotaBefore: user.UsedQuota,
			RedeemedAt: now, ExpiresAt: now + int64(redemption.ValidDays)*86400, Status: "active"}
		if err := tx.Create(&grant).Error; err != nil {
			return err
		}
		return tx.Model(user).UpdateColumn("quota", gorm.Expr("quota + ?", redemption.Quota)).Error
	})
	if err != nil {
		common.SysError("redemption failed: " + err.Error())
		return nil, ErrRedeemFailed
	}
	refreshGrantCache(userId)
	RecordLog(userId, LogTypeTopup, fmt.Sprintf("通过兑换码充值 %s，兑换码ID %d", logger.LogQuota(grant.Quota), grant.RedemptionID))
	return &grant, nil
}

func IssueRedemptions(codes []Redemption) error {
	if len(codes) == 0 {
		return errors.New("empty batch")
	}
	for _, code := range codes {
		if code.OrganizationID < 0 || code.OrganizationID != codes[0].OrganizationID {
			return errors.New("invalid organization")
		}
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if id := codes[0].OrganizationID; id != 0 {
			var org RedemptionOrganization
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&org, "id = ?", id).Error; err != nil {
				return err
			}
		}
		return tx.Create(&codes).Error
	})
}

func (redemption *Redemption) Update(statusOnly bool) error {
	fields := []string{"name", "quota", "valid_days", "expired_time", "assigned_user_id"}
	if statusOnly {
		fields = []string{"status"}
	}
	res := DB.Model(redemption).Where("redeemed_time = 0 AND used_user_id = 0 AND status <> ?", common.RedemptionCodeStatusUsed).Select(fields).Updates(redemption)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return errors.New("redemption is no longer editable")
	}
	return nil
}

func DeleteRedemptionById(id int, root bool) error {
	res := visibleCodes(root).Where("id = ?", id).Delete(&Redemption{})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func DeleteInvalidRedemptions(root bool) (int64, error) {
	result := visibleCodes(root).Where("(status IN ? OR (status = ? AND expired_time != 0 AND expired_time < ?))", []int{common.RedemptionCodeStatusUsed, common.RedemptionCodeStatusDisabled}, common.RedemptionCodeStatusEnabled, common.GetTimestamp()).Delete(&Redemption{})
	return result.RowsAffected, result.Error
}
