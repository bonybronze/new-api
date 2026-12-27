package model

import (
	"errors"
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"time"
)

// The grant is a receipt, not another wallet. It survives deletion of its code.
// ConsumedQuota is projected for open receipts and frozen at settlement.
type RedemptionGrant struct {
	OrganizationID  int    `json:"-" gorm:"not null;default:0;index"`
	ID              int    `json:"id"`
	UserID          int    `json:"user_id" gorm:"index:idx_grant_user_status,priority:1"`
	RedemptionID    int    `json:"redemption_id" gorm:"uniqueIndex"`
	Name            string `json:"name" gorm:"size:100"`
	Quota           int    `json:"quota"`
	QuotaBefore     int    `json:"-"`
	UsedQuotaBefore int    `json:"-"`
	ConsumedQuota   int    `json:"consumed_quota"`
	ExpiredQuota    int    `json:"expired_quota"`
	RedeemedAt      int64  `json:"redeemed_at"`
	ExpiresAt       int64  `json:"expires_at" gorm:"index:idx_grant_due,priority:2"`
	SettledAt       int64  `json:"settled_at"`
	Status          string `json:"status" gorm:"size:16;index:idx_grant_user_status,priority:2;index:idx_grant_due,priority:1"`
	ClosedWindow    int    `json:"-" gorm:"default:0"`
	ReviewReason    string `json:"-"`
}

// A segment starts at each redemption. Never apply earlier charges to a later
// grant. Refunds reduce their original charge, even across segment boundaries.
type RedemptionUsage struct {
	ID          int64
	UserID      int `gorm:"index:idx_usage_segment,priority:1;index:idx_usage_reference,priority:1"`
	GrantWindow int
	ChargedAt   int64
	ThroughID   int    `gorm:"index:idx_usage_segment,priority:2"`
	Reference   string `gorm:"size:191;index:idx_usage_reference,priority:2"`
	Quota       int
	Refunded    int
}

func ValidGrantTerms(quota, days int) bool { return quota > 0 && days >= 1 && days <= 3650 }

func lockGrantUser(tx *gorm.DB, id int) (*User, error) {
	var u User
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id", "quota", "used_quota").First(&u, id).Error
	return &u, err
}

func refreshGrantCache(id int) {
	if err := InvalidateUserCache(id); err != nil {
		common.SysError(fmt.Sprintf("invalidate grant wallet cache user=%d: %v", id, err))
	}
}

func openGrants(tx *gorm.DB, userID int) *gorm.DB {
	return tx.Model(&RedemptionGrant{}).Where("user_id = ? AND status IN ?", userID, []string{"active", "review"})
}

// ChangeWalletCharge is only for model usage. Positive = debit, negative =
// refund. Top-ups and subscription usage never generate consumption here.
func ChangeWalletCharge(userID int, reference string, delta int) error {
	return walletCharge(userID, reference, delta, false)
}

// Do not admit a new reservation using an already reclaimed balance read from cache.
// Final price adjustments, unlike reservations, may still exceed the estimate.
func ReserveWalletCharge(userID int, reference string, amount int) error {
	if amount <= 0 {
		return errors.New("invalid reservation")
	}
	return walletCharge(userID, reference, amount, true)
}

func walletCharge(userID int, reference string, delta int, reserve bool) error {
	if delta == 0 {
		return nil
	}
	if reference == "" {
		return errors.New("missing wallet charge reference")
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockGrantUser(tx, userID)
		if err != nil {
			return err
		}
		if delta > 0 {
			if reserve && user.Quota < delta {
				return errors.New("insufficient wallet balance")
			}
			var grantCount int64
			if err := openGrants(tx, userID).Count(&grantCount).Error; err != nil {
				return err
			}
			if grantCount > 0 {
				var boundary struct {
					ThroughID   int
					GrantWindow int
				}
				if err := tx.Model(&RedemptionGrant{}).Where("user_id = ?", userID).Select("MAX(id) AS through_id, SUM(CASE WHEN settled_at > 0 THEN 1 ELSE 0 END) AS grant_window").Scan(&boundary).Error; err != nil {
					return err
				}
				if err := tx.Create(&RedemptionUsage{UserID: userID, Reference: reference, ThroughID: boundary.ThroughID, GrantWindow: boundary.GrantWindow, ChargedAt: common.GetTimestamp(), Quota: delta}).Error; err != nil {
					return err
				}
			}
		} else {
			var charges []RedemptionUsage
			if err := tx.Where("user_id = ? AND reference = ? AND quota > refunded", userID, reference).Order("id DESC").Find(&charges).Error; err != nil {
				return err
			}
			left := -delta
			for _, charge := range charges {
				n := min(charge.Quota-charge.Refunded, left)
				if err := tx.Model(&charge).UpdateColumn("refunded", charge.Refunded+n).Error; err != nil {
					return err
				}
				left -= n
				if left == 0 {
					break
				}
			}
			// Any unmatched part was charged before a grant existed.
		}
		return tx.Model(user).UpdateColumn("quota", gorm.Expr("quota - ?", delta)).Error
	})
	if err == nil {
		refreshGrantCache(userID)
	}
	return err
}

