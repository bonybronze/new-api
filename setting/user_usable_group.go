package setting

import (
	"sync"

	"github.com/QuantumNous/new-api/common"
)

var userUsableGroups = map[string]string{
	"default": "默认分组",
	"vip":     "vip分组",
}
var userUsableGroupsMutex sync.RWMutex
var groupDescriptions = map[string]string{}
var groupDescriptionsMutex sync.RWMutex

// Group descriptions are metadata, independent of public group availability.
func GroupDescriptions2JSONString() string {
	groupDescriptionsMutex.RLock()
	defer groupDescriptionsMutex.RUnlock()
	raw, _ := common.Marshal(groupDescriptions)
	return string(raw)
}

func UpdateGroupDescriptionsByJSONString(value string) error {
	groups := map[string]string{}
	if err := common.UnmarshalJsonStr(value, &groups); err != nil {
		return err
	}
	groupDescriptionsMutex.Lock()
	groupDescriptions = groups
	groupDescriptionsMutex.Unlock()
	return nil
}

func GetGroupDescription(groupName string) string {
	groupDescriptionsMutex.RLock()
	desc, exists := groupDescriptions[groupName]
	groupDescriptionsMutex.RUnlock()
	if exists {
		return desc
	}
	// Preserve descriptions saved before independent metadata was introduced.
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()
	return userUsableGroups[groupName]
}

var authorizationRequiredGroups = map[string]bool{}
var authorizationRequiredGroupsMutex sync.RWMutex

func GetUserUsableGroupsCopy() map[string]string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	copyUserUsableGroups := make(map[string]string)
	for k, v := range userUsableGroups {
		copyUserUsableGroups[k] = v
	}
	return copyUserUsableGroups
}

func UserUsableGroups2JSONString() string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	jsonBytes, err := common.Marshal(userUsableGroups)
	if err != nil {
		common.SysLog("error marshalling user groups: " + err.Error())
	}
	return string(jsonBytes)
}

func UpdateUserUsableGroupsByJSONString(jsonStr string) error {
	userUsableGroupsMutex.Lock()
	defer userUsableGroupsMutex.Unlock()

	userUsableGroups = make(map[string]string)
	return common.UnmarshalJsonStr(jsonStr, &userUsableGroups)
}

func GetUsableGroupDescription(groupName string) string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	if desc, ok := userUsableGroups[groupName]; ok {
		return desc
	}
	return groupName
}

func GetAuthorizationRequiredGroupsCopy() map[string]bool {
	authorizationRequiredGroupsMutex.RLock()
	defer authorizationRequiredGroupsMutex.RUnlock()

	groups := make(map[string]bool, len(authorizationRequiredGroups))
	for group, required := range authorizationRequiredGroups {
		if required {
			groups[group] = true
		}
	}
	return groups
}

func AuthorizationRequiredGroups2JSONString() string {
	authorizationRequiredGroupsMutex.RLock()
	defer authorizationRequiredGroupsMutex.RUnlock()

	jsonBytes, err := common.Marshal(authorizationRequiredGroups)
	if err != nil {
		common.SysLog("error marshalling authorization-required groups: " + err.Error())
	}
	return string(jsonBytes)
}

func UpdateAuthorizationRequiredGroupsByJSONString(jsonStr string) error {
	groups := make(map[string]bool)
	if err := common.UnmarshalJsonStr(jsonStr, &groups); err != nil {
		return err
	}

	filtered := make(map[string]bool, len(groups))
	for group, required := range groups {
		if required {
			filtered[group] = true
		}
	}

	authorizationRequiredGroupsMutex.Lock()
	authorizationRequiredGroups = filtered
	authorizationRequiredGroupsMutex.Unlock()
	return nil
}
