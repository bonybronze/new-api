package model

import (
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	SmartGroupMaxDepth     = 8
	SmartGroupMaxNodes     = 256
	SmartGroupModeValue    = "value"
	SmartGroupModePresence = "presence"
)

type SmartGroupNode struct {
	Parameter    string                `json:"parameter"`
	Mode         string                `json:"mode"`
	LegacySource bool                  `json:"legacy_source,omitempty"`
	Routes       []SmartGroupNodeRoute `json:"routes,omitempty"`
	Default      *SmartGroupTarget     `json:"default,omitempty"`
	Present      *SmartGroupTarget     `json:"present,omitempty"`
	Absent       *SmartGroupTarget     `json:"absent,omitempty"`
}

type SmartGroupNodeRoute struct {
	Values []string         `json:"values"`
	Target SmartGroupTarget `json:"target"`
}

type SmartGroupTarget struct {
	Group string          `json:"group,omitempty"`
	Node  *SmartGroupNode `json:"node,omitempty"`
}

// RoutingTree describes the effective rules while preserving the source of rules written in the legacy format.
func (group SmartGroup) RoutingTree() *SmartGroupNode {
	if group.Tree != nil {
		return group.Tree
	}
	root := &SmartGroupNode{Parameter: strings.TrimSpace(group.Parameter), Mode: SmartGroupModeValue, LegacySource: true}
	fallback := legacySmartGroupTarget(group.DefaultGroup, group.DefaultPresence)
	root.Default = &fallback
	for _, route := range group.Routes {
		root.Routes = append(root.Routes, SmartGroupNodeRoute{Values: route.Values, Target: legacySmartGroupTarget(route.Group, route.Presence)})
	}
	return root
}

func legacySmartGroupTarget(group string, presence *SmartGroupPresenceRoute) SmartGroupTarget {
	if presence == nil {
		return SmartGroupTarget{Group: group}
	}
	return SmartGroupTarget{Node: &SmartGroupNode{
		Parameter: presence.Parameter, Mode: SmartGroupModePresence, LegacySource: true,
		Present: &SmartGroupTarget{Group: presence.PresentGroup},
		Absent:  &SmartGroupTarget{Group: presence.AbsentGroup},
	}}
}

// visitPricingGroupTargets visits effective leaves in either persisted format. It
// is shared by discovery, permission synchronization and group management.
func (group *SmartGroup) visitPricingGroupTargets(visit func(*string)) {
	if group.Tree != nil {
		group.Tree.visitPricingGroupTargets(visit, 1)
		return
	}
	if group.DefaultPresence != nil {
		visit(&group.DefaultPresence.PresentGroup)
		visit(&group.DefaultPresence.AbsentGroup)
	} else {
		visit(&group.DefaultGroup)
	}
	for i := range group.Routes {
		route := &group.Routes[i]
		if route.Presence != nil {
			visit(&route.Presence.PresentGroup)
			visit(&route.Presence.AbsentGroup)
		} else {
			visit(&route.Group)
		}
	}
}

func (node *SmartGroupNode) visitPricingGroupTargets(visit func(*string), depth int) {
	if node == nil || depth > SmartGroupMaxDepth {
		return
	}
	if node.Mode == SmartGroupModePresence {
		node.Present.visitPricingGroupTargets(visit, depth)
		node.Absent.visitPricingGroupTargets(visit, depth)
		return
	}
	for i := range node.Routes {
		node.Routes[i].Target.visitPricingGroupTargets(visit, depth)
	}
	node.Default.visitPricingGroupTargets(visit, depth)
}

func (target *SmartGroupTarget) visitPricingGroupTargets(visit func(*string), depth int) {
	if target == nil {
		return
	}
	if target.Node != nil {
		target.Node.visitPricingGroupTargets(visit, depth+1)
		return
	}
	if target.Group != "" {
		visit(&target.Group)
	}
}

