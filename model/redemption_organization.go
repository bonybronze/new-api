package model

import (
	"errors"
	"sort"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type RedemptionOrganization struct {
	ID        int            `json:"id"`
	Name      string         `json:"name" gorm:"size:80;uniqueIndex"`
	CreatedAt int64          `json:"-"`
	UpdatedAt int64          `json:"-"`
	DeletedAt gorm.DeletedAt `json:"deleted_at"`
}

type GrantTotals struct {
	RedeemedCount int   `json:"redeemed_count"`
	Redeemed      int64 `json:"redeemed"`
	Consumed      int64 `json:"consumed"`
	Remaining     int64 `json:"remaining"`
	Recovered     int64 `json:"recovered"`
	Waived        int64 `json:"waived"`
}

func (s *GrantTotals) add(g RedemptionGrant) {
	s.RedeemedCount++
	s.Redeemed += int64(g.Quota)
	s.Consumed += int64(g.ConsumedQuota)
	s.Recovered += int64(g.ExpiredQuota)
	balance := int64(g.Quota - g.ConsumedQuota - g.ExpiredQuota)
	if g.Status == "waived" {
		s.Waived += balance
	} else {
		s.Remaining += balance
	}
}

type OrganizationStats struct {
	RedemptionOrganization
	GrantTotals
	IssuedCount   int   `json:"issued_count"`
	Issued        int64 `json:"issued"`
	Available     int64 `json:"available"`
	ExpiredUnused int64 `json:"expired_unused"`
	Revoked       int64 `json:"revoked"`
	Disabled      int64 `json:"disabled"`
	RevokeCount   int   `json:"revoke_count"`
	UserCount     int   `json:"user_count"`
}

type OrganizationUser struct {
	UserID      int    `json:"user_id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	GrantTotals
}

// Read soft-deleted codes for historical issuance. A cleanup after the deadline
// must not turn a naturally expired code into a manual revocation.
func (s *OrganizationStats) countCode(code Redemption, now int64) {
	s.IssuedCount++
	amount := int64(code.Quota)
	s.Issued += amount
	if code.RedeemedTime != 0 || code.UsedUserId != 0 || code.Status == common.RedemptionCodeStatusUsed {
		return
	}
	switch {
	case code.DeletedAt.Valid && (code.ExpiredTime == 0 || code.DeletedAt.Time.Unix() < code.ExpiredTime):
		s.Revoked += amount
	case code.ExpiredTime > 0 && code.ExpiredTime <= now:
		s.ExpiredUnused += amount
	case code.Status == common.RedemptionCodeStatusDisabled:
		s.Disabled += amount
		s.RevokeCount++
	default:
		s.Available += amount
		s.RevokeCount++
	}
}

// id=0 is the overview of named organizations, not the untagged legacy pool.
func OrganizationReport(id int, keyword string) ([]*OrganizationStats, []*OrganizationUser, error) {
	rows := []*OrganizationStats{}
	users := []*OrganizationUser{}
	keyword = strings.ToLower(strings.TrimSpace(keyword))
	now := common.GetTimestamp()
	err := DB.Transaction(func(tx *gorm.DB) error {
		var orgs []RedemptionOrganization
		q := tx.Unscoped()
		if id > 0 {
			q = q.Where("id = ?", id)
		}
		if err := q.Find(&orgs).Error; err != nil {
			return err
		}
		if id > 0 && len(orgs) == 0 {
			return gorm.ErrRecordNotFound
		}
		byID := map[int]*OrganizationStats{}
		for _, org := range orgs {
			row := &OrganizationStats{RedemptionOrganization: org}
			byID[org.ID] = row
			rows = append(rows, row)
		}
		codes := tx.Unscoped().Model(&Redemption{}).Where("organization_id > 0")
		receipts := tx.Model(&RedemptionGrant{}).Where("organization_id > 0")
		if id > 0 {
			codes = codes.Where("organization_id = ?", id)
			receipts = receipts.Where("organization_id = ?", id)
		}
		var batch []Redemption
		err := codes.Select("id", "organization_id", "quota", "status", "used_user_id", "redeemed_time", "expired_time", "deleted_at").FindInBatches(&batch, 1000, func(_ *gorm.DB, _ int) error {
			for _, code := range batch {
				if row := byID[code.OrganizationID]; row != nil {
					row.countCode(code, now)
				}
			}
			return nil
		}).Error
		if err != nil {
			return err
		}

		var ids []int
		if err := receipts.Distinct("user_id").Pluck("user_id", &ids).Error; err != nil {
			return err
		}
		for len(ids) > 0 {
			n := min(len(ids), 400)
			part := ids[:n]
			ids = ids[n:]
			// Project every grant (including default and other institutions) BEFORE filtering.
			var grants []RedemptionGrant
			if err := tx.Where("user_id IN ?", part).Order("user_id, expires_at, id").Find(&grants).Error; err != nil {
				return err
			}
			segments, err := grantUsageSegments(tx, part)
			if err != nil {
				return err
			}
			usage := map[int][]usageSegment{}
			for _, s := range segments {
				usage[s.UserID] = append(usage[s.UserID], s)
			}
			names := map[int]User{}
			if id > 0 {
				var profiles []User
				if err := tx.Select("id", "username", "display_name").Where("id IN ?", part).Find(&profiles).Error; err != nil {
					return err
				}
				for _, u := range profiles {
					names[u.Id] = u
				}
			}
			for len(grants) > 0 {
				uid := grants[0].UserID
				end := 1
				for end < len(grants) && grants[end].UserID == uid {
					end++
				}
				personal := grants[:end]
				grants = grants[end:]
				projectGrants(personal, usage[uid])
				u := names[uid]
				detail := &OrganizationUser{UserID: uid, Username: u.Username, DisplayName: u.DisplayName}
				counted := map[int]bool{}
				for _, g := range personal {
					row := byID[g.OrganizationID]
					if row == nil {
						continue
					}
					if !counted[g.OrganizationID] {
						row.UserCount++
						counted[g.OrganizationID] = true
					}
					row.add(g)
					if id > 0 {
						detail.add(g)
					}
				}
				if id > 0 && (keyword == "" || strconv.Itoa(uid) == keyword || strings.Contains(strings.ToLower(u.Username), keyword) || strings.Contains(strings.ToLower(u.DisplayName), keyword)) {
					users = append(users, detail)
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Consumed == rows[j].Consumed {
			return rows[i].ID > rows[j].ID
		}
		return rows[i].Consumed > rows[j].Consumed
	})
	sort.Slice(users, func(i, j int) bool {
		if users[i].Consumed == users[j].Consumed {
			return users[i].UserID < users[j].UserID
		}
		return users[i].Consumed > users[j].Consumed
	})
	return rows, users, nil
}

// Conditional soft deletion: never touch a redeemed code, its grant, or the wallet.
func RevokeOrganizationCodes(orgID int, ids []int, count int, amount int64) error {
	if orgID <= 0 || count <= 0 || amount <= 0 {
		return errors.New("invalid revocation")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		now := common.GetTimestamp()
		q := tx.Model(&Redemption{}).Where("organization_id = ? AND redeemed_time = 0 AND used_user_id = 0 AND status <> ? AND (expired_time = 0 OR expired_time > ?)", orgID, common.RedemptionCodeStatusUsed, now)
		if len(ids) > 0 {
			q = q.Where("id IN ?", ids)
		}
		// Lock the exact set being confirmed, including face values. If a
		// redemption wins the race or a value changes, require a new preview.
		var selected []Redemption
		if err := q.Session(&gorm.Session{}).Clauses(clause.Locking{Strength: "UPDATE"}).Select("id", "quota").Order("id").Find(&selected).Error; err != nil {
			return err
		}
		var total int64
		for _, code := range selected {
			total += int64(code.Quota)
		}
		if len(selected) != count || total != amount {
			return errors.New("voucher selection changed")
		}
		res := q.Delete(&Redemption{})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != int64(count) {
			return errors.New("voucher selection changed")
		}
		return nil
	})
}
