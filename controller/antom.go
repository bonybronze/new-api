package controller

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

type antomCreateResponse struct {
	Code        int    `json:"code"`
	Message     string `json:"msg"`
	CheckoutURL string `json:"checkout_url"`
}

type antomNodeOrderResponse struct {
	Code          int    `json:"code"`
	TradeNo       string `json:"trade_no"`
	Status        string `json:"status"`
	Paid          bool   `json:"paid"`
	AmountMinor   int64  `json:"amount_minor"`
	Currency      string `json:"currency"`
	TransactionID string `json:"transaction_id"`
}

type antomCreateOrderRequest struct {
	TradeNo          string `json:"trade_no"`
	AmountMinor      int64  `json:"amount_minor"`
	Currency         string `json:"currency"`
	Description      string `json:"description"`
	NotifyURL        string `json:"notify_url"`
	ReturnURL        string `json:"return_url"`
	BuyerReferenceID string `json:"buyer_reference_id"`
}

func antomSignature(body []byte, token string) string {
	h := sha256.New()
	h.Write([]byte(token))
	h.Write(body)
	return hex.EncodeToString(h.Sum(nil))
}

func antomEnabled(settings *operation_setting.PaymentSetting) bool {
	return settings != nil && settings.AntomEnabled && antomNodeConfigured(settings) &&
		settings.AntomUSDToCNY > 0 && !math.IsNaN(settings.AntomUSDToCNY) && !math.IsInf(settings.AntomUSDToCNY, 0)
}

func antomNodeConfigured(settings *operation_setting.PaymentSetting) bool {
	return settings != nil && strings.TrimSpace(settings.AntomNodeURL) != "" &&
		strings.TrimSpace(settings.AntomNodeToken) != "" && strings.TrimSpace(settings.AntomNotifyURL) != ""
}

func antomNodeRequest(c *gin.Context, settings *operation_setting.PaymentSetting, path string, payload any) (*http.Response, []byte, error) {
	body, err := common.Marshal(payload)
	if err != nil {
		return nil, nil, err
	}
	request, err := http.NewRequestWithContext(c.Request.Context(), http.MethodPost, strings.TrimRight(settings.AntomNodeURL, "/")+path, bytes.NewReader(body))
	if err != nil {
		return nil, nil, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-New-API-Signature", antomSignature(body, settings.AntomNodeToken))
	client := &http.Client{Timeout: 20 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		return nil, nil, err
	}
	responseBody, readErr := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	_ = response.Body.Close()
	if readErr != nil {
		return response, nil, readErr
	}
	return response, responseBody, nil
}

func antomReturnURL(c *gin.Context, tradeNo string) string {
	base := strings.TrimRight(system_setting.ServerAddress, "/")
	origin := strings.TrimSpace(c.GetHeader("Origin"))
	if origin == "" {
		scheme := "https"
		forwardedProto := strings.TrimSpace(strings.Split(c.GetHeader("X-Forwarded-Proto"), ",")[0])
		if forwardedProto == "http" || forwardedProto == "https" {
			scheme = forwardedProto
		} else if c.Request.TLS == nil {
			scheme = "http"
		}
		origin = scheme + "://" + c.Request.Host
	}
	if validatedOrigin := validateAntomReturnOrigin(origin); validatedOrigin != "" {
		base = validatedOrigin
	}
	return base + common.ThemeAwarePath("/console/topup") + "?antom_trade_no=" + url.QueryEscape(tradeNo)
}

func validateAntomReturnOrigin(rawOrigin string) string {
	parsed, err := url.Parse(strings.TrimSpace(rawOrigin))
	if err != nil || parsed.User != nil || parsed.Hostname() == "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return ""
	}
	if parsed.Path != "" && parsed.Path != "/" {
		return ""
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return ""
	}
	return strings.TrimRight(parsed.Scheme+"://"+parsed.Host, "/")
}

