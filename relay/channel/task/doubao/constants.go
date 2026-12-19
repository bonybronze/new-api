package doubao

import "strings"

var ModelList = []string{
	"happywan",
	"happywan-prime",
	"doubao-seedance-1-0-pro-250528",
	"doubao-seedance-1-0-lite-t2v",
	"doubao-seedance-1-0-lite-i2v",
	"doubao-seedance-1-5-pro-251215",
	"doubao-seedance-2-0-260128",
	"doubao-seedance-2-0-fast-260128",
	"doubao-seedance-2-0-mini-260615",
	"doubao-seedance-2-5-260628",
	"doubao-seedance-2-5-flash-261115",
	"doubao-seedance-2-6-261215",
	"doubao-seedance-2-6-flash-261215",
}

var ChannelName = "doubao-video"

// videoPriceKey identifies an explicit output resolution and reference-video mode.
type videoPriceKey struct {
	resolution string
	hasVideo   bool
}

// videoPriceTable stores RMB prices per million billing tokens. Every model's
// configured ModelRatio must correspond to its lowest supported resolution price
// without reference video. Both task billing and the pricing catalog divide by
// that same base price.
// HappyWan prices use the agreed 24 FPS conversion rounded up; the upstream
// already weights prime input seconds by 0.6 in usage.total_tokens.
var videoPriceTable = map[string]map[videoPriceKey]float64{
	"happywan": {
		{resolution: "480p", hasVideo: false}:  33.0,
		{resolution: "480p", hasVideo: true}:   33.0,
		{resolution: "720p", hasVideo: false}:  28.0,
		{resolution: "720p", hasVideo: true}:   28.0,
		{resolution: "1080p", hasVideo: false}: 25.0,
		{resolution: "1080p", hasVideo: true}:  25.0,
	},
	"happywan-prime": {
		{resolution: "480p", hasVideo: false}:  49.0,
		{resolution: "480p", hasVideo: true}:   49.0,
		{resolution: "720p", hasVideo: false}:  42.0,
		{resolution: "720p", hasVideo: true}:   42.0,
		{resolution: "1080p", hasVideo: false}: 38.0,
		{resolution: "1080p", hasVideo: true}:  38.0,
	},
	"doubao-seedance-2-0-260128": {
		{resolution: "480p", hasVideo: false}:  46.0,
		{resolution: "480p", hasVideo: true}:   28.0,
		{resolution: "720p", hasVideo: false}:  46.0,
		{resolution: "720p", hasVideo: true}:   28.0,
		{resolution: "1080p", hasVideo: false}: 51.0,
		{resolution: "1080p", hasVideo: true}:  31.0,
		{resolution: "4k", hasVideo: false}:    26.0,
		{resolution: "4k", hasVideo: true}:     16.0,
	},
	"doubao-seedance-2-0-fast-260128": {
		{resolution: "480p", hasVideo: false}: 37.0,
		{resolution: "480p", hasVideo: true}:  22.0,
		{resolution: "720p", hasVideo: false}: 37.0,
		{resolution: "720p", hasVideo: true}:  22.0,
	},
	"doubao-seedance-2-0-mini-260615": {
		{resolution: "480p", hasVideo: false}: 23.0,
		{resolution: "480p", hasVideo: true}:  14.0,
		{resolution: "720p", hasVideo: false}: 23.0,
		{resolution: "720p", hasVideo: true}:  14.0,
	},
	"doubao-seedance-2-5-260628": {
		{resolution: "480p", hasVideo: false}:  70.0,
		{resolution: "480p", hasVideo: true}:   42.0,
		{resolution: "720p", hasVideo: false}:  70.0,
		{resolution: "720p", hasVideo: true}:   42.0,
		{resolution: "1080p", hasVideo: false}: 77.0,
		{resolution: "1080p", hasVideo: true}:  46.0,
		{resolution: "4k", hasVideo: false}:    31.0,
		{resolution: "4k", hasVideo: true}:     19.0,
	},
	"doubao-seedance-2-5-flash-261115": {
		{resolution: "480p", hasVideo: false}:  46.0,
		{resolution: "480p", hasVideo: true}:   28.0,
		{resolution: "720p", hasVideo: false}:  46.0,
		{resolution: "720p", hasVideo: true}:   28.0,
		{resolution: "1080p", hasVideo: false}: 51.0,
		{resolution: "1080p", hasVideo: true}:  31.0,
	},
	"doubao-seedance-2-6-261215": {
		{resolution: "720p", hasVideo: false}:  70.0,
		{resolution: "720p", hasVideo: true}:   42.0,
		{resolution: "1080p", hasVideo: false}: 77.0,
		{resolution: "1080p", hasVideo: true}:  46.0,
		{resolution: "4k", hasVideo: false}:    31.0,
		{resolution: "4k", hasVideo: true}:     19.0,
	},
	"doubao-seedance-2-6-flash-261215": {
		{resolution: "720p", hasVideo: false}:  46.0,
		{resolution: "720p", hasVideo: true}:   28.0,
		{resolution: "1080p", hasVideo: false}: 51.0,
		{resolution: "1080p", hasVideo: true}:  31.0,
	},
}

