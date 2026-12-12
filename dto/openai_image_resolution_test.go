package dto

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/QuantumNous/new-api/common"
)

func TestImageRequestPreservesResolutionAndSizePresence(t *testing.T) {
	var request ImageRequest
	require.NoError(t, json.Unmarshal([]byte(`{"model":"seedream","prompt":"test","resolution":"2k","size":""}`), &request))
	require.NotNil(t, request.Resolution)
	require.Equal(t, "2k", *request.Resolution)
	require.True(t, request.SizeSpecified)

	copy, err := common.DeepCopy(&request)
	require.NoError(t, err)
	require.True(t, copy.SizeSpecified)
	require.Equal(t, "2k", *copy.Resolution)
}

func TestImageRequestTokenMetaCarriesNormalizedResolution(t *testing.T) {
	resolution := " 3k "
	request := &ImageRequest{Model: "seedream", Prompt: "test", Resolution: &resolution}
	require.Equal(t, "3K", request.GetTokenCountMeta().ImageResolution)
}
