package doubao

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHappyWanPricingMatchesBillingAndCatalog(t *testing.T) {
	for _, test := range []struct {
		model  string
		base   float64
		prices []float64
	}{
		{model: "happywan", base: 28, prices: []float64{33, 28, 25}},
		{model: "happywan-prime", base: 42, prices: []float64{49, 42, 38}},
	} {
		t.Run(test.model, func(t *testing.T) {
			tiers := GetVideoOutputPricing(test.model)
			require.Len(t, tiers, 3)
			for i, resolution := range []string{"480p", "720p", "1080p"} {
				assert.Equal(t, resolution, tiers[i].Resolution)
				assert.True(t, tiers[i].WithoutVideoSet)
				assert.True(t, tiers[i].WithVideoSet)
				assert.InDelta(t, test.prices[i], tiers[i].WithoutVideoRatio*test.base, 1e-9)
				assert.InDelta(t, test.prices[i], tiers[i].WithVideoRatio*test.base, 1e-9)
				for _, hasVideo := range []bool{false, true} {
					ratio, ok := GetVideoInputRatio(test.model, resolution, hasVideo)
					require.True(t, ok)
					assert.InDelta(t, test.prices[i], ratio*test.base, 1e-9)
				}
			}
		})
	}
}

func TestSeedance480pKeeps720pReferenceVideoPricing(t *testing.T) {
	for _, test := range []struct {
		model     string
		base      float64
		withVideo float64
	}{
		{model: "doubao-seedance-2-0-260128", base: 46, withVideo: 28},
		{model: "doubao-seedance-2-0-fast-260128", base: 37, withVideo: 22},
		{model: "doubao-seedance-2-0-mini-260615", base: 23, withVideo: 14},
		{model: "doubao-seedance-2-5-260628", base: 70, withVideo: 42},
		{model: "doubao-seedance-2-5-flash-261115", base: 46, withVideo: 28},
	} {
		t.Run(test.model, func(t *testing.T) {
			tiers := GetVideoOutputPricing(test.model)
			require.GreaterOrEqual(t, len(tiers), 2)
			for i, resolution := range []string{"480p", "720p"} {
				assert.Equal(t, resolution, tiers[i].Resolution)
				assert.True(t, tiers[i].WithoutVideoSet)
				assert.True(t, tiers[i].WithVideoSet)
				assert.Equal(t, 1.0, tiers[i].WithoutVideoRatio)
				assert.InDelta(t, test.withVideo/test.base, tiers[i].WithVideoRatio, 1e-9)
				for _, hasVideo := range []bool{false, true} {
					want := 1.0
					if hasVideo {
						want = test.withVideo / test.base
					}
					ratio, ok := GetVideoInputRatio(test.model, resolution, hasVideo)
					require.True(t, ok)
					assert.InDelta(t, want, ratio, 1e-9)
				}
			}
		})
	}
}
