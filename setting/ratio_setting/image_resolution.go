package ratio_setting

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

const ImageResolutionPricingOption = "ImageResolutionPricing"

var imageResolutionTierPattern = regexp.MustCompile(`^[A-Z0-9][A-Z0-9._-]{0,31}$`)

// ImageResolutionPricing maps model names to per-image prices by resolution tier.
type ImageResolutionPricing map[string]map[string]float64

// ImagePricingParameter identifies which request field supplies the priced tier.
const (
	ImagePricingParameterResolution = "resolution"
	ImagePricingParameterSize       = "size"
)

type imagePricingEntry struct {
	Parameter string             `json:"parameter"`
	Prices    map[string]float64 `json:"prices"`
}

var imageResolutionPricing = ImageResolutionPricing{}
var imageResolutionPricingMu sync.RWMutex
var imagePricingParameters = map[string]string{}

func ImageResolutionPricing2JSONString() string {
	imageResolutionPricingMu.RLock()
	defer imageResolutionPricingMu.RUnlock()
	encoded := make(map[string]imagePricingEntry, len(imageResolutionPricing))
	for model, prices := range imageResolutionPricing {
		parameter := imagePricingParameters[model]
		if parameter == "" {
			parameter = ImagePricingParameterResolution
		}
		encoded[model] = imagePricingEntry{Parameter: parameter, Prices: prices}
	}
	b, _ := common.Marshal(encoded)
	return string(b)
}

func UpdateImageResolutionPricingByJSONString(value string) error {
	next := ImageResolutionPricing{}
	parameters := map[string]string{}
	if value != "" {
		var raw map[string]json.RawMessage
		if err := common.UnmarshalJsonStr(value, &raw); err != nil {
			return err
		}
		for modelName, data := range raw {
			var entry imagePricingEntry
			if err := common.Unmarshal(data, &entry); err == nil && entry.Prices != nil {
				next[modelName] = entry.Prices
				parameters[modelName] = entry.Parameter
				continue
			}
			var prices map[string]float64
			if err := common.Unmarshal(data, &prices); err != nil {
				return err
			}
			next[modelName] = prices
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
		parameter := strings.ToLower(strings.TrimSpace(parameters[modelName]))
		if parameter == "" {
			parameter = ImagePricingParameterResolution
		}
		if parameter != ImagePricingParameterResolution && parameter != ImagePricingParameterSize {
			return fmt.Errorf("unsupported image pricing parameter %q for model %s", parameter, modelName)
		}
		for resolution, price := range prices {
			resolution = strings.ToUpper(strings.TrimSpace(resolution))
			if !imageResolutionTierPattern.MatchString(resolution) {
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
		parameters[modelName] = parameter
	}
	imageResolutionPricingMu.Lock()
	imageResolutionPricing = next
	imagePricingParameters = parameters
	imageResolutionPricingMu.Unlock()
	InvalidateExposedDataCache()
	return nil
}

func GetImagePricingParameter(modelName string) (string, bool) {
	imageResolutionPricingMu.RLock()
	defer imageResolutionPricingMu.RUnlock()
	parameter, ok := imagePricingParameters[modelName]
	if !ok {
		return "", false
	}
	return parameter, true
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

func GetImagePricing(modelName, tier string) (float64, bool, bool) {
	return GetImageResolutionPrice(modelName, tier)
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
