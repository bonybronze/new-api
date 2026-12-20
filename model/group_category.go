package model

import (
	"errors"
	"sort"
	"strings"

	"gorm.io/gorm"
)

type GroupCategory struct {
	ID          uint   `json:"id" gorm:"primaryKey"`
	Name        string `json:"name" gorm:"size:191;uniqueIndex"`
	Order       int    `json:"order" gorm:"column:sort_order;index"`
	Description string `json:"description" gorm:"type:text"`
}

type ActiveGroupCategory struct {
	GroupID    string         `json:"id"`
	Name       string         `json:"name"`
	Type       string         `json:"type"`
	CategoryID *uint          `json:"category_id,omitempty"`
	Category   *GroupCategory `json:"-"`
}

func ValidateGroupCategoryName(name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("group category name is required")
	}
	if len([]rune(name)) > 191 {
		return errors.New("group category name cannot exceed 191 characters")
	}
	return nil
}

func CreateGroupCategory(name string, order int, description string) (GroupCategory, error) {
	category := GroupCategory{Name: strings.TrimSpace(name), Order: order, Description: strings.TrimSpace(description)}
	if err := validateGroupCategory(category); err != nil {
		return GroupCategory{}, err
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&GroupCategory{}).Where("LOWER(name) = LOWER(?)", category.Name).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return errors.New("group category name already exists")
		}
		return tx.Create(&category).Error
	})
	return category, err
}

func UpdateGroupCategory(id uint, name string, order int, description string) (GroupCategory, error) {
	category := GroupCategory{ID: id, Name: strings.TrimSpace(name), Order: order, Description: strings.TrimSpace(description)}
	if id == 0 {
		return GroupCategory{}, errors.New("group category id is required")
	}
	if err := validateGroupCategory(category); err != nil {
		return GroupCategory{}, err
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		var existing GroupCategory
		if err := tx.First(&existing, category.ID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return errors.New("group category does not exist")
			}
			return err
		}
		var count int64
		if err := tx.Model(&GroupCategory{}).Where("LOWER(name) = LOWER(?) AND id <> ?", category.Name, category.ID).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return errors.New("group category name already exists")
		}
		result := tx.Model(&GroupCategory{}).Where("id = ?", category.ID).Updates(map[string]interface{}{
			"name": category.Name, "sort_order": category.Order, "description": category.Description,
		})
		if result.Error != nil {
			return result.Error
		}
		return nil
	})
	return category, err
}

func DeleteGroupCategory(id uint) error {
	if id == 0 {
		return errors.New("group category id is required")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		result := tx.Model(&GroupIdentifier{}).Where("category_id = ?", id).Update("category_id", nil)
		if result.Error != nil {
			return result.Error
		}
		deleted := tx.Where("id = ?", id).Delete(&GroupCategory{})
		if deleted.Error != nil {
			return deleted.Error
		}
		if deleted.RowsAffected == 0 {
			return errors.New("group category does not exist")
		}
		return nil
	})
}

func ListGroupCategories() ([]GroupCategory, error) {
	var categories []GroupCategory
	err := DB.Order("sort_order ASC").Order("name ASC").Find(&categories).Error
	return categories, err
}

func ListActiveGroupCategories() ([]ActiveGroupCategory, error) {
	var identities []GroupIdentifier
	if err := DB.Where("active = ?", true).Find(&identities).Error; err != nil {
		return nil, err
	}
	categories, err := ListGroupCategories()
	if err != nil {
		return nil, err
	}
	byID := make(map[uint]GroupCategory, len(categories))
	for _, category := range categories {
		byID[category.ID] = category
	}
	groups := make([]ActiveGroupCategory, 0, len(identities))
	for _, identity := range identities {
		group := ActiveGroupCategory{
			GroupID: identity.ID, Name: identity.GroupName, Type: identity.GroupType, CategoryID: identity.CategoryID,
		}
		if identity.CategoryID != nil {
			if category, ok := byID[*identity.CategoryID]; ok {
				group.Category = &category
			}
		}
		groups = append(groups, group)
	}
	sort.Slice(groups, func(i, j int) bool {
		if groups[i].Type != groups[j].Type {
			return groups[i].Type < groups[j].Type
		}
		return groups[i].Name < groups[j].Name
	})
	return groups, nil
}

func GetActiveGroupCategoryMap() (map[string]GroupCategory, error) {
	var rows []struct {
		GroupID     string `gorm:"column:group_id"`
		ID          uint   `gorm:"column:category_id"`
		Name        string `gorm:"column:name"`
		Order       int    `gorm:"column:sort_order"`
		Description string `gorm:"column:description"`
	}
	err := DB.Table("group_identifiers AS identities").
		Select("identities.id AS group_id, categories.id AS category_id, categories.name, categories.sort_order, categories.description").
		Joins("JOIN group_categories AS categories ON categories.id = identities.category_id").
		Where("identities.active = ?", true).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	result := make(map[string]GroupCategory, len(rows))
	for _, row := range rows {
		result[row.GroupID] = GroupCategory{ID: row.ID, Name: row.Name, Order: row.Order, Description: row.Description}
	}
	return result, nil
}

func AssignGroupCategory(groupID string, categoryID *uint) error {
	groupID = strings.TrimSpace(groupID)
	if len(groupID) != 4 {
		return errors.New("invalid group id")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var identity GroupIdentifier
		if err := tx.Where("id = ? AND active = ?", groupID, true).First(&identity).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return errors.New("group does not exist")
			}
			return err
		}
		if identity.GroupType != GroupIdentifierPricing && identity.GroupType != GroupIdentifierSmart {
			return errors.New("this group type cannot be categorized")
		}
		if categoryID != nil {
			var category GroupCategory
			if err := tx.First(&category, *categoryID).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errors.New("group category does not exist")
				}
				return err
			}
		}
		return tx.Model(&identity).Update("category_id", categoryID).Error
	})
}

func validateGroupCategory(category GroupCategory) error {
	if err := ValidateGroupCategoryName(category.Name); err != nil {
		return err
	}
	if strings.TrimSpace(category.Name) != category.Name {
		return errors.New("group category name cannot start or end with whitespace")
	}
	if category.Order < 0 {
		return errors.New("group category order cannot be negative")
	}
	if len([]rune(category.Description)) > 2000 {
		return errors.New("group category description cannot exceed 2000 characters")
	}
	return nil
}