func RequestAntomPay(c *gin.Context) {
	settings := operation_setting.GetPaymentSetting()
	if !operation_setting.IsPaymentComplianceConfirmed() || !antomEnabled(settings) {
		common.ApiErrorMsg(c, "Antom payment is not enabled")
		return
	}
	var req AmountRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil || req.Amount < getMinTopup() {
		common.ApiErrorMsg(c, "Invalid top-up amount")
		return
	}
	userID := c.GetInt("id")
	group, err := model.GetUserGroup(userID, true)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	// Reuse the established CNY payable calculation (price, group ratio and
	// configured preset discount); frontend display FX is deliberately ignored.
	cnyPayable := getPayMoney(req.Amount, group)
	if cnyPayable < 0.01 || math.IsNaN(cnyPayable) || math.IsInf(cnyPayable, 0) {
		common.ApiErrorMsg(c, "Invalid top-up amount")
		return
	}
	usdMinorDecimal := decimal.NewFromFloat(cnyPayable).Div(decimal.NewFromFloat(settings.AntomUSDToCNY)).Mul(decimal.NewFromInt(100)).Round(0)
	if usdMinorDecimal.Sign() <= 0 || usdMinorDecimal.GreaterThan(decimal.NewFromInt(100000)) {
		common.ApiErrorMsg(c, "Antom payment amount must be between $0.01 and $1,000.00")
		return
	}
	amountMinor := usdMinorDecimal.IntPart()
	tradeNo := fmt.Sprintf("ANT%d%d", userID, time.Now().UnixNano())
	topUp := &model.TopUp{
		UserId: userID, Amount: req.Amount, Money: cnyPayable, PaymentAmountMinor: amountMinor,
		PaymentCurrency: "USD", PaymentExchangeRate: settings.AntomUSDToCNY,
		TradeNo: tradeNo, PaymentMethod: model.PaymentMethodAntom, PaymentProvider: model.PaymentProviderAntom,
		CreateTime: time.Now().Unix(), Status: common.TopUpStatusPending,
	}
	if err := topUp.Insert(); err != nil {
		common.ApiError(c, err)
		return
	}
	payload := antomCreateOrderRequest{
		TradeNo:          tradeNo,
		AmountMinor:      amountMinor,
		Currency:         "USD",
		Description:      fmt.Sprintf("Newtoken wallet top-up (%d CNY credit)", req.Amount),
		NotifyURL:        settings.AntomNotifyURL,
		ReturnURL:        antomReturnURL(c, tradeNo),
		BuyerReferenceID: fmt.Sprintf("newapi-user-%d", userID),
	}
	response, responseBody, err := antomNodeRequest(c, settings, "/new-api/antom/create", payload)
	if err != nil {
		logger.LogError(c.Request.Context(), fmt.Sprintf("Antom checkout create request failed trade_no=%s: %v", tradeNo, err))
		// A timeout can happen after the node created the Antom session. Keep the
		// order pending so the wallet query can reconcile it instead of risking a
		// paid session that can no longer be credited.
		common.ApiErrorMsg(c, "Unable to create Antom checkout session")
		return
	}
	var result antomCreateResponse
	if response.StatusCode/100 != 2 || common.Unmarshal(responseBody, &result) != nil || result.Code != 1 || strings.TrimSpace(result.CheckoutURL) == "" {
		logger.LogError(c.Request.Context(), fmt.Sprintf("Antom checkout create failed trade_no=%s status=%d", tradeNo, response.StatusCode))
		// Only a definite node-side client rejection proves no checkout could
		// have been created. 5xx and malformed 2xx responses remain reconcilable.
		if response.StatusCode >= 400 && response.StatusCode < 500 {
			_ = model.UpdatePendingTopUpStatus(tradeNo, model.PaymentProviderAntom, common.TopUpStatusFailed)
		}
		common.ApiErrorMsg(c, "Unable to create Antom checkout session")
		return
	}
	checkoutURL, parseErr := url.Parse(result.CheckoutURL)
	if parseErr != nil || checkoutURL.Scheme != "https" || checkoutURL.Host == "" || checkoutURL.User != nil {
		logger.LogError(c.Request.Context(), fmt.Sprintf("Antom checkout returned an invalid redirect URL trade_no=%s", tradeNo))
		common.ApiErrorMsg(c, "Unable to create Antom checkout session")
		return
	}
	common.ApiSuccess(c, gin.H{"trade_no": tradeNo, "checkout_url": result.CheckoutURL, "amount_minor": amountMinor, "currency": "USD"})
}

