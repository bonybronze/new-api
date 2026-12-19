package setting

import (
	"fmt"
	"maps"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

const SeedanceFilterLowestResolutionGroupsOption = "SeedanceFilterLowestResolutionGroups"

var seedanceFilterLowestResolutionGroups = map[string]bool{}
var seedanceGroupResolutionMutex sync.RWMutex

func GetSeedanceFilterLowestResolutionGroups() map[string]bool {
	seedanceGroupResolutionMutex.RLock()
	defer seedanceGroupResolutionMutex.RUnlock()
	return maps.Clone(seedanceFilterLowestResolutionGroups)
}

func SeedanceFilterLowestResolutionGroups2JSONString() string {
	raw, _ := common.Marshal(GetSeedanceFilterLowestResolutionGroups())
	return string(raw)
}

func ParseSeedanceFilterLowestResolutionGroups(value string) (map[string]bool, error) {
	var raw map[string]*bool
	if err := common.UnmarshalJsonStr(value, &raw); err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, fmt.Errorf("expected an object mapping pricing groups to booleans")
	}
	groups := make(map[string]bool, len(raw))
	for group, enabled := range raw {
		if strings.TrimSpace(group) == "" || enabled == nil {
			return nil, fmt.Errorf("invalid resolution filter for group %q", group)
		}
		if *enabled {
			groups[group] = true
		}
	}
	return groups, nil
}

func UpdateSeedanceFilterLowestResolutionGroups(value string) error {
	groups, err := ParseSeedanceFilterLowestResolutionGroups(value)
	if err != nil {
		return err
	}
	seedanceGroupResolutionMutex.Lock()
	seedanceFilterLowestResolutionGroups = groups
	seedanceGroupResolutionMutex.Unlock()
	return nil
}
