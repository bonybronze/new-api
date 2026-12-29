package model

import (
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestRecentPerformanceSurvivesPricingGroupRename(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:recent-performance-rename-test?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	previousDB := DB
	DB = db
	t.Cleanup(func() { DB = previousDB })
	require.NoError(t, db.AutoMigrate(&GroupIdentifier{}, &GroupIdentifierAlias{}, &Task{}, &RecentModelRequestSample{}))

	groupID, err := EnsureGroupIdentifier(GroupIdentifierPricing, "pricing-old")
	require.NoError(t, err)
	// Records created before the stable-ID rollout have only the old group name.
	require.NoError(t, db.Create(&Task{
		ModelName: "video-model", Group: "pricing-old", Status: TaskStatusSuccess,
		SubmitTime: 100, FinishTime: 110,
	}).Error)
	require.NoError(t, db.Create(&RecentModelRequestSample{
		ModelName: "image-model", Kind: "image", Group: "pricing-old", Success: true, CompletionMs: 250,
	}).Error)

	require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
		return renameGroupIdentifier(tx, GroupIdentifierPricing, "pricing-old", "pricing-new")
	}))

	// New records use the stable group ID and are combined with legacy-name rows.
	require.NoError(t, db.Create(&Task{
		ModelName: "video-model", Group: "pricing-new", GroupID: groupID, Status: TaskStatusFailure,
		SubmitTime: 200, FinishTime: 220,
	}).Error)
	require.NoError(t, db.Create(&RecentModelRequestSample{
		ModelName: "image-model", Kind: "image", Group: "pricing-new", GroupID: groupID,
		Success: true, CompletionMs: 350,
	}).Error)

	taskPerformance, err := GetRecentTaskPerformance("video-model", []string{"pricing-new"})
	require.NoError(t, err)
	require.Len(t, taskPerformance, 1)
	require.Equal(t, 2, taskPerformance[0].SampleCount)
	require.Equal(t, 50.0, taskPerformance[0].SuccessRate)

	imagePerformance, err := GetRecentGenerationPerformance("image-model", "image", []string{"pricing-new"})
	require.NoError(t, err)
	require.Len(t, imagePerformance, 1)
	require.Equal(t, 2, imagePerformance[0].SampleCount)
	require.Equal(t, 100.0, imagePerformance[0].SuccessRate)
}
