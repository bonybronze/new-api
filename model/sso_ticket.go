package model

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"time"

	"gorm.io/gorm"
)

// SSOTicket 是一次性控制台免登录票据。票据原文只出现在创建响应与跳转 URL
// 中，数据库只保存 SHA-256 哈希；消费后记录关联的会话 SID，退出 www 时可按
// 票据精确吊销对应的控制台会话。
type SSOTicket struct {
	Id         int    `json:"id" gorm:"primaryKey"`
	UserId     int    `json:"user_id" gorm:"index;not null"`
	TokenHash  string `json:"-" gorm:"type:char(64);uniqueIndex;not null"`
	ExpiresAt  int64  `json:"expires_at" gorm:"index;not null"`
	ConsumedAt int64  `json:"consumed_at" gorm:"not null;default:0"`
	SessionSid string `json:"session_sid" gorm:"type:varchar(64);not null;default:''"`
	RevokedAt  int64  `json:"revoked_at" gorm:"not null;default:0"`
	CreatedAt  int64  `json:"created_at" gorm:"autoCreateTime"`
}

var (
	ErrSSOTicketNotFound = errors.New("sso ticket not found")
	ErrSSOTicketExpired  = errors.New("sso ticket expired or consumed")
)

func hashSSOTicketToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func generateSSOTicketToken() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func generateSSOSessionSid() (string, error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw), nil
}

// CreateSSOTicket 生成一次性票据并写入数据库。返回值中的票据为原文，调用方需
// 立即返回给用户且不得落库或写日志。
func CreateSSOTicket(userId int, ttl time.Duration) (string, *SSOTicket, error) {
	token, err := generateSSOTicketToken()
	if err != nil {
		return "", nil, err
	}
	record := &SSOTicket{
		UserId:    userId,
		TokenHash: hashSSOTicketToken(token),
		ExpiresAt: time.Now().Add(ttl).Unix(),
	}
	if err := DB.Create(record).Error; err != nil {
		return "", nil, err
	}
	return token, record, nil
}

// ConsumeSSOTicket 原子消费票据：只有首次且未过期的票据能更新成功。
func ConsumeSSOTicket(token string) (*SSOTicket, error) {
	if token == "" {
		return nil, ErrSSOTicketNotFound
	}
	sid, err := generateSSOSessionSid()
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	result := DB.Model(&SSOTicket{}).
		Where("token_hash = ? AND consumed_at = 0 AND revoked_at = 0 AND expires_at > ?", hashSSOTicketToken(token), now).
		Updates(map[string]interface{}{"consumed_at": now, "session_sid": sid})
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, ErrSSOTicketExpired
	}
	var record SSOTicket
	if err := DB.Where("token_hash = ?", hashSSOTicketToken(token)).First(&record).Error; err != nil {
		return nil, err
	}
	return &record, nil
}

func GetSSOTicketById(id int) (*SSOTicket, error) {
	if id <= 0 {
		return nil, ErrSSOTicketNotFound
	}
	var record SSOTicket
	if err := DB.First(&record, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrSSOTicketNotFound
		}
		return nil, err
	}
	return &record, nil
}

// IsSSOTicketRevoked 供鉴权链路判断控制台会话是否已被 www 退出吊销。票据未
// 消费或不存在时返回 false，避免把其他登录方式的会话误判为失效。
func IsSSOTicketRevoked(id int) (bool, error) {
	if id <= 0 {
		return false, nil
	}
	var record SSOTicket
	err := DB.Select("id", "revoked_at").First(&record, "id = ?", id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return record.RevokedAt > 0, nil
}

// RevokeSSOTicket 吊销本人票据关联的控制台会话。票据不存在或不属于该用户时
// 返回 ErrSSOTicketNotFound；重复吊销视为成功。
func RevokeSSOTicket(id, userId int) error {
	record, err := GetSSOTicketById(id)
	if err != nil {
		return err
	}
	if record.UserId != userId {
		return ErrSSOTicketNotFound
	}
	return DB.Model(&SSOTicket{}).Where("id = ? AND revoked_at = 0", id).Update("revoked_at", time.Now().Unix()).Error
}

// CleanupSSOTickets 清理超过控制台会话最长存活期的票据记录，保证吊销状态在
// 会话自然过期前始终可查。
func CleanupSSOTickets(before int64) error {
	return DB.Where("created_at < ?", before).Delete(&SSOTicket{}).Error
}
