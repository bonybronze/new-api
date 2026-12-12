package ratio_setting

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestExposedDataIncludesSecondAndMinutePricingAndRefreshesAfterUpdates(t *testing.T) {
	originalHappyWan := HappyWanPricing2JSONString()
	originalSeedAudio := SeedAudioPricing2JSONString()
	t.Cleanup(func() {
		require.NoError(t, UpdateHappyWanPricingByJSONString(originalHappyWan))
		require.NoError(t, UpdateSeedAudioPricingByJSONString(originalSeedAudio))
	})

	require.NoError(t, UpdateHappyWanPricingByJSONString(`{"happywan":{"resolutions":{"720P":{"input_price":0.5,"output_price":0.5}}}}`))
	require.NoError(t, UpdateSeedAudioPricingByJSONString(`{"pre_consume_seconds":60,"models":{"doubao-seed-audio-1-5-261128":{"audio_generation":1,"audio_separation":0.35,"video_reference":6,"video_dubbing":4}}}`))
	initial := GetExposedData()
	assert.Equal(t, 0.5, initial["happywan_pricing"].(map[string]HappyWanModelPricing)["happywan"].Resolutions["720P"].InputPrice)
	assert.Equal(t, 1.0, initial["seedaudio_pricing"].(SeedAudioPricingSettings).Models["doubao-seed-audio-1-5-261128"].AudioGeneration)
	assert.Contains(t, initial, "model_ratio")
	assert.Contains(t, initial, "model_price")

	require.NoError(t, UpdateHappyWanPricingByJSONString(`{"happywan-prime":{"resolutions":{"1080P":{"input_price":0.3,"output_price":0.8}}}}`))
	afterHappyWan := GetExposedData()
	assert.Equal(t, 0.8, afterHappyWan["happywan_pricing"].(map[string]HappyWanModelPricing)["happywan-prime"].Resolutions["1080P"].OutputPrice)
	require.NoError(t, UpdateSeedAudioPricingByJSONString(`{"pre_consume_seconds":90,"models":{"doubao-seed-audio-1-5-261128":{"audio_generation":2}}}`))
	current := GetExposedData()
	assert.Equal(t, 90.0, current["seedaudio_pricing"].(SeedAudioPricingSettings).PreConsumeSeconds)
	assert.Equal(t, 2.0, current["seedaudio_pricing"].(SeedAudioPricingSettings).Models["doubao-seed-audio-1-5-261128"].AudioGeneration)

	encoded, err := common.Marshal(current)
	require.NoError(t, err)
	var wire map[string]interface{}
	require.NoError(t, common.Unmarshal(encoded, &wire))
	assert.IsType(t, map[string]interface{}{}, wire["happywan_pricing"])
	assert.IsType(t, map[string]interface{}{}, wire["seedaudio_pricing"])
}
