package history

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestObservationScopeReturnsOnlyLatestEligibleEvidence(t *testing.T) {
	store, err := NewStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	db := store.DB()
	ctx := context.Background()
	at := time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)
	node := LatencyHistoryScope{"profile-a", "node-a", "identity-a", "revision-a"}
	other := node
	other.ConfigRevisionKey = "old"
	wrongKey := node
	wrongKey.NodeKey = "other"
	q := ObservationQuery{Nodes: []LatencyHistoryScope{node, other, wrongKey}, Since: at, Until: at.Add(time.Hour), Business: "latency"}
	for _, test := range []*LatencyTest{
		{AttemptID: "straddle", FinishedAt: q.Until.Add(time.Minute), Samples: []LatencyTestSample{{Seq: 1, Timestamp: at, Success: true, LatencyMs: 100}, {Seq: 2, Timestamp: at, Success: true, LatencyMs: 103, Error: "HTTP 429"}, {Seq: 3, Timestamp: q.Until, Success: true, LatencyMs: 9999}}},
		{AttemptID: "outside", FinishedAt: q.Until.Add(2 * time.Minute), Samples: []LatencyTestSample{{Seq: 1, Timestamp: q.Until, Success: true, LatencyMs: 9999}}},
	} {
		test.ProfileID = node.ProfileID
		test.NodeKey = node.NodeKey
		test.NodeIdentityKey = node.NodeIdentityKey
		test.ConfigRevisionKey = node.ConfigRevisionKey
		test.DisplayName = "same"
		test.NodeType = "http"
		test.TestProject = "latency_stability"
		test.Status = "completed"
		test.RequestedAt = at
		test.StartedAt = at
		if err := store.SaveLatencyTest(ctx, test); err != nil {
			t.Fatal(err)
		}
	}
	rows, err := db.ReadObservationScope(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	if rows[1].Latency != nil || rows[2].Latency != nil || rows[0].Latency == nil || *rows[0].Latency.MedianMS != 101.5 || len(rows[0].Latency.Notes) != 1 {
		t.Fatalf("latency %+v", rows)
	}
	for _, item := range []struct {
		id, service     string
		start, observed time.Time
	}{
		{"later-observation", "probe", at, at.Add(40 * time.Minute)}, {"later-request", "probe", at.Add(5 * time.Minute), at.Add(6 * time.Minute)}, {"other-probe", "netflix_unlock", at, at}, {"excluded", "probe", q.Until, q.Until},
	} {
		a := publicServiceAttemptFixture(item.id, item.id, node.ProfileID, node.NodeKey, node.NodeIdentityKey, node.ConfigRevisionKey, item.service, item.start)
		if err := store.CreatePublicServiceAttempt(ctx, a); err != nil {
			t.Fatal(err)
		}
		if err := store.BeginPublicServiceAttempt(ctx, a.AttemptID, item.start); err != nil {
			t.Fatal(err)
		}
		if err := store.StagePublicServiceResult(ctx, a.AttemptID, "completed", PublicServiceMeasurement{Outcome: "matched", StartedAt: item.start, FinishedAt: item.observed, Details: map[string]string{"sample_unknown": "1", "sample_records": "large-samples", "provider_response_body": "private-body", "cf_status": "HTTP 403", "cf_risk_score": "20"}}); err != nil {
			t.Fatal(err)
		}
	}
	for _, kind := range []string{"service", "exit"} {
		q.Business = kind
		rows, err = db.ReadObservationScope(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		if len(rows[0].Attempts) != 2 || len(rows[1].Attempts) != 0 || len(rows[2].Attempts) != 0 {
			t.Fatal(rows)
		}
		data, _ := json.Marshal(rows)
		for _, absent := range []string{"large-samples", "private-body", "later-request", "excluded"} {
			if strings.Contains(string(data), absent) {
				t.Fatal(absent)
			}
		}
		if rows[0].Attempts[0].Result.Details["cf_status"] != "HTTP 403" || rows[0].Attempts[0].Result.Details["cf_risk_score"] != "20" {
			t.Fatal("CF subquery status or score missing from summary")
		}
		if !strings.Contains(string(data), "later-observation") || !strings.Contains(string(data), "sample_unknown") {
			t.Fatal(string(data))
		}
	}
	d := workbenchDownloadFixture("download", "d", at)
	if err := store.CreateWorkbenchDownloadAttempt(ctx, d); err != nil {
		t.Fatal(err)
	}
	if err := store.BeginWorkbenchDownloadAttempt(ctx, d.AttemptID, at); err != nil {
		t.Fatal(err)
	}
	if err := store.StageWorkbenchDownloadResult(ctx, d.AttemptID, "completed", WorkbenchDownloadMeasurement{Outcome: "byte_limit", BytesRead: 100, StartedAt: at, FinishedAt: at.Add(time.Minute), PhaseTimingsNS: map[string]int64{"response_body": 1000}, Samples: []WorkbenchDownloadSample{{ElapsedNS: 1000}}}); err != nil {
		t.Fatal(err)
	}
	q.Business = "download"
	rows, err = db.ReadObservationScope(ctx, q)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows[0].Attempts) != 1 || rows[0].Attempts[0].Result.PhaseTimingsNS["response_body"] != 1000 {
		t.Fatal(rows)
	}
	data, _ := json.Marshal(rows)
	if strings.Contains(string(data), "samples") {
		t.Fatal(string(data))
	}
	q.Nodes = make([]LatencyHistoryScope, 65)
	if q.Valid() {
		t.Fatal("oversize batch accepted")
	}
}
