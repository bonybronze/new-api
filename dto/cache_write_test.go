package dto

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestOpenAICacheWriteUsageDecoding(t *testing.T) {
	var usage Usage
	require.NoError(t, common.Unmarshal([]byte(`{"prompt_tokens_details":{"cache_write_tokens":7000,"cached_creation_tokens":6000,"cache_creation_input_tokens":5000,"cache_write_tokens_details":{"ttl_30m_tokens":3000,"ttl_12h_tokens":4000}}}`), &usage))
	require.Equal(t, 7000, usage.PromptTokensDetails.CacheCreationTokensTotal())
	require.Equal(t, 4000, usage.PromptTokensDetails.CacheWrite12hTokens())
	usage.PromptTokensDetails.CacheWriteTokensDetails.TTL12hTokens = 8000
	require.Equal(t, 7000, usage.PromptTokensDetails.CacheWrite12hTokens())
	usage.PromptTokensDetails.CacheWriteTokensDetails.TTL12hTokens = -1
	require.Zero(t, usage.PromptTokensDetails.CacheWrite12hTokens())
}
