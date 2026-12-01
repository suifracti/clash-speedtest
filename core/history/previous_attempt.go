package history

import (
	"context"
	"encoding/json"
	"strings"
	"time"
)

const previousAttemptOrder = ` ORDER BY COALESCE(a.finished_at,a.started_at,a.requested_at) DESC,a.attempt_id DESC LIMIT 1`
const observedPathFields = "method interface dns_mode dns_bind_verified socket_bind_verified address_family address_source"

func sameObservedPath(where string, args []any, savedPath string, currentPath string) (string, []any) {
	for _, field := range strings.Fields(observedPathFields) {
		where += ` AND json_extract(` + savedPath + `,'$.` + field + `') IS json_extract(?,'$.` + field + `')`
		args = append(args, currentPath)
	}
	return where, args
}

// Compare frozen rule fields rather than names or other presentation text.
func previousAttemptWhere(profile, node, identity, revision, source, id string, at time.Time, rule any, fields []string) (string, []any, error) {
	data, err := json.Marshal(rule)
	if err != nil {
		return "", nil, err
	}
	where := `a.profile_id=? AND a.node_key=? AND a.node_identity_key=? AND a.config_revision_key=? AND a.source=? AND r.attempt_id IS NOT NULL AND (COALESCE(a.finished_at,a.started_at,a.requested_at)<? OR (COALESCE(a.finished_at,a.started_at,a.requested_at)=? AND a.attempt_id<?))`
	args := []any{profile, node, identity, revision, source, at, at, id}
	for _, field := range fields {
		where += ` AND json_extract(a.rule_snapshot_json,'$.` + field + `') IS json_extract(?,'$.` + field + `')`
		args = append(args, string(data))
	}
	return where + previousAttemptOrder, args, nil
}

func (d *DB) PreviousWorkbenchDownloadAttempt(ctx context.Context, current *WorkbenchDownloadAttempt) (*WorkbenchDownloadAttempt, error) {
	// v3 was written both before and after connection/body budgets split.
	// A matching v3 snapshot therefore cannot establish the same conditions.
	if current.Rule.RuleVersion == 3 {
		return nil, nil
	}
	at := current.RequestedAt
	if current.FinishedAt != nil {
		at = *current.FinishedAt
	}
	target := current.Rule.TargetURL
	if current.Result != nil && current.Result.TargetURL != "" {
		target = current.Result.TargetURL
	}
	where, args, err := previousAttemptWhere(current.ProfileID, current.NodeKey, current.NodeIdentityKey, current.ConfigRevisionKey, current.Source, current.AttemptID, at, current.Rule, strings.Fields("rule_version method mode maximum_bytes maximum_duration_ns sample_every_bytes sample_every_ns network_path_method physical_interface dns_mode"))
	if err != nil {
		return nil, err
	}
	where = strings.TrimSuffix(where, previousAttemptOrder)
	where += ` AND COALESCE(NULLIF(json_extract(COALESCE(r.result_json,a.staged_result_json),'$.target_url'),''),json_extract(a.rule_snapshot_json,'$.target_url')) IS ?`
	args = append(args, target)
	where += ` AND a.node_type = ?`
	args = append(args, current.NodeType)
	// Planned routing can settle on different families or verification results.
	// Use the observed path too, matching the frontend's download conditions.
	var path any
	if current.Result != nil {
		path = current.Result.NetworkPath
	}
	pathJSON, err := json.Marshal(path)
	if err != nil {
		return nil, err
	}
	where, args = sameObservedPath(where, args, `json_extract(r.result_json,'$.network_path')`, string(pathJSON))
	where += previousAttemptOrder
	previous, err := d.getWorkbenchDownloadAttempt(ctx, where, args...)
	if err == ErrWorkbenchDownloadAttemptNotFound {
		return nil, nil
	}
	return previous, err
}

func (d *DB) PreviousPublicServiceAttempt(ctx context.Context, current *PublicServiceAttempt) (*PublicServiceAttempt, error) {
	at := current.RequestedAt
	if current.FinishedAt != nil {
		at = *current.FinishedAt
	}
	where, args, err := previousAttemptWhere(current.ProfileID, current.NodeKey, current.NodeIdentityKey, current.ConfigRevisionKey, current.Source, current.AttemptID, at, current.Rule, strings.Fields("service_id rule_version target_url method success_criterion redirect_policy timeout_seconds drift_samples maximum_body_bytes accept api_version_header result_kind region"))
	if err != nil {
		return nil, err
	}
	// Newer service results store observed path JSON inside the string map.
	// Malformed/absent paths are unknown, not equivalent to recorded paths.
	path := "null"
	if current.Result != nil {
		if raw := current.Result.Details["network_path"]; json.Valid([]byte(raw)) {
			path = raw
		}
	}
	const savedPath = `json_extract(r.result_json,'$.details.network_path')`
	where = strings.TrimSuffix(where, previousAttemptOrder)
	where, args = sameObservedPath(where, args, `CASE WHEN json_valid(`+savedPath+`) THEN `+savedPath+` END`, path)
	where += previousAttemptOrder
	previous, err := d.getPublicServiceAttempt(ctx, where, args...)
	if err == ErrPublicServiceAttemptNotFound {
		return nil, nil
	}
	return previous, err
}