type usageSegment struct {
	UserID      int
	GrantWindow int
	ThroughID   int
	Net         int64
}

// Apply each segment once, earliest deadline first (then receipt ID).
// Settled receipts retain their already allocated share, never their clawback.
func allocateGrantUsage(grants []RedemptionGrant, segments []usageSegment) {
	for _, segment := range segments {
		left := segment.Net
		for i := range grants {
			g := &grants[i]
			// A late refund must not redirect later usage to a closed receipt.
			if g.ID > segment.ThroughID || (g.ClosedWindow > 0 && g.ClosedWindow <= segment.GrantWindow) {
				continue
			}
			n := min(int64(g.Quota-g.ExpiredQuota-g.ConsumedQuota), left)
			g.ConsumedQuota += int(n)
			left -= n
			if left <= 0 {
				break
			}
		}
	}
}

func redemptionStatement(tx *gorm.DB, userID int) ([]RedemptionGrant, error) {
	grants := []RedemptionGrant{}
	if err := tx.Where("user_id = ?", userID).Order("expires_at ASC, id ASC").Find(&grants).Error; err != nil {
		return nil, err
	}
	if len(grants) == 0 {
		return grants, nil
	}
	segments, err := grantUsageSegments(tx, []int{userID})
	if err != nil {
		return nil, err
	}
	projectGrants(grants, segments)
	return grants, nil
}

func grantUsageSegments(tx *gorm.DB, userIDs []int) ([]usageSegment, error) {
	var segments []usageSegment
	err := tx.Model(&RedemptionUsage{}).Select("user_id, grant_window, through_id, SUM(quota - refunded) AS net").Where("user_id IN ?", userIDs).
		Group("user_id, grant_window, through_id").Order("user_id, grant_window, through_id").Scan(&segments).Error
	return segments, err
}

func projectGrants(grants []RedemptionGrant, segments []usageSegment) {
	for i := range grants {
		grants[i].ConsumedQuota = 0
	}
	allocateGrantUsage(grants, segments)
	for i := range grants {
		g := &grants[i]
		// A waiver keeps unused funds in the wallet; it is not a charge.
		if g.SettledAt != 0 && g.Status != "waived" {
			g.ConsumedQuota = g.Quota - g.ExpiredQuota
		}
	}
}

func MyRedemptionGrants(userID int) (grants []RedemptionGrant, err error) {
	err = DB.Transaction(func(tx *gorm.DB) error {
		var e error
		grants, e = redemptionStatement(tx, userID)
		return e
	})
	return
}

func CheckGrantReserve(tx *gorm.DB, userID, after int) error {
	grants, err := redemptionStatement(tx, userID)
	if err != nil {
		return err
	}
	for _, g := range grants {
		if g.SettledAt == 0 {
			after -= g.Quota - g.ConsumedQuota
			if after < 0 {
				return errors.New("insufficient non-promotional wallet balance")
			}
		}
	}
	return nil
}

func DebitTransferableBalance(userID, amount int) error {
	if amount <= 0 {
		return errors.New("invalid amount")
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockGrantUser(tx, userID)
		if err != nil {
			return err
		}
		if user.Quota < amount {
			return errors.New("insufficient wallet balance")
		}
		if err := CheckGrantReserve(tx, userID, user.Quota-amount); err != nil {
			return err
		}
		return tx.Model(user).UpdateColumn("quota", gorm.Expr("quota - ?", amount)).Error
	})
	if err == nil {
		refreshGrantCache(userID)
	}
	return err
}

const RecoveryOption = "RedemptionRecoveryEnabled"
const grantGrace = int64(24 * time.Hour / time.Second)

func RecoveryEnabled() (bool, error) {
	var opt Option
	r := DB.Where(&Option{Key: RecoveryOption}).Limit(1).Find(&opt)
	return opt.Value == "true", r.Error
}

type GrantRecovery struct {
	ID     int    `json:"id"`
	UserID int    `json:"user_id"`
	Amount int    `json:"amount"`
	Action string `json:"action"`
}

