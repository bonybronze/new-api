package controller

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

func RelayDoubaoVideoTaskFetch(c *gin.Context) {
	task, exists, err := model.GetByTaskId(c.GetInt("id"), c.Param("task_id"))
	if err != nil {
		writeDoubaoVideoAPIError(c, http.StatusInternalServerError, "InternalError", "Failed to get task")
		return
	}
	if !exists || task.APIHidden {
		writeDoubaoVideoAPIError(c, http.StatusNotFound, "TaskNotFound", "The requested task was not found")
		return
	}

	responseBody, err := buildDoubaoVideoTaskResponse(task)
	if err != nil {
		writeDoubaoVideoAPIError(c, http.StatusInternalServerError, "InternalError", "Failed to build task response")
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", responseBody)
}

func ListDoubaoVideoTasks(c *gin.Context) {
	pageNum, err := parseDoubaoPageParam(c.Query("page_num"), 1)
	if err != nil || pageNum < 1 {
		writeDoubaoVideoAPIError(c, http.StatusBadRequest, "InvalidParameter", "page_num must be a positive integer")
		return
	}
	pageSize, err := parseDoubaoPageParam(c.Query("page_size"), 10)
	if err != nil || pageSize < 1 || pageSize > 100 {
		writeDoubaoVideoAPIError(c, http.StatusBadRequest, "InvalidParameter", "page_size must be between 1 and 100")
		return
	}
	if pageNum-1 > int(^uint(0)>>1)/pageSize {
		writeDoubaoVideoAPIError(c, http.StatusBadRequest, "InvalidParameter", "page_num is too large")
		return
	}
	status := strings.TrimSpace(c.Query("filter[Status]"))
	modelName := strings.TrimSpace(c.Query("filter[Model]"))
	tasks, total, err := model.GetDoubaoAPITaskList(c.GetInt("id"), pageNum, pageSize, status, modelName)
	if err != nil {
		if errors.Is(err, model.ErrInvalidDoubaoTaskStatusFilter) {
			writeDoubaoVideoAPIError(c, http.StatusBadRequest, "InvalidParameter", "filter[Status] is invalid")
			return
		}
		writeDoubaoVideoAPIError(c, http.StatusInternalServerError, "InternalError", "Failed to list tasks")
		return
	}
	items := make([]json.RawMessage, 0, len(tasks))
	for _, task := range tasks {
		item, err := buildDoubaoVideoTaskResponse(task)
		if err != nil {
			writeDoubaoVideoAPIError(c, http.StatusInternalServerError, "InternalError", "Failed to build task response")
			return
		}
		items = append(items, item)
	}
	response, err := common.Marshal(map[string]any{
		"items":     items,
		"total":     total,
		"page_num":  pageNum,
		"page_size": pageSize,
	})
	if err != nil {
		writeDoubaoVideoAPIError(c, http.StatusInternalServerError, "InternalError", "Failed to build task list response")
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", response)
}

func DeleteDoubaoVideoTask(c *gin.Context) {
	taskID := strings.TrimSpace(c.Param("task_id"))
	if taskID == "" {
		writeDoubaoVideoAPIError(c, http.StatusBadRequest, "InvalidParameter", "task_id is required")
		return
	}
	found, deleted, err := model.HideTaskFromDoubaoAPI(c.GetInt("id"), taskID)
	if err != nil {
		writeDoubaoVideoAPIError(c, http.StatusInternalServerError, "InternalError", "Failed to delete task")
		return
	}
	if !found {
		writeDoubaoVideoAPIError(c, http.StatusNotFound, "TaskNotFound", "The requested task was not found")
		return
	}
	if !deleted {
		writeDoubaoVideoAPIError(c, http.StatusBadRequest, "InvalidTaskState", "Tasks can only be deleted after they have succeeded or failed")
		return
	}
	response, err := common.Marshal(map[string]any{"id": taskID, "deleted": true})
	if err != nil {
		writeDoubaoVideoAPIError(c, http.StatusInternalServerError, "InternalError", "Failed to build delete response")
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", response)
}

func parseDoubaoPageParam(value string, defaultValue int) (int, error) {
	if value == "" {
		return defaultValue, nil
	}
	return strconv.Atoi(value)
}

func writeDoubaoVideoAPIError(c *gin.Context, status int, code, message string) {
	body, err := common.Marshal(map[string]any{"error": map[string]string{"code": code, "message": message}})
	if err != nil {
		c.Status(status)
		return
	}
	c.Data(status, "application/json; charset=utf-8", body)
}

func buildDoubaoVideoTaskResponse(task *model.Task) ([]byte, error) {
	response := map[string]any{}
	if len(task.Data) > 0 {
		_ = common.Unmarshal(task.Data, &response)
	}
	if response == nil {
		response = map[string]any{}
	}

	delete(response, "task_id")
	response["id"] = task.TaskID
	response["model"] = doubaoTaskModelName(task)
	response["status"] = doubaoTaskStatus(task.Status)
	response["created_at"] = task.CreatedAt
	response["updated_at"] = task.UpdatedAt
	if groupRatio, ok := task.GetGroupRatio(); ok {
		response["group_ratio"] = groupRatio
	}

	if task.Status == model.TaskStatusSuccess {
		content, _ := response["content"].(map[string]any)
		if content == nil {
			content = map[string]any{}
		}
		if resultURL := task.GetResultURL(); resultURL != "" {
			content["video_url"] = resultURL
		}
		response["content"] = content
	}

	if task.Status == model.TaskStatusFailure {
		errorData, _ := response["error"].(map[string]any)
		if errorData == nil {
			errorData = map[string]any{}
		}
		if _, ok := errorData["code"]; !ok {
			errorData["code"] = "task_failed"
		}
		if task.FailReason != "" {
			errorData["message"] = task.FailReason
		} else if _, ok := errorData["message"]; !ok {
			errorData["message"] = "task failed"
		}
		response["error"] = errorData
	}

	return common.Marshal(response)
}

func doubaoTaskModelName(task *model.Task) string {
	if task.ModelName != "" {
		return task.ModelName
	}
	if task.Properties.OriginModelName != "" {
		return task.Properties.OriginModelName
	}
	return task.Properties.UpstreamModelName
}

func doubaoTaskStatus(status model.TaskStatus) string {
	switch status {
	case model.TaskStatusSuccess:
		return "succeeded"
	case model.TaskStatusFailure:
		return "failed"
	case model.TaskStatusQueued, model.TaskStatusSubmitted, model.TaskStatusNotStart:
		return "queued"
	default:
		return "processing"
	}
}
