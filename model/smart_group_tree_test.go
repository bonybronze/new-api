package model

import (
	"fmt"
	"net/url"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const testSmartGroupTree = `{
  "video":{"tree":{
    "mode":"value","parameter":"model",
    "routes":[{"values":["seedance"],"target":{"node":{
      "mode":"value","parameter":"resolution",
      "routes":[{"values":["720p"],"target":{"node":{
        "mode":"presence","parameter":"content[].image_url.url",
        "present":{"node":{
          "mode":"value","parameter":"generate_audio",
          "routes":[{"values":["false"],"target":{"group":"silent"}}],
          "default":{"group":"with-audio"}
        }},
        "absent":{"group":"text-only"}
      }}}],
      "default":{"group":"other-resolution"}
    }}}],
    "default":{"group":"other-model"}
  }}
}`

func TestEvaluateSmartGroupFourLevelRouting(t *testing.T) {
	var groups SmartGroupMap
	require.NoError(t, common.UnmarshalJsonStr(testSmartGroupTree, &groups))
	group := groups["video"]
	for _, tc := range []struct {
		name, body, group string
		matches           []string
	}{
		{
			name:    "four matches with falsy scalar",
			body:    `{"model":"seedance","resolution":"720p","content":[{"type":"text"},{"image_url":{"url":"asset://image"}}],"generate_audio":false}`,
			group:   "silent",
			matches: []string{"value", "value", "present", "value"},
		},
		{
			name:    "missing audio uses deepest default",
			body:    `{"model":"seedance","resolution":"720p","content":[{"image_url":{"url":"asset://image"}}]}`,
			group:   "with-audio",
			matches: []string{"value", "value", "present", "default"},
		},
		{
			name:    "blank URL uses absent branch",
			body:    `{"model":"seedance","resolution":"720p","content":[{"image_url":{"url":" "}},{"image_url":{"url":null}}]}`,
			group:   "text-only",
			matches: []string{"value", "value", "absent"},
		},
		{
			name:    "missing resolution uses branch default",
			body:    `{"model":"seedance"}`,
			group:   "other-resolution",
			matches: []string{"value", "default"},
		},
		{
			name:    "query cannot change JSON model",
			body:    `{"model":"different","resolution":"720p"}`,
			group:   "other-model",
			matches: []string{"default"},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			decision, err := EvaluateSmartGroup(group, SmartGroupInput{
				JSON: true, Body: []byte(tc.body), Query: url.Values{"model": {"seedance"}},
			})
			require.NoError(t, err)
			assert.Equal(t, tc.group, decision.Group)
			matches := make([]string, 0, len(decision.Steps))
			for _, step := range decision.Steps {
				matches = append(matches, step.Match)
			}
			assert.Equal(t, tc.matches, matches)
		})
	}
	assert.Equal(t, []string{"other-model", "other-resolution", "silent", "text-only", "with-audio"}, group.TargetPricingGroups())
	group.UserIDs = []int{7}
	assert.Equal(t, map[int][]string{7: {"other-model", "other-resolution", "silent", "text-only", "with-audio"}},
		smartGroupPricingGroupsByUser(SmartGroupMap{"video": group}, nil, nil))
	raw, err := renameGroupOption(SmartGroupsOption, testSmartGroupTree, "silent", "speech-free")
	require.NoError(t, err)
	require.NoError(t, common.UnmarshalJsonStr(raw, &groups))
	assert.Contains(t, groups["video"].TargetPricingGroups(), "speech-free")
	assert.NotContains(t, groups["video"].TargetPricingGroups(), "silent")
}

func TestValidateSmartGroupRoutingTree(t *testing.T) {
	var groups SmartGroupMap
	require.NoError(t, common.UnmarshalJsonStr(testSmartGroupTree, &groups))
	group := groups["video"]
	priorRatios := ratio_setting.GetGroupRatioCopy()
	t.Cleanup(func() {
		raw, err := common.Marshal(priorRatios)
		require.NoError(t, err)
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(string(raw)))
	})
	pricingGroups := ratio_setting.GetGroupRatioCopy()
	for _, name := range group.TargetPricingGroups() {
		pricingGroups[name] = 1
	}
	raw, err := common.Marshal(pricingGroups)
	require.NoError(t, err)
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(string(raw)))
	require.NoError(t, ValidateSmartGroups(testSmartGroupTree))
	for _, tc := range []struct {
		name   string
		modify func(*SmartGroup)
		want   string
	}{
		{"no default", func(g *SmartGroup) { g.Tree.Default = nil }, "default target"},
		{"duplicate sibling values", func(g *SmartGroup) { g.Tree.Routes[0].Values = []string{"seedance", " seedance "} }, "duplicate value"},
		{"unknown deepest group", func(g *SmartGroup) {
			g.Tree.Routes[0].Target.Node.Routes[0].Target.Node.Absent.Group = "unknown-target"
		}, "unknown pricing group"},
		{"two target kinds", func(g *SmartGroup) { g.Tree.Routes[0].Target.Group = "silent" }, "exactly one"},
		{"legacy fields and tree combined", func(g *SmartGroup) { g.Parameter = "resolution" }, "cannot combine"},
		{"too deep", func(g *SmartGroup) {
			for i := 0; i < SmartGroupMaxDepth; i++ {
				g.Tree = &SmartGroupNode{Mode: SmartGroupModeValue, Parameter: "model", Default: &SmartGroupTarget{Node: g.Tree}}
			}
		}, "decision levels"},
		{"too wide", func(g *SmartGroup) {
			for i := 0; i < SmartGroupMaxNodes; i++ {
				g.Tree.Routes = append(g.Tree.Routes, SmartGroupNodeRoute{
					Values: []string{fmt.Sprintf("model-%d", i)},
					Target: SmartGroupTarget{Group: "silent"},
				})
			}
		}, "decisions and destinations"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var draft SmartGroupMap
			require.NoError(t, common.UnmarshalJsonStr(testSmartGroupTree, &draft))
			next := draft["video"]
			tc.modify(&next)
			draft["video"] = next
			raw, err := common.Marshal(draft)
			require.NoError(t, err)
			require.ErrorContains(t, ValidateSmartGroups(string(raw)), tc.want)
		})
	}
}
