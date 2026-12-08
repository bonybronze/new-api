package model_test

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	commonRelay "github.com/QuantumNous/new-api/relay/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTaskSmartGroupSnapshotDoesNotChangeBillingGroup(t *testing.T) {
	for _, smartGroup := range []string{"video-smart", ""} {
		t.Run(smartGroup, func(t *testing.T) {
			task := model.InitTask(constant.TaskPlatform("test"), &commonRelay.RelayInfo{
				UserId: 42, UsingGroup: "pricing-720p", TaskSmartGroupName: smartGroup,
				ChannelMeta: &commonRelay.ChannelMeta{},
			})
			assert.Equal(t, "pricing-720p", task.Group)
			assert.Equal(t, smartGroup, task.Properties.SmartGroupName)
			encoded, err := common.Marshal(task.Properties)
			require.NoError(t, err)
			var decoded model.Properties
			require.NoError(t, decoded.Scan(encoded))
			assert.Equal(t, smartGroup, decoded.SmartGroupName)
			if smartGroup == "" {
				assert.NotContains(t, string(encoded), "smart_group_name")
			}
		})
	}
}
