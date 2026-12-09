package happywan

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relay/channel"
	"github.com/QuantumNous/new-api/relay/channel/task/taskcommon"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

const (
	createPath = "/api/v1/services/aigc/video-generation/video-synthesis"
	taskPath   = "/api/v1/tasks/"
	requestKey = "happywan_submit_request"
)

var ModelList = []string{"happywan", "happywan-prime"}

type TaskAdaptor struct {
	taskcommon.BaseBilling
	apiKey  string
	baseURL string
}

func (a *TaskAdaptor) Init(info *relaycommon.RelayInfo) {
	a.apiKey = info.ApiKey
	a.baseURL = strings.TrimRight(info.ChannelBaseUrl, "/")
}

func (a *TaskAdaptor) ValidateRequestAndSetAction(c *gin.Context, info *relaycommon.RelayInfo) *dto.TaskError {
	var request struct {
		Model      string          `json:"model"`
		Input      json.RawMessage `json:"input"`
		Parameters json.RawMessage `json:"parameters"`
	}
	if err := common.UnmarshalBodyReusable(c, &request); err != nil {
		return service.TaskErrorWrapperLocal(err, "invalid_request", http.StatusBadRequest)
	}
	if request.Model != "happywan" && request.Model != "happywan-prime" {
		return service.TaskErrorWrapperLocal(fmt.Errorf("unsupported model: %s", request.Model), "invalid_model", http.StatusBadRequest)
	}
	var input struct {
		Prompt string `json:"prompt"`
		Media  []struct {
			Type string `json:"type"`
			URL  string `json:"url"`
		} `json:"media"`
	}
	if len(request.Input) == 0 || common.Unmarshal(request.Input, &input) != nil {
		return service.TaskErrorWrapperLocal(fmt.Errorf("input must be an object"), "invalid_request", http.StatusBadRequest)
	}
	if strings.TrimSpace(input.Prompt) == "" && len(input.Media) == 0 {
		return service.TaskErrorWrapperLocal(fmt.Errorf("input.prompt or input.media is required"), "invalid_request", http.StatusBadRequest)
	}
	for _, media := range input.Media {
		if media.Type == "" || media.URL == "" {
			return service.TaskErrorWrapperLocal(fmt.Errorf("media type and url are required"), "invalid_request", http.StatusBadRequest)
		}
	}
	if len(request.Parameters) > 0 && string(request.Parameters) != "null" {
		var parameters map[string]json.RawMessage
		if err := common.Unmarshal(request.Parameters, &parameters); err != nil || parameters == nil {
			return service.TaskErrorWrapperLocal(fmt.Errorf("parameters must be an object"), "invalid_request", http.StatusBadRequest)
		}
	}
	storage, err := common.GetBodyStorage(c)
	if err != nil {
		return service.TaskErrorWrapper(err, "read_request_failed", http.StatusBadRequest)
	}
	body, err := storage.Bytes()
	if err != nil {
		return service.TaskErrorWrapper(err, "read_request_failed", http.StatusBadRequest)
	}
	c.Set(requestKey, body)
	info.OriginModelName = request.Model
	info.Action = constant.TaskActionGenerate
	if input.Prompt != "" && len(input.Media) == 0 {
		info.Action = constant.TaskActionTextGenerate
	}

	resolution := "1080P"
	if len(request.Parameters) > 0 {
		var parameters struct {
			Resolution string `json:"resolution"`
		}
		_ = common.Unmarshal(request.Parameters, &parameters)
		if strings.TrimSpace(parameters.Resolution) != "" {
			resolution = strings.ToUpper(strings.TrimSpace(parameters.Resolution))
		}
	}
	if resolution != "480P" && resolution != "720P" && resolution != "1080P" {
		return service.TaskErrorWrapperLocal(fmt.Errorf("unsupported resolution: %s", resolution), "invalid_resolution", http.StatusBadRequest)
	}
	price, ok := ratio_setting.GetHappyWanResolutionPrice(request.Model, resolution)
	if !ok {
		return service.TaskErrorWrapperLocal(fmt.Errorf("HappyWan pricing is not configured for %s %s", request.Model, resolution), "pricing_not_configured", http.StatusBadRequest)
	}
	info.HappyWanResolution = resolution
	info.HappyWanInputPrice = price.InputPrice
	info.HappyWanOutputPrice = price.OutputPrice
	configuredPricing, _ := ratio_setting.GetHappyWanPricing(request.Model)
	info.HappyWanPrices = make(map[string]relaycommon.HappyWanPrice, len(configuredPricing.Resolutions))
	for configuredResolution, configuredPrice := range configuredPricing.Resolutions {
		info.HappyWanPrices[configuredResolution] = relaycommon.HappyWanPrice{InputPrice: configuredPrice.InputPrice, OutputPrice: configuredPrice.OutputPrice}
	}
	info.HappyWanUsdExchangeRate = operation_setting.USDExchangeRate
	if info.HappyWanUsdExchangeRate <= 0 || math.IsNaN(info.HappyWanUsdExchangeRate) || math.IsInf(info.HappyWanUsdExchangeRate, 0) {
		return service.TaskErrorWrapperLocal(fmt.Errorf("USD exchange rate must be positive for HappyWan CNY prices"), "pricing_not_configured", http.StatusInternalServerError)
	}
	info.HappyWanPricingReady = true
	return nil
}

