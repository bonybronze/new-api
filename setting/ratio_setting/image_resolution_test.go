package ratio_setting

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestImageResolutionPricingNormalizesTierCaseAndReplacesMap(t *testing.T) {
	require.NoError(t, UpdateImageResolutionPricingByJSONString(`{"test-image":{"1k":0.04,"2K":0.08}}`))
	price, matched, configured := GetImageResolutionPrice("test-image", "1K")
	require.True(t, configured)
	require.True(t, matched)
	require.Equal(t, 0.04, price)

	require.NoError(t, UpdateImageResolutionPricingByJSONString(`{"other-image":{"4k":0.2}}`))
	_, _, configured = GetImageResolutionPrice("test-image", "1K")
	require.False(t, configured)
}

func TestImageResolutionPricingRejectsUnsupportedTierAndNegativePrice(t *testing.T) {
	require.Error(t, UpdateImageResolutionPricingByJSONString(`{"test-image":{"1024x1024":0.04}}`))
	require.Error(t, UpdateImageResolutionPricingByJSONString(`{"test-image":{"2K":-0.01}}`))
}
