package middleware

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSmartGroupLegacyFormRouting(t *testing.T) {
	gin.SetMode(gin.TestMode)
	legacy := model.SmartGroup{
		Parameter:    "model",
		DefaultGroup: "other",
		Routes: []model.SmartGroupRoute{
			{Values: []string{"seedance"}, Presence: &model.SmartGroupPresenceRoute{
				Parameter: "resolution", PresentGroup: "available", AbsentGroup: "missing",
			}},
		},
	}
	var multipartBody bytes.Buffer
	writer := multipart.NewWriter(&multipartBody)
	require.NoError(t, writer.WriteField("model", "seedance"))
	require.NoError(t, writer.WriteField("resolution", "720p"))
	require.NoError(t, writer.Close())
	for _, tc := range []struct {
		name, query, contentType, body, want string
		form                                 url.Values
		wantError                            bool
	}{
		{name: "urlencoded form", contentType: "application/x-www-form-urlencoded", body: "model=seedance&resolution=720p", want: "available"},
		{name: "multipart primary reads form and secondary sees already parsed form", contentType: writer.FormDataContentType(), body: multipartBody.String(), want: "available"},
		{name: "multipart secondary only uses ParseForm", query: "?model=seedance", contentType: writer.FormDataContentType(), body: multipartBody.String(), want: "missing"},
		{name: "malformed form is ignored when primary reads it", contentType: "application/x-www-form-urlencoded", body: "model=seedance&invalid=%ZZ&resolution=720p", want: "available"},
		{name: "malformed form is returned when secondary reads it first", query: "?model=seedance", contentType: "application/x-www-form-urlencoded", body: "resolution=%ZZ", wantError: true},
		{name: "prepopulated PostForm is read under alternate media type", contentType: "application/octet-stream", body: "encoded", form: url.Values{"model": {"seedance"}, "resolution": {"720p"}}, want: "available"},
		{name: "legacy value matcher reads JSON even with alternate media type", contentType: "application/octet-stream", body: `{"model":"seedance","resolution":"720p"}`, want: "missing"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, group := range []model.SmartGroup{legacy, {Tree: legacy.RoutingTree()}} {
				c, _ := gin.CreateTestContext(httptest.NewRecorder())
				c.Request = httptest.NewRequest(http.MethodPost, "/tasks"+tc.query, strings.NewReader(tc.body))
				c.Request.Header.Set("Content-Type", tc.contentType)
				c.Request.PostForm = tc.form
				decision, err := model.EvaluateSmartGroup(group, smartGroupRequestInput(c))
				common.CleanupBodyStorage(c)
				if c.Request.MultipartForm != nil {
					require.NoError(t, c.Request.MultipartForm.RemoveAll())
				}
				if tc.wantError {
					require.Error(t, err)
				} else {
					require.NoError(t, err)
					assert.Equal(t, tc.want, decision.Group)
				}
			}
		})
	}
}
