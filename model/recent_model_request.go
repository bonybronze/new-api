package model

import (
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
)

// RecentModelRequestSample stores lightweight completion metrics for
// synchronous image generation requests. It deliberately excludes prompts,
// response bodies, user IDs, and channel identifiers.
type RecentModelRequestSample struct {
	CreatedAt    int64  `json:"created_at"`
	ModelName    string `json:"model_name" gorm:"size:191;index:idx_recent_model_request_lookup_v2,priority:1"`
	Kind         string `json:"kind" gorm:"size:16;default:'image';index:idx_recent_model_request_lookup_v2,priority:2"`
	Group        string `json:"group" gorm:"size:64;index:idx_recent_model_request_lookup_v2,priority:3"`
	Id           int64  `json:"id" gorm:"primaryKey;autoIncrement;index:idx_recent_model_request_lookup_v2,priority:4"`
	Success      bool   `json:"success"`
	CompletionMs int64  `json:"completion_ms"`
}

func (RecentModelRequestSample) TableName() string {
	return "recent_model_request_samples"
}

type RecentGroupPerformance struct {
	Group           string  `json:"group"`
	SampleCount     int     `json:"sample_count"`
	SuccessRate     float64 `json:"success_rate"`
	AvgCompletionMs int64   `json:"avg_completion_ms"`
}

const recentModelPerformanceLimit = 100

func RecordRecentImageRequest(modelName, group string, success bool, completionMs int64) error {
	return RecordRecentGenerationRequest("image", modelName, group, success, completionMs)
}

func RecordRecentGenerationRequest(kind, modelName, group string, success bool, completionMs int64) error {
	if modelName == "" || group == "" {
		return nil
	}
	if kind != "image" && kind != "audio" {
		return nil
	}
	if completionMs < 0 {
		completionMs = 0
	}
	row := &RecentModelRequestSample{
		CreatedAt:    time.Now().Unix(),
		ModelName:    modelName,
		Kind:         kind,
		Group:        group,
		Success:      success,
		CompletionMs: completionMs,
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(row).Error; err != nil {
			return err
		}
		// Keep a rolling window per model/group rather than growing one row per
		// request forever. The 100th newest ID is a safe portable cutoff across
		// the supported SQL databases.
		var cutoff int64
		result := tx.Model(&RecentModelRequestSample{}).
			Select("id").
			Where("model_name = ? AND kind = ? AND "+commonGroupCol+" = ?", modelName, kind, group).
			Order("id DESC").Offset(recentModelPerformanceLimit - 1).Limit(1).
			Scan(&cutoff)
		if result.Error != nil {
			return result.Error
		}
		if cutoff > 0 {
			return tx.Where("model_name = ? AND kind = ? AND "+commonGroupCol+" = ? AND id < ?", modelName, kind, group, cutoff).
				Delete(&RecentModelRequestSample{}).Error
		}
		return nil
	})
}

func summarizeRecentPerformance(group string, samples []RecentModelRequestSample) RecentGroupPerformance {
	result := RecentGroupPerformance{Group: group, SampleCount: len(samples)}
	var successCount int
	var completionTotal int64
	for _, sample := range samples {
		if sample.Success {
			successCount++
			completionTotal += sample.CompletionMs
		}
	}
	if len(samples) > 0 {
		result.SuccessRate = float64(successCount) * 100 / float64(len(samples))
	}
	if successCount > 0 {
		result.AvgCompletionMs = completionTotal / int64(successCount)
	}
	return result
}

func GetRecentImageRequestPerformance(modelName string, groups []string) ([]RecentGroupPerformance, error) {
	return GetRecentGenerationPerformance(modelName, "image", groups)
}

