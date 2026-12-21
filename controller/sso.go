package controller

import (
	"encoding/json"
	"html"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"

	"github.com/gin-contrib/sessions"
	"github.com/gin-gonic/gin"
)

const (
	defaultSSOTicketTTL    = 60 * time.Second
	maxSSOTicketTTL        = 5 * time.Minute
	ssoTicketCleanupWindow = 31 * 24 * time.Hour
	ssoSessionTicketKey    = "sso_ticket_id"
)

// ssoTicketTTL 读取票据有效期，默认 60 秒，并限制在 10 秒到 5 分钟之间。
func ssoTicketTTL() time.Duration {
	seconds, err := strconv.Atoi(strings.TrimSpace(os.Getenv("SSO_TICKET_TTL_SECONDS")))
	if err != nil || seconds < 10 {
		return defaultSSOTicketTTL
	}
	ttl := time.Duration(seconds) * time.Second
	if ttl > maxSSOTicketTTL {
		return maxSSOTicketTTL
	}
	return ttl
}

func ssoFrontendPath(envKey, classicPath, defaultPath string) string {
	if custom := strings.TrimSpace(os.Getenv(envKey)); custom != "" {
		if !strings.HasPrefix(custom, "/") || strings.HasPrefix(custom, "//") {
			return defaultPath
		}
		return custom
	}
	if common.GetTheme() == "classic" {
		return classicPath
	}
	return defaultPath
}

func ssoLoginPath() string   { return ssoFrontendPath("SSO_LOGIN_PATH", "/login", "/sign-in") }
func ssoConsolePath() string { return ssoFrontendPath("SSO_CONSOLE_PATH", "/console", "/dashboard") }

// ssoRedirectPath 只接受固定白名单内的站内路径（含 API 密钥页）与 /usage-logs/
// 前缀；任何外部地址、未知路径或带路径穿越的地址都回落到配置的控制台路径，避免
// 票据入口变成开放重定向。
func ssoRedirectPath(requested string) string {
	path := strings.TrimSpace(requested)
	switch path {
	case "/wallet", "/dashboard", "/console", "/keys", "/console/token":
		return path
	}
	if ssoUsageLogsPathAllowed(path) {
		return path
	}
	return ssoConsolePath()
}

// ssoUsageLogsPathAllowed 允许同源 /usage-logs/ 下由安全路径字符组成的任务
// 日志页；查询串、编码、引号/尖括号、反斜杠与 "." / ".." 段一律回落控制台。
func ssoUsageLogsPathAllowed(path string) bool {
	if !strings.HasPrefix(path, "/usage-logs/") {
		return false
	}
	for _, segment := range strings.Split(path, "/")[2:] {
		if segment == "." || segment == ".." {
			return false
		}
		for _, r := range segment {
			if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' || r == '.' || r == '~' {
				continue
			}
			return false
		}
	}
	return true
}

// ssoScriptSafe 转义脚本上下文的特殊字符，避免字符串提前闭合或解析为 HTML。
func ssoScriptSafe(value string) string {
	return strings.NewReplacer(
		"<", `\u003c`,
		">", `\u003e`,
		"&", `\u0026`,
		"\u2028", `\u2028`,
		"\u2029", `\u2029`,
	).Replace(value)
}

// ssoUserLanguage 从用户 setting JSON 中取界面语言并归一化到目标前端支持的
// 值；空值或未知值不覆盖浏览器现有语言。
func ssoUserLanguage(setting string) string {
	var payload struct {
		Language string `json:"language"`
	}
	if err := json.Unmarshal([]byte(setting), &payload); err != nil {
		return ""
	}
	language := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(payload.Language), "_", "-"))
	switch {
	case language == "zh" || strings.HasPrefix(language, "zh-"):
		if strings.Contains(language, "tw") || strings.Contains(language, "hk") || strings.Contains(language, "mo") || strings.Contains(language, "hant") {
			return "zh-TW"
		}
		return "zh-CN"
	case language == "en" || strings.HasPrefix(language, "en-"):
		return "en"
	case language == "fr" || strings.HasPrefix(language, "fr-"):
		return "fr"
	case language == "ru" || strings.HasPrefix(language, "ru-"):
		return "ru"
	case language == "ja" || strings.HasPrefix(language, "ja-"):
		return "ja"
	case language == "vi" || strings.HasPrefix(language, "vi-"):
		return "vi"
	default:
		return ""
	}
}

// CreateSSOTicket 为已登录用户生成一次性控制台免登录票据。
func CreateSSOTicket(c *gin.Context) {
	userId := c.GetInt("id")
	if userId == 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"success": false, "message": "未登录"})
		return
	}
	// 票据记录需保留到控制台会话自然过期，便于退出时精确吊销；这里顺带清理
	// 超过会话最长存活期的历史记录。
	if err := model.CleanupSSOTickets(time.Now().Add(-ssoTicketCleanupWindow).Unix()); err != nil {
		common.SysLog("cleanup sso tickets failed: " + err.Error())
	}
	ticket, record, err := model.CreateSSOTicket(userId, ssoTicketTTL())
	if err != nil {
		common.SysLog("create sso ticket failed: " + err.Error())
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "生成免登录票据失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data": gin.H{
			"ticket":     ticket,
			"ticket_id":  record.Id,
			"expires_at": record.ExpiresAt,
		},
	})
}

