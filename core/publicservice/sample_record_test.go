package publicservice

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/faceair/clash-speedtest/core/monitor"
)

func decodeSampleRecords(t *testing.T, r Result) []SampleRecord {
	t.Helper()
	var got []SampleRecord
	if err := json.Unmarshal([]byte(r.Details["sample_records"]), &got); err != nil {
		t.Fatalf("invalid sample records: %v; details=%v", err, r.Details)
	}
	return got
}

func TestAntigravitySampleRecordKeepsGoogleAndCloudflareSeparate(t *testing.T) {
	for _, tc := range []struct {
		name, outcome, regions, drift string
		google                        []string
	}{
		{"one of eight passes", "flapping", `["JP","CN"]`, "true", []string{"JP", "CN", "CN", "CN", "CN", "CN", "CN", "CN"}},
		{"all pass with region drift", "matched", `["JP","US"]`, "true", []string{"JP", "US", "US", "JP"}},
		{"all pass with only IP drift", "matched", `["JP"]`, "false", []string{"JP", "JP", "JP", "JP"}},
		{"missing Google region never uses CF", "matched", `["JP"]`, "unknown", []string{"JP", "", "", ""}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rule, _ := RuleFor("antigravity")
			var geo, trace, generated atomic.Int32
			checker := Checker{DriftSamples: len(tc.google), AntigravityToken: "fixture-token", ClientFactory: fixtureClient(func(req *http.Request) (*http.Response, error) {
				if req.URL.Host == "www.cloudflare.com" {
					if trace.Add(1) == 1 {
						return fixtureResponse(req, 200, "text/plain", "ip=203.0.113.1\nloc=SG\ncolo=SIN\n"), nil
					}
					return fixtureResponse(req, 200, "text/plain", "ip=203.0.113.2\nloc=AU\ncolo=SYD\n"), nil
				}
				switch req.URL.Path {
				case "/v1internal:loadCodeAssist":
					return fixtureResponse(req, 200, "application/json", `{"cloudaicompanionProject":"fixture"}`), nil
				case "/v1internal:fetchAvailableModels":
					return fixtureResponse(req, 200, "application/json", `{"models":{"gemini-3.8-flash-low":{}}}`), nil
				case "/v1internal:fetchUserInfo":
					return fixtureResponse(req, 200, "application/json", fmt.Sprintf(`{"regionCode":%q}`, tc.google[geo.Add(1)-1])), nil
				case "/v1internal:streamGenerateContent":
					generated.Add(1)
					return fixtureResponse(req, 200, "text/event-stream", "data: {\"response\":{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"READY\"}]}}]}}\n\n"), nil
				default:
					return fixtureResponse(req, 404, "text/plain", ""), nil
				}
			})}
			r := checker.Check(context.Background(), monitor.MonitoredNode{}, rule, time.Second)
			records := decodeSampleRecords(t, r)
			if r.Outcome != tc.outcome || len(records) != len(tc.google) || r.Details["observed_regions"] != tc.regions ||
				r.Details["region_drift_detected"] != tc.drift || r.Details["ip_drift_detected"] != "true" {
				t.Fatalf("unexpected aggregate: %+v", r)
			}
			for i, s := range records {
				status, outcome, cf, colo, ip := "passed", "matched", "AU", "SYD", "203.0.113.2"
				if i == 0 {
					cf, colo, ip = "SG", "SIN", "203.0.113.1"
				}
				if tc.google[i] == "CN" {
					status, outcome = "blocked", "region_blocked"
					if !strings.Contains(s.Reason, "未发起模型生成") {
						t.Fatalf("missing blocked reason: %+v", s)
					}
				}
				if s.Index != i+1 || s.Status != status || s.Outcome != outcome || s.GoogleRegion != tc.google[i] || s.Region != s.GoogleRegion || s.CFCountry != cf || s.CFColo != colo || s.IP != ip || s.HTTPStatus != 200 || s.TTFBMs < 1 {
					t.Fatalf("unexpected sample: %+v", s)
				}
			}
			if tc.outcome == "flapping" && (generated.Load() != 1 || r.Details["blocked_ips"] != "203.0.113.2" || r.Details["blocked_regions"] != "CN" || r.Details["sample_success"] != "1") {
				t.Fatalf("incorrect blocked evidence: %+v", r)
			}
		})
	}
}

