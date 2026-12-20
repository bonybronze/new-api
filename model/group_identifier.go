package model

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"math/big"
	"sort"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"gorm.io/gorm"
)

const (
	GroupIdentifierPricing = "pricing"
	GroupIdentifierSmart   = "smart"
	GroupIdentifierAuto    = "auto"
)

type GroupIdentifier struct {
	ID         string `json:"id" gorm:"primaryKey;type:char(4)"`
	GroupType  string `json:"type" gorm:"index;size:16"`
	GroupName  string `json:"name" gorm:"type:text"`
	Active     bool   `json:"-" gorm:"index"`
	CategoryID *uint  `json:"category_id,omitempty" gorm:"index"`
}

func randomGroupIdentifier() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(10000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%04d", n.Int64()), nil
}

func ensureGroupIdentifier(tx *gorm.DB, groupType, groupName string) (string, error) {
	groupName = strings.TrimSpace(groupName)
	if groupName == "" || groupType == "" {
		return "", fmt.Errorf("group type and name are required")
	}
	var identity GroupIdentifier
	err := tx.Where("group_type = ? AND group_name = ? AND active = ?", groupType, groupName, true).First(&identity).Error
	if err == nil {
		return identity.ID, nil
	}
	if err != gorm.ErrRecordNotFound {
		return "", err
	}
	for attempt := 0; attempt < 32; attempt++ {
		id, err := randomGroupIdentifier()
		if err != nil {
			return "", err
		}
		var count int64
		if err = tx.Model(&GroupIdentifier{}).Where("id = ?", id).Count(&count).Error; err != nil {
			return "", err
		}
		if count > 0 {
			continue
		}
		identity = GroupIdentifier{ID: id, GroupType: groupType, GroupName: groupName, Active: true}
		if err = tx.Create(&identity).Error; err != nil {
			return "", err
		}
		return id, nil
	}
	return "", fmt.Errorf("unable to allocate a unique four-digit group ID")
}

func EnsureGroupIdentifier(groupType, groupName string) (string, error) {
	var id string
	err := DB.Transaction(func(tx *gorm.DB) error {
		var err error
		id, err = ensureGroupIdentifier(tx, groupType, groupName)
		return err
	})
	return id, err
}

func GetGroupIdentifier(groupType, groupName string) (string, error) {
	var identity GroupIdentifier
	err := DB.Where("group_type = ? AND group_name = ? AND active = ?", groupType, groupName, true).First(&identity).Error
	if err != nil {
		return "", err
	}
	return identity.ID, nil
}

func ResolveGroupIdentifier(id string) (GroupIdentifier, error) {
	var identity GroupIdentifier
	err := DB.Where("id = ? AND active = ?", id, true).First(&identity).Error
	return identity, err
}

func renameGroupIdentifier(tx *gorm.DB, groupType, oldName, newName string) error {
	var identity GroupIdentifier
	err := tx.Where("group_type = ? AND group_name = ? AND active = ?", groupType, oldName, true).First(&identity).Error
	if err == gorm.ErrRecordNotFound {
		if _, err = ensureGroupIdentifier(tx, groupType, oldName); err != nil {
			return err
		}
		if err = tx.Where("group_type = ? AND group_name = ? AND active = ?", groupType, oldName, true).First(&identity).Error; err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	return tx.Model(&identity).Update("group_name", newName).Error
}

func deactivateGroupIdentifier(tx *gorm.DB, groupType, groupName string) error {
	return tx.Model(&GroupIdentifier{}).
		Where("group_type = ? AND group_name = ? AND active = ?", groupType, groupName, true).
		Update("active", false).Error
}

func syncGroupIdentifiers(tx *gorm.DB, groupType string, names []string) error {
	wanted := make(map[string]struct{}, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		wanted[name] = struct{}{}
		if _, err := ensureGroupIdentifier(tx, groupType, name); err != nil {
			return err
		}
	}
	var active []GroupIdentifier
	if err := tx.Where("group_type = ? AND active = ?", groupType, true).Find(&active).Error; err != nil {
		return err
	}
	for _, identity := range active {
		if _, ok := wanted[identity.GroupName]; !ok {
			if err := deactivateGroupIdentifier(tx, groupType, identity.GroupName); err != nil {
				return err
			}
		}
	}
	return nil
}

func SyncConfiguredGroupIdentifiers() error {
	pricingGroups := make([]string, 0)
	for name := range ratio_setting.GetGroupRatioCopy() {
		pricingGroups = append(pricingGroups, name)
	}
	sort.Strings(pricingGroups)
	smartGroups := make([]string, 0)
	for name := range GetSmartGroups() {
		smartGroups = append(smartGroups, name)
	}
	sort.Strings(smartGroups)
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := syncGroupIdentifiers(tx, GroupIdentifierPricing, pricingGroups); err != nil {
			return err
		}
		if err := syncGroupIdentifiers(tx, GroupIdentifierSmart, smartGroups); err != nil {
			return err
		}
		if _, err := ensureGroupIdentifier(tx, GroupIdentifierAuto, "auto"); err != nil {
			return err
		}
		return nil
	})
}

func syncPricingGroupIdentifiers(tx *gorm.DB, raw string) error {
	groups := map[string]json.RawMessage{}
	if err := common.Unmarshal([]byte(raw), &groups); err != nil {
		return err
	}
	names := make([]string, 0, len(groups))
	for name := range groups {
		names = append(names, name)
	}
	return syncGroupIdentifiers(tx, GroupIdentifierPricing, names)
}

func LookupGroupByIdentifier(id string) (string, string, error) {
	if len(id) != 4 {
		return "", "", fmt.Errorf("group_id must be a four-digit string")
	}
	if _, err := strconv.Atoi(id); err != nil {
		return "", "", fmt.Errorf("group_id must be a four-digit string")
	}
	identity, err := ResolveGroupIdentifier(id)
	if err != nil {
		return "", "", err
	}
	return identity.GroupType, identity.GroupName, nil
}