func (a *TaskAdaptor) BuildRequestURL(_ *relaycommon.RelayInfo) (string, error) {
	return a.baseURL + createPath, nil
}

func (a *TaskAdaptor) BuildRequestHeader(_ *gin.Context, req *http.Request, _ *relaycommon.RelayInfo) error {
	req.Header.Set("Authorization", "Bearer "+a.apiKey)
	req.Header.Set("Content-Type", "application/json")
	return nil
}

func (a *TaskAdaptor) BuildRequestBody(c *gin.Context, info *relaycommon.RelayInfo) (io.Reader, error) {
	value, ok := c.Get(requestKey)
	if !ok {
		return nil, fmt.Errorf("HappyWan request body is missing")
	}
	body, ok := value.([]byte)
	if !ok {
		return nil, fmt.Errorf("HappyWan request body is invalid")
	}
	var request map[string]json.RawMessage
	if err := common.Unmarshal(body, &request); err != nil {
		return nil, err
	}
	modelName := info.UpstreamModelName
	if modelName == "" {
		modelName = info.OriginModelName
	}
	modelJSON, err := common.Marshal(modelName)
	if err != nil {
		return nil, err
	}
	request["model"] = modelJSON
	requestBody, err := common.Marshal(request)
	if err != nil {
		return nil, err
	}
	return bytes.NewReader(requestBody), nil
}

func (a *TaskAdaptor) DoRequest(c *gin.Context, info *relaycommon.RelayInfo, requestBody io.Reader) (*http.Response, error) {
	return channel.DoTaskApiRequest(a, c, info, requestBody)
}

func (a *TaskAdaptor) DoResponse(c *gin.Context, resp *http.Response, info *relaycommon.RelayInfo) (string, []byte, *dto.TaskError) {
	defer resp.Body.Close()
	responseBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", nil, service.TaskErrorWrapper(err, "read_response_body_failed", http.StatusInternalServerError)
	}
	var response map[string]any
	if err := common.Unmarshal(responseBody, &response); err != nil {
		return "", nil, service.TaskErrorWrapper(err, "invalid_upstream_response", http.StatusBadGateway)
	}
	output, _ := response["output"].(map[string]any)
	if output == nil {
		output = map[string]any{}
		response["output"] = output
	}
	if code, _ := response["code"].(string); code != "" {
		message, _ := response["message"].(string)
		return "", nil, service.TaskErrorWrapper(fmt.Errorf("%s: %s", code, message), "upstream_error", resp.StatusCode)
	}
	upstreamTaskID, _ := output["task_id"].(string)
	if upstreamTaskID == "" {
		return "", nil, service.TaskErrorWrapper(fmt.Errorf("output.task_id is empty"), "invalid_upstream_response", http.StatusBadGateway)
	}
	output["task_id"] = info.PublicTaskID
	responseBody, err = common.Marshal(response)
	if err != nil {
		return "", nil, service.TaskErrorWrapper(err, "marshal_response_failed", http.StatusInternalServerError)
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", responseBody)
	return upstreamTaskID, responseBody, nil
}

