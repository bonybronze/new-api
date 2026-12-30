package model

import (
	"errors"
	"strings"

	"gorm.io/gorm"
)

type ChannelCategory struct {
	ID           uint   `json:"id" gorm:"primaryKey"`
	Name         string `json:"name" gorm:"size:64;uniqueIndex;not null"`
	Sort         int    `json:"sort" gorm:"default:0"`
	ChannelCount int64  `json:"channel_count" gorm:"->;column:channel_count"`
}

func ListChannelCategories() ([]ChannelCategory, error) {
	var categories []ChannelCategory
	err := DB.Model(&ChannelCategory{}).
		Select("channel_categories.*, COUNT(channels.id) AS channel_count").
		Joins("LEFT JOIN channels ON channels.category_id = channel_categories.id").
		Group("channel_categories.id").Order("channel_categories.sort, channel_categories.id").
		Find(&categories).Error
	return categories, err
}

func CreateChannelCategory(name string, sort int) (ChannelCategory, error) {
	category := ChannelCategory{Name: strings.TrimSpace(name), Sort: sort}
	if category.Name == "" || len([]rune(category.Name)) > 64 {
		return category, errors.New("category name must be between 1 and 64 characters")
	}
	return category, DB.Create(&category).Error
}

func UpdateChannelCategory(id uint, name string, sort int) error {
	name = strings.TrimSpace(name)
	if id == 0 || name == "" || len([]rune(name)) > 64 {
		return errors.New("invalid channel category")
	}
	return DB.Model(&ChannelCategory{}).Where("id = ?", id).Updates(map[string]interface{}{"name": name, "sort": sort}).Error
}

func DeleteChannelCategory(id uint) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&Channel{}).Where("category_id = ?", id).Update("category_id", nil).Error; err != nil {
			return err
		}
		return tx.Delete(&ChannelCategory{}, id).Error
	})
}

func AssignChannelCategory(channelID int, categoryID *uint) error {
	if channelID <= 0 {
		return errors.New("invalid channel id")
	}
	if categoryID != nil {
		var count int64
		if err := DB.Model(&ChannelCategory{}).Where("id = ?", *categoryID).Count(&count).Error; err != nil {
			return err
		}
		if count == 0 {
			return errors.New("channel category not found")
		}
	}
	return DB.Model(&Channel{}).Where("id = ?", channelID).Update("category_id", categoryID).Error
}
