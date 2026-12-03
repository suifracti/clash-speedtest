package history

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

type ObservationQuery struct {
	Nodes    []LatencyHistoryScope `json:"nodes"`
	Business string                `json:"business"`
	Since    time.Time             `json:"since"`
	Until    time.Time             `json:"until"`
}

func (q ObservationQuery) Valid() bool {
	if len(q.Nodes) == 0 || len(q.Nodes) > 64 || q.Since.IsZero() || !q.Since.Before(q.Until) {
		return false
	}
	switch q.Business {
	case "latency", "download", "service", "exit":
	default:
		return false
	}
	for _, n := range q.Nodes {
		if strings.TrimSpace(n.ProfileID) == "" || strings.TrimSpace(n.NodeKey) == "" || strings.TrimSpace(n.NodeIdentityKey) == "" || strings.TrimSpace(n.ConfigRevisionKey) == "" {
			return false
		}
	}
	return true
}

// Only fields used by the workbench status predicates cross the bridge.
// Each requested identity has a row, including a successfully read empty window.
type ObservationRow struct {
	LatencyHistoryScope
	Latency  *ObservationLatency  `json:"latency,omitempty"`
	Attempts []ObservationAttempt `json:"attempts,omitempty"`
}
type ObservationLatency struct {
	FinishedAt time.Time `json:"finished_at"`
	MedianMS   *float64  `json:"median_ms"`
	Failures   []string  `json:"failures,omitempty"`
	Notes      []string  `json:"notes,omitempty"`
}
type ObservationAttempt struct {
	RequestID        string     `json:"request_id"`
	DisplayName      string     `json:"display_name"`
	RequestedAt      time.Time  `json:"requested_at"`
	AttemptID        string     `json:"attempt_id"`
	ServiceID        string     `json:"service_id,omitempty"`
	StartedAt        *time.Time `json:"started_at,omitempty"`
	FinishedAt       *time.Time `json:"finished_at,omitempty"`
	ExecutionState   string     `json:"execution_state"`
	PersistenceState string     `json:"persistence_state"`
	Rule             struct {
		TargetURL    string `json:"target_url"`
		ResultKind   string `json:"result_kind,omitempty"`
		Mode         string `json:"mode,omitempty"`
		MaximumBytes int64  `json:"maximum_bytes,omitempty"`
	} `json:"rule"`
	Result *ObservationResult `json:"result,omitempty"`
}
type ObservationResult struct {
	FinishedAt         time.Time         `json:"finished_at"`
	Outcome            string            `json:"outcome"`
	HTTPStatus         *int              `json:"http_status,omitempty"`
	BytesRead          int64             `json:"bytes_read,omitempty"`
	PartialMeasurement bool              `json:"partial_measurement,omitempty"`
	PhaseTimingsNS     map[string]int64  `json:"phase_timings_ns,omitempty"`
	Details            map[string]string `json:"details,omitempty"`
	Summary            string            `json:"summary,omitempty"`
	ErrorMessage       string            `json:"error_message,omitempty"`
}

const observationJoin = `a.profile_id=n.profile AND a.node_key=n.node AND a.node_identity_key=n.identity AND a.config_revision_key=n.revision`

