package service

import (
	"testing"

	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/stretchr/testify/require"
)

func TestOpenAI12hTieredBillingCompatibility(t *testing.T) {
	expression := `len <= 272000 ? tier("standard", p * 8 + c * 40 + cr * 0.4 + cc * 10 + cc12h * 20) : tier("long_context", p * 16 + c * 60 + cr * 0.8 + cc * 20 + cc12h * 40)`
	usage := dto.Usage{PromptTokens: 12000, PromptTokensDetails: dto.InputTokenDetails{
		CachedTokens: 4000, CacheWriteTokens: 7000,
		CacheWriteTokensDetails: &dto.CacheWriteTokenDetails{TTL30mTokens: 3000, TTL12hTokens: 4000},
	}}
	params := BuildTieredTokenParams(&usage, false, billingexpr.UsedVars(expression))
	require.Equal(t, float64(1000), params.P)
	require.Equal(t, float64(3000), params.CC)
	require.Equal(t, float64(4000), params.CC12h)
	cost, trace, err := billingexpr.RunExpr(expression, params)
	require.NoError(t, err)
	require.Equal(t, float64(119600), cost)
	require.Equal(t, "standard", trace.MatchedTier)
	snapshot := &billingexpr.BillingSnapshot{ExprString: expression, ExprHash: billingexpr.ExprHashString(expression), ExprVersion: 1, GroupRatio: 0.55, QuotaPerUnit: 500000}
	settled, err := billingexpr.ComputeTieredQuota(snapshot, params)
	require.NoError(t, err)
	require.Equal(t, 32890, settled.ActualQuotaAfterGroup)

	for _, input := range []int{272000, 272001} {
		usage.PromptTokens = input
		params = BuildTieredTokenParams(&usage, false, billingexpr.UsedVars(expression))
		require.Equal(t, float64(input), params.Len)
		_, trace, err = billingexpr.RunExpr(expression, params)
		require.NoError(t, err)
		expected := "standard"
		if input > 272000 {
			expected = "long_context"
		}
		require.Equal(t, expected, trace.MatchedTier)
	}
	// Native writes do not silently change an existing expression's charges.
	usage.PromptTokens = 12000
	usage.PromptTokensDetails.CachedCreationTokens = 500
	legacy := BuildTieredTokenParams(&usage, false, map[string]bool{"cc": true, "cr": true})
	require.Equal(t, float64(7500), legacy.P)
	require.Equal(t, float64(500), legacy.CC)
	require.Zero(t, legacy.CC12h)
	// Claude retains its existing TTL normalization, even with the new variable.
	usage.UsageSemantic = "anthropic"
	usage.ClaudeCacheCreation5mTokens = 30
	usage.ClaudeCacheCreation1hTokens = 20
	claude := BuildTieredTokenParams(&usage, true, billingexpr.UsedVars(expression))
	require.Equal(t, float64(12000), claude.P)
	require.Equal(t, float64(30), claude.CC)
	require.Equal(t, float64(20), claude.CC1h)
	require.Zero(t, claude.CC12h)
}
