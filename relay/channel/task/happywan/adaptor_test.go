package happywan

import "testing"

func TestCalculateQuotaUsesCNYRateAndGroupRatio(t *testing.T) {
	// 6 input seconds at ¥0.20/s plus 6 output seconds at ¥0.30/s = ¥3.
	// Convert to USD at ¥7.5/USD, then apply the 0.55 group and quota scale.
	got := CalculateQuota(6, 6, 0.20, 0.30, 0.55, 500_000, 7.5)
	want := 110_000
	if got != want {
		t.Fatalf("CalculateQuota() = %d, want %d", got, want)
	}
}

func TestCalculateQuotaRoundsCNYFeeUpToCent(t *testing.T) {
	got := CalculateQuota(0, 1, 0, 0.301, 1, 500_000, 7.5)
	want := 20_667
	if got != want {
		t.Fatalf("CalculateQuota() = %d, want %d", got, want)
	}
}