func (d *DB) ReadObservationScope(ctx context.Context, q ObservationQuery) ([]ObservationRow, error) {
	if d == nil || d.db == nil || !q.Valid() {
		return nil, fmt.Errorf("invalid observation scope or closed history database")
	}
	values := make([]string, len(q.Nodes))
	args := make([]any, 0, len(q.Nodes)*5+6)
	result := make([]ObservationRow, len(q.Nodes))
	for i, n := range q.Nodes {
		result[i].LatencyHistoryScope = n
		values[i] = "(?,?,?,?,?)"
		args = append(args, i, n.ProfileID, n.NodeKey, n.NodeIdentityKey, n.ConfigRevisionKey)
	}
	cte := "WITH nodes(i,profile,node,identity,revision) AS (VALUES " + strings.Join(values, ",") + ") "
	since, until := q.Since.UTC(), q.Until.UTC()
	if q.Business == "latency" {
		// Eligibility and sample clipping mirror QueryLatencyTests. The indexed
		// correlated lookup stops at the first eligible attempt for this identity.
		rows, err := d.db.QueryContext(ctx, cte+`
   SELECT n.i,t.finished_at,s.latency_ms,s.success,COALESCE(s.error,'')
   FROM nodes n JOIN workbench_latency_tests t ON t.attempt_id=(
    SELECT a.attempt_id FROM workbench_latency_tests a WHERE `+observationJoin+`
    AND (EXISTS (SELECT 1 FROM workbench_latency_samples w WHERE w.attempt_id=a.attempt_id AND w.timestamp>=? AND w.timestamp<?)
     OR (a.status='not_executed' AND a.finished_at>=? AND a.finished_at<?))
    ORDER BY a.finished_at DESC,a.attempt_id DESC LIMIT 1)
   LEFT JOIN workbench_latency_samples s ON s.attempt_id=t.attempt_id AND s.timestamp>=? AND s.timestamp<?`, append(args, since, until, since, until, since, until)...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		successes := make([][]int64, len(result))
		for rows.Next() {
			var i int
			var at time.Time
			var ms sql.NullInt64
			var ok sql.NullBool
			var message string
			if err := rows.Scan(&i, &at, &ms, &ok, &message); err != nil {
				return nil, err
			}
			if result[i].Latency == nil {
				result[i].Latency = &ObservationLatency{FinishedAt: at}
			}
			if ok.Valid {
				latency := result[i].Latency
				if ok.Bool {
					successes[i] = append(successes[i], ms.Int64)
					if message != "" && !slices.Contains(latency.Notes, message) {
						latency.Notes = append(latency.Notes, message)
					}
				} else if !slices.Contains(latency.Failures, message) {
					latency.Failures = append(latency.Failures, message)
				}
			}
		}
		for i, values := range successes {
			if len(values) == 0 {
				continue
			}
			slices.Sort(values)
			median := (float64(values[len(values)/2]) + float64(values[(len(values)-1)/2])) / 2
			result[i].Latency.MedianMS = &median
		}
		return result, rows.Err()
	}
	table, service, window := "workbench_public_service", "a.service_id", "COALESCE(a.started_at,a.requested_at)"
	if q.Business == "download" {
		table, service, window = "workbench_download", "''", "COALESCE(a.finished_at,a.started_at,a.requested_at)"
	}
	// Outer window membership follows the original business reader. Actual
	// observation time can differ from save/request order, including offsets.
	tx, err := d.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	join := " FROM " + table + "_attempts a LEFT JOIN " + table + "_results r ON r.attempt_id=a.attempt_id "
	payload := "NULLIF(COALESCE(r.result_json,a.staged_result_json),'')"
	rows, err := tx.QueryContext(ctx, cte+"SELECT n.i,a.attempt_id,"+service+",a.requested_at,a.started_at,a.finished_at,json_extract("+payload+",'$.finished_at')"+join+"JOIN nodes n ON "+observationJoin+" WHERE "+window+">=? AND "+window+"<?", append(args, since, until)...)
	if err != nil {
		return nil, err
	}
	type winner struct {
		i  int
		id string
		at time.Time
	}
	type group struct {
		i       int
		service string
	}
	latest := map[group]winner{}
	defer rows.Close()
	for rows.Next() {
		var i int
		var id, sid string
		var at time.Time
		var start, finish sql.NullTime
		var observed sql.NullString
		if err := rows.Scan(&i, &id, &sid, &at, &start, &finish, &observed); err != nil {
			return nil, err
		}
		if start.Valid && !start.Time.IsZero() {
			at = start.Time
		}
		if finish.Valid && !finish.Time.IsZero() {
			at = finish.Time
		}
		if t, err := time.Parse(time.RFC3339Nano, observed.String); err == nil && !t.IsZero() {
			at = t
		}
		k := group{i, sid}
		prev, found := latest[k]
		if !found || at.UnixMilli() > prev.at.UnixMilli() || at.UnixMilli() == prev.at.UnixMilli() && id > prev.id {
			latest[k] = winner{i, id, at}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	ids := make([]string, 0, len(latest))
	byID := map[string][]winner{}
	for _, w := range latest {
		if byID[w.id] == nil {
			ids = append(ids, w.id)
		}
		byID[w.id] = append(byID[w.id], w)
	}
	if len(ids) > 0 {
		selected, _ := json.Marshal(ids)
		// Large traces, download curves and raw provider responses never reach the client.
		records, err := tx.QueryContext(ctx, "SELECT a.attempt_id,a.request_id,a.display_name,a.requested_at,a.started_at,a.finished_at,"+service+",a.execution_state,CASE WHEN r.attempt_id IS NULL THEN a.persistence_state ELSE 'saved' END,a.rule_snapshot_json,json_remove("+payload+",'$.samples','$.details.sample_records','$.details.provider_response_body','$.details.source_observations')"+join+"WHERE a.attempt_id IN (SELECT value FROM json_each(?))", string(selected))
		if err != nil {
			return nil, err
		}
		defer records.Close()
		for records.Next() {
			var a ObservationAttempt
			var rule string
			var measurement sql.NullString
			if err := records.Scan(&a.AttemptID, &a.RequestID, &a.DisplayName, &a.RequestedAt, &a.StartedAt, &a.FinishedAt, &a.ServiceID, &a.ExecutionState, &a.PersistenceState, &rule, &measurement); err != nil {
				return nil, err
			}
			if err := json.Unmarshal([]byte(rule), &a.Rule); err != nil {
				return nil, err
			}
			if measurement.Valid {
				if err := json.Unmarshal([]byte(measurement.String), &a.Result); err != nil {
					return nil, err
				}
				if a.Result != nil {
					for k := range a.Result.Details {
						if !observationDetail[k] {
							delete(a.Result.Details, k)
						}
					}
				}
			}
			for _, w := range byID[a.AttemptID] {
				result[w.i].Attempts = append(result[w.i].Attempts, a)
			}
		}
		if err := records.Err(); err != nil {
			return nil, err
		}
	}
	return result, tx.Commit()
}

// Evidence consulted by unlockResult/servicePassed and exitLanding for their
// status (explanations and expanded evidence still use the full history API).
var observationDetail = map[string]bool{
	"execution_status": true, "sample_completion": true, "sample_unknown": true, "sample_cancelled": true, "sample_not_executed": true, "sample_unstarted": true,
	"final_url": true, "title_check_version": true, "service_region": true, "region": true, "country_code": true, "country": true, "location": true,
	"cf_status": true, "cf_risk_score": true, "risk_score": true, "fraud_score": true, "risk_scale_max": true, "risk_direction": true,
}
