package controller

import (
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

func ListChannelCategories(c *gin.Context) {
	categories, err := model.ListChannelCategories()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, categories)
}

func CreateChannelCategory(c *gin.Context) {
	var req struct {
		Name string `json:"name"`
		Sort int    `json:"sort"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	category, err := model.CreateChannelCategory(req.Name, req.Sort)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, category)
}

func UpdateChannelCategory(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	var req struct {
		Name string `json:"name"`
		Sort int    `json:"sort"`
	}
	if err = c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	if err = model.UpdateChannelCategory(uint(id), req.Name, req.Sort); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func DeleteChannelCategory(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if err = model.DeleteChannelCategory(uint(id)); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}

func AssignChannelCategory(c *gin.Context) {
	var req struct {
		ChannelID  int   `json:"channel_id"`
		CategoryID *uint `json:"category_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiError(c, err)
		return
	}
	if err := model.AssignChannelCategory(req.ChannelID, req.CategoryID); err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}