func QueryAntomOrders(c *gin.Context) {
	settings := operation_setting.GetPaymentSetting()
	tradeNo := strings.TrimSpace(c.Query("trade_no"))
	query := model.DB.Where("user_id = ? AND payment_provider = ? AND status = ?", c.GetInt("id"), model.PaymentProviderAntom, common.TopUpStatusPending)
	if tradeNo != "" {
		query = query.Where("trade_no = ?", tradeNo)
	}
	var orders []*model.TopUp
	if err := query.Order("id desc").Limit(20).Find(&orders).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	if antomNodeConfigured(settings) {
		for _, order := range orders {
			response, body, err := antomNodeRequest(c, settings, "/new-api/antom/query", gin.H{"trade_no": order.TradeNo})
			if err != nil || response.StatusCode/100 != 2 {
				continue
			}
			var result antomNodeOrderResponse
			if common.Unmarshal(body, &result) != nil || result.Code != 1 || result.TradeNo != order.TradeNo {
				continue
			}
			if result.Status == "SUCCESS" && result.Paid && result.Currency == order.PaymentCurrency && result.AmountMinor == order.PaymentAmountMinor {
				if err := model.CompleteAntomTopUp(order.TradeNo, c.ClientIP()); err != nil {
					logger.LogError(c.Request.Context(), fmt.Sprintf("Antom top-up completion failed trade_no=%s error=%v", order.TradeNo, err))
					common.ApiErrorMsg(c, "Antom payment is confirmed but local order reconciliation is pending")
					return
				}
			} else if result.Status == "FAILED" || result.Status == "CANCELLED" {
				_ = model.UpdatePendingTopUpStatus(order.TradeNo, model.PaymentProviderAntom, common.TopUpStatusFailed)
			}
		}
	}
	if tradeNo != "" {
		var order model.TopUp
		if err := model.DB.Where("user_id = ? AND payment_provider = ? AND trade_no = ?", c.GetInt("id"), model.PaymentProviderAntom, tradeNo).First(&order).Error; err != nil {
			common.ApiErrorMsg(c, "Antom top-up order not found")
			return
		}
		common.ApiSuccess(c, gin.H{"trade_no": order.TradeNo, "status": order.Status, "paid": order.Status == common.TopUpStatusSuccess, "amount_minor": order.PaymentAmountMinor, "currency": order.PaymentCurrency})
		return
	}
	var pending []*model.TopUp
	if err := model.DB.Where("user_id = ? AND payment_provider = ? AND status = ?", c.GetInt("id"), model.PaymentProviderAntom, common.TopUpStatusPending).Order("id desc").Limit(20).Find(&pending).Error; err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"orders": pending})
}

func AntomNotify(c *gin.Context) {
	settings := operation_setting.GetPaymentSetting()
	if strings.TrimSpace(settings.AntomNodeToken) == "" {
		c.Status(http.StatusUnauthorized)
		return
	}
	body, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil {
		c.Status(http.StatusBadRequest)
		return
	}
	supplied := strings.TrimSpace(c.GetHeader("X-New-API-Signature"))
	expected := antomSignature(body, settings.AntomNodeToken)
	if len(supplied) != len(expected) || supplied == "" || subtle.ConstantTimeCompare([]byte(strings.ToLower(supplied)), []byte(expected)) != 1 {
		c.Status(http.StatusUnauthorized)
		return
	}
	var notification antomNodeOrderResponse
	if common.Unmarshal(body, &notification) != nil || notification.Code != 1 || notification.TradeNo == "" {
		c.Status(http.StatusBadRequest)
		return
	}
	order := model.GetTopUpByTradeNo(notification.TradeNo)
	if order == nil || order.PaymentProvider != model.PaymentProviderAntom || order.PaymentCurrency != notification.Currency || order.PaymentAmountMinor != notification.AmountMinor {
		c.Status(http.StatusBadRequest)
		return
	}
	switch notification.Status {
	case "SUCCESS":
		if !notification.Paid {
			c.Status(http.StatusBadRequest)
			return
		}
		if err := model.CompleteAntomTopUp(notification.TradeNo, c.ClientIP()); err != nil {
			logger.LogError(c.Request.Context(), fmt.Sprintf("Antom paid notification could not complete local order trade_no=%s error=%v", notification.TradeNo, err))
			c.Status(http.StatusInternalServerError)
			return
		}
	case "FAILED", "CANCELLED":
		if notification.Paid {
			c.Status(http.StatusBadRequest)
			return
		}
		if err := model.UpdatePendingTopUpStatus(notification.TradeNo, model.PaymentProviderAntom, common.TopUpStatusFailed); err != nil {
			// A repeated failure after the order already reached a terminal state
			// is safe to acknowledge. A paid notification is not acknowledged by
			// this branch and will be reconciled/alerted instead.
			current := model.GetTopUpByTradeNo(notification.TradeNo)
			if current == nil || (current.Status != common.TopUpStatusSuccess && current.Status != common.TopUpStatusFailed && current.Status != common.TopUpStatusExpired) {
				logger.LogError(c.Request.Context(), fmt.Sprintf("Antom terminal notification could not update local order trade_no=%s status=%s error=%v", notification.TradeNo, notification.Status, err))
				c.Status(http.StatusInternalServerError)
				return
			}
		}
	default:
		c.Status(http.StatusBadRequest)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true})
}
