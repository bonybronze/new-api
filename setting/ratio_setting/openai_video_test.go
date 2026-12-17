package ratio_setting

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestOpenAIVideoPricingValidationAndIsolation(t *testing.T) {
	saved := OpenAIVideoResolutionPricing2JSONString()
	t.Cleanup(func() { require.NoError(t, UpdateOpenAIVideoResolutionPricingByJSONString(saved)) })
	require.NoError(t, UpdateOpenAIVideoResolutionPricingByJSONString(`{"video":{"480P":0,"1080p":0.123456}}`))
	prices, ok := GetOpenAIVideoResolutionPricing("video")
	require.True(t, ok)
	require.Equal(t, 0.123456, prices["1080p"])
	require.Contains(t, prices, "480p")
	prices["1080p"] = 99
	copyPrices, _ := GetOpenAIVideoResolutionPricing("video")
	require.Equal(t, 0.123456, copyPrices["1080p"])
	for _, invalid := range []string{
		`{"video":{"480p":-0.1}}`, `{"video":{"480P":0.1,"480p":0.2}}`,
		`{"video":{}}`, `{" ":{"480p":0.1}}`, `{"video":{"480/720p":0.1}}`,
		`{"video":{"480p":null}}`,
	} {
		require.Error(t, UpdateOpenAIVideoResolutionPricingByJSONString(invalid), invalid)
	}
	require.NoError(t, UpdateOpenAIVideoResolutionPricingByJSONString(`{}`))
	_, ok = GetOpenAIVideoResolutionPricing("video")
	require.False(t, ok)
}
