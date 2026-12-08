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
}

var ChannelName = "doubao-video"

// videoPriceKey 价格表的键：输出分辨率档、输入是否含视频。
// 零值分辨率为 720p 基准档；未单独配置 480p 时沿用基准档。
type videoPriceKey struct {
	is480p   bool
	is1080p  bool
	is4k     bool
	hasVideo bool
}

// videoPriceTable 各模型在不同 (输出分辨率档, 是否含视频输入) 下的单价（元/百万 token）。
// 其中零值键 {720p, 不含视频} 为基准价；管理员需将该人民币单价换算为 ModelRatio。
// 价格表仅提供 实际单价/基准价 作为 OtherRatio，不设置模型的绝对售价。
var videoPriceTable = map[string]map[videoPriceKey]float64{
	// HappyWan prices are rounded up from the 24 FPS token conversion:
	// 832x480, 1280x720, and 1920x1080. The upstream weights prime input
	// seconds by 0.6 before returning usage.total_tokens.
	"happywan": {
		{is480p: true, hasVideo: false}:  33.0,
		{is480p: true, hasVideo: true}:   33.0,
		{hasVideo: false}:                28.0,
		{hasVideo: true}:                 28.0,
		{is1080p: true, hasVideo: false}: 25.0,
		{is1080p: true, hasVideo: true}:  25.0,
	},
	"happywan-prime": {
		{is480p: true, hasVideo: false}:  49.0,
		{is480p: true, hasVideo: true}:   49.0,
		{hasVideo: false}:                42.0,
		{hasVideo: true}:                 42.0,
		{is1080p: true, hasVideo: false}: 38.0,
		{is1080p: true, hasVideo: true}:  38.0,
	},
	"doubao-seedance-2-0-260128": {
		{hasVideo: false}:                46.0,
		{hasVideo: true}:                 28.0,
		{is1080p: true, hasVideo: false}: 51.0,
		{is1080p: true, hasVideo: true}:  31.0,
		{is4k: true, hasVideo: false}:    26.0,
		{is4k: true, hasVideo: true}:     16.0,
	},
	"doubao-seedance-2-0-fast-260128": {
		{hasVideo: false}: 37.0,
		{hasVideo: true}:  22.0,
	},
	"doubao-seedance-2-0-mini-260615": {
		{hasVideo: false}: 23.0,
		{hasVideo: true}:  14.0,
	},
	"doubao-seedance-2-5-260628": {
		{hasVideo: false}:                70.0,
		{hasVideo: true}:                 42.0,
		{is1080p: true, hasVideo: false}: 77.0,
		{is1080p: true, hasVideo: true}:  46.0,
		{is4k: true, hasVideo: false}:    31.0,
		{is4k: true, hasVideo: true}:     19.0,
	},
	"doubao-seedance-2-5-flash-261115": {
		{hasVideo: false}:                46.0,
		{hasVideo: true}:                 28.0,
		{is1080p: true, hasVideo: false}: 51.0,
		{is1080p: true, hasVideo: true}:  31.0,
	},
}

// GetVideoInputRatio 返回指定模型在给定输出分辨率/是否含视频输入下，相对基准价的计费倍率。
// 第二个返回值表示该模型是否配置了价格表；倍率为 1.0 时调用方可忽略该 OtherRatio。
func GetVideoInputRatio(modelName, resolution string, hasVideo bool) (float64, bool) {
	prices, ok := videoPriceTable[modelName]
	base := prices[videoPriceKey{}] // 零值键 = {720p, 不含视频} 基准价
	if !ok || base <= 0 {
		return 0, false
	}
	res := strings.ToLower(strings.TrimSpace(resolution))
	price, ok := prices[videoPriceKey{is480p: res == "480p", is1080p: res == "1080p", is4k: res == "4k", hasVideo: hasVideo}]
	if !ok && res == "480p" {
		price, ok = prices[videoPriceKey{hasVideo: hasVideo}]
	}
	if !ok {
		// 未配置的组合（如 fast 无 1080p/4k，上游会自行报错）按基准价计费即可。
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

// GetVideoOutputPricing returns the resolution price multipliers for models
// with an explicit price table. 480p falls back to 720p unless priced separately.
func GetVideoOutputPricing(modelName string) []VideoOutputPricingTier {
	prices, ok := videoPriceTable[modelName]
	if !ok {
		return nil
	}
	base := prices[videoPriceKey{}]
	if base <= 0 {
		return nil
	}

	resolutions := []struct {
		name string
		key  videoPriceKey
	}{
		{name: "480p", key: videoPriceKey{is480p: true}},
		{name: "720p"},
		{name: "1080p", key: videoPriceKey{is1080p: true}},
		{name: "4k", key: videoPriceKey{is4k: true}},
	}
	tiers := make([]VideoOutputPricingTier, 0, len(resolutions))
	for _, resolution := range resolutions {
		withoutVideoKey := resolution.key
		withVideoKey := resolution.key
		withVideoKey.hasVideo = true
		withoutVideoPrice, withoutVideoSet := prices[withoutVideoKey]
		withVideoPrice, withVideoSet := prices[withVideoKey]
		if resolution.name == "480p" {
			if !withoutVideoSet {
				withoutVideoPrice, withoutVideoSet = prices[videoPriceKey{}]
			}
			if !withVideoSet {
				withVideoPrice, withVideoSet = prices[videoPriceKey{hasVideo: true}]
			}
		}
		if resolution.name != "480p" && resolution.name != "720p" && !withoutVideoSet && !withVideoSet {
			continue
		}
		if !withoutVideoSet {
			withoutVideoPrice = base
		}
		if !withVideoSet {
			withVideoPrice = base
		}
		tiers = append(tiers, VideoOutputPricingTier{
			Resolution:        resolution.name,
			WithoutVideoRatio: withoutVideoPrice / base,
			WithVideoRatio:    withVideoPrice / base,
			WithoutVideoSet:   withoutVideoSet,
			WithVideoSet:      withVideoSet,
		})
	}
	return tiers
}