func (a *TaskAdaptor) FetchTask(baseURL, key string, body map[string]any, proxy string) (*http.Response, error) {
	taskID, ok := body["task_id"].(string)
	if !ok || taskID == "" {
		return nil, fmt.Errorf("invalid task_id")
	}
	req, err := http.NewRequest(http.MethodGet, strings.TrimRight(baseURL, "/")+taskPath+taskID, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	client, err := service.GetHttpClientWithProxy(proxy)
	if err != nil {
		return nil, err
	}
	return client.Do(req)
}

func (a *TaskAdaptor) ParseTaskResult(body []byte) (*relaycommon.TaskInfo, error) {
	var response struct {
		Output struct {
			TaskStatus string `json:"task_status"`
			TaskID     string `json:"task_id"`
			VideoURL   string `json:"video_url"`
			Code       string `json:"code"`
			Message    string `json:"message"`
		} `json:"output"`
		Code      string `json:"code"`
		Message   string `json:"message"`
		Usage     map[string]json.RawMessage `json:"usage"`
	}
	if err := common.Unmarshal(body, &response); err != nil {
		return nil, err
	}
	result := &relaycommon.TaskInfo{TaskID: response.Output.TaskID}
	switch strings.ToUpper(response.Output.TaskStatus) {
	case "PENDING":
		result.Status = model.TaskStatusQueued
	case "RUNNING":
		result.Status = model.TaskStatusInProgress
	case "SUCCEEDED":
		result.Status = model.TaskStatusSuccess
		result.Url = response.Output.VideoURL
	case "FAILED", "CANCELED", "UNKNOWN":
		result.Status = model.TaskStatusFailure
		result.Reason = response.Output.Message
		if result.Reason == "" {
			result.Reason = response.Message
		}
		if result.Reason == "" {
			result.Reason = response.Output.Code
		}
	default:
		return nil, fmt.Errorf("unknown HappyWan task status %q", response.Output.TaskStatus)
	}
	if result.Status == model.TaskStatusSuccess {
		usage := relaycommon.HappyWanUsage{}
		inputOK := decodeUsageFloat(response.Usage, "input_video_duration", &usage.InputVideoDuration)
		outputOK := decodeUsageFloat(response.Usage, "output_video_duration", &usage.OutputVideoDuration)
		var sr float64
		srOK := decodeUsageFloat(response.Usage, "SR", &sr)
		if srOK {
			switch int(sr) {
			case 480, 720, 1080:
				usage.Resolution = fmt.Sprintf("%dP", int(sr))
			}
		}
		usage.Valid = inputOK && outputOK && usage.InputVideoDuration >= 0 && usage.OutputVideoDuration >= 0 && !math.IsInf(usage.InputVideoDuration, 0) && !math.IsNaN(usage.InputVideoDuration) && !math.IsInf(usage.OutputVideoDuration, 0) && !math.IsNaN(usage.OutputVideoDuration)
		result.HappyWanUsage = &usage
	}
	return result, nil
}

func decodeUsageFloat(usage map[string]json.RawMessage, key string, value *float64) bool {
	raw, ok := usage[key]
	if !ok {
		return false
	}
	return common.Unmarshal(raw, value) == nil
}

func (a *TaskAdaptor) AdjustBillingOnComplete(task *model.Task, result *relaycommon.TaskInfo) int {
	context := task.PrivateData.BillingContext
	if context == nil || !context.HappyWanSecondBilling || result.HappyWanUsage == nil || !result.HappyWanUsage.Valid {
		return 0
	}
	resolution := context.HappyWanResolution
	if result.HappyWanUsage.Resolution != "" {
		resolution = result.HappyWanUsage.Resolution
	}
	price, ok := context.HappyWanPrices[resolution]
	if !ok {
		return 0
	}
	return CalculateQuota(result.HappyWanUsage.InputVideoDuration, result.HappyWanUsage.OutputVideoDuration, price.InputPrice, price.OutputPrice, context.GroupRatio, context.QuotaPerUnit, context.HappyWanUsdExchangeRate)
}

func CalculateQuota(inputSeconds, outputSeconds, inputPrice, outputPrice, groupRatio, quotaPerUnit, usdExchangeRate float64) int {
	cost := inputSeconds*inputPrice + outputSeconds*outputPrice
	if cost <= 0 || groupRatio <= 0 || quotaPerUnit <= 0 || usdExchangeRate <= 0 || math.IsNaN(cost) || math.IsInf(cost, 0) {
		return 0
	}
	// The provider's published amounts round the combined fee up to cents.
	cost = math.Ceil(cost*100) / 100
	// HappyWan settings are entered in CNY; quota is internally USD-based.
	return int(math.Ceil(cost / usdExchangeRate * groupRatio * quotaPerUnit))
}

func BuildPublicTaskResponse(taskID string, status model.TaskStatus, failReason string, data []byte) ([]byte, error) {
	response := map[string]any{}
	if len(data) > 0 {
		if err := common.Unmarshal(data, &response); err != nil { return nil, err }
	}
	if response == nil { response = map[string]any{} }
	output, _ := response["output"].(map[string]any)
	if output == nil { output = map[string]any{}; response["output"] = output }
	output["task_id"] = taskID
	if _, ok := output["task_status"]; !ok {
		switch status {
		case model.TaskStatusSuccess: output["task_status"] = "SUCCEEDED"
		case model.TaskStatusFailure: output["task_status"] = "FAILED"
		case model.TaskStatusInProgress: output["task_status"] = "RUNNING"
		default: output["task_status"] = "PENDING"
		}
	}
	if status == model.TaskStatusFailure {
		if _, ok := output["message"]; !ok && failReason != "" { output["message"] = failReason }
		if _, ok := output["code"]; !ok { output["code"] = "TaskFailed" }
	}
	if response["request_id"] == nil { response["request_id"] = "newapi-" + taskID }
	return common.Marshal(response)
}

func (a *TaskAdaptor) GetModelList() []string { return ModelList }

func (a *TaskAdaptor) GetChannelName() string { return "HappyWan" }

func (a *TaskAdaptor) EstimateBilling(_ *gin.Context, _ *relaycommon.RelayInfo) map[string]float64 {
	return nil
}

func (a *TaskAdaptor) AdjustBillingOnSubmit(_ *relaycommon.RelayInfo, _ []byte) map[string]float64 {
	return nil
}

var _ channel.TaskAdaptor = (*TaskAdaptor)(nil)
