package relay

import (
	"testing"

	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/stretchr/testify/require"
)

func TestImageResolutionPricingRequestRules(t *testing.T) {
	previous := ratio_setting.ImageResolutionPricing2JSONString()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateImageResolutionPricingByJSONString(previous))
	})
	require.NoError(t, ratio_setting.UpdateImageResolutionPricingByJSONString(`{"priced-image":{"1K":0.04,"2k":0.08}}`))

	resolution := "2k"
	request := &dto.ImageRequest{Resolution: &resolution}
	require.NoError(t, validateImageResolutionPricingRequest("priced-image", request))
	require.Equal(t, "2K", *request.Resolution)

	withSize := &dto.ImageRequest{Resolution: &resolution, Size: "1024x1024", SizeSpecified: true}
	require.ErrorContains(t, validateImageResolutionPricingRequest("priced-image", withSize), "size is not supported")
	require.ErrorContains(t, validateImageResolutionPricingRequest("priced-image", &dto.ImageRequest{}), "resolution is required")

	unpricedTier := "8K"
	require.ErrorContains(t, validateImageResolutionPricingRequest("priced-image", &dto.ImageRequest{Resolution: &unpricedTier}), "is not priced")

	legacy := &dto.ImageRequest{Size: "1024x1024", SizeSpecified: true}
	require.NoError(t, validateImageResolutionPricingRequest("legacy-image", legacy))
}
