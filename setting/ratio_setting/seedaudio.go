package ratio_setting

import (
	"fmt"
	"math"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

const SeedAudioPricingOption = "SeedAudioPricing"

type SeedAudioModelPricing struct {
	AudioGeneration float64 `json:"audio_generation"`
	AudioSeparation float64 `json:"audio_separation"`
	VideoReference  float64 `json:"video_reference"`
	VideoDubbing    float64 `json:"video_dubbing"`
}

type SeedAudioPricingSettings struct {
	PreConsumeSeconds float64                          `json:"pre_consume_seconds"`
	Models            map[string]SeedAudioModelPricing `json:"models"`
}

var (
	seedAudioPricing   = defaultSeedAudioPricing()
	seedAudioPricingMu sync.RWMutex
)

func defaultSeedAudioPricing() SeedAudioPricingSettings {
	return SeedAudioPricingSettings{
		PreConsumeSeconds: 60,
		Models: map[string]SeedAudioModelPricing{
			"doubao-seed-audio-1-5-261128": {
				AudioGeneration: 1,
				AudioSeparation: 0.35,
				VideoReference:  6,
				VideoDubbing:    4,
			},
		},
	}
}

func SeedAudioPricing2JSONString() string {
	seedAudioPricingMu.RLock()
	defer seedAudioPricingMu.RUnlock()
	b, _ := common.Marshal(seedAudioPricing)
	return string(b)
}

func UpdateSeedAudioPricingByJSONString(value string) error {
	next := SeedAudioPricingSettings{PreConsumeSeconds: 60}
	if strings.TrimSpace(value) == "" {
		next = defaultSeedAudioPricing()
	} else {
		if err := common.UnmarshalJsonStr(value, &next); err != nil {
			return err
		}
	}
	if next.Models == nil {
		next.Models = defaultSeedAudioPricing().Models
	}
	if next.PreConsumeSeconds <= 0 || math.IsNaN(next.PreConsumeSeconds) || math.IsInf(next.PreConsumeSeconds, 0) {
		return fmt.Errorf("SeedAudio pre-consume seconds must be positive")
	}
	for name, price := range next.Models {
		for _, amount := range []float64{price.AudioGeneration, price.AudioSeparation, price.VideoReference, price.VideoDubbing} {
			if amount < 0 || math.IsNaN(amount) || math.IsInf(amount, 0) {
				return fmt.Errorf("invalid SeedAudio price for %s", name)
			}
		}
	}
	seedAudioPricingMu.Lock()
	seedAudioPricing = next
	seedAudioPricingMu.Unlock()
	InvalidateExposedDataCache()
	return nil
}

func GetSeedAudioPricingCopy() SeedAudioPricingSettings {
	seedAudioPricingMu.RLock()
	defer seedAudioPricingMu.RUnlock()
	result := seedAudioPricing
	result.Models = make(map[string]SeedAudioModelPricing, len(seedAudioPricing.Models))
	for name, price := range seedAudioPricing.Models {
		result.Models[name] = price
	}
	return result
}

func GetSeedAudioPricing(modelName string) (SeedAudioPricingSettings, SeedAudioModelPricing, bool) {
	seedAudioPricingMu.RLock()
	defer seedAudioPricingMu.RUnlock()
	p, ok := seedAudioPricing.Models[modelName]
	return seedAudioPricing, p, ok
}
