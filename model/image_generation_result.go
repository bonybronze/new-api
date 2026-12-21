package model

import "gorm.io/gorm"

// ImageGenerationResult stores the sanitized result of a synchronous media
// generation request. Large binary fields are removed before the row is
// written. ResultType keeps compatibility with the original image result
// table while allowing synchronous audio results to use the same detail API.
type ImageGenerationResult struct {
	Id                    int    `json:"id"`
	RequestId             string `json:"request_id" gorm:"index;size:64"`
	UserId                int    `json:"user_id" gorm:"index;not null"`
	LogId                 int    `json:"log_id,omitempty" gorm:"index"`
	Endpoint              string `json:"endpoint" gorm:"size:64;index"`
	ResultType            string `json:"result_type" gorm:"size:16;index;default:image"`
	ModelName             string `json:"model_name" gorm:"size:128;index"`
	ChannelId             int    `json:"channel_id" gorm:"index"`
	Status                string `json:"status" gorm:"size:16;index"`
	HttpStatus            int    `json:"http_status"`
	ResultCount           int    `json:"result_count"`
	ResponseSummary       string `json:"response_summary" gorm:"type:text"`
	UpstreamResponse      string `json:"upstream_response,omitempty" gorm:"type:text"`
	ErrorCode             string `json:"error_code,omitempty" gorm:"size:128"`
	ErrorMessage          string `json:"error_message,omitempty" gorm:"type:text"`
	Base64Filtered        bool   `json:"base64_filtered"`
	FilteredFields        string `json:"filtered_fields,omitempty" gorm:"type:text"`
	CreatedAt             int64  `json:"created_at" gorm:"autoCreateTime;index"`
	ExpiresAt             int64  `json:"expires_at,omitempty" gorm:"index"`
}

func (ImageGenerationResult) TableName() string { return "image_generation_results" }

func CreateImageGenerationResult(result *ImageGenerationResult) error {
	return DB.Create(result).Error
}

func GetImageGenerationResult(id int) (*ImageGenerationResult, error) {
	var result ImageGenerationResult
	err := DB.First(&result, id).Error
	if err == gorm.ErrRecordNotFound {
		return nil, err
	}
	return &result, err
}
