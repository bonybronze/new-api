package model

import (
	"sort"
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
	ModelName    string `json:"model_name" gorm:"size:191;index:idx_recent_model_request_lookup_v2,priority:1;index:idx_recent_model_request_id_v1,priority:1"`
	Kind         string `json:"kind" gorm:"size:16;default:'image';index:idx_recent_model_request_lookup_v2,priority:2;index:idx_recent_model_request_id_v1,priority:2"`
	Group        string `json:"group" gorm:"size:64;index:idx_recent_model_request_lookup_v2,priority:3"`
	GroupID      string `json:"-" gorm:"column:group_identifier_id;type:char(4);index:idx_recent_model_request_id_v1,priority:3"`
	Id           int64  `json:"id" gorm:"primaryKey;autoIncrement;index:idx_recent_model_request_lookup_v2,priority:4;index:idx_recent_model_request_id_v1,priority:4"`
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
	groupID, err := GetOrEnsureGroupIdentifier(GroupIdentifierPricing, group)
	if err != nil {
		return err
	}
	row := &RecentModelRequestSample{
		CreatedAt:    time.Now().Unix(),
		ModelName:    modelName,
		Kind:         kind,
		Group:        group,
		GroupID:      groupID,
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
			Where("model_name = ? AND kind = ? AND group_identifier_id = ?", modelName, kind, groupID).
			Order("id DESC").Offset(recentModelPerformanceLimit - 1).Limit(1).
			Scan(&cutoff)
		if result.Error != nil {
			return result.Error
		}
		if cutoff > 0 {
			return tx.Where("model_name = ? AND kind = ? AND group_identifier_id = ? AND id < ?", modelName, kind, groupID, cutoff).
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
		Group        string `gorm:"column:group_value"`
		GroupID      string `gorm:"column:group_id"`
		ID           int64  `gorm:"column:id"`
		Success      bool
		CompletionMs int64
	}
	identities, err := GetPerformanceGroupIdentities(groups)
	if err != nil {
		return nil, err
	}
	rows, err := queryRecentRowsByGroupIdentity[sampleRow](identities,
		"model_name, "+commonGroupCol+" AS group_value, group_identifier_id AS group_id, id, success, completion_ms",
		"recent_model_request_samples", "model_name = ? AND kind = ?", []any{modelName, kind}, "id DESC")
	if err != nil {
		return nil, err
	}
	samplesByGroup := make(map[string][]RecentModelRequestSample, len(groups))
	for _, row := range rows {
		group := performanceGroupForRow(identities, row.GroupID, row.Group)
		if group == "" {
			continue
		}
		samplesByGroup[group] = append(samplesByGroup[group], RecentModelRequestSample{
			Id: row.ID, Success: row.Success, CompletionMs: row.CompletionMs,
		})
	}
	results := make([]RecentGroupPerformance, 0, len(samplesByGroup))
	for _, group := range groups {
		samples := samplesByGroup[group]
		sort.Slice(samples, func(i, j int) bool { return samples[i].Id > samples[j].Id })
		if len(samples) > recentModelPerformanceLimit {
			samples = samples[:recentModelPerformanceLimit]
		}
		if len(samples) > 0 {
			results = append(results, summarizeRecentPerformance(group, samples))
		}
	}
	return results, nil
}

func GetRecentTaskPerformance(modelName string, groups []string) ([]RecentGroupPerformance, error) {
	type taskRow struct {
		Group      string `gorm:"column:group_value"`
		GroupID    string `gorm:"column:group_id"`
		ID         int64
		Status     TaskStatus
		SubmitTime int64
		FinishTime int64
	}
	identities, err := GetPerformanceGroupIdentities(groups)
	if err != nil {
		return nil, err
	}
	tasks, err := queryRecentRowsByGroupIdentity[taskRow](identities,
		"model_name, "+commonGroupCol+" AS group_value, group_identifier_id AS group_id, id, status, submit_time, finish_time",
		"tasks", "model_name = ? AND status IN (?, ?) AND finish_time > 0",
		[]any{modelName, TaskStatusSuccess, TaskStatusFailure}, "finish_time DESC, id DESC")
	if err != nil {
		return nil, err
	}
	tasksByGroup := make(map[string][]taskRow, len(groups))
	for _, task := range tasks {
		group := performanceGroupForRow(identities, task.GroupID, task.Group)
		if group != "" {
			tasksByGroup[group] = append(tasksByGroup[group], task)
		}
	}
	results := make([]RecentGroupPerformance, 0, len(tasksByGroup))
	for _, group := range groups {
		groupTasks := tasksByGroup[group]
		sort.Slice(groupTasks, func(i, j int) bool {
			if groupTasks[i].FinishTime == groupTasks[j].FinishTime {
				return groupTasks[i].ID > groupTasks[j].ID
			}
			return groupTasks[i].FinishTime > groupTasks[j].FinishTime
		})
		if len(groupTasks) > recentModelPerformanceLimit {
			groupTasks = groupTasks[:recentModelPerformanceLimit]
		}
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

func performanceGroupForRow(identities []PerformanceGroupIdentity, groupID, legacyName string) string {
	for _, identity := range identities {
		if identity.ID != "" && identity.ID == groupID {
			return identity.Names[0]
		}
		if groupID == "" {
			for _, name := range identity.Names {
				if name == legacyName {
					return identity.Names[0]
				}
			}
		}
	}
	return ""
}

// queryRecentRowsByGroup runs bounded, indexed per-group scans in batches. A
// plain window-function query would rank every historical task for a model
// before discarding all but 100 rows per group; these LIMIT subqueries let the
// composite indexes stop each group scan as soon as the sample is full.
func queryRecentRowsByGroupIdentity[T any](identities []PerformanceGroupIdentity, selectColumns, table, baseWhere string, baseArgs []any, orderBy string) ([]T, error) {
	if len(identities) == 0 {
		return nil, nil
	}
	const groupsPerQuery = 30 // Each group may have an ID scan and a legacy-name scan.
	results := make([]T, 0, len(identities)*recentModelPerformanceLimit)
	for start := 0; start < len(identities); start += groupsPerQuery {
		end := start + groupsPerQuery
		if end > len(identities) {
			end = len(identities)
		}
		branches := make([]string, 0, (end-start)*2)
		args := make([]any, 0, (end-start)*(len(baseArgs)+4))
		branchIndex := 0
		for _, identity := range identities[start:end] {
			if identity.ID != "" {
				where := baseWhere + " AND group_identifier_id = ?"
				branchArgs := append([]any(nil), baseArgs...)
				branchArgs = append(branchArgs, identity.ID, recentModelPerformanceLimit)
				branches = append(branches, "SELECT * FROM (SELECT "+selectColumns+" FROM "+table+" WHERE "+where+" ORDER BY "+orderBy+" LIMIT ?) AS recent_group_"+strconv.Itoa(branchIndex))
				args = append(args, branchArgs...)
				branchIndex++
			}
			if len(identity.Names) > 0 {
				placeholders := strings.TrimSuffix(strings.Repeat("?,", len(identity.Names)), ",")
				where := baseWhere + " AND " + commonGroupCol + " IN (" + placeholders + ") AND (group_identifier_id = '' OR group_identifier_id IS NULL)"
				branchArgs := append([]any(nil), baseArgs...)
				for _, name := range identity.Names {
					branchArgs = append(branchArgs, name)
				}
				branchArgs = append(branchArgs, recentModelPerformanceLimit)
				branches = append(branches, "SELECT * FROM (SELECT "+selectColumns+" FROM "+table+" WHERE "+where+" ORDER BY "+orderBy+" LIMIT ?) AS recent_group_"+strconv.Itoa(branchIndex))
				args = append(args, branchArgs...)
				branchIndex++
			}
		}
		if len(branches) == 0 {
			continue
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
