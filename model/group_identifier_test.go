package model

import (
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestGroupIdentifierSurvivesRenameAndIsNotReusedAfterDelete(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:group-identifier-test?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	previousDB := DB
	DB = db
	t.Cleanup(func() { DB = previousDB })
	require.NoError(t, db.AutoMigrate(&GroupIdentifier{}, &GroupIdentifierAlias{}))

	originalID, err := EnsureGroupIdentifier(GroupIdentifierPricing, "pricing-old")
	require.NoError(t, err)
	assert.Regexp(t, `^\d{4}$`, originalID)

	require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
		return renameGroupIdentifier(tx, GroupIdentifierPricing, "pricing-old", "pricing-renamed")
	}))
	renamedID, err := GetGroupIdentifier(GroupIdentifierPricing, "pricing-renamed")
	require.NoError(t, err)
	assert.Equal(t, originalID, renamedID)
	identities, err := GetPerformanceGroupIdentities([]string{"pricing-renamed"})
	require.NoError(t, err)
	require.Len(t, identities, 1)
	assert.Equal(t, originalID, identities[0].ID)
	assert.Equal(t, []string{"pricing-renamed", "pricing-old"}, identities[0].Names)

	require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
		return deactivateGroupIdentifier(tx, GroupIdentifierPricing, "pricing-renamed")
	}))
	_, err = ResolveGroupIdentifier(originalID)
	assert.Error(t, err)

	recreatedID, err := EnsureGroupIdentifier(GroupIdentifierPricing, "pricing-renamed")
	require.NoError(t, err)
	assert.NotEqual(t, originalID, recreatedID)
}
