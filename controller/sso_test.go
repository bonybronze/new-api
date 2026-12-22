package controller

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/cookie"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupSSOControllerTest(t *testing.T) (*gin.Engine, *gorm.DB) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	common.RedisEnabled = false
	common.BatchUpdateEnabled = false
	t.Setenv("SSO_LOGIN_PATH", "/login")
	t.Setenv("SSO_CONSOLE_PATH", "/console")

	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	require.NoError(t, err)
	model.DB = db
	model.LOG_DB = db
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.SSOTicket{}, &model.Log{}))

	store := cookie.NewStore([]byte("sso-test-secret"))
	store.Options(sessions.Options{Path: "/", MaxAge: 2592000, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	router := gin.New()
	router.Use(sessions.Sessions("session", store))
	router.POST("/test/session", func(c *gin.Context) {
		session := sessions.Default(c)
		session.Set("id", mustAtoi(c.PostForm("id")))
		session.Set("username", c.PostForm("username"))
		session.Set("role", common.RoleCommonUser)
		session.Set("status", common.UserStatusEnabled)
		session.Set("group", "default")
		require.NoError(t, session.Save())
		c.Status(http.StatusNoContent)
	})
	router.GET("/test/self", middleware.UserAuth(), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"id": c.GetInt("id")})
	})
	router.POST("/api/sso/ticket", middleware.UserAuth(), CreateSSOTicket)
	router.GET("/api/sso/consume", ConsumeSSOTicket)
	router.GET("/api/sso/ticket/:id", middleware.UserAuth(), GetSSOTicket)
	router.DELETE("/api/sso/ticket/:id", middleware.UserAuth(), RevokeSSOTicket)
	return router, db
}

func mustAtoi(value string) int {
	parsed, _ := strconv.Atoi(value)
	return parsed
}

func seedSSOUser(t *testing.T, db *gorm.DB, id int, username string, status int) {
	t.Helper()
	require.NoError(t, db.Create(&model.User{Id: id, Username: username, Password: "password123", Role: common.RoleCommonUser, Status: status, Group: "default", AffCode: fmt.Sprintf("aff-%s", username)}).Error)
}

type testClient struct {
	server *httptest.Server
	http   *http.Client
}

