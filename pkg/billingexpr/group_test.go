package billingexpr_test

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSelectiveGroupRatioSettlement(t *testing.T) {
	params := billingexpr.TokenParams{P: 1560, C: 1222, CR: 65280, Len: 66840}
	for _, tc := range []struct {
		name    string
		ratio   float64
		version int
		expr    string
		want    float64
	}{
		{"legacy GPT applies ratio to cache", 0.4, 1, `tier("base", p * 2 + c * 8 + cr * 0.039998) * 0.5`, 1550.706944},
		{"upstream cache exemption", 0.35, 2, `v2:tier("base", group(p * 2 + c * 8) + cr * 0.039998) * 0.5`, 1781.16736},
		{"downstream cache exemption", 0.4, 2, `v2:tier("base", group(p * 2 + c * 8) + cr * 0.039998) * 0.5`, 1942.36736},
		{"zero ratio still charges cache", 0, 2, `v2:tier("base", group(p * 2 + c * 8) + cr * 0.039998) * 0.5`, 652.76736},
		{"markup excludes cache too", 1.2, 2, `v2:tier("base", group(p * 2 + c * 8) + cr * 0.039998) * 0.5`, 4521.56736},
		{"v2 all charges grouped matches legacy", 0.4, 2, `v2:tier("base", group(p * 2 + c * 8 + cr * 0.039998)) * 0.5`, 1550.706944},
	} {
		t.Run(tc.name, func(t *testing.T) {
			snap := &billingexpr.BillingSnapshot{
				ExprString: tc.expr, ExprHash: billingexpr.ExprHashString(tc.expr),
				ExprVersion: tc.version, GroupRatio: tc.ratio, QuotaPerUnit: 500000,
				EstimatedTier: "base",
			}
			// A changed request context cannot override the frozen billing ratio.
			changedRatio := 99.0
			result, err := billingexpr.ComputeTieredQuotaWithRequest(snap, params, billingexpr.RequestInput{GroupRatio: &changedRatio})
			require.NoError(t, err)
			assert.InDelta(t, tc.want, result.ActualQuotaUnrounded, 0.000001)
			assert.Equal(t, billingexpr.QuotaRound(tc.want), result.ActualQuotaAfterGroup)
			assert.Equal(t, "base", result.MatchedTier)
			assert.False(t, result.CrossedTier)
		})
	}
}

func TestSelectiveGroupRatioCacheWritesAndTiers(t *testing.T) {
	expr := `v2:len > 200000 ? tier("long", group(p * 4 + c * 16) + cr * 0.08 + cc * 0.034 + cc1h * 0.05) : tier("base", group(p * 2 + c * 8) + cr * 0.04 + cc * 0.017 + cc1h * 0.025)`
	snap := &billingexpr.BillingSnapshot{
		ExprString: expr, ExprHash: billingexpr.ExprHashString(expr), ExprVersion: 2,
		GroupRatio: 0, QuotaPerUnit: 1000000, EstimatedTier: "base",
	}
	result, err := billingexpr.ComputeTieredQuota(snap, billingexpr.TokenParams{Len: 300000, CR: 200000, CC: 20000, CC1h: 10000})
	require.NoError(t, err)
	assert.Equal(t, "long", result.MatchedTier)
	assert.True(t, result.CrossedTier)
	assert.Equal(t, 17180, result.ActualQuotaAfterGroup)

	// The opt-in function must never change the old expression language.
	_, _, err = billingexpr.RunExpr(`tier("base", group(p * 2))`, billingexpr.TokenParams{P: 100})
	require.Error(t, err)
}
