package relayconvert

import (
	"testing"

	"github.com/QuantumNous/new-api/dto"
	"github.com/stretchr/testify/require"
)

func TestCacheWriteTTLUsageProtocolConversion(t *testing.T) {
	src := &dto.Usage{PromptTokens: 12000, CompletionTokens: 10, PromptTokensDetails: dto.InputTokenDetails{
		CacheWriteTokens:        7000,
		CacheWriteTokensDetails: &dto.CacheWriteTokenDetails{TTL30mTokens: 3000, TTL12hTokens: 4000},
	}}
	responseUsage := UsageFromChatUsage(src)
	require.NotNil(t, responseUsage.InputTokensDetails)
	require.Equal(t, 7000, responseUsage.InputTokensDetails.CacheCreationTokensTotal())
	require.Equal(t, 4000, responseUsage.InputTokensDetails.CacheWrite12hTokens())
	chatUsage := UsageFromResponsesUsage(responseUsage)
	require.Equal(t, 12000, chatUsage.PromptTokens)
	require.Equal(t, 7000, chatUsage.PromptTokensDetails.CacheCreationTokensTotal())
	require.Equal(t, 4000, chatUsage.PromptTokensDetails.CacheWrite12hTokens())
}
