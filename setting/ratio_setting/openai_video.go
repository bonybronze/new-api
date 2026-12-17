package ratio_setting

import (
	"fmt"
	"math"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

const OpenAIVideoResolutionPricingOption = "OpenAIVideoResolutionPricing"

// OpenAI video prices are stored in system USD per output second.
var openAIVideoPricing = map[string]map[string]float64{}
var openAIVideoPricingMu sync.RWMutex

func OpenAIVideoResolutionPricing2JSONString() string {
	b, _ := common.Marshal(GetOpenAIVideoResolutionPricingCopy())
	return string(b)
}

func UpdateOpenAIVideoResolutionPricingByJSONString(value string) error {
	parsed := map[string]map[string]*float64{}
	if value != "" {
		if err := common.UnmarshalJsonStr(value, &parsed); err != nil {
			return err
		}
	}
	next := map[string]map[string]float64{}
	for name, prices := range parsed {
		name = strings.TrimSpace(name)
		if name == "" || len(prices) == 0 {
			return fmt.Errorf("OpenAI video pricing requires a model name and at least one resolution")
		}
		if _, exists := next[name]; exists {
			return fmt.Errorf("duplicate OpenAI video pricing model %s", name)
		}
		tiers := map[string]float64{}
		for resolution, configuredPrice := range prices {
			if configuredPrice == nil {
				return fmt.Errorf("OpenAI video price is required for model %s resolution %s", name, resolution)
			}
			price := *configuredPrice
			resolution = strings.ToLower(strings.TrimSpace(resolution))
			if !imageResolutionTierPattern.MatchString(strings.ToUpper(resolution)) || price < 0 || math.IsNaN(price) || math.IsInf(price, 0) {
				return fmt.Errorf("invalid OpenAI video price for model %s resolution %q", name, resolution)
			}
			if _, exists := tiers[resolution]; exists {
				return fmt.Errorf("duplicate OpenAI video resolution %s for model %s", resolution, name)
			}
			tiers[resolution] = price
		}
		next[name] = tiers
	}
	openAIVideoPricingMu.Lock()
	openAIVideoPricing = next
	openAIVideoPricingMu.Unlock()
	InvalidateExposedDataCache()
	return nil
}

func GetOpenAIVideoResolutionPricing(model string) (map[string]float64, bool) {
	openAIVideoPricingMu.RLock()
	defer openAIVideoPricingMu.RUnlock()
	prices, ok := openAIVideoPricing[model]
	copyPrices := make(map[string]float64, len(prices))
	for resolution, price := range prices {
		copyPrices[resolution] = price
	}
	return copyPrices, ok
}

func GetOpenAIVideoResolutionPricingCopy() map[string]map[string]float64 {
	openAIVideoPricingMu.RLock()
	defer openAIVideoPricingMu.RUnlock()
	result := make(map[string]map[string]float64, len(openAIVideoPricing))
	for model, prices := range openAIVideoPricing {
		result[model] = make(map[string]float64, len(prices))
		for resolution, price := range prices {
			result[model][resolution] = price
		}
	}
	return result
}
