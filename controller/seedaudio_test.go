package controller

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

func TestSeedAudioModeUsesExplicitRoles(t *testing.T) {
	tests := []struct {
		name string
		body string
		want string
		bad  bool
	}{
		{"text generation", `{"content":[{"type":"text","role":"text"}]}`, "audio_generation", false},
		{"reference video", `{"content":[{"type":"text","role":"text"},{"type":"video_url","role":"reference_video"}]}`, "video_reference", false},
		{"dubbing", `{"content":[{"type":"video_url","role":"dubbing_video"}]}`, "video_dubbing", false},
		{"separation", `{"content":[{"type":"text","role":"text"},{"type":"audio_url","role":"separate_audio"}]}`, "audio_separation", false},
		{"mixed task", `{"content":[{"type":"video_url","role":"dubbing_video"},{"type":"audio_url","role":"separate_audio"}]}`, "", true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := seedAudioMode([]byte(test.body))
			if test.bad && err == nil { t.Fatal("expected an error") }
			if !test.bad && (err != nil || got != test.want) { t.Fatalf("got mode %q, err %v; want %q", got, err, test.want) }
		})
	}
}

func TestSeedAudioQuotaAppliesCNYRateAndGroupMultiplier(t *testing.T) {
	original := operation_setting.USDExchangeRate
	operation_setting.USDExchangeRate = 7.3
	t.Cleanup(func() { operation_setting.USDExchangeRate = original })
	got := seedAudioQuota(60, 1, 0.5)
	want := int(math.Ceil((1.0 / 60 / 7.3) * 0.5 * 1_000_000))
	if got != want { t.Fatalf("got %d quota, want %d", got, want) }
}

func TestSeedAudioPricingRejectsNegativeRates(t *testing.T) {
	err := ratio_setting.UpdateSeedAudioPricingByJSONString(`{"pre_consume_seconds":60,"models":{"doubao-seed-audio-1-5-261128":{"audio_generation":-1}}}`)
	if err == nil { t.Fatal("expected negative rate to be rejected") }
}