func recoverUserGrants(userID int, now int64, live bool) (actions []GrantRecovery, err error) {
	err = DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockGrantUser(tx, userID)
		if err != nil {
			return err
		}
		grants, err := redemptionStatement(tx, userID)
		if err != nil {
			return err
		}
		var pending int64
		if err := tx.Model(&Task{}).Where("user_id = ? AND (status IS NULL OR status NOT IN ? OR finish_time > ?)", userID, []TaskStatus{TaskStatusSuccess, TaskStatusFailure}, now-300).Limit(1).Select("id").Scan(&pending).Error; err != nil {
			return err
		}
		if pending == 0 {
			if err := tx.Model(&Midjourney{}).Where("user_id = ? AND progress <> ? AND fail_reason = ?", userID, "100%", "").Limit(1).Select("id").Scan(&pending).Error; err != nil {
				return err
			}
		}
		// Cover the gap between pre-debit and task insertion, and the gap between
		// terminal status and refund. Prefer a delayed recovery to an uncertain one.
		if pending == 0 {
			if err := tx.Model(&RedemptionUsage{}).Where("user_id = ? AND charged_at > ?", userID, now-300).Limit(1).Select("id").Scan(&pending).Error; err != nil {
				return err
			}
		}
		var reserved int64
		closed := 0
		for _, g := range grants {
			if g.SettledAt == 0 {
				reserved += int64(g.Quota - g.ConsumedQuota)
			} else {
				closed++
			}
		}
		total := 0
		for _, g := range grants {
			if g.Status != "active" || now < g.ExpiresAt+grantGrace {
				continue
			}
			n := g.Quota - g.ConsumedQuota
			action := "expired"
			switch {
			case pending != 0 && now < g.ExpiresAt+3*grantGrace:
				action = "defer"
			case pending != 0:
				action = "pending_tasks"
			case n == 0:
				action = "exhausted"
			case int64(user.Quota) < reserved:
				action = "insufficient_balance"
			}
			actions = append(actions, GrantRecovery{g.ID, userID, n, action})
			if !live || action == "defer" {
				continue
			}
			changes := map[string]any{"status": "review", "review_reason": action}
			if action == "expired" || action == "exhausted" {
				total += n
				changes = map[string]any{"status": action, "closed_window": closed + 1, "settled_at": now, "consumed_quota": g.ConsumedQuota, "expired_quota": n}
			}
			result := tx.Model(&g).Where("status = ? AND settled_at = 0", "active").Updates(changes)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return errors.New("grant changed during recovery")
			}
		}
		if total == 0 {
			return nil
		}
		result := tx.Model(user).Where("quota >= ?", total).UpdateColumn("quota", gorm.Expr("quota - ?", total))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return errors.New("wallet changed during recovery")
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if live {
		for _, a := range actions {
			if a.Action == "expired" {
				refreshGrantCache(userID)
				break
			}
		}
	}
	return actions, nil
}

// Only the background worker may commit. Preview never advances a receipt.
func ScanRedemptionRecovery(live bool, limit int) ([]GrantRecovery, error) {
	now := common.GetTimestamp()
	actions := []GrantRecovery{}
	last := 0
	for {
		var users []int
		err := DB.Model(&RedemptionGrant{}).Distinct("user_id").Where("user_id > ? AND status = ? AND expires_at <= ?", last, "active", now-grantGrace).Order("user_id ASC").Limit(100).Pluck("user_id", &users).Error
		if err != nil {
			return nil, err
		}
		if len(users) == 0 {
			return actions, nil
		}
		if live {
			enabled, err := RecoveryEnabled()
			if err != nil || !enabled {
				return actions, err
			}
		}
		for _, uid := range users {
			last = uid
			rows, err := recoverUserGrants(uid, now, live)
			if err != nil {
				if limit > 0 {
					return nil, err
				}
				common.SysError(fmt.Sprintf("grant recovery user=%d: %v", uid, err))
				continue
			}
			if limit > 0 {
				actions = append(actions, rows...)
				if len(actions) >= limit {
					return actions[:limit], nil
				}
			} else {
				for _, row := range rows {
					common.SysLog(fmt.Sprintf("redemption recovery live=%t grant=%d user=%d action=%s quota=%d", live, row.ID, uid, row.Action, row.Amount))
				}
			}
		}
	}
}

func RunRedemptionRecovery() {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		live, err := RecoveryEnabled()
		if err == nil {
			_, err = ScanRedemptionRecovery(live, 0)
		}
		if err != nil {
			common.SysError("redemption recovery: " + err.Error())
		}
		<-ticker.C
	}
}