// ConsumeSSOTicket 公开消费一次性票据：为浏览器建立独立的控制台会话并跳转
// 白名单落地页（控制台、钱包或任务日志）。票据过期、已消费、无效或账号不可用时统一
// 回到登录页。
func ConsumeSSOTicket(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	redirectLogin := func() {
		c.Redirect(http.StatusFound, ssoLoginPath())
	}
	record, err := model.ConsumeSSOTicket(c.Query("ticket"))
	if err != nil {
		if err != model.ErrSSOTicketExpired && err != model.ErrSSOTicketNotFound {
			common.SysLog("consume sso ticket failed: " + err.Error())
		}
		redirectLogin()
		return
	}
	user, err := model.GetUserById(record.UserId, false)
	if err != nil || user.Status != common.UserStatusEnabled {
		if err != nil {
			common.SysLog("load sso ticket user failed: " + err.Error())
		}
		redirectLogin()
		return
	}

	session := sessions.Default(c)
	session.Clear()
	session.Set("id", user.Id)
	session.Set("username", user.Username)
	session.Set("role", user.Role)
	session.Set("status", user.Status)
	session.Set("group", user.Group)
	session.Set(ssoSessionTicketKey, record.Id)
	if err := session.Save(); err != nil {
		common.SysLog("save sso session failed: " + err.Error())
		redirectLogin()
		return
	}
	model.UpdateUserLastLoginAt(user.Id)
	recordLoginAudit(user, c)
	// 控制台前端从 localStorage.user 恢复登录态；CONSUME 直接 302 会让控制台
	// 认为未登录并跳回登录页，因此返回一个不缓存的引导页，写入同一份用户信息
	// 后立即替换到控制台首页。响应中只有用户公开资料，不含任何令牌。
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(ssoBootstrapPage(user, ssoRedirectPath(c.Query("redirect")))))
}

// ssoBootstrapPage 生成控制台登录态引导页。用户资料按 JSON 写入脚本上下文，
// 并转义脚本敏感字符，避免用户名/显示名注入。
func ssoBootstrapPage(user *model.User, redirectPath string) string {
	payload, err := common.Marshal(map[string]any{
		"id":                   user.Id,
		"username":             user.Username,
		"display_name":         user.DisplayName,
		"role":                 user.Role,
		"status":               user.Status,
		"group":                user.Group,
		"usage_export_enabled": user.UsageExportEnabled,
	})
	if err != nil {
		common.SysLog("encode sso bootstrap user failed: " + err.Error())
		return "<!doctype html><meta http-equiv=\"refresh\" content=\"0;url=" + html.EscapeString(redirectPath) + "\">"
	}
	escaped := ssoScriptSafe(string(payload))
	uid := strconv.Itoa(user.Id)
	language := ssoUserLanguage(user.Setting)
	languageScript := ""
	if language != "" {
		languageScript = "localStorage.setItem('i18nextLng', " + strconv.Quote(language) + ");"
	}
	return "<!doctype html><html><head><meta charset=\"utf-8\"><title>Redirecting…</title></head><body>" +
		"<script>try{localStorage.setItem('user', JSON.stringify(" + escaped + "));" +
		"localStorage.setItem('uid', " + strconv.Quote(uid) + ");" + languageScript + "}catch(e){}" +
		"location.replace(" + ssoScriptSafe(strconv.Quote(redirectPath)) + ");</script>" +
		"<noscript><a href=\"" + html.EscapeString(redirectPath) + "\">Continue</a></noscript></body></html>"
}

// GetSSOTicket 供 www 退出前查询票据是否已消费及对应的控制台会话 SID。
func GetSSOTicket(c *gin.Context) {
	userId := c.GetInt("id")
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "票据不存在"})
		return
	}
	record, err := model.GetSSOTicketById(id)
	if err != nil || record.UserId != userId {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "票据不存在"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data": gin.H{
			"consumed":    record.ConsumedAt > 0,
			"session_sid": record.SessionSid,
			"expires_at":  record.ExpiresAt,
			"revoked":     record.RevokedAt > 0,
		},
	})
}

// RevokeSSOTicket 吊销本人票据对应的控制台会话，供 www 退出时精确下线本次
// 控制台登录；其他设备或普通登录会话不受影响。
func RevokeSSOTicket(c *gin.Context) {
	userId := c.GetInt("id")
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "票据不存在"})
		return
	}
	if err := model.RevokeSSOTicket(id, userId); err != nil {
		if err == model.ErrSSOTicketNotFound {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "message": "票据不存在"})
			return
		}
		common.SysLog("revoke sso ticket failed: " + err.Error())
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "message": "吊销免登录会话失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}