func (node *SmartGroupNode) validate(pricingGroups map[string]float64, depth int, remaining *int) error {
	if depth > SmartGroupMaxDepth {
		return fmt.Errorf("routing tree cannot exceed %d decision levels", SmartGroupMaxDepth)
	}
	if node.Parameter != strings.TrimSpace(node.Parameter) || node.Parameter == "" {
		return errors.New("invalid routing parameter")
	}
	if !node.LegacySource || node.Mode != SmartGroupModeValue {
		if err := ValidateSmartGroupParameterPath(node.Parameter); err != nil {
			return fmt.Errorf("invalid routing parameter %q: %w", node.Parameter, err)
		}
	}
	switch node.Mode {
	case SmartGroupModeValue:
		if node.Present != nil || node.Absent != nil {
			return fmt.Errorf("value routing for %q cannot include presence targets", node.Parameter)
		}
		if err := node.Default.validate(pricingGroups, depth, remaining); err != nil {
			return fmt.Errorf("default target for %q: %w", node.Parameter, err)
		}
		seen := map[string]struct{}{}
		for i := range node.Routes {
			route := &node.Routes[i]
			if len(route.Values) == 0 {
				return fmt.Errorf("value routing for %q requires at least one value per branch", node.Parameter)
			}
			for _, value := range route.Values {
				value = strings.TrimSpace(value)
				if value == "" {
					return fmt.Errorf("value routing for %q has an empty match value", node.Parameter)
				}
				if _, exists := seen[value]; exists {
					return fmt.Errorf("value routing for %q has duplicate value %q", node.Parameter, value)
				}
				seen[value] = struct{}{}
			}
			if err := route.Target.validate(pricingGroups, depth, remaining); err != nil {
				return fmt.Errorf("branch %d for %q: %w", i+1, node.Parameter, err)
			}
		}
	case SmartGroupModePresence:
		if len(node.Routes) != 0 || node.Default != nil {
			return fmt.Errorf("presence routing for %q cannot include value targets", node.Parameter)
		}
		if err := node.Present.validate(pricingGroups, depth, remaining); err != nil {
			return fmt.Errorf("present target for %q: %w", node.Parameter, err)
		}
		if err := node.Absent.validate(pricingGroups, depth, remaining); err != nil {
			return fmt.Errorf("absent target for %q: %w", node.Parameter, err)
		}
	default:
		return fmt.Errorf("unknown routing mode %q", node.Mode)
	}
	return nil
}

func (target *SmartGroupTarget) validate(pricingGroups map[string]float64, depth int, remaining *int) error {
	if target == nil || (target.Group == "") == (target.Node == nil) {
		return errors.New("choose exactly one pricing group or next decision")
	}
	*remaining = *remaining - 1
	if *remaining < 0 {
		return fmt.Errorf("routing tree cannot exceed %d decisions and destinations", SmartGroupMaxNodes)
	}
	if target.Node != nil {
		return target.Node.validate(pricingGroups, depth+1, remaining)
	}
	if target.Group != strings.TrimSpace(target.Group) || !hasPricingGroup(pricingGroups, target.Group) {
		return fmt.Errorf("unknown pricing group %q", target.Group)
	}
	return nil
}

type SmartGroupInput struct {
	Body          []byte
	OriginalJSON  map[string]any
	Query         url.Values
	Form          url.Values
	JSON          bool
	ReadBody      func() ([]byte, error)
	PostFormValue func(string) string
	ParseForm     func(legacy bool) (url.Values, error)
}

type SmartGroupDecision struct {
	Group string           `json:"group"`
	Steps []SmartGroupStep `json:"steps"`
}

type SmartGroupStep struct {
	Parameter string `json:"parameter"`
	Mode      string `json:"mode"`
	Match     string `json:"match"`
	Value     string `json:"value,omitempty"`
}

// EvaluateSmartGroup is shared by live relay and admin preview. It walks only
// the matching branch and records configured values without exposing request data.
func EvaluateSmartGroup(group SmartGroup, input SmartGroupInput) (SmartGroupDecision, error) {
	decision := SmartGroupDecision{}
	request := smartGroupRequest{SmartGroupInput: input}
	node := group.RoutingTree()
	for depth := 1; depth <= SmartGroupMaxDepth; depth++ {
		step := SmartGroupStep{Parameter: node.Parameter, Mode: node.Mode}
		var target *SmartGroupTarget
		switch node.Mode {
		case SmartGroupModeValue:
			values, err := request.values(node)
			if err != nil {
				return SmartGroupDecision{}, err
			}
			step.Match, target = "default", node.Default
			for i := range node.Routes {
				route := &node.Routes[i]
				for _, value := range route.Values {
					value = strings.TrimSpace(value)
					if value == "" {
						continue
					}
					if _, ok := values[value]; ok {
						target, step.Match, step.Value = &route.Target, "value", value
						break
					}
				}
				if step.Match == "value" {
					break
				}
			}
		case SmartGroupModePresence:
			present, err := request.hasValue(node)
			if err != nil {
				return SmartGroupDecision{}, err
			}
			step.Match, target = "absent", node.Absent
			if present {
				step.Match, target = "present", node.Present
			}
		default:
			return SmartGroupDecision{}, fmt.Errorf("unknown routing mode %q", node.Mode)
		}
		decision.Steps = append(decision.Steps, step)
		if target == nil || (target.Group == "") == (target.Node == nil) {
			return SmartGroupDecision{}, errors.New("invalid smart group target")
		}
		if target.Node == nil {
			decision.Group = target.Group
			return decision, nil
		}
		node = target.Node
	}
	return SmartGroupDecision{}, fmt.Errorf("routing tree cannot exceed %d decision levels", SmartGroupMaxDepth)
}

