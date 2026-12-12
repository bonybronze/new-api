package ratio_setting

import (
	"fmt"
	"math"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

const HappyWanPricingOption = "HappyWanPricing"

type HappyWanResolutionPrice struct {
	InputPrice  float64 `json:"input_price"`
	OutputPrice float64 `json:"output_price"`
}

type HappyWanModelPricing struct {
	Resolutions map[string]HappyWanResolutionPrice `json:"resolutions"`
}

var (
	happyWanPricing   = map[string]HappyWanModelPricing{}
	happyWanPricingMu sync.RWMutex
)

func HappyWanPricing2JSONString() string {
	happyWanPricingMu.RLock()
	defer happyWanPricingMu.RUnlock()
	b, _ := common.Marshal(happyWanPricing)
	return string(b)
}

func UpdateHappyWanPricingByJSONString(value string) error {
	next := map[string]HappyWanModelPricing{}
	if strings.TrimSpace(value) != "" {
		if err := common.UnmarshalJsonStr(value, &next); err != nil {
			return err
		}
	}
	for modelName, modelPricing := range next {
		if modelName != "happywan" && modelName != "happywan-prime" {
			return fmt.Errorf("unsupported HappyWan model %q", modelName)
		}
		for resolution, price := range modelPricing.Resolutions {
			if resolution != "480P" && resolution != "720P" && resolution != "1080P" {
				return fmt.Errorf("unsupported HappyWan resolution %q", resolution)
			}
			if price.InputPrice < 0 || price.OutputPrice < 0 || math.IsNaN(price.InputPrice) || math.IsNaN(price.OutputPrice) || math.IsInf(price.InputPrice, 0) || math.IsInf(price.OutputPrice, 0) {
				return fmt.Errorf("invalid HappyWan price for %s %s", modelName, resolution)
			}
			if modelName == "happywan" && price.InputPrice != price.OutputPrice {
				return fmt.Errorf("happywan input and output prices must match for %s", resolution)
			}
		}
	}
	happyWanPricingMu.Lock()
	happyWanPricing = next
	happyWanPricingMu.Unlock()
	InvalidateExposedDataCache()
	return nil
}

func GetHappyWanPricingCopy() map[string]HappyWanModelPricing {
	happyWanPricingMu.RLock()
	defer happyWanPricingMu.RUnlock()
	result := make(map[string]HappyWanModelPricing, len(happyWanPricing))
	for name, pricing := range happyWanPricing {
		resolutions := make(map[string]HappyWanResolutionPrice, len(pricing.Resolutions))
		for resolution, price := range pricing.Resolutions {
			resolutions[resolution] = price
		}
		result[name] = HappyWanModelPricing{Resolutions: resolutions}
	}
	return result
}

func GetHappyWanPricing(modelName string) (HappyWanModelPricing, bool) {
	happyWanPricingMu.RLock()
	defer happyWanPricingMu.RUnlock()
	pricing, ok := happyWanPricing[modelName]
	return pricing, ok
}

func GetHappyWanResolutionPrice(modelName, resolution string) (HappyWanResolutionPrice, bool) {
	pricing, ok := GetHappyWanPricing(modelName)
	if !ok {
		return HappyWanResolutionPrice{}, false
	}
	price, ok := pricing.Resolutions[strings.ToUpper(resolution)]
	return price, ok
}
