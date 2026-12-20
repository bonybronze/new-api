package controller

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

type groupCategoryRequest struct {
	Name        string `json:"name"`
	Order       int    `json:"order"`
	Description string `json:"description"`
}

func GetGroupCategories(c *gin.Context) {
	categories, err := model.ListGroupCategories()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	groups, err := model.ListActiveGroupCategories()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"categories": categories, "groups": groups}})
}

func CreateGroupCategory(c *gin.Context) {
	var req groupCategoryRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorMsg(c, "invalid group category")
		return
	}
	category, err := model.CreateGroupCategory(req.Name, req.Order, req.Description)
	if err != nil {
		common.ApiErrorMsg(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": category})
}

func UpdateGroupCategory(c *gin.Context) {
	id, ok := parseGroupCategoryID(c)
	if !ok {
		return
	}
	var req groupCategoryRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorMsg(c, "invalid group category")
		return
	}
	category, err := model.UpdateGroupCategory(id, req.Name, req.Order, req.Description)
	if err != nil {
		common.ApiErrorMsg(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": category})
}

func DeleteGroupCategory(c *gin.Context) {
	id, ok := parseGroupCategoryID(c)
	if !ok {
		return
	}
	if err := model.DeleteGroupCategory(id); err != nil {
		common.ApiErrorMsg(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

func AssignGroupCategory(c *gin.Context) {
	var req struct {
		GroupID    string `json:"group_id" binding:"required"`
		CategoryID *uint  `json:"category_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.GroupID) == "" {
		common.ApiErrorMsg(c, "invalid group category assignment")
		return
	}
	if err := model.AssignGroupCategory(req.GroupID, req.CategoryID); err != nil {
		common.ApiErrorMsg(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}

func parseGroupCategoryID(c *gin.Context) (uint, bool) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil || id == 0 {
		common.ApiErrorMsg(c, "invalid group category id")
		return 0, false
	}
	return uint(id), true
}
