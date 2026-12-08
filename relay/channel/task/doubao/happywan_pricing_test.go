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
		{model: "happywan", base: 33, prices: []float64{33, 28, 25}},
		{model: "happywan-prime", base: 49, prices: []float64{49, 42, 38}},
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

func TestSeedanceHigherResolutionPricingUnchanged(t *testing.T) {
	for _, test := range []struct {
		model      string
		base       float64
		resolution string
		without    float64
		with       float64
	}{
		{"doubao-seedance-2-0-260128", 46, "1080p", 51, 31},
		{"doubao-seedance-2-0-260128", 46, "4k", 26, 16},
		{"doubao-seedance-2-5-260628", 70, "1080p", 77, 46},
		{"doubao-seedance-2-5-260628", 70, "4k", 31, 19},
		{"doubao-seedance-2-5-flash-261115", 46, "1080p", 51, 31},
	} {
		t.Run(test.model+"/"+test.resolution, func(t *testing.T) {
			for _, hasVideo := range []bool{false, true} {
				price := test.without
				if hasVideo {
					price = test.with
				}
				ratio, ok := GetVideoInputRatio(test.model, test.resolution, hasVideo)
				require.True(t, ok)
				assert.InDelta(t, price/test.base, ratio, 1e-9)
			}
			var found bool
			for _, tier := range GetVideoOutputPricing(test.model) {
				if tier.Resolution == test.resolution {
					found = true
					assert.InDelta(t, test.without/test.base, tier.WithoutVideoRatio, 1e-9)
					assert.InDelta(t, test.with/test.base, tier.WithVideoRatio, 1e-9)
				}
			}
			assert.True(t, found)
		})
	}
}

func TestHappyWanConfigured480pPriceProducesExpectedCharges(t *testing.T) {
	// Regression for the reported bills: configured price 33 RMB/1M, group 0.55.
	for _, test := range []struct {
		resolution string
		tokens     int
		preCharge  float64
		final      float64
	}{
		{"480p", 58446, 9.075, 1.0607949},
		{"720p", 176400, 7.7, 2.71656},
		{"1080p", 396900, 6.875, 5.457375},
	} {
		t.Run(test.resolution, func(t *testing.T) {
			for _, hasVideo := range []bool{false, true} {
				ratio, ok := GetVideoInputRatio("happywan", test.resolution, hasVideo)
				require.True(t, ok)
				assert.InDelta(t, test.preCharge, 500000.0/1e6*33*0.55*ratio, 1e-9)
				assert.InDelta(t, test.final, float64(test.tokens)/1e6*33*0.55*ratio, 1e-9)
			}
		})
	}
}

func TestVideoPricingResolutionFallbackCompatibility(t *testing.T) {
	for _, model := range []string{"happywan", "happywan-prime", "doubao-seedance-2-0-260128"} {
		for _, hasVideo := range []bool{false, true} {
			want, ok := GetVideoInputRatio(model, "720p", hasVideo)
			require.True(t, ok)
			for _, resolution := range []string{"", "unknown", " 720P "} {
				ratio, ok := GetVideoInputRatio(model, resolution, hasVideo)
				require.True(t, ok)
				assert.Equal(t, want, ratio)
			}
		}
	}
	for _, model := range []string{"happywan", "doubao-seedance-2-0-fast-260128"} {
		ratio, ok := GetVideoInputRatio(model, "4k", true)
		require.True(t, ok)
		assert.Equal(t, 1.0, ratio)
	}
	_, ok := GetVideoInputRatio("unknown", "480p", false)
	assert.False(t, ok)
	assert.Nil(t, GetVideoOutputPricing("unknown"))
}