func GetRecentGenerationPerformance(modelName, kind string, groups []string) ([]RecentGroupPerformance, error) {
	type sampleRow struct {
		Group        string
		Success      bool
		CompletionMs int64
	}
	rows, err := queryRecentRowsByGroup[sampleRow](groups,
		"model_name, "+commonGroupCol+" AS "+commonGroupCol+", success, completion_ms",
		"recent_model_request_samples", "model_name = ? AND kind = ?", []any{modelName, kind}, "id DESC")
	if err != nil {
		return nil, err
	}
	samplesByGroup := make(map[string][]RecentModelRequestSample, len(groups))
	for _, row := range rows {
		samplesByGroup[row.Group] = append(samplesByGroup[row.Group], RecentModelRequestSample{
			Success: row.Success, CompletionMs: row.CompletionMs,
		})
	}
	results := make([]RecentGroupPerformance, 0, len(samplesByGroup))
	for _, group := range groups {
		if samples := samplesByGroup[group]; len(samples) > 0 {
			results = append(results, summarizeRecentPerformance(group, samples))
		}
	}
	return results, nil
}

func GetRecentTaskPerformance(modelName string, groups []string) ([]RecentGroupPerformance, error) {
	type taskRow struct {
		Group      string
		Status     TaskStatus
		SubmitTime int64
		FinishTime int64
	}
	tasks, err := queryRecentRowsByGroup[taskRow](groups,
		"model_name, "+commonGroupCol+" AS "+commonGroupCol+", status, submit_time, finish_time",
		"tasks", "model_name = ? AND status IN (?, ?) AND finish_time > 0",
		[]any{modelName, TaskStatusSuccess, TaskStatusFailure}, "finish_time DESC, id DESC")
	if err != nil {
		return nil, err
	}
	tasksByGroup := make(map[string][]taskRow, len(groups))
	for _, task := range tasks {
		tasksByGroup[task.Group] = append(tasksByGroup[task.Group], task)
	}
	results := make([]RecentGroupPerformance, 0, len(tasksByGroup))
	for _, group := range groups {
		groupTasks := tasksByGroup[group]
		if len(groupTasks) == 0 {
			continue
		}
		result := RecentGroupPerformance{Group: group, SampleCount: len(groupTasks)}
		var successCount int
		var completionTotal int64
		for _, task := range groupTasks {
			if task.Status != TaskStatusSuccess {
				continue
			}
			successCount++
			if task.SubmitTime > 0 && task.FinishTime >= task.SubmitTime {
				completionTotal += (task.FinishTime - task.SubmitTime) * 1000
			}
		}
		result.SuccessRate = float64(successCount) * 100 / float64(len(groupTasks))
		if successCount > 0 {
			result.AvgCompletionMs = completionTotal / int64(successCount)
		}
		results = append(results, result)
	}
	return results, nil
}

// queryRecentRowsByGroup runs bounded, indexed per-group scans in batches. A
// plain window-function query would rank every historical task for a model
// before discarding all but 100 rows per group; these LIMIT subqueries let the
// composite indexes stop each group scan as soon as the sample is full.
func queryRecentRowsByGroup[T any](groups []string, selectColumns, table, baseWhere string, baseArgs []any, orderBy string) ([]T, error) {
	if len(groups) == 0 {
		return nil, nil
	}
	const groupsPerQuery = 100 // Stay below SQLite's traditional bind-variable limit.
	results := make([]T, 0, len(groups)*recentModelPerformanceLimit)
	for start := 0; start < len(groups); start += groupsPerQuery {
		end := start + groupsPerQuery
		if end > len(groups) {
			end = len(groups)
		}
		branches := make([]string, 0, end-start)
		args := make([]any, 0, (end-start)*(len(baseArgs)+2))
		for index, group := range groups[start:end] {
			where := baseWhere + " AND " + commonGroupCol + " = ?"
			branchArgs := append([]any(nil), baseArgs...)
			branchArgs = append(branchArgs, group, recentModelPerformanceLimit)
			branches = append(branches, "SELECT * FROM (SELECT "+selectColumns+" FROM "+table+" WHERE "+where+" ORDER BY "+orderBy+" LIMIT ?) AS recent_group_"+strconv.Itoa(index))
			args = append(args, branchArgs...)
		}
		batchResults := make([]T, 0, (end-start)*recentModelPerformanceLimit)
		query := strings.Join(branches, " UNION ALL ")
		if err := DB.Raw(query, args...).Scan(&batchResults).Error; err != nil {
			return nil, err
		}
		results = append(results, batchResults...)
	}
	return results, nil
}