func newTestClient(t *testing.T, router *gin.Engine) *testClient {
	t.Helper()
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	jar, err := cookiejar.New(nil)
	require.NoError(t, err)
	return &testClient{server: server, http: &http.Client{Jar: jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func (c *testClient) login(t *testing.T, user *model.User) {
	t.Helper()
	response, err := c.http.PostForm(c.server.URL+"/test/session", map[string][]string{
		"id":       {strconv.Itoa(user.Id)},
		"username": {user.Username},
	})
	require.NoError(t, err)
	require.Equal(t, http.StatusNoContent, response.StatusCode)
	response.Body.Close()
}

func (c *testClient) userHeader(user *model.User) map[string]string {
	return map[string]string{"New-Api-User": strconv.Itoa(user.Id)}
}

func (c *testClient) getSelf(t *testing.T, user *model.User) int {
	t.Helper()
	request, err := http.NewRequest(http.MethodGet, c.server.URL+"/test/self", nil)
	require.NoError(t, err)
	for key, value := range c.userHeader(user) {
		request.Header.Set(key, value)
	}
	response, err := c.http.Do(request)
	require.NoError(t, err)
	response.Body.Close()
	return response.StatusCode
}

type ssoTicketResponse struct {
	Success bool `json:"success"`
	Data    struct {
		Ticket    string `json:"ticket"`
		TicketId  int    `json:"ticket_id"`
		ExpiresAt int64  `json:"expires_at"`
	} `json:"data"`
}

func (c *testClient) createTicket(t *testing.T, user *model.User) ssoTicketResponse {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, c.server.URL+"/api/sso/ticket", nil)
	require.NoError(t, err)
	for key, value := range c.userHeader(user) {
		request.Header.Set(key, value)
	}
	response, err := c.http.Do(request)
	require.NoError(t, err)
	defer response.Body.Close()
	require.Equal(t, http.StatusOK, response.StatusCode)
	var body ssoTicketResponse
	require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
	require.True(t, body.Success)
	return body
}

func TestSSOTicketLifecycle(t *testing.T) {
	router, db := setupSSOControllerTest(t)
	alice := &model.User{Id: 1, Username: "alice", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Group: "default"}
	bob := &model.User{Id: 2, Username: "bob", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Group: "default"}
	seedSSOUser(t, db, alice.Id, alice.Username, alice.Status)
	seedSSOUser(t, db, bob.Id, bob.Username, bob.Status)

	www := newTestClient(t, router)
	www.login(t, alice)
	created := www.createTicket(t, alice)
	require.NotEmpty(t, created.Data.Ticket)
	require.Greater(t, created.Data.TicketId, 0)
	require.Greater(t, created.Data.ExpiresAt, time.Now().Unix())

	var stored model.SSOTicket
	require.NoError(t, db.First(&stored, created.Data.TicketId).Error)
	assert.NotEqual(t, created.Data.Ticket, stored.TokenHash)
	assert.Len(t, stored.TokenHash, 64)

	console := newTestClient(t, router)
	response, err := console.http.Get(fmt.Sprintf("%s/api/sso/consume?ticket=%s", console.server.URL, created.Data.Ticket))
	require.NoError(t, err)
	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)
	response.Body.Close()
	assert.Equal(t, http.StatusOK, response.StatusCode)
	assert.Contains(t, response.Header.Get("Content-Type"), "text/html")
	assert.Equal(t, "no-store", response.Header.Get("Cache-Control"))
	assert.Contains(t, string(body), "localStorage.setItem('user'")
	assert.Contains(t, string(body), "localStorage.setItem('uid', \"1\")")
	assert.Contains(t, string(body), "location.replace(\"/console\")")
	var sessionCookieValue *http.Cookie
	for _, cookie := range response.Cookies() {
		if cookie.Name == "session" {
			sessionCookieValue = cookie
		}
	}
	require.NotNil(t, sessionCookieValue)
	assert.True(t, sessionCookieValue.HttpOnly)
	assert.Equal(t, http.SameSiteStrictMode, sessionCookieValue.SameSite)
	assert.Equal(t, "/", sessionCookieValue.Path)

	assert.Equal(t, http.StatusOK, console.getSelf(t, alice))

	replay := newTestClient(t, router)
	response, err = replay.http.Get(fmt.Sprintf("%s/api/sso/consume?ticket=%s", replay.server.URL, created.Data.Ticket))
	require.NoError(t, err)
	response.Body.Close()
	assert.Equal(t, http.StatusFound, response.StatusCode)
	assert.Equal(t, "/login", response.Header.Get("Location"))

	queryRequest, _ := http.NewRequest(http.MethodGet, fmt.Sprintf("%s/api/sso/ticket/%d", www.server.URL, created.Data.TicketId), nil)
	for key, value := range www.userHeader(alice) {
		queryRequest.Header.Set(key, value)
	}
	queryResponse, err := www.http.Do(queryRequest)
	require.NoError(t, err)
	var queryBody struct {
		Success bool `json:"success"`
		Data    struct {
			Consumed   bool   `json:"consumed"`
			SessionSid string `json:"session_sid"`
			Revoked    bool   `json:"revoked"`
		} `json:"data"`
	}
	require.NoError(t, json.NewDecoder(queryResponse.Body).Decode(&queryBody))
	queryResponse.Body.Close()
	assert.True(t, queryBody.Data.Consumed)
	assert.NotEmpty(t, queryBody.Data.SessionSid)
	assert.False(t, queryBody.Data.Revoked)

	bobClient := newTestClient(t, router)
	bobClient.login(t, bob)
	foreignRequest, _ := http.NewRequest(http.MethodGet, fmt.Sprintf("%s/api/sso/ticket/%d", bobClient.server.URL, created.Data.TicketId), nil)
	for key, value := range bobClient.userHeader(bob) {
		foreignRequest.Header.Set(key, value)
	}
	foreignResponse, err := bobClient.http.Do(foreignRequest)
	require.NoError(t, err)
	foreignResponse.Body.Close()
	assert.Equal(t, http.StatusNotFound, foreignResponse.StatusCode)

	revokeRequest, _ := http.NewRequest(http.MethodDelete, fmt.Sprintf("%s/api/sso/ticket/%d", www.server.URL, created.Data.TicketId), nil)
	for key, value := range www.userHeader(alice) {
		revokeRequest.Header.Set(key, value)
	}
	revokeResponse, err := www.http.Do(revokeRequest)
	require.NoError(t, err)
	revokeResponse.Body.Close()
	assert.Equal(t, http.StatusOK, revokeResponse.StatusCode)

	assert.Equal(t, http.StatusUnauthorized, console.getSelf(t, alice))

	// www 自己的会话（S1）不受控制台会话吊销影响。
	assert.Equal(t, http.StatusOK, www.getSelf(t, alice))
}

func TestSSOTicketExpiredAndInvalidRedirectToLogin(t *testing.T) {
	router, _ := setupSSOControllerTest(t)
	client := newTestClient(t, router)
	for _, ticket := range []string{"not-a-real-ticket", ""} {
		response, err := client.http.Get(fmt.Sprintf("%s/api/sso/consume?ticket=%s&redirect=https://evil.example", client.server.URL, ticket))
		require.NoError(t, err)
		response.Body.Close()
		assert.Equal(t, http.StatusFound, response.StatusCode)
		assert.Equal(t, "/login", response.Header.Get("Location"))
	}
}

func TestConsumeSSOTicketAppliesAccountLanguage(t *testing.T) {
	router, db := setupSSOControllerTest(t)
	for index, testCase := range []struct {
		setting string
		want    string
	}{
		{`{"language":"zh"}`, "zh-CN"},
		{`{"language":"zh-CN"}`, "zh-CN"},
		{`{"language":"zh-TW"}`, "zh-TW"},
		{`{"language":"en-US"}`, "en"},
	} {
		alice := &model.User{Id: index + 1, Username: fmt.Sprintf("alice%d", index), Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Group: "default", Setting: testCase.setting}
		seedSSOUser(t, db, alice.Id, alice.Username, alice.Status)
		require.NoError(t, db.Model(&model.User{}).Where("id = ?", alice.Id).Update("setting", alice.Setting).Error)
		www := newTestClient(t, router)
		www.login(t, alice)
		created := www.createTicket(t, alice)
		console := newTestClient(t, router)
		response, err := console.http.Get(fmt.Sprintf("%s/api/sso/consume?ticket=%s", console.server.URL, created.Data.Ticket))
		require.NoError(t, err)
		body, err := io.ReadAll(response.Body)
		require.NoError(t, err)
		response.Body.Close()
		assert.Contains(t, string(body), "localStorage.setItem('i18nextLng', "+strconv.Quote(testCase.want)+")", "setting %s", testCase.setting)
	}
}

func TestConsumeSSOTicketHonorsRedirectWhitelist(t *testing.T) {
	router, db := setupSSOControllerTest(t)
	alice := &model.User{Id: 1, Username: "alice", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, Group: "default"}
	seedSSOUser(t, db, alice.Id, alice.Username, alice.Status)
	www := newTestClient(t, router)
	www.login(t, alice)

	for _, testCase := range []struct {
		redirect string
		want     string
	}{
		{"/wallet", "/wallet"},
		{"/dashboard", "/dashboard"},
		{"/console", "/console"},
		{"/keys", "/keys"},
		{"/console/token", "/console/token"},
		{"/usage-logs/task", "/usage-logs/task"},
		{"/usage-logs/task/child", "/usage-logs/task/child"},
		{"/usage-logs/task-2026_12.14~x", "/usage-logs/task-2026_12.14~x"},
		{"/usage-logs/", "/usage-logs/"},
		{"/usage-logs", "/console"},
		{"/usage-logs/task?range=7d", "/console"},
		{"/usage-logsx/task", "/console"},
		{"/usage-logs/../admin", "/console"},
		{"/usage-logs/%2e%2e/admin", "/console"},
		{"/usage-logs\\..\\admin", "/console"},
		{"/usage-logs/x\"></script><script>alert(1)</script>", "/console"},
		{"/usage-logs/x%3Cscript%3E", "/console"},
		{"/usage-logs/%E4%B8%AD", "/console"},
		{"/admin", "/console"},
		{"/keys/../admin", "/console"},
		{"/keys/child", "/console"},
		{"https://evil.example", "/console"},
		{"//evil.example", "/console"},
		{"", "/console"},
	} {
		created := www.createTicket(t, alice)
		console := newTestClient(t, router)
		response, err := console.http.Get(fmt.Sprintf("%s/api/sso/consume?ticket=%s&redirect=%s", console.server.URL, created.Data.Ticket, url.QueryEscape(testCase.redirect)))
		require.NoError(t, err)
		body, err := io.ReadAll(response.Body)
		require.NoError(t, err)
		response.Body.Close()
		assert.Equal(t, http.StatusOK, response.StatusCode)
		assert.Contains(t, string(body), "location.replace("+strconv.Quote(testCase.want)+")", "redirect %q", testCase.redirect)
	}
}

func TestSSOBootstrapPageEscapesRedirect(t *testing.T) {
	user := &model.User{Id: 1, Username: "alice"}
	page := ssoBootstrapPage(user, "/usage-logs/x\"></script><script>alert(1)</script>")
	assert.NotContains(t, page, `"></script><script>alert(1)`)
	assert.NotContains(t, page, `href="/usage-logs/x"`)
	assert.Contains(t, page, `\u003c/script\u003e`)
}

func TestConsumeExpiredSSOTicket(t *testing.T) {
	router, db := setupSSOControllerTest(t)
	seedSSOUser(t, db, 1, "alice", common.UserStatusEnabled)
	ticket, _, err := model.CreateSSOTicket(1, -time.Second)
	require.NoError(t, err)
	client := newTestClient(t, router)
	response, err := client.http.Get(fmt.Sprintf("%s/api/sso/consume?ticket=%s", client.server.URL, ticket))
	require.NoError(t, err)
	response.Body.Close()
	assert.Equal(t, "/login", response.Header.Get("Location"))
}

func TestConsumeSSOTicketForDisabledUserRejected(t *testing.T) {
	router, db := setupSSOControllerTest(t)
	seedSSOUser(t, db, 1, "alice", common.UserStatusDisabled)
	ticket, _, err := model.CreateSSOTicket(1, time.Minute)
	require.NoError(t, err)
	client := newTestClient(t, router)
	response, err := client.http.Get(fmt.Sprintf("%s/api/sso/consume?ticket=%s", client.server.URL, ticket))
	require.NoError(t, err)
	response.Body.Close()
	assert.Equal(t, "/login", response.Header.Get("Location"))
	disabledUser := &model.User{Id: 1}
	assert.Equal(t, http.StatusUnauthorized, client.getSelf(t, disabledUser))
}

func TestConsumeSSOTicketIsAtomic(t *testing.T) {
	_, db := setupSSOControllerTest(t)
	seedSSOUser(t, db, 1, "alice", common.UserStatusEnabled)
	ticket, _, err := model.CreateSSOTicket(1, time.Minute)
	require.NoError(t, err)

	first, err := model.ConsumeSSOTicket(ticket)
	require.NoError(t, err)
	require.NotNil(t, first)
	second, err := model.ConsumeSSOTicket(ticket)
	assert.ErrorIs(t, err, model.ErrSSOTicketExpired)
	assert.Nil(t, second)
}

func TestRevokedSSOTicketCannotBeConsumed(t *testing.T) {
	_, db := setupSSOControllerTest(t)
	seedSSOUser(t, db, 1, "alice", common.UserStatusEnabled)
	ticket, record, err := model.CreateSSOTicket(1, time.Minute)
	require.NoError(t, err)
	require.NoError(t, model.RevokeSSOTicket(record.Id, 1))
	consumed, err := model.ConsumeSSOTicket(ticket)
	assert.ErrorIs(t, err, model.ErrSSOTicketExpired)
	assert.Nil(t, consumed)
}
