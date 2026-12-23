package doubao

import (
	"math"
	"testing"
)

func TestModelListIncludesSeedance25(t *testing.T) {
	const model = "doubao-seedance-2-5-260628"
	for _, candidate := range ModelList {
		if candidate == model {
			return
		}
	}
	t.Fatalf("ModelList does not include %q", model)
}

func TestSeedance25VideoInputRatio(t *testing.T) {
	const model = "doubao-seedance-2-5-260628"
	tests := []struct {
		name     string
		hasVideo bool
		want     float64
	}{
		{name: "without video", hasVideo: false, want: 1.0},
		{name: "with video", hasVideo: true, want: 0.6},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, ok := GetVideoInputRatio(model, "720p", test.hasVideo)
			if !ok {
				t.Fatal("expected Seedance 2.5 pricing configuration")
			}
			if math.Abs(got-test.want) > 1e-9 {
				t.Fatalf("GetVideoInputRatio() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestSeedance25FourKVideoInputRatio(t *testing.T) {
	const model = "doubao-seedance-2-5-260628"
	for _, test := range []struct {
		name     string
		hasVideo bool
		want     float64
	}{
		{name: "without reference video", hasVideo: false, want: 31.0 / 70.0},
		{name: "with reference video", hasVideo: true, want: 19.0 / 70.0},
	} {
		t.Run(test.name, func(t *testing.T) {
			got, ok := GetVideoInputRatio(model, "4k", test.hasVideo)
			if !ok {
				t.Fatal("expected Seedance 2.5 pricing configuration")
			}
			if math.Abs(got-test.want) > 1e-9 {
				t.Fatalf("GetVideoInputRatio() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestSeedance25FlashVideoInputRatio(t *testing.T) {
	const model = "doubao-seedance-2-5-flash-261115"
	found := false
	for _, candidate := range ModelList {
		if candidate == model {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("ModelList does not include %q", model)
	}

	for _, resolution := range []string{"480p", "720p"} {
		t.Run(resolution, func(t *testing.T) {
			for _, test := range []struct {
				name     string
				hasVideo bool
				want     float64
			}{
				{name: "without video", hasVideo: false, want: 1.0},
				{name: "with video", hasVideo: true, want: 28.0 / 46.0},
			} {
				t.Run(test.name, func(t *testing.T) {
					got, ok := GetVideoInputRatio(model, resolution, test.hasVideo)
					if !ok {
						t.Fatal("expected Seedance 2.5 Flash pricing configuration")
					}
					if math.Abs(got-test.want) > 1e-9 {
						t.Fatalf("GetVideoInputRatio() = %v, want %v", got, test.want)
					}
				})
			}
		})
	}

	for _, test := range []struct {
		name     string
		hasVideo bool
		want     float64
	}{
		{name: "without video", hasVideo: false, want: 51.0 / 46.0},
		{name: "with video", hasVideo: true, want: 31.0 / 46.0},
	} {
		t.Run("1080p/"+test.name, func(t *testing.T) {
			got, ok := GetVideoInputRatio(model, "1080p", test.hasVideo)
			if !ok {
				t.Fatal("expected Seedance 2.5 Flash pricing configuration")
			}
			if math.Abs(got-test.want) > 1e-9 {
				t.Fatalf("GetVideoInputRatio() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestSeedance26FlashVideoPricing(t *testing.T) {
	const model = "doubao-seedance-2-6-flash-261215"
	found := false
	for _, candidate := range ModelList {
		if candidate == model {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("ModelList does not include %q", model)
	}

	for _, test := range []struct {
		resolution string
		without    float64
		with       float64
	}{
		{resolution: "480p", without: 31, with: 19},
		{resolution: "720p", without: 28, with: 17},
		{resolution: "1080p", without: 25, with: 15},
	} {
		t.Run(test.resolution, func(t *testing.T) {
			for _, hasVideo := range []bool{false, true} {
				price := test.without
				if hasVideo {
					price = test.with
				}
				want := price / 31
				got, ok := GetVideoInputRatio(model, test.resolution, hasVideo)
				if !ok {
					t.Fatal("expected Seedance 2.6 Flash pricing configuration")
				}
				if math.Abs(got-want) > 1e-9 {
					t.Fatalf("GetVideoInputRatio() = %v, want %v", got, want)
				}
			}

			for _, tier := range GetVideoOutputPricing(model) {
				if tier.Resolution != test.resolution {
					continue
				}
				if math.Abs(tier.WithoutVideoRatio-test.without/31) > 1e-9 {
					t.Fatalf("without-video output ratio = %v, want %v", tier.WithoutVideoRatio, test.without/31)
				}
				if math.Abs(tier.WithVideoRatio-test.with/31) > 1e-9 {
					t.Fatalf("with-video output ratio = %v, want %v", tier.WithVideoRatio, test.with/31)
				}
				return
			}
			t.Fatalf("missing output pricing tier for %s", test.resolution)
		})
	}
}

func TestSeedance20MiniVideoInputRatio(t *testing.T) {
	const model = "doubao-seedance-2-0-mini-260615"
	found := false
	for _, candidate := range ModelList {
		if candidate == model {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("ModelList does not include %q", model)
	}

	tests := []struct {
		name     string
		hasVideo bool
		want     float64
	}{
		{name: "without reference video", hasVideo: false, want: 1.0},
		{name: "with reference video", hasVideo: true, want: 14.0 / 23.0},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, ok := GetVideoInputRatio(model, "720p", test.hasVideo)
			if !ok {
				t.Fatal("expected Seedance 2.0 mini pricing configuration")
			}
			if math.Abs(got-test.want) > 1e-9 {
				t.Fatalf("GetVideoInputRatio() = %v, want %v", got, test.want)
			}
		})
	}
}
