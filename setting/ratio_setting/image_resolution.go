package ratio_setting

import (
	"fmt"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

const ImageResolutionPricingOption = "ImageResolutionPricing"

// ImageResolutionPricing maps model names to per-image prices by resolution tier.
type ImageResolutionPricing map[string]map[string]float64

var imageResolutionPricing = ImageResolutionPricing{}
var imageResolutionPricingMu sync.RWMutex

func ImageResolutionPricing2JSONString() string {
	imageResolutionPricingMu.RLock()
	defer imageResolutionPricingMu.RUnlock()
	b, _ := common.Marshal(imageResolutionPricing)
	return string(b)
}

func UpdateImageResolutionPricingByJSONString(value string) error {
	next := ImageResolutionPricing{}
	if value != "" {
		if err := common.UnmarshalJsonStr(value, &next); err != nil {
			return err
		}
	}
	parsed := next
	next = ImageResolutionPricing{}
	for modelName, prices := range parsed {
		modelName = strings.TrimSpace(modelName)
		if modelName == "" {
			return fmt.Errorf("image resolution pricing model name is required")
		}
		canonical := make(map[string]float64, len(prices))
		for resolution, price := range prices {
			resolution = strings.ToUpper(strings.TrimSpace(resolution))
			if resolution != "1K" && resolution != "2K" && resolution != "3K" && resolution != "4K" && resolution != "8K" {
				return fmt.Errorf("unsupported image resolution %q for model %s", resolution, modelName)
			}
			if price < 0 {
				return fmt.Errorf("image resolution price cannot be negative for model %s resolution %s", modelName, resolution)
			}
			if _, exists := canonical[resolution]; exists {
				return fmt.Errorf("duplicate image resolution tier %s for model %s", resolution, modelName)
			}
			canonical[resolution] = price
		}
		next[modelName] = canonical
	}
	imageResolutionPricingMu.Lock()
	imageResolutionPricing = next
	imageResolutionPricingMu.Unlock()
	InvalidateExposedDataCache()
	return nil
}

func GetImageResolutionPrice(modelName, resolution string) (float64, bool, bool) {
	imageResolutionPricingMu.RLock()
	defer imageResolutionPricingMu.RUnlock()
	prices, configured := imageResolutionPricing[modelName]
	if !configured {
		return 0, false, false
	}
	price, ok := prices[strings.ToUpper(strings.TrimSpace(resolution))]
	return price, ok, true
}

func GetImageResolutionPricingCopy() ImageResolutionPricing {
	imageResolutionPricingMu.RLock()
	defer imageResolutionPricingMu.RUnlock()
	copyMap := make(ImageResolutionPricing, len(imageResolutionPricing))
	for modelName, prices := range imageResolutionPricing {
		copyPrices := make(map[string]float64, len(prices))
		for resolution, price := range prices {
			copyPrices[resolution] = price
		}
		copyMap[modelName] = copyPrices
	}
	return copyMap
}

func GetImageResolutionPricing(modelName string) (map[string]float64, bool) {
	imageResolutionPricingMu.RLock()
	defer imageResolutionPricingMu.RUnlock()
	prices, ok := imageResolutionPricing[modelName]
	if !ok {
		return nil, false
	}
	copyPrices := make(map[string]float64, len(prices))
	for resolution, price := range prices {
		copyPrices[resolution] = price
	}
	return copyPrices, true
}
