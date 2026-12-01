package publicservice

import (
	"encoding/json"
	"errors"
	"net"
	"strconv"
	"strings"
)

// SampleRecord captures one probe invocation, not its constituent HTTP
// requests or proxy connections. Google and Cloudflare observations are scoped
// independently even when they happened in the same invocation.
type SampleRecord struct {
	Index        int    `json:"index"`
	Outcome      string `json:"outcome"`
	Status       string `json:"status"`
	Region       string `json:"region,omitempty"`
	GoogleRegion string `json:"google_region,omitempty"`
	CFCountry    string `json:"cf_country,omitempty"`
	CFColo       string `json:"cf_colo,omitempty"`
	IP           string `json:"ip,omitempty"`
	TTFBMs       int64  `json:"ttfb_ms,omitempty"`
	DurationMs   int64  `json:"duration_ms,omitempty"`
	HTTPStatus   int    `json:"http_status,omitempty"`
	Reason       string `json:"reason,omitempty"`
}

func sampleRegion(value string) string {
	code := strings.ToUpper(strings.TrimSpace(value))
	if len(code) == 2 && code[0] >= 'A' && code[0] <= 'Z' && code[1] >= 'A' && code[1] <= 'Z' && code != "XX" && code != "ZZ" {
		return code
	}
	return ""
}

func makeSampleRecord(rule Rule, result Result, index int, credential string) SampleRecord {
	d := result.Details
	r := SampleRecord{Index: index, Outcome: result.Outcome, Status: "unknown", DurationMs: result.DurationMs}
	switch {
	case isSuccessOutcome(result.Outcome):
		r.Status = "passed"
	case result.Outcome == "transport_error" || result.Outcome == "timed_out":
		r.Status = "failed"
	case isFailureOutcome(result), result.Outcome == "verification_required", result.Outcome == "suspected_challenge",
		result.Outcome == "rate_limited", result.Outcome == "permission_denied":
		r.Status = "blocked"
	}
	switch {
	case rule.ServiceID == "antigravity":
		r.GoogleRegion = sampleRegion(d["google_region"])
		r.Region = r.GoogleRegion
	case rule.ServiceID == "google_region":
		r.Region = sampleRegion(d["service_region"])
	case rule.ResultKind == "exit_profile" || rule.ResultKind == "ip_quality":
		r.Region = sampleRegion(d["country_code"])
		if r.Region == "" {
			r.Region = sampleRegion(d["cf_country"])
		}
	default:
		r.Region = sampleRegion(d["service_region"])
	}
	r.CFCountry = sampleRegion(d["cf_country"])
	if r.CFCountry == "" && (rule.ServiceID == "antigravity" || rule.ServiceID == "cloudflare_trace") {
		r.CFCountry = sampleRegion(d["country_code"])
	}
	colo := d["cloudflare_colo"]
	if colo == "" {
		colo = d["cf_colo"]
	}
	colo = strings.ToUpper(strings.TrimSpace(colo))
	if len(colo) == 3 && strings.IndexFunc(colo, func(c rune) bool { return c < 'A' || c > 'Z' }) == -1 {
		r.CFColo = colo
	}
	if ip := net.ParseIP(strings.TrimSpace(d["ip"])); ip != nil {
		r.IP = ip.String()
	}
	r.TTFBMs, _ = strconv.ParseInt(d["google_ttfb_ms"], 10, 64)
	if result.HTTPStatus != nil {
		r.HTTPStatus = *result.HTTPStatus
	}
	reason := strings.TrimSpace(result.ErrorMessage)
	if reason == "" && r.Status != "passed" {
		reason = strings.TrimSpace(result.Summary)
	}
	if credential = strings.TrimSpace(credential); credential != "" {
		reason = strings.ReplaceAll(reason, credential, "[REDACTED]")
	}
	if reason != "" {
		r.Reason = sanitizeTransportError(errors.New(strings.Join(strings.Fields(reason), " ")))
	}
	return r
}

func attachSampleRecords(details map[string]string, records []SampleRecord, planned int) {
	if records == nil {
		records = []SampleRecord{}
	}
	// Details is an established string map. Encode the array at the same
	// boundary as the existing structured details, without a schema change.
	data, _ := json.Marshal(records)
	details["sample_records"] = string(data)
	details["drift_samples_planned"] = strconv.Itoa(planned)
	details["drift_samples_completed"] = strconv.Itoa(len(records))
	details["region_drift_detected"] = "unknown"
	var regions []string
	seen := make(map[string]bool)
	observations := 0
	for _, record := range records {
		if record.Region == "" {
			continue
		}
		observations++
		if !seen[record.Region] {
			seen[record.Region] = true
			regions = append(regions, record.Region)
		}
	}
	if len(regions) > 0 {
		data, _ := json.Marshal(regions)
		details["observed_regions"] = string(data)
	}
	if observations >= 2 {
		details["region_drift_detected"] = strconv.FormatBool(len(regions) > 1)
	}
}