type smartGroupRequest struct {
	SmartGroupInput
	parsedBody any
	bodyParsed bool
}

func (request *smartGroupRequest) bodyBytes() ([]byte, error) {
	if request.ReadBody != nil {
		body, err := request.ReadBody()
		if err != nil {
			return nil, err
		}
		request.Body, request.ReadBody = body, nil
	}
	return request.Body, nil
}

func (request *smartGroupRequest) jsonBody(original bool) (any, error) {
	if original && request.OriginalJSON != nil {
		return request.OriginalJSON, nil
	}
	if !request.bodyParsed {
		body, err := request.bodyBytes()
		if err != nil {
			return nil, err
		}
		request.bodyParsed = true
		if err := common.Unmarshal(body, &request.parsedBody); err != nil {
			return nil, err
		}
	}
	return request.parsedBody, nil
}

func (request *smartGroupRequest) values(node *SmartGroupNode) (map[string]struct{}, error) {
	values := map[string]struct{}{}
	parameter := strings.TrimSpace(node.Parameter)
	if parameter == "" {
		return nil, errors.New("smart group request parameter is not configured")
	}
	if node.LegacySource {
		value := request.Query.Get(parameter)
		if value == "" {
			if request.PostFormValue != nil {
				value = request.PostFormValue(parameter)
			} else {
				value = request.Form.Get(parameter)
			}
		}
		if value == "" {
			body, err := request.bodyBytes()
			if err != nil {
				return nil, err
			}
			result := gjson.GetBytes(body, parameter)
			if !result.Exists() {
				result = gjson.GetBytes(body, "metadata."+parameter)
			}
			switch result.Type {
			case gjson.String:
				value = result.String()
			case gjson.Null:
			default:
				value = result.Raw
			}
		}
		values[strings.TrimSpace(value)] = struct{}{}
		return values, nil
	}
	if !request.JSON {
		form := request.Form
		if request.ParseForm != nil {
			var err error
			form, err = request.ParseForm(false)
			if err != nil {
				return nil, err
			}
		}
		fields := form[parameter]
		if len(fields) == 0 {
			fields = request.Query[parameter]
		}
		for _, value := range fields {
			values[strings.TrimSpace(value)] = struct{}{}
		}
		return values, nil
	}
	body, err := request.jsonBody(true)
	if err != nil {
		return nil, err
	}
	visitSmartGroupPath(body, strings.Split(parameter, "."), func(value any) bool {
		switch value := value.(type) {
		case string:
			values[strings.TrimSpace(value)] = struct{}{}
		case bool:
			values[strconv.FormatBool(value)] = struct{}{}
		case float64:
			values[strconv.FormatFloat(value, 'f', -1, 64)] = struct{}{}
		}
		return false
	})
	return values, nil
}

func (request *smartGroupRequest) hasValue(node *SmartGroupNode) (bool, error) {
	parameter := strings.TrimSpace(node.Parameter)
	if parameter == "" {
		return false, errors.New("smart group presence parameter is not configured")
	}
	if node.LegacySource {
		for _, value := range request.Query[parameter] {
			if strings.TrimSpace(value) != "" {
				return true, nil
			}
		}
	}
	if node.LegacySource || !request.JSON {
		form := request.Form
		if request.ParseForm != nil {
			var err error
			form, err = request.ParseForm(node.LegacySource)
			if err != nil {
				return false, err
			}
		}
		fields := form[parameter]
		if !node.LegacySource && len(fields) == 0 {
			for _, value := range request.Query[parameter] {
				if strings.TrimSpace(value) != "" {
					return true, nil
				}
			}
		}
		for _, value := range fields {
			if strings.TrimSpace(value) != "" {
				return true, nil
			}
		}
		if !request.JSON {
			return false, nil
		}
	}
	if err := ValidateSmartGroupParameterPath(parameter); err != nil {
		return false, err
	}
	body, err := request.jsonBody(!node.LegacySource)
	if err != nil {
		return false, err
	}
	return visitSmartGroupPath(body, strings.Split(parameter, "."), smartGroupValueIsMeaningful), nil
}
