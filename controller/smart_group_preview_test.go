package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSmartGroupPreviewComparesDoubaoDraftAndSavedRules(t *testing.T) {
	previousRatios := ratio_setting.GroupRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"media":2}`))
	const saved = `{"seedance-preview":{"parameter":"resolution","default_group":"default","routes":[{"values":["720p"],"presence":{"parameter":"content[].image_url.url","present_group":"media","absent_group":"default"}}]}}`
	common.OptionMapRWMutex.Lock()
	previousOptions := common.OptionMap
	common.OptionMap = map[string]string{model.SmartGroupsOption: saved}
	common.OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(previousRatios))
		common.OptionMapRWMutex.Lock()
		common.OptionMap = previousOptions
		common.OptionMapRWMutex.Unlock()
	})

	const request = `{
   "name":"seedance-preview","saved_name":"seedance-preview","protocol":"doubao",
   "group":{"tree":{"mode":"value","parameter":"model","default":{"group":"default"},
     "routes":[{"values":["seedance"],"target":{"node":{
       "mode":"value","parameter":"resolution","default":{"group":"default"},
       "routes":[{"values":["720p"],"target":{"node":{"mode":"presence",
         "parameter":"content[].image_url.url","present":{"group":"media"},"absent":{"group":"default"}}}}]
     }}}]
   }},
   "body":{"model":"seedance","resolution":"720p","content":[{"type":"text","text":"example"},{"type":"image_url","image_url":{"url":"https://example.org/image.png"}}]}
 }`
	writer := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(writer)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/api/group/smart/preview", strings.NewReader(request))
	ctx.Request.Header.Set("Content-Type", "application/json")
	PreviewSmartGroup(ctx)

	var response struct {
		Success bool `json:"success"`
		Data    struct {
			Draft model.SmartGroupDecision `json:"draft"`
			Saved model.SmartGroupDecision `json:"saved"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(writer.Body.Bytes(), &response))
	require.True(t, response.Success, writer.Body.String())
	assert.Equal(t, "media", response.Data.Draft.Group)
	require.Len(t, response.Data.Draft.Steps, 3)
	assert.Equal(t, "present", response.Data.Draft.Steps[2].Match)
	assert.Equal(t, "default", response.Data.Saved.Group)
	require.Len(t, response.Data.Saved.Steps, 2)
	assert.Equal(t, "absent", response.Data.Saved.Steps[1].Match)
	assert.Equal(t, saved, common.OptionMap[model.SmartGroupsOption])
	assert.NotContains(t, writer.Body.String(), "example.org")
}
