package controller

import (
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/constant"
)

const (
	resolutionDoubao      = "doubao_video"
	resolutionHappyWan    = "happywan"
	resolutionOpenAIVideo = "openai_video"
	resolutionImage       = "image"
)

func resolutionHeight(label string) int {
	label = strings.ToLower(strings.TrimSpace(label))
	if width, height, ok := strings.Cut(label, "x"); ok {
		w, wErr := strconv.Atoi(width)
		h, hErr := strconv.Atoi(height)
		if wErr == nil && hErr == nil && w > 0 && h > 0 {
			return min(w, h)
		}
		return 0
	}
	if len(label) < 2 {
		return 0
	}
	value, err := strconv.Atoi(label[:len(label)-1])
	if err != nil || value <= 0 || value > 100000 {
		return 0
	}
	switch label[len(label)-1] {
	case 'p':
		return value
	case 'k':
		// Compare K labels on the UHD scale, where 4K is 2160p.
		return value * 540
	}
	return 0
}

type modelResolutionTiers map[string][]string

func (item pricingResponseModel) resolutionTiers() modelResolutionTiers {
	tiers := modelResolutionTiers{}
	for _, tier := range item.DoubaoVideoOutputPricing {
		tiers[resolutionDoubao] = append(tiers[resolutionDoubao], tier.Resolution)
	}
	if item.HappyWanPricing != nil {
		tiers[resolutionHappyWan] = slices.Collect(maps.Keys(item.HappyWanPricing.Resolutions))
	}
	tiers[resolutionOpenAIVideo] = slices.Collect(maps.Keys(item.OpenAIVideoResolutionPricing))
	tiers[resolutionImage] = slices.Collect(maps.Keys(item.ImageResolutionPricing))
	return tiers
}

func (tiers modelResolutionTiers) lowestResolutions() map[string]string {
	lowest := make(map[string]string)
	for source, labels := range tiers {
		if len(labels) < 2 {
			continue
		}
		minHeight, tied := 0, false
		var minLabel string
		for _, label := range labels {
			height := resolutionHeight(label)
			if height == 0 {
				minLabel = ""
				break
			}
			if minHeight == 0 || height < minHeight {
				minHeight, minLabel, tied = height, label, false
			} else if height == minHeight {
				tied = true
			}
		}
		if minLabel != "" && !tied {
			lowest[source] = minLabel
		}
	}
	return lowest
}

func (item pricingResponseModel) groupResolutions(group string, filterLowest bool) []string {
	types := item.GroupChannelTypes[group]
	tiers := item.resolutionTiers()
	openAI := slices.Contains(types, constant.ChannelTypeOpenAI) || slices.Contains(types, constant.ChannelTypeSora)
	happyWan := slices.Contains(types, constant.ChannelTypeHappyWan)
	doubao := slices.Contains(types, constant.ChannelTypeVolcEngine) || slices.Contains(types, constant.ChannelTypeDoubaoVideo)
	if openAI || happyWan || doubao {
		if !openAI {
			delete(tiers, resolutionOpenAIVideo)
		}
		if !happyWan {
			delete(tiers, resolutionHappyWan)
		}
		if !doubao {
			delete(tiers, resolutionDoubao)
		}
	}
	labels := make(map[string]struct{})
	for source, resolutions := range tiers {
		for _, label := range resolutions {
			if !filterLowest || label != item.LowestResolutions[source] {
				labels[strings.ToLower(label)] = struct{}{}
			}
		}
	}
	return slices.SortedFunc(maps.Keys(labels), func(a, b string) int {
		if diff := resolutionHeight(a) - resolutionHeight(b); diff != 0 {
			return diff
		}
		return strings.Compare(a, b)
	})
}