func TestExitSampleRecordsAndEarlyStop(t *testing.T) {
	for _, tc := range []struct {
		name, service, drift, completed string
		limit                           time.Duration
		quota                           bool
	}{
		{"trace", "cloudflare_trace", "true", "4", time.Second, false},
		{"ipify", "exit_ipv4", "true", "4", time.Second, false},
		{"quota", "cloudflare_trace", "unknown", "2", time.Second, true},
		{"insufficient remaining budget", "cloudflare_trace", "unknown", "1", 300 * time.Millisecond, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rule, _ := RuleFor(tc.service)
			calls := 0
			checker := Checker{DriftSamples: 4, ClientFactory: fixtureClient(func(req *http.Request) (*http.Response, error) {
				calls++
				if tc.quota && calls == 2 {
					return fixtureResponse(req, 429, "text/plain", ""), nil
				}
				ip := fmt.Sprintf("203.0.113.%d", calls)
				if tc.service == "exit_ipv4" {
					return fixtureResponse(req, 200, "application/json", fmt.Sprintf(`{"ip":%q}`, ip)), nil
				}
				return fixtureResponse(req, 200, "text/plain", fmt.Sprintf("ip=%s\nloc=JP\ncolo=%s\n", ip, []string{"NRT", "KIX"}[calls%2])), nil
			})}
			r := checker.Check(context.Background(), monitor.MonitoredNode{}, rule, tc.limit)
			records := decodeSampleRecords(t, r)
			if len(records) != calls || fmt.Sprint(calls) != tc.completed || r.Details["drift_samples_planned"] != "4" ||
				r.Details["drift_samples_completed"] != tc.completed || r.Details["ip_drift_detected"] != tc.drift {
				t.Fatalf("unexpected result: %+v", r)
			}
			if records[0].Index != 1 || records[0].IP != "203.0.113.1" || records[0].Status != "passed" {
				t.Fatalf("invalid exit record: %+v", records[0])
			}
			if tc.name == "trace" && (records[0].Region != "JP" || records[0].CFColo != "KIX" || r.Details["region_drift_detected"] != "false" || r.Details["colo_variation_detected"] != "true") {
				t.Fatalf("invalid trace observation: %+v", r)
			}
			if tc.quota && (records[1].Status != "blocked" || records[1].HTTPStatus != 429 || r.Details["sampling_stop_reason"] != "rate_limited") {
				t.Fatalf("invalid rate limit evidence: %+v", r)
			}
		})
	}
}

func TestGenericProbeRecordsTimeoutBeforeResponseHeaders(t *testing.T) {
	rule, _ := RuleFor("cloudflare_204")
	for _, tc := range []struct {
		name           string
		timeoutSamples int
	}{
		{"mixed timeouts and responses", 1},
		{"all timed out", 4},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			checker := Checker{DriftSamples: 4, ClientFactory: fixtureClient(func(req *http.Request) (*http.Response, error) {
				calls++
				if calls <= tc.timeoutSamples {
					return nil, context.DeadlineExceeded
				}
				return fixtureResponse(req, http.StatusNoContent, "text/plain", ""), nil
			})}
			r := checker.Check(context.Background(), monitor.MonitoredNode{}, rule, time.Second)
			records := decodeSampleRecords(t, r)
			if calls != 4 || len(records) != 4 || r.RequestCount != 4 || r.Details["drift_samples_completed"] != "4" {
				t.Fatalf("transport attempts were lost: calls=%d records=%+v result=%+v", calls, records, r)
			}
			if r.Outcome != "unknown" || r.Details["sample_failure"] != "0" || r.Details["sample_unknown"] != fmt.Sprint(tc.timeoutSamples) {
				t.Fatalf("timeouts must not count as confirmed rejections: %+v", r)
			}
			for i, sample := range records {
				if sample.Index != i+1 {
					t.Fatalf("sample index drifted: %+v", records)
				}
				if i < tc.timeoutSamples {
					if sample.Outcome != "timed_out" || sample.Status != "failed" || sample.HTTPStatus != 0 || sample.Reason == "" {
						t.Fatalf("wrong timeout evidence: %+v", sample)
					}
				} else if sample.Status != "passed" || sample.HTTPStatus != http.StatusNoContent {
					t.Fatalf("wrong successful sample evidence: %+v", sample)
				}
			}
		})
	}
}

func TestSampleRecordRedactsReasonAndSeparatesTransportFromRejection(t *testing.T) {
	rule, _ := RuleFor("antigravity")
	r := makeSampleRecord(rule, Result{Outcome: "transport_error",
		ErrorMessage: "request failed for private-fixture-id password=raw-proxy-secret https://user:secret@example.test/ " + strings.Repeat("错", 200),
		Details:      map[string]string{"country_code": "CN", "cf_colo": "invalid-colo", "ip": "not an IP"},
	}, 1, "private-fixture-id")
	if r.Status != "failed" || r.Region != "" || r.CFCountry != "CN" || r.CFColo != "" || r.IP != "" {
		t.Fatalf("incorrect transport evidence: %+v", r)
	}
	for _, secret := range []string{"private-fixture-id", "raw-proxy-secret", "user:secret", "example.test"} {
		if strings.Contains(r.Reason, secret) {
			t.Fatal("sensitive content survived reason redaction")
		}
	}
	if !strings.Contains(r.Reason, "request failed") || len([]rune(r.Reason)) > 123 {
		t.Fatalf("missing or unbounded reason: %q", r.Reason)
	}
}