func videoBasePrice(prices map[videoPriceKey]float64) float64 {
	for _, resolution := range []string{"480p", "720p", "1080p", "4k"} {
		if price := prices[videoPriceKey{resolution: resolution}]; price > 0 {
			return price
		}
	}
	return 0
}

// GetVideoInputRatio returns the resolution/reference price relative to the
// model's lowest supported resolution. The bool reports whether the model has a price table.
func GetVideoInputRatio(modelName, resolution string, hasVideo bool) (float64, bool) {
	prices, ok := videoPriceTable[modelName]
	base := videoBasePrice(prices)
	if !ok || base <= 0 {
		return 0, false
	}
	res := strings.ToLower(strings.TrimSpace(resolution))
	switch res {
	case "480p", "720p", "1080p", "4k":
	default:
		// Preserve the existing 720p fallback for omitted/unrecognized resolutions.
		res = "720p"
	}
	price, ok := prices[videoPriceKey{resolution: res, hasVideo: hasVideo}]
	if !ok {
		// Unsupported combinations retain the existing base-price fallback;
		// resolution validation remains the upstream provider's responsibility.
		return 1.0, true
	}
	return price / base, true
}

// VideoOutputPricingTier exposes the relative output-price multipliers used by
// the Doubao video task billing table. The base price is the model's configured
// input price; task billing treats it as the output-token price.
type VideoOutputPricingTier struct {
	Resolution        string  `json:"resolution"`
	WithoutVideoRatio float64 `json:"without_video_ratio"`
	WithVideoRatio    float64 `json:"with_video_ratio"`
	WithoutVideoSet   bool    `json:"without_video_configured"`
	WithVideoSet      bool    `json:"with_video_configured"`
}

// GetSeedanceLowestResolution identifies the seven models covered by the group display option.
func GetSeedanceLowestResolution(modelName string) string {
	switch modelName {
	case "doubao-seedance-2-0-260128",
		"doubao-seedance-2-0-fast-260128",
		"doubao-seedance-2-0-mini-260615",
		"doubao-seedance-2-5-260628",
		"doubao-seedance-2-5-flash-261115",
		"doubao-seedance-2-6-261215",
		"doubao-seedance-2-6-flash-261215":
		if tiers := GetVideoOutputPricing(modelName); len(tiers) > 0 {
			return tiers[0].Resolution
		}
	}
	return ""
}

func GetVideoResolutions(modelName string, filterLowest bool) []string {
	tiers := GetVideoOutputPricing(modelName)
	if len(tiers) == 0 {
		return nil
	}
	if filterLowest && tiers[0].Resolution == GetSeedanceLowestResolution(modelName) {
		tiers = tiers[1:]
	}
	resolutions := make([]string, 0, len(tiers))
	for _, tier := range tiers {
		resolutions = append(resolutions, tier.Resolution)
	}
	return resolutions
}

// GetVideoOutputPricing exposes exactly the configured resolution tiers,
// using the same lowest-supported-resolution base as task pre-charge and completion settlement.
func GetVideoOutputPricing(modelName string) []VideoOutputPricingTier {
	prices, ok := videoPriceTable[modelName]
	if !ok {
		return nil
	}
	base := videoBasePrice(prices)
	if base <= 0 {
		return nil
	}
	tiers := make([]VideoOutputPricingTier, 0, 4)
	for _, resolution := range []string{"480p", "720p", "1080p", "4k"} {
		withoutVideoPrice, withoutVideoSet := prices[videoPriceKey{resolution: resolution}]
		withVideoPrice, withVideoSet := prices[videoPriceKey{resolution: resolution, hasVideo: true}]
		if !withoutVideoSet && !withVideoSet {
			continue
		}
		if !withoutVideoSet {
			withoutVideoPrice = base
		}
		if !withVideoSet {
			withVideoPrice = base
		}
		tiers = append(tiers, VideoOutputPricingTier{
			Resolution:        resolution,
			WithoutVideoRatio: withoutVideoPrice / base,
			WithVideoRatio:    withVideoPrice / base,
			WithoutVideoSet:   withoutVideoSet,
			WithVideoSet:      withVideoSet,
		})
	}
	return tiers
}
