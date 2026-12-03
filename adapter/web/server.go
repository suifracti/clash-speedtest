package web

import (
	"bytes"
	"context"
	crand "crypto/rand"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"

	"github.com/faceair/clash-speedtest/application"
	"github.com/faceair/clash-speedtest/core/appdata"
	"github.com/faceair/clash-speedtest/core/auth"
	"github.com/faceair/clash-speedtest/core/history"
	"github.com/faceair/clash-speedtest/core/monitor"
	"github.com/faceair/clash-speedtest/core/policy"
	"github.com/faceair/clash-speedtest/core/profiles"
)

// ServerConfig configures the HTTP & SSE server.
type ServerConfig struct {
	AppPaths      appdata.AppPaths
	Port          int
	PublicIPv6    string
	WebPassword   string
	ListenAddress string
	ProfilePaths  profiles.Paths
	HistoryDir    string
	UserAgent     string
	StaticHandler http.Handler
	AppOptions    application.Options
}

const minRemoteWebPasswordLength = 12

// Server provides the HTTP REST and SSE endpoints, adapting them to AppService.
type Server struct {
	oauthRunning atomic.Bool
	config       ServerConfig
	app          *application.AppService
	emitter      *SSEEmitter
	httpServer   *http.Server
	port         int
	shutdownChan chan struct{}
	stopOnce     sync.Once
	stopErr      error
	authTokens   map[string]time.Time
	authMu       sync.RWMutex
}

// NewServer constructs a new web adapter Server.
func NewServer(cfg ServerConfig) (*Server, error) {
	if cfg.ListenAddress == "" || strings.EqualFold(strings.TrimSpace(cfg.ListenAddress), "localhost") {
		cfg.ListenAddress = "127.0.0.1"
	}
	listenIP := net.ParseIP(cfg.ListenAddress)
	if listenIP == nil {
		return nil, fmt.Errorf("listen must be a concrete IPv4 or IPv6 address")
	}
	if listenIP.IsUnspecified() {
		return nil, fmt.Errorf("listen must be a specific interface address; wildcard listeners are not supported")
	}
	cfg.ListenAddress = listenIP.String()

	if cfg.PublicIPv6 != "" {
		ip := net.ParseIP(cfg.PublicIPv6)
		if ip == nil || ip.To4() != nil || !ip.IsGlobalUnicast() || ip.IsPrivate() {
			return nil, fmt.Errorf("public-ipv6 must be a global IPv6 literal")
		}
		cfg.PublicIPv6 = ip.String()
		if !listenIP.IsLoopback() && cfg.ListenAddress != cfg.PublicIPv6 {
			return nil, fmt.Errorf("listen and public-ipv6 must identify the same address")
		}
		cfg.ListenAddress = cfg.PublicIPv6
	}

	if !isLoopbackHost(cfg.ListenAddress) && !hasStrongWebPassword(cfg.WebPassword) {
		return nil, fmt.Errorf("remote Web access requires --web-password with at least %d non-whitespace characters", minRemoteWebPasswordLength)
	}

	if cfg.AppPaths.ProfileDir != "" {
		cfg.ProfilePaths = profiles.Paths{Dir: cfg.AppPaths.ProfileDir}
		if cfg.HistoryDir == "" {
			cfg.HistoryDir = cfg.AppPaths.HistoryDir
		}
	} else if cfg.ProfilePaths.Dir == "" {
		resolved, err := appdata.Resolve("")
		if err != nil {
			return nil, fmt.Errorf("resolve application paths: %w", err)
		}
		cfg.AppPaths = resolved
		cfg.ProfilePaths = profiles.Paths{Dir: resolved.ProfileDir}
		if cfg.HistoryDir == "" {
			cfg.HistoryDir = resolved.HistoryDir
		}
	} else {
		cfg.AppPaths = appdata.FromLegacy(cfg.ProfilePaths.Dir, cfg.HistoryDir)
	}

	hStore, err := application.OpenHistoryStore(cfg.AppPaths)
	if err != nil {
		return nil, fmt.Errorf("init history store: %w", err)
	}

	emitter := NewSSEEmitter()
	appSvc := application.NewAppServiceWithOptions(hStore, cfg.AppPaths, emitter, cfg.AppOptions)

	s := &Server{
		config:       cfg,
		app:          appSvc,
		emitter:      emitter,
		shutdownChan: make(chan struct{}, 1),
		authTokens:   make(map[string]time.Time),
	}

	return s, nil
}

func (s *Server) AppService() *application.AppService {
	return s.app
}

func (s *Server) Emitter() *SSEEmitter {
	return s.emitter
}

func (s *Server) Port() int {
	return s.port
}

func (s *Server) URL() string {
	return "http://" + net.JoinHostPort(s.config.ListenAddress, strconv.Itoa(s.port))
}

func (s *Server) ShutdownChan() <-chan struct{} {
	return s.shutdownChan
}

// Close stops the server and cleanly releases backend resources including draining monitor jobs and closing SQLite connections.
func (s *Server) Close() error {
	return s.Stop(context.Background())
}

// Handler returns the fully configured http.Handler with routing and security middleware.
func (s *Server) Handler() http.Handler {
	return s.buildHandler()
}

func (s *Server) buildHandler() http.Handler {
	mux := http.NewServeMux()

	// REST API routes
	mux.HandleFunc("GET /api/profile/setup", s.handleGetProfileSetup)
	mux.HandleFunc("POST /api/data/open-folder", s.handleOpenDataFolder)
	mux.HandleFunc("POST /api/data/migration", s.handleMigrateLegacyData)
	mux.HandleFunc("GET /api/data/export", s.handleExportDataRoot)
	mux.HandleFunc("POST /api/profile/source/inspect", s.handleInspectProfileSource)
	mux.HandleFunc("POST /api/profile/setup/empty", s.handleInitializeEmptyProfileStore)
	mux.HandleFunc("POST /api/profile/import", s.handleImportProfileSource)
	mux.HandleFunc("POST /api/profile/import/discard", s.handleDiscardProfileImport)
	mux.HandleFunc("GET /api/airports", s.handleGetAirports)
	mux.HandleFunc("GET /api/clash/verge-subscriptions", s.handleListClashVergeSubscriptions)
	mux.HandleFunc("POST /api/clash/verge-subscriptions/import", s.handleImportClashVergeSubscription)
	mux.HandleFunc("GET /api/subscription-refresh-jobs", s.handleListSubscriptionRefreshJobs)
	mux.HandleFunc("POST /api/subscription-refresh-jobs", s.handleStartSubscriptionRefreshJob)
	mux.HandleFunc("GET /api/subscription-refresh-jobs/{id}", s.handleGetSubscriptionRefreshJob)
	mux.HandleFunc("POST /api/subscription-refresh-jobs/{id}/cancel", s.handleCancelSubscriptionRefreshJob)
	mux.HandleFunc("GET /api/subscription-usage", s.handleSubscriptionUsage)
	mux.HandleFunc("GET /api/subscription-usage/state", s.handleSubscriptionUsageState)
	mux.HandleFunc("POST /api/subscription-usage/refresh", s.handleRefreshSubscriptionUsage)
	mux.HandleFunc("PUT /api/airports/{id}/maintenance", s.handleAirportMaintenance)
	mux.HandleFunc("POST /api/airports", s.handleCreateAirport)
	mux.HandleFunc("GET /api/airports/{id}/url", s.handleGetAirportURL)
	mux.HandleFunc("PUT /api/airports/{id}", s.handleUpdateAirport)
	mux.HandleFunc("DELETE /api/airports/{id}", s.handleDeleteAirport)
	mux.HandleFunc("POST /api/airports/{id}/refresh", s.handleRefreshAirport)
	mux.HandleFunc("GET /api/airports/{id}/nodes", s.handleGetAirportNodes)
	mux.HandleFunc("POST /api/airports/{id}/subscriptions", s.handleCreateSubscription)
	mux.HandleFunc("PUT /api/airports/{id}/subscriptions/{subId}", s.handleUpdateSubscription)
	mux.HandleFunc("PUT /api/airports/{id}/subscriptions/{subId}/user-agent", s.handleSubscriptionUserAgent)
	mux.HandleFunc("DELETE /api/airports/{id}/subscriptions/{subId}", s.handleDeleteSubscription)
	mux.HandleFunc("POST /api/airports/{id}/subscriptions/{subId}/refresh", s.handleRefreshSubscription)
	mux.HandleFunc("POST /api/airports/{id}/subscriptions/{subId}/usage/refresh", s.handleRefreshAccountUsage)
	mux.HandleFunc("GET /api/airports/{id}/subscriptions/{subId}/changes", s.handleSubscriptionNodeChanges)
	mux.HandleFunc("GET /api/airports/{id}/subscriptions/{subId}/url", s.handleGetSubscriptionURL)
	mux.HandleFunc("GET /api/subscriptions/{subId}/url", s.handleGetSubscriptionURL)

	mux.HandleFunc("POST /api/test/batch", s.handleTestBatch)
	mux.HandleFunc("POST /api/test/single", s.handleTestSingle)
	mux.HandleFunc("POST /api/test/stop", s.handleTestStop)
	mux.HandleFunc("GET /api/test/status", s.handleTestStatus)

	mux.HandleFunc("GET /api/history", s.handleListHistory)
	mux.HandleFunc("GET /api/history/airport", s.handleGetAirportHistory)
	mux.HandleFunc("GET /api/history/{id}", s.handleGetHistory)
	mux.HandleFunc("DELETE /api/history/{id}", s.handleDeleteHistory)
	mux.HandleFunc("GET /api/history/compare", s.handleCompareHistory)

	mux.HandleFunc("GET /api/antigravity/status", s.handleAntigravityStatus)
	mux.HandleFunc("POST /api/antigravity/discover", s.handleAntigravityDiscover)
	mux.HandleFunc("POST /api/antigravity/token", s.handleAntigravityToken)
	mux.HandleFunc("POST /api/antigravity/login", s.handleAntigravityLogin)

	mux.HandleFunc("POST /api/export/clash", s.handleExportClash)
	mux.HandleFunc("POST /api/export/csv", s.handleExportCSV)
	mux.HandleFunc("GET /api/report/html", s.handleGetReportHTML)
	mux.HandleFunc("POST /api/report/open", s.handleOpenReport)
	mux.HandleFunc("GET /api/settings", s.handleGetSettings)
	mux.HandleFunc("POST /api/clash/node-status", s.handleClashNodeStatus)
	mux.HandleFunc("POST /api/clash/compare", s.handleClashCompare)
	mux.HandleFunc("GET /api/clash/usage", s.handleClashUsage)
	mux.HandleFunc("POST /api/clash/groups", s.handleClashGroups)
	mux.HandleFunc("POST /api/clash/select", s.handleClashSelect)
	mux.HandleFunc("POST /api/settings", s.handleSaveSettings)

	// Controller & Policy REST routes
	mux.HandleFunc("GET /api/controller/status", s.handleGetControllerStatus)
	mux.HandleFunc("POST /api/controller/config", s.handleConfigureController)
	mux.HandleFunc("GET /api/controller/groups", s.handleListControllerGroups)
	mux.HandleFunc("POST /api/controller/select", s.handleSelectControllerNode)
	mux.HandleFunc("GET /api/controller/policy", s.handleGetSwitchPolicy)
	mux.HandleFunc("POST /api/controller/policy", s.handleUpdateSwitchPolicy)
	mux.HandleFunc("GET /api/controller/audit", s.handleGetSwitchAuditTrail)

	// 24/7 Monitor REST routes
	mux.HandleFunc("GET /api/monitor/nodes", s.handleListMonitorNodeOptions)
	mux.HandleFunc("GET /api/measurement-rounds", s.handleMeasurementRounds)
	mux.HandleFunc("GET /api/measurement-rounds/manual", s.handleListManualMeasurementRounds)
	mux.HandleFunc("GET /api/measurement-rounds/manual/{id}", s.handleReadManualMeasurementRound)
	mux.HandleFunc("POST /api/measurement-rounds", s.handleCreateMeasurementRound)
	mux.HandleFunc("POST /api/measurement-rounds/{id}/finish", s.handleFinishMeasurementRound)
	mux.HandleFunc("GET /api/periodic-sampling", s.handleGetPeriodicSampling)
	mux.HandleFunc("PUT /api/periodic-sampling", s.handleConfigurePeriodicSampling)
	mux.HandleFunc("POST /api/periodic-sampling/sample", s.handlePeriodicSample)
	mux.HandleFunc("POST /api/periodic-sampling/pause-measurements", s.handlePausePeriodicMeasurements)
	mux.HandleFunc("GET /api/periodic-sampling/checks", s.handlePeriodicChecks)

	mux.HandleFunc("GET /api/auto-pick", s.handleGetAutoPick)
	mux.HandleFunc("PUT /api/auto-pick", s.handleSaveAutoPick)
	mux.HandleFunc("POST /api/auto-pick/run", s.handleRunAutoPick)
	mux.HandleFunc("GET /api/auto-pick/reports", s.handleListAutoPickReports)
	mux.HandleFunc("GET /api/auto-pick/reports/{id}", s.handleGetAutoPickReport)
	mux.HandleFunc("POST /api/monitor/jobs", s.handleCreateMonitorJob)
	mux.HandleFunc("GET /api/monitor/jobs", s.handleListMonitorJobs)
	mux.HandleFunc("GET /api/monitor/jobs/{id}", s.handleGetMonitorJob)
	mux.HandleFunc("POST /api/monitor/jobs/{id}/sampling-tier", s.handleUpdateMonitorJobSamplingTier)
	mux.HandleFunc("POST /api/monitor/jobs/{id}/resume-on-launch", s.handleSetMonitorJobResumeOnLaunch)
	mux.HandleFunc("DELETE /api/monitor/jobs/{id}", s.handleDeleteMonitorJob)
	mux.HandleFunc("POST /api/monitor/jobs/{id}/start", s.handleStartMonitorJob)
	mux.HandleFunc("POST /api/monitor/jobs/{id}/pause", s.handlePauseMonitorJob)
	mux.HandleFunc("POST /api/monitor/jobs/{id}/resume", s.handleResumeMonitorJob)
	mux.HandleFunc("POST /api/monitor/jobs/{id}/stop", s.handleStopMonitorJob)
	mux.HandleFunc("POST /api/monitor/jobs/{id}/trigger", s.handleTriggerMonitorJob)
	mux.HandleFunc("GET /api/monitor/runs", s.handleQueryMonitorRuns)
	mux.HandleFunc("GET /api/monitor/samples", s.handleQueryMonitorSamples)
	mux.HandleFunc("GET /api/monitor/samples/cursor", s.handleQueryMonitorSamplesCursor)
	mux.HandleFunc("GET /api/monitor/stats", s.handleGetMonitorStats)
	mux.HandleFunc("POST /api/monitor/retention", s.handleApplyRetention)
	mux.HandleFunc("POST /api/monitor/retention/preview", s.handlePreviewMonitorRetention)
	mux.HandleFunc("GET /api/monitor/storage", s.handleGetMonitorStorage)
	mux.HandleFunc("GET /api/monitor/budget", s.handleGetMonitorBudget)
	mux.HandleFunc("GET /api/monitor/timeline", s.handleGetNodeTimelineSamples)
	mux.HandleFunc("GET /api/monitor/facets", s.handleGetMonitorFacets)
	mux.HandleFunc("GET /api/history/node-revisions", s.handleListNodeHistoryRevisions)
	mux.HandleFunc("POST /api/history/observation-scope", s.handleObservationScope)
	mux.HandleFunc("GET /api/history/latency-scopes", s.handleListLatencyHistoryScopes)

	// Workbench: stable-identity, single-node latency history.
	mux.HandleFunc("POST /api/workbench/latency-tests", s.handleRunWorkbenchLatencyTest)
	mux.HandleFunc("GET /api/workbench/latency-tests", s.handleListWorkbenchLatencyTests)
	mux.HandleFunc("POST /api/workbench/latency-tests/query", s.handleListWorkbenchLatencyTestsBatch)
	mux.HandleFunc("GET /api/workbench/latency-tests/{attempt_id}", s.handleGetWorkbenchLatencyTest)
	mux.HandleFunc("POST /api/workbench/latency-batches", s.handleStartWorkbenchLatencyBatch)
	mux.HandleFunc("GET /api/workbench/latency-batches", s.handleListWorkbenchLatencyBatches)
	mux.HandleFunc("GET /api/workbench/latency-batches/{batch_id}/progress", s.handleGetWorkbenchLatencyBatchProgress)
	mux.HandleFunc("GET /api/workbench/latency-batches/{batch_id}", s.handleGetWorkbenchLatencyBatch)
	mux.HandleFunc("POST /api/workbench/latency-batches/{batch_id}/cancel", s.handleCancelWorkbenchLatencyBatch)
	mux.HandleFunc("POST /api/workbench/latency-batches/{batch_id}/items/{item_id}/retry-save", s.handleRetryWorkbenchLatencyBatchItem)
	mux.HandleFunc("GET /api/workbench/public-service-catalog", s.handleListWorkbenchPublicServiceCatalog)
	mux.HandleFunc("POST /api/workbench/entries", s.handleResolveWorkbenchEntries)
	mux.HandleFunc("POST /api/workbench/public-service-tests", s.handleStartWorkbenchPublicServiceTest)
	mux.HandleFunc("GET /api/workbench/public-service-tests", s.handleListWorkbenchPublicServiceTests)
	mux.HandleFunc("GET /api/workbench/public-service-tests/{attempt_id}", s.handleGetWorkbenchPublicServiceAttempt)
	mux.HandleFunc("GET /api/workbench/public-service-tests/{attempt_id}/previous", s.handlePreviousWorkbenchPublicServiceAttempt)
	mux.HandleFunc("POST /api/workbench/public-service-tests/{attempt_id}/cancel", s.handleCancelWorkbenchPublicServiceTest)
	mux.HandleFunc("POST /api/workbench/public-service-tests/{attempt_id}/retry-save", s.handleRetrySaveWorkbenchPublicServiceTest)
	mux.HandleFunc("POST /api/workbench/download-tests", s.handleStartWorkbenchDownloadTest)
	mux.HandleFunc("GET /api/workbench/download-tests", s.handleListWorkbenchDownloadTests)
	mux.HandleFunc("GET /api/workbench/download-tests/{attempt_id}", s.handleGetWorkbenchDownloadAttempt)
	mux.HandleFunc("GET /api/workbench/download-tests/{attempt_id}/previous", s.handlePreviousWorkbenchDownloadAttempt)
	mux.HandleFunc("POST /api/workbench/download-tests/{attempt_id}/cancel", s.handleCancelWorkbenchDownloadTest)
	mux.HandleFunc("POST /api/workbench/download-tests/{attempt_id}/retry-save", s.handleRetrySaveWorkbenchDownloadTest)

	// PR#7: read-only evidence → recommendation. There is deliberately NO execution
	// endpoint here: the recommendation is advisory only and never switches a node.
	mux.HandleFunc("GET /api/monitor/recommendation", s.handleGetMonitorRecommendation)

	// Auth endpoints
	mux.HandleFunc("GET /api/auth/status", s.handleAuthStatus)
	mux.HandleFunc("POST /api/auth/login", s.handleAuthLogin)

	// Workbench export & cleanup
	mux.HandleFunc("POST /api/workbench/export-clash", s.handleExportWorkbenchClash)
	mux.HandleFunc("GET /api/workbench/export-clash", s.handleExportWorkbenchClash)
	mux.HandleFunc("POST /api/workbench/cleanup", s.handleCleanupWorkbenchHistory)

	mux.HandleFunc("GET /api/events", s.handleEventsSSE)
	mux.HandleFunc("POST /api/shutdown", s.handleShutdown)

	// Static UI assets
	if s.config.StaticHandler != nil {
		mux.Handle("/", s.config.StaticHandler)
	}

	var handler http.Handler = mux
	if s.config.WebPassword != "" {
		handler = s.authMiddleware(handler)
	}

	port := s.port
	if port == 0 {
		port = s.config.Port
	}
	if isLoopbackHost(s.config.ListenAddress) {
		return securityMiddleware(handler)
	}
	return securityMiddlewareForHost(handler, net.JoinHostPort(s.config.ListenAddress, strconv.Itoa(port)))
}

func (s *Server) Start() error {
	bindHost := s.config.ListenAddress
	listener, err := net.Listen("tcp", net.JoinHostPort(bindHost, strconv.Itoa(s.config.Port)))
	if err != nil {
		return fmt.Errorf("listen on port %d: %w", s.config.Port, err)
	}
	s.port = listener.Addr().(*net.TCPAddr).Port
	if s.app != nil {
		s.app.StartSubscriptionRefresh(s.config.UserAgent)
		if err := s.app.RecoverMonitorJobs(context.Background()); err != nil {
			log.Printf("Monitor startup recovery did not run: %v", err)
		}
	}

	s.httpServer = &http.Server{
		Handler:           s.buildHandler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       120 * time.Second,
		WriteTimeout:      0, // Allow SSE streaming
	}

	go func() {
		if err := s.httpServer.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Printf("HTTP server error: %s", err)
		}
	}()

	return nil
}

// Stop shuts down the HTTP server and cascades to AppService.Close() to drain monitor jobs and close storage.
// Protected by sync.Once to guarantee idempotent teardown without double-close errors.
func (s *Server) Stop(ctx context.Context) error {
	s.stopOnce.Do(func() {
		var httpErr error
		if s.httpServer != nil {
			httpErr = s.httpServer.Shutdown(ctx)
		}
		var appErr error
		if s.app != nil {
			appErr = s.app.Close()
		}
		if httpErr != nil {
			s.stopErr = httpErr
		} else {
			s.stopErr = appErr
		}
	})
	return s.stopErr
}

// SPAHandler wraps an fs.FS and serves static assets with fallback to index.html for SPA routing.
func SPAHandler(fsys fs.FS) http.Handler {
	fileServer := http.FileServer(http.FS(fsys))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := strings.TrimPrefix(r.URL.Path, "/")
		if path == "" {
			path = "index.html"
		}

		if f, err := fsys.Open(path); err == nil {
			_ = f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}

		// Fallback to index.html for SPA client routes
		r.URL.Path = "/"
		fileServer.ServeHTTP(w, r)
	})
}

// isLoopbackHost checks whether a host (with or without port) is a trusted loopback address.
func isLoopbackHost(rawHost string) bool {
	if rawHost == "" {
		return false
	}
	host := rawHost
	if h, _, err := net.SplitHostPort(rawHost); err == nil {
		host = h
	}
	host = strings.Trim(host, "[]")
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func isMutatingMethod(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

// securityMiddleware enforces loopback Host validation, CSRF defenses on mutating endpoints,
// and rejects untrusted origins (no CORS wildcard allowed).
func securityMiddleware(next http.Handler) http.Handler {
	return securityMiddlewareForHost(next, "")
}

func securityMiddlewareForHost(next http.Handler, publicHost string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		allowedHost := publicHost
		// 1. Local servers accept loopback hosts; remote servers require the exact configured authority.
		// Protects against DNS rebinding attacks and untrusted remote Host headers.
		validHost := isLoopbackHost(r.Host)
		if allowedHost != "" {
			validHost = r.Host == allowedHost
		}
		if !validHost {
			http.Error(w, "Forbidden: invalid or non-loopback Host header", http.StatusForbidden)
			return
		}

		origin := r.Header.Get("Origin")
		trustedOrigin := func(raw string) bool {
			u, err := url.Parse(raw)
			if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
				return false
			}
			if allowedHost == "" {
				return isLoopbackHost(u.Hostname())
			}
			return allowedHost != "" && u.Host == allowedHost
		}
		var isTrustedOrigin bool
		if origin != "" {
			isTrustedOrigin = trustedOrigin(origin)
			if !isTrustedOrigin {
				http.Error(w, "Forbidden: untrusted origin", http.StatusForbidden)
				return
			}
		}

		// 2. CORS preflight (OPTIONS)
		if r.Method == http.MethodOptions {
			if origin != "" {
				if !isTrustedOrigin {
					http.Error(w, "Forbidden: untrusted origin", http.StatusForbidden)
					return
				}
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
				w.Header().Set("Vary", "Origin")
			}
			w.WriteHeader(http.StatusOK)
			return
		}

		// 3. Mutating requests protection (CSRF defense)
		if isMutatingMethod(r.Method) {
			if ref := r.Header.Get("Referer"); ref != "" {
				if !trustedOrigin(ref) {
					http.Error(w, "Forbidden: untrusted referer for mutating request", http.StatusForbidden)
					return
				}
			}
			if site := r.Header.Get("Sec-Fetch-Site"); site == "cross-site" {
				http.Error(w, "Forbidden: cross-site mutating request rejected", http.StatusForbidden)
				return
			}
		}

		// 4. Safe reflection of loopback origin for local dev servers (e.g. Vite on localhost:5173).
		// NEVER emit Access-Control-Allow-Origin: *
		if origin != "" && isTrustedOrigin && allowedHost == "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		}

		next.ServeHTTP(w, r)
	})
}

func hasStrongWebPassword(password string) bool {
	nonWhitespace := 0
	for _, char := range password {
		if !unicode.IsSpace(char) {
			nonWhitespace++
		}
	}
	return nonWhitespace >= minRemoteWebPasswordLength
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// Handlers

func (s *Server) handleGetProfileSetup(w http.ResponseWriter, r *http.Request) {
	setup, err := s.app.GetProfileSetup()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, setup)
}

func (s *Server) handleMigrateLegacyData(w http.ResponseWriter, r *http.Request) {
	if err := s.app.MigrateLegacyData(); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

type profileSourcePathReq struct {
	Path string `json:"path"`
}

func (s *Server) handleInspectProfileSource(w http.ResponseWriter, r *http.Request) {
	var req profileSourcePathReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	source, err := s.app.InspectProfileSource(req.Path)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, source)
}

func (s *Server) handleInitializeEmptyProfileStore(w http.ResponseWriter, r *http.Request) {
	if err := s.app.InitializeEmptyProfileStore(); err != nil {
		writeProfileMutationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleImportProfileSource(w http.ResponseWriter, r *http.Request) {
	var req profileSourcePathReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	if err := s.app.ImportProfileSource(r.Context(), req.Path); err != nil {
		writeProfileMutationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleDiscardProfileImport(w http.ResponseWriter, r *http.Request) {
	if err := s.app.DiscardProfileImport(); err != nil {
		writeProfileMutationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func writeProfileMutationError(w http.ResponseWriter, err error) {
	status := http.StatusBadRequest
	if errors.Is(err, profiles.ErrProfileAlreadyInitialized) ||
		errors.Is(err, profiles.ErrProfileImportLocked) ||
		errors.Is(err, profiles.ErrProfileImportStaged) ||
		errors.Is(err, profiles.ErrProfileTargetConflict) {
		status = http.StatusConflict
	}
	writeError(w, status, err.Error())
}

func (s *Server) handleGetAirports(w http.ResponseWriter, r *http.Request) {
	airports, err := s.app.ListAirports()
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, profiles.ErrProfileNotInitialized) {
			status = http.StatusConflict
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, airports)
}

type createAirportReq struct {
	Name       string `json:"name"`
	URL        string `json:"url,omitempty"`
	WebsiteURL string `json:"website_url,omitempty"`
	BackupURL  string `json:"backup_url,omitempty"`
	Note       string `json:"note,omitempty"`
	SubName    string `json:"sub_name,omitempty"`
}

type subscriptionReq struct {
	Name string `json:"name"`
	URL  string `json:"url"`
	Note string `json:"note,omitempty"`
}

func (s *Server) handleCreateAirport(w http.ResponseWriter, r *http.Request) {
	var req createAirportReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	dto, err := s.app.CreateAirport(req.Name, req.URL, s.config.UserAgent, req.WebsiteURL, req.BackupURL, req.Note, req.SubName)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) handleGetAirportURL(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	airportURL, err := s.app.GetAirportURL(id)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": airportURL})
}

func (s *Server) handleUpdateAirport(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req createAirportReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	dto, err := s.app.UpdateAirport(id, req.Name, req.URL, s.config.UserAgent, req.WebsiteURL, req.BackupURL, req.Note)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) handleDeleteAirport(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.app.DeleteAirport(id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleRefreshAirport(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	dto, err := s.app.RefreshAirport(id, s.config.UserAgent)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) handleGetAirportNodes(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	nodes, err := s.app.GetAirportNodes(id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, nodes)
}

func (s *Server) handleCreateSubscription(w http.ResponseWriter, r *http.Request) {
	airportID := r.PathValue("id")
	var req subscriptionReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	dto, err := s.app.AddSubscription(airportID, req.Name, req.URL, req.Note, s.config.UserAgent)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) handleUpdateSubscription(w http.ResponseWriter, r *http.Request) {
	airportID := r.PathValue("id")
	subID := r.PathValue("subId")
	var req subscriptionReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	dto, err := s.app.UpdateSubscription(airportID, subID, req.Name, req.URL, req.Note, s.config.UserAgent)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) handleDeleteSubscription(w http.ResponseWriter, r *http.Request) {
	airportID := r.PathValue("id")
	subID := r.PathValue("subId")
	if err := s.app.DeleteSubscription(airportID, subID); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleRefreshSubscription(w http.ResponseWriter, r *http.Request) {
	airportID := r.PathValue("id")
	subID := r.PathValue("subId")
	dto, err := s.app.RefreshSubscription(airportID, subID, s.config.UserAgent)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) handleGetSubscriptionURL(w http.ResponseWriter, r *http.Request) {
	subID := r.PathValue("subId")
	if subID == "" {
		subID = r.PathValue("id")
	}
	subURL, err := s.app.GetSubscriptionURL(subID)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": subURL})
}

func (s *Server) handleTestBatch(w http.ResponseWriter, r *http.Request) {
	var req application.BatchTestRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	if err := s.app.StartBatch(req, ""); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"started": true})
}

func (s *Server) handleTestSingle(w http.ResponseWriter, r *http.Request) {
	var req application.SingleTestRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求参数")
		return
	}
	res, err := s.app.TestSingle(req, "")
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleTestStop(w http.ResponseWriter, r *http.Request) {
	s.app.Stop()
	writeJSON(w, http.StatusOK, map[string]bool{"stopped": true})
}

func (s *Server) handleTestStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.app.Status())
}

func (s *Server) handleListHistory(w http.ResponseWriter, r *http.Request) {
	list, err := s.app.ListHistory()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleGetAirportHistory(w http.ResponseWriter, r *http.Request) {
	airportID := r.URL.Query().Get("airport_id")
	if airportID == "" {
		writeError(w, http.StatusBadRequest, "airport_id 不能为空")
		return
	}
	h, err := s.app.GetAirportTimeline(airportID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, h)
}

func (s *Server) handleGetHistory(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	run, err := s.app.GetHistory(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "历史记录未找到")
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleDeleteHistory(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.app.DeleteHistory(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleCompareHistory(w http.ResponseWriter, r *http.Request) {
	baseID := r.URL.Query().Get("base_id")
	targetID := r.URL.Query().Get("target_id")
	if baseID == "" || targetID == "" {
		writeError(w, http.StatusBadRequest, "base_id 和 target_id 不能为空")
		return
	}
	cmp, err := s.app.CompareRuns(baseID, targetID)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cmp)
}

func (s *Server) handleAntigravityStatus(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("discover") == "true" || r.URL.Query().Get("discover") == "1" {
		status, err := s.app.DiscoverAntigravityToken()
		if err == nil {
			writeJSON(w, http.StatusOK, status)
			return
		}
	}
	writeJSON(w, http.StatusOK, s.app.GetTokenStatus())
}

func (s *Server) handleAntigravityDiscover(w http.ResponseWriter, r *http.Request) {
	status, err := s.app.DiscoverAntigravityToken()
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, status)
}

type tokenReq struct {
	Token string `json:"token"`
}

func (s *Server) handleAntigravityToken(w http.ResponseWriter, r *http.Request) {
	var req tokenReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效请求")
		return
	}
	parsed := auth.ParseAntigravityToken(strings.TrimSpace(req.Token))
	if parsed == "" {
		writeError(w, http.StatusBadRequest, "Token 格式无效，请检查")
		return
	}

	if err := s.app.SetAntigravityToken(parsed, "手动输入"); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleAntigravityLogin(w http.ResponseWriter, r *http.Request) {
	if !s.oauthRunning.CompareAndSwap(false, true) {
		writeJSON(w, http.StatusOK, map[string]bool{"started": true})
		return
	}
	go func() {
		defer s.oauthRunning.Store(false)
		creds, err := auth.StartOAuthBrowserFlowCreds(os.Stdout)
		if err != nil {
			log.Printf("OAuth login failed: %s", err)
			s.emitter.Emit(application.Event{
				Type: "antigravity_login_failed",
				Payload: map[string]any{
					"error": err.Error(),
				},
			})
			return
		}
		if err := s.app.SetAntigravityOAuthCreds(creds, "Google OAuth 登录"); err != nil {
			s.emitter.Emit(application.Event{Type: "antigravity_login_failed", Payload: map[string]any{"error": err.Error()}})
		}
	}()
	writeJSON(w, http.StatusOK, map[string]bool{"started": true})
}

type exportClashReq struct {
	AirportID string   `json:"airport_id"`
	NodeNames []string `json:"node_names"`
}

func (s *Server) handleExportClash(w http.ResponseWriter, r *http.Request) {
	var req exportClashReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效请求")
		return
	}
	yamlData, err := s.app.ExportClashConfig(req.AirportID, req.NodeNames)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	filename := fmt.Sprintf("clash-proxies-%s.yaml", time.Now().Format("20060102-150405"))
	w.Header().Set("Content-Type", "application/x-yaml")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%s", filename))
	w.Header().Set("Content-Length", strconv.Itoa(len(yamlData)))
	_, _ = w.Write(yamlData)
}

func (s *Server) handleExportDataRoot(w http.ResponseWriter, r *http.Request) {
	archive, err := os.CreateTemp("", "speedtest-data-backup-*.zip")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "无法创建备份文件")
		return
	}
	defer os.Remove(archive.Name())
	defer archive.Close()
	if err := s.app.ExportDataBackup(r.Context(), archive); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	info, err := archive.Stat()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "无法读取备份文件")
		return
	}
	if _, err := archive.Seek(0, io.SeekStart); err != nil {
		writeError(w, http.StatusInternalServerError, "无法读取备份文件")
		return
	}
	filename := fmt.Sprintf("clash-speedtest-data-%s.zip", time.Now().Format("20060102-150405"))
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", filename))
	w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	written, err := io.Copy(w, archive)
	if err != nil || written != info.Size() || r.Context().Err() != nil {
		// Headers/ZIP bytes have already been written. Do not append JSON to the
		// archive or advance the completion record after a failed transfer.
		return
	}
	if err := s.app.RecordDataBackupExported(); err != nil {
		// The archive was sent; keep it valid. Setup exposes this record warning
		// separately instead of reporting the whole export as failed.
		log.Printf("backup exported but completion time was not recorded: %v", err)
	}
}

type exportCSVReq struct {
	RunID string `json:"run_id"`
}

func (s *Server) handleExportCSV(w http.ResponseWriter, r *http.Request) {
	var req exportCSVReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效请求")
		return
	}
	run, err := s.app.GetHistory(req.RunID)
	if err != nil {
		writeError(w, http.StatusNotFound, "历史记录不存在")
		return
	}
	csvData, err := exportCSVData(run.Results)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	filename := fmt.Sprintf("speedtest-%s.csv", run.ID)
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%s", filename))
	w.Header().Set("Content-Length", strconv.Itoa(len(csvData)))
	_, _ = w.Write(csvData)
}

func exportCSVData(results []*history.RunNodeResult) ([]byte, error) {
	buf := new(bytes.Buffer)
	buf.WriteString("\xEF\xBB\xBF") // UTF-8 BOM
	w := csv.NewWriter(buf)
	header := []string{
		"序号", "节点名称", "协议类型", "国家地区", "真实延迟 (ms)", "抖动 (ms)",
		"丢包率 (%)", "下载速度 (MB/s)", "上传速度 (MB/s)", "Antigravity状态", "Antigravity详情",
	}
	if err := w.Write(header); err != nil {
		return nil, err
	}
	for i, r := range results {
		row := []string{
			strconv.Itoa(i + 1),
			r.ProxyName,
			r.ProxyType,
			r.CountryFlag + " " + r.CountryCode,
			strconv.FormatInt(r.LatencyMs, 10),
			strconv.FormatInt(r.JitterMs, 10),
			fmt.Sprintf("%.1f", r.PacketLoss),
			fmt.Sprintf("%.2f", r.DownloadSpeedMBps),
			fmt.Sprintf("%.2f", r.UploadSpeedMBps),
			r.AntigravityStatus,
			r.AntigravityDetail,
		}
		if err := w.Write(row); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func (s *Server) handleGetReportHTML(w http.ResponseWriter, r *http.Request) {
	data, err := os.ReadFile("report.html")
	if err != nil {
		if home, err2 := os.UserHomeDir(); err2 == nil && home != "" {
			data, err = os.ReadFile(filepath.Join(home, ".clash-speedtest", "report.html"))
		}
	}
	if err != nil {
		writeError(w, http.StatusNotFound, "报告文件尚未生成，请先进行一次测速")
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write(data)
}

func (s *Server) handleOpenReport(w http.ResponseWriter, r *http.Request) {
	reportPath := "report.html"
	if _, err := os.Stat(reportPath); err != nil {
		if home, err2 := os.UserHomeDir(); err2 == nil && home != "" {
			alt := filepath.Join(home, ".clash-speedtest", "report.html")
			if _, err3 := os.Stat(alt); err3 == nil {
				reportPath = alt
			}
		}
	}
	abs, err := filepath.Abs(reportPath)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	fileURL := "file:///" + filepath.ToSlash(abs)
	_ = auth.OpenBrowser(fileURL)
	writeJSON(w, http.StatusOK, map[string]string{"url": fileURL})
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := s.app.GetSettings()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleSaveSettings(w http.ResponseWriter, r *http.Request) {
	var settings application.AppSettings
	if err := json.NewDecoder(r.Body).Decode(&settings); err != nil {
		writeError(w, http.StatusBadRequest, "无效参数")
		return
	}
	if err := s.app.SaveSettings(&settings); err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleEventsSSE(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "SSE not supported", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("Access-Control-Allow-Origin", "*")

	ch := s.emitter.Subscribe()
	defer s.emitter.Unsubscribe(ch)

	// Send initial status
	initialEvent := application.Event{
		Type:    "initial_status",
		Payload: s.app.Status(),
	}
	initData, _ := json.Marshal(initialEvent)
	fmt.Fprintf(w, "data: %s\n\n", initData)
	flusher.Flush()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case data, ok := <-ch:
			if !ok {
				return
			}
			fmt.Fprintf(w, "data: %s\n\n", data)
			flusher.Flush()
		}
	}
}

func (s *Server) handleShutdown(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"shutting_down": true})
	go func() {
		time.Sleep(200 * time.Millisecond)
		select {
		case s.shutdownChan <- struct{}{}:
		default:
		}
	}()
}

// --- Controller & Policy Handlers ---

func (s *Server) handleGetControllerStatus(w http.ResponseWriter, r *http.Request) {
	status, err := s.app.GetControllerStatus(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) handleConfigureController(w http.ResponseWriter, r *http.Request) {
	var cfg application.ControllerConfigDTO
	if err := json.NewDecoder(r.Body).Decode(&cfg); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	if err := s.app.ConfigureController(r.Context(), cfg); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleListControllerGroups(w http.ResponseWriter, r *http.Request) {
	groups, err := s.app.ListControllerGroups(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, groups)
}

func (s *Server) handleSelectControllerNode(w http.ResponseWriter, r *http.Request) {
	var req application.SelectNodeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	if err := s.app.SelectControllerNode(r.Context(), req.Group, req.Node); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

func (s *Server) handleGetSwitchPolicy(w http.ResponseWriter, r *http.Request) {
	pol, err := s.app.GetSwitchPolicy(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, pol)
}

func (s *Server) handleUpdateSwitchPolicy(w http.ResponseWriter, r *http.Request) {
	var pol policy.SwitchPolicy
	if err := json.NewDecoder(r.Body).Decode(&pol); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	if err := s.app.UpdateSwitchPolicy(r.Context(), pol); err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, pol)
}

func (s *Server) handleGetSwitchAuditTrail(w http.ResponseWriter, r *http.Request) {
	audit, err := s.app.GetSwitchAuditTrail(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, audit)
}

// --- 24/7 Monitor Handlers ---

func (s *Server) handleCreateMonitorJob(w http.ResponseWriter, r *http.Request) {
	var req application.MonitorJobCreateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	created, err := s.app.CreateMonitorJobFromRequest(req)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleListMonitorNodeOptions(w http.ResponseWriter, r *http.Request) {
	options, err := s.app.ListMonitorNodeOptions()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, options)
}

func (s *Server) handleRunWorkbenchLatencyTest(w http.ResponseWriter, r *http.Request) {
	var req application.WorkbenchLatencyTestRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	result, err := s.app.RunWorkbenchLatencyTest(r.Context(), req)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleListWorkbenchLatencyTests(w http.ResponseWriter, r *http.Request) {
	since, until, err := parseWorkbenchLatencyWindow(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	query := application.WorkbenchLatencyHistoryQuery{
		TargetID:          r.URL.Query().Get("target_id"),
		ProfileID:         r.URL.Query().Get("profile_id"),
		NodeKey:           r.URL.Query().Get("node_key"),
		NodeIdentityKey:   r.URL.Query().Get("node_identity_key"),
		ConfigRevisionKey: r.URL.Query().Get("config_revision_key"),
		Since:             since,
		Until:             until,
	}
	if rawLimit := r.URL.Query().Get("limit"); rawLimit != "" {
		limit, err := strconv.Atoi(rawLimit)
		if err != nil || limit <= 0 || limit > 100 {
			writeError(w, http.StatusBadRequest, "limit must be between 1 and 100")
			return
		}
		query.Limit = limit
	}
	if beforeAt, beforeID := r.URL.Query().Get("before_finished_at"), r.URL.Query().Get("before_attempt_id"); beforeAt != "" || beforeID != "" {
		if beforeAt == "" || strings.TrimSpace(beforeID) == "" {
			writeError(w, http.StatusBadRequest, "history cursor requires before_finished_at and before_attempt_id")
			return
		}
		parsed, err := time.Parse(time.RFC3339, beforeAt)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid before_finished_at parameter: must be RFC3339")
			return
		}
		query.BeforeFinishedAt = &parsed
		query.BeforeAttemptID = strings.TrimSpace(beforeID)
	}
	results, err := s.app.ListWorkbenchLatencyTests(r.Context(), query)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, results)
}

// One frozen window for all visible node scopes avoids opening one browser
// connection per node. Each entry still uses the existing scoped raw query.
func (s *Server) handleListWorkbenchLatencyTestsBatch(w http.ResponseWriter, r *http.Request) {
	var request struct {
		TargetID string     `json:"target_id"`
		Since    *time.Time `json:"since"`
		Until    *time.Time `json:"until"`
		Limit    int        `json:"limit"`
		Nodes    []struct {
			ProfileID         string `json:"profile_id"`
			NodeKey           string `json:"node_key"`
			NodeIdentityKey   string `json:"node_identity_key"`
			ConfigRevisionKey string `json:"config_revision_key"`
		} `json:"nodes"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20)).Decode(&request); err != nil {
		writeError(w, http.StatusBadRequest, "invalid history batch request")
		return
	}
	if len(request.Nodes) == 0 || len(request.Nodes) > 2000 || request.Limit < 1 || request.Limit > 100 {
		writeError(w, http.StatusBadRequest, "history batch requires 1-2000 nodes and limit 1-100")
		return
	}

	var sincePtr, untilPtr *time.Time
	if request.Since != nil && request.Until != nil && !request.Since.IsZero() && !request.Until.IsZero() && request.Since.Before(*request.Until) {
		sincePtr = request.Since
		untilPtr = request.Until
	}

	results := make([]application.WorkbenchLatencyHistoryResult, len(request.Nodes))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 16)

	for i, node := range request.Nodes {
		wg.Add(1)
		go func(idx int, n struct {
			ProfileID         string `json:"profile_id"`
			NodeKey           string `json:"node_key"`
			NodeIdentityKey   string `json:"node_identity_key"`
			ConfigRevisionKey string `json:"config_revision_key"`
		}) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-r.Context().Done():
				return
			}

			result, err := s.app.ListWorkbenchLatencyTests(r.Context(), application.WorkbenchLatencyHistoryQuery{
				TargetID:          request.TargetID,
				ProfileID:         n.ProfileID,
				NodeKey:           n.NodeKey,
				NodeIdentityKey:   n.NodeIdentityKey,
				ConfigRevisionKey: n.ConfigRevisionKey,
				Since:             sincePtr,
				Until:             untilPtr,
				Limit:             request.Limit,
			})
			if err != nil {
				results[idx] = application.WorkbenchLatencyHistoryResult{
					Tests:    []application.WorkbenchLatencyTestDTO{},
					Complete: false,
				}
				return
			}
			if result.Tests == nil {
				result.Tests = []application.WorkbenchLatencyTestDTO{}
			}
			results[idx] = result
		}(i, node)
	}
	wg.Wait()
	writeJSON(w, http.StatusOK, results)
}

func (s *Server) handleGetWorkbenchLatencyTest(w http.ResponseWriter, r *http.Request) {
	since, until, err := parseWorkbenchLatencyWindow(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	query := application.WorkbenchLatencyHistoryDetailQuery{
		ProfileID:         r.URL.Query().Get("profile_id"),
		NodeKey:           r.URL.Query().Get("node_key"),
		NodeIdentityKey:   r.URL.Query().Get("node_identity_key"),
		ConfigRevisionKey: r.URL.Query().Get("config_revision_key"),
		AttemptID:         strings.TrimSpace(r.PathValue("attempt_id")),
		Since:             since,
		Until:             until,
	}
	if query.AttemptID == "" {
		writeError(w, http.StatusBadRequest, "attempt_id path param required")
		return
	}
	result, err := s.app.GetWorkbenchLatencyTest(r.Context(), query)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleObservationScope(w http.ResponseWriter, r *http.Request) {
	var query history.ObservationQuery
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&query); err != nil {
		writeError(w, http.StatusBadRequest, "invalid observation scope")
		return
	}
	rows, err := s.app.ReadObservationScope(r.Context(), query)
	if err != nil {
		status := http.StatusInternalServerError
		if monitor.IsValidationError(err) {
			status = http.StatusBadRequest
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rows)
}

func (s *Server) handleListLatencyHistoryScopes(w http.ResponseWriter, r *http.Request) {
	since, until, err := parseWorkbenchLatencyWindow(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	scopes, err := s.app.ListLatencyHistoryScopes(r.Context(), application.LatencyHistoryScopesQuery{
		ProfileID: r.URL.Query().Get("profile_id"), DisplayName: r.URL.Query().Get("display_name"), Since: since, Until: until,
	})
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, scopes)
}

func (s *Server) handleListNodeHistoryRevisions(w http.ResponseWriter, r *http.Request) {
	revisions, err := s.app.ListNodeHistoryRevisions(r.Context(), r.URL.Query().Get("profile_id"), r.URL.Query().Get("node_identity_key"))
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, revisions)
}

func (s *Server) handleStartWorkbenchLatencyBatch(w http.ResponseWriter, r *http.Request) {
	var req application.WorkbenchLatencyBatchRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	result, err := s.app.StartWorkbenchLatencyBatch(r.Context(), req)
	if err != nil {
		status := http.StatusInternalServerError
		if monitor.IsValidationError(err) {
			status = http.StatusBadRequest
		}
		if strings.Contains(err.Error(), "正在运行") {
			status = http.StatusConflict
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, result)
}

func (s *Server) handleListWorkbenchLatencyBatches(w http.ResponseWriter, r *http.Request) {
	limit := 20
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 || parsed > 100 {
			writeError(w, http.StatusBadRequest, "limit must be between 1 and 100")
			return
		}
		limit = parsed
	}
	result, err := s.app.ListWorkbenchLatencyBatches(r.Context(), limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleGetWorkbenchLatencyBatch(w http.ResponseWriter, r *http.Request) {
	result, err := s.app.GetWorkbenchLatencyBatch(r.Context(), r.PathValue("batch_id"))
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleGetWorkbenchLatencyBatchProgress(w http.ResponseWriter, r *http.Request) {
	result, err := s.app.GetWorkbenchLatencyBatchProgress(r.Context(), r.PathValue("batch_id"))
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleCancelWorkbenchLatencyBatch(w http.ResponseWriter, r *http.Request) {
	result, err := s.app.CancelWorkbenchLatencyBatch(r.PathValue("batch_id"))
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, result)
}

func (s *Server) handleRetryWorkbenchLatencyBatchItem(w http.ResponseWriter, r *http.Request) {
	result, err := s.app.RetryWorkbenchLatencyBatchItem(r.Context(), r.PathValue("batch_id"), r.PathValue("item_id"))
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleListWorkbenchPublicServiceCatalog(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.app.ListWorkbenchPublicServiceCatalog())
}

func (s *Server) handleResolveWorkbenchEntries(w http.ResponseWriter, r *http.Request) {
	var req application.WorkbenchEntryRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	result, err := s.app.ResolveWorkbenchEntries(r.Context(), req)
	if err != nil {
		status := http.StatusInternalServerError
		if monitor.IsValidationError(err) {
			status = http.StatusBadRequest
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleStartWorkbenchPublicServiceTest(w http.ResponseWriter, r *http.Request) {
	var req application.WorkbenchPublicServiceTestRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	result, err := s.app.StartWorkbenchPublicServiceTest(r.Context(), req)
	if err != nil {
		status := http.StatusInternalServerError
		if monitor.IsValidationError(err) {
			status = http.StatusBadRequest
		} else if strings.Contains(err.Error(), "正在运行") {
			status = http.StatusConflict
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, result)
}

func (s *Server) handleListWorkbenchPublicServiceTests(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchPublicServiceQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.ListWorkbenchPublicServiceTests(r.Context(), query)
	if err != nil {
		status := http.StatusInternalServerError
		if monitor.IsValidationError(err) {
			status = http.StatusBadRequest
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleGetWorkbenchPublicServiceAttempt(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchPublicServiceQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.GetWorkbenchPublicServiceAttempt(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handlePreviousWorkbenchPublicServiceAttempt(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchPublicServiceQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.PreviousWorkbenchPublicServiceAttempt(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleCancelWorkbenchPublicServiceTest(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchPublicServiceQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.CancelWorkbenchPublicServiceTest(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, result)
}

func (s *Server) handleRetrySaveWorkbenchPublicServiceTest(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchPublicServiceQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.RetrySaveWorkbenchPublicServiceTest(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleStartWorkbenchDownloadTest(w http.ResponseWriter, r *http.Request) {
	var req application.WorkbenchDownloadTestRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	result, err := s.app.StartWorkbenchDownloadTest(r.Context(), req)
	if err != nil {
		status := http.StatusInternalServerError
		if monitor.IsValidationError(err) {
			status = http.StatusBadRequest
		} else if strings.Contains(err.Error(), "正在运行") || strings.Contains(err.Error(), "暂不可启动") {
			status = http.StatusConflict
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, result)
}

func (s *Server) handleListWorkbenchDownloadTests(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchDownloadQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.ListWorkbenchDownloadTests(r.Context(), query)
	if err != nil {
		status := http.StatusInternalServerError
		if monitor.IsValidationError(err) {
			status = http.StatusBadRequest
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleGetWorkbenchDownloadAttempt(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchDownloadQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.GetWorkbenchDownloadAttempt(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handlePreviousWorkbenchDownloadAttempt(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchDownloadQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.PreviousWorkbenchDownloadAttempt(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleCancelWorkbenchDownloadTest(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchDownloadQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.CancelWorkbenchDownloadTest(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, result)
}

func (s *Server) handleRetrySaveWorkbenchDownloadTest(w http.ResponseWriter, r *http.Request) {
	query, err := parseWorkbenchDownloadQuery(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result, err := s.app.RetrySaveWorkbenchDownloadTest(r.Context(), r.PathValue("attempt_id"), query)
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func parseWorkbenchDownloadQuery(values url.Values) (application.WorkbenchDownloadHistoryQuery, error) {
	since, until, err := parseWorkbenchLatencyWindow(values)
	if err != nil {
		return application.WorkbenchDownloadHistoryQuery{}, err
	}
	query := application.WorkbenchDownloadHistoryQuery{
		ProfileID: values.Get("profile_id"), NodeKey: values.Get("node_key"),
		NodeIdentityKey: values.Get("node_identity_key"), ConfigRevisionKey: values.Get("config_revision_key"),
		Since: since, Until: until,
	}
	if raw := values.Get("limit"); raw != "" {
		limit, err := strconv.Atoi(raw)
		if err != nil || limit <= 0 || limit > 100 {
			return application.WorkbenchDownloadHistoryQuery{}, fmt.Errorf("limit must be between 1 and 100")
		}
		query.Limit = limit
	}
	if beforeAt, beforeID := values.Get("before_at"), strings.TrimSpace(values.Get("before_attempt_id")); beforeAt != "" || beforeID != "" {
		if beforeAt == "" || beforeID == "" {
			return application.WorkbenchDownloadHistoryQuery{}, fmt.Errorf("history cursor requires before_at and before_attempt_id")
		}
		parsed, err := time.Parse(time.RFC3339, beforeAt)
		if err != nil {
			return application.WorkbenchDownloadHistoryQuery{}, fmt.Errorf("invalid before_at parameter: must be RFC3339")
		}
		query.BeforeAt, query.BeforeAttemptID = &parsed, beforeID
	}
	return query, nil
}

func parseWorkbenchPublicServiceQuery(values url.Values) (application.WorkbenchPublicServiceHistoryQuery, error) {
	since, until, err := parseWorkbenchLatencyWindow(values)
	if err != nil {
		return application.WorkbenchPublicServiceHistoryQuery{}, err
	}
	query := application.WorkbenchPublicServiceHistoryQuery{
		ProfileID: values.Get("profile_id"), NodeKey: values.Get("node_key"),
		NodeIdentityKey: values.Get("node_identity_key"), ConfigRevisionKey: values.Get("config_revision_key"),
		ServiceID: values.Get("service_id"), Since: since, Until: until,
	}
	if raw := values.Get("limit"); raw != "" {
		limit, err := strconv.Atoi(raw)
		if err != nil || limit <= 0 || limit > 100 {
			return application.WorkbenchPublicServiceHistoryQuery{}, fmt.Errorf("limit must be between 1 and 100")
		}
		query.Limit = limit
	}
	if beforeAt, beforeID := values.Get("before_at"), strings.TrimSpace(values.Get("before_attempt_id")); beforeAt != "" || beforeID != "" {
		if beforeAt == "" || beforeID == "" {
			return application.WorkbenchPublicServiceHistoryQuery{}, fmt.Errorf("history cursor requires before_at and before_attempt_id")
		}
		parsed, err := time.Parse(time.RFC3339, beforeAt)
		if err != nil {
			return application.WorkbenchPublicServiceHistoryQuery{}, fmt.Errorf("invalid before_at parameter: must be RFC3339")
		}
		query.BeforeAt = &parsed
		query.BeforeAttemptID = beforeID
	}
	return query, nil
}

func parseWorkbenchLatencyWindow(values url.Values) (*time.Time, *time.Time, error) {
	sinceText := strings.TrimSpace(values.Get("since"))
	untilText := strings.TrimSpace(values.Get("until"))
	if (sinceText == "") != (untilText == "") {
		return nil, nil, fmt.Errorf("since and until must be provided together")
	}
	if sinceText == "" {
		return nil, nil, nil
	}
	since, err := time.Parse(time.RFC3339, sinceText)
	if err != nil {
		return nil, nil, fmt.Errorf("invalid since parameter: must be RFC3339")
	}
	until, err := time.Parse(time.RFC3339, untilText)
	if err != nil {
		return nil, nil, fmt.Errorf("invalid until parameter: must be RFC3339")
	}
	if !since.Before(until) {
		return nil, nil, fmt.Errorf("since must be before until")
	}
	return &since, &until, nil
}

func (s *Server) handleListMonitorJobs(w http.ResponseWriter, r *http.Request) {
	jobs, err := s.app.ListMonitorJobDTOs()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, jobs)
}

func (s *Server) handleGetMonitorJob(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	job, err := s.app.GetMonitorJobDTO(id)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (s *Server) handleUpdateMonitorJobSamplingTier(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SamplingTier monitor.SamplingTier `json:"sampling_tier"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	if err := s.app.UpdateMonitorJobSamplingTier(r.PathValue("id"), req.SamplingTier); err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if strings.Contains(err.Error(), "not found") {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"updated": true})
}

func (s *Server) handleSetMonitorJobResumeOnLaunch(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}
	if err := s.app.SetMonitorJobResumeOnLaunch(r.PathValue("id"), req.Enabled); err != nil {
		if strings.Contains(err.Error(), "not found") {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"updated": true})
}

func (s *Server) handleDeleteMonitorJob(w http.ResponseWriter, r *http.Request) {
	if err := s.app.DeleteMonitorJob(r.PathValue("id")); err != nil {
		if strings.Contains(err.Error(), "not found") {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleStartMonitorJob(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.app.StartMonitorJob(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"started": true})
}

func (s *Server) handlePauseMonitorJob(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.app.PauseMonitorJob(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"paused": true})
}

func (s *Server) handleResumeMonitorJob(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.app.ResumeMonitorJob(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"resumed": true})
}

func (s *Server) handleStopMonitorJob(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.app.StopMonitorJob(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"stopped": true})
}

func (s *Server) handleTriggerMonitorJob(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	run, err := s.app.TriggerMonitorJob(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) handleQueryMonitorRuns(w http.ResponseWriter, r *http.Request) {
	jobID := r.URL.Query().Get("job_id")
	limitStr := r.URL.Query().Get("limit")
	limit := 50
	if limitStr != "" {
		if parsed, err := strconv.Atoi(limitStr); err == nil && parsed > 0 {
			limit = parsed
		}
	}
	runs, err := s.app.QueryMonitorRuns(r.Context(), jobID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, runs)
}

func (s *Server) handleQueryMonitorSamples(w http.ResponseWriter, r *http.Request) {
	filter := monitor.SampleFilter{
		RunID:                  r.URL.Query().Get("run_id"),
		JobID:                  r.URL.Query().Get("job_id"),
		NodeKey:                r.URL.Query().Get("node_key"),
		ProfileID:              r.URL.Query().Get("profile_id"),
		ProbeType:              r.URL.Query().Get("probe_type"),
		SamplingTier:           monitor.SamplingTier(r.URL.Query().Get("sampling_tier")),
		RegularObservationOnly: r.URL.Query().Get("regular_observation_only") == "true" || r.URL.Query().Get("regular_observation_only") == "1",
	}
	if limitStr := r.URL.Query().Get("limit"); limitStr != "" {
		if limit, err := strconv.Atoi(limitStr); err == nil {
			filter.Limit = limit
		}
	}
	filter.Offset, _ = strconv.Atoi(r.URL.Query().Get("offset"))
	if successStr := r.URL.Query().Get("success"); successStr != "" {
		val := successStr == "true" || successStr == "1"
		filter.Success = &val
	}
	samples, err := s.app.QueryMonitorSamples(r.Context(), filter)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, samples)
}

func (s *Server) handleGetNodeTimelineSamples(w http.ResponseWriter, r *http.Request) {
	nodeKey := r.URL.Query().Get("node_key")
	if nodeKey == "" {
		writeError(w, http.StatusBadRequest, "node_key query param required")
		return
	}
	sinceStr := r.URL.Query().Get("since")
	since := time.Now().Add(-24 * time.Hour)
	if sinceStr != "" {
		if t, err := time.Parse(time.RFC3339, sinceStr); err == nil {
			since = t
		}
	}
	samples, err := s.app.GetNodeTimelineSamples(r.Context(), nodeKey, since)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, samples)
}

// handleGetMonitorRecommendation serves a read-only, evidence-backed node recommendation.
//
// This endpoint is deliberately non-executing: it only reads persisted monitor evidence
// and the configured policy, and returns an explainable recommendation. It never switches
// the active node, never mutates the controller, and never triggers a monitor run.
//
// The configured orchestrator mode is respected: under monitor_only no recommendation is
// produced unless the caller explicitly opts in with ?preview=true.
func (s *Server) handleGetMonitorRecommendation(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()

	req := application.MonitorRecommendationRequest{
		JobID:                  q.Get("job_id"),
		CurrentNodeKey:         q.Get("current_node_key"),
		CurrentNodeIdentityKey: q.Get("current_node_identity_key"),
		Purpose:                q.Get("purpose"),
	}
	if raw := q.Get("candidate_node_keys"); raw != "" {
		for _, key := range strings.Split(raw, ",") {
			key = strings.TrimSpace(key)
			if key != "" {
				req.CandidateNodeKeys = append(req.CandidateNodeKeys, key)
			}
		}
	}
	if raw := q.Get("preview"); raw != "" {
		preview, err := strconv.ParseBool(raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid preview parameter: must be a boolean")
			return
		}
		req.Preview = preview
	}

	rec, err := s.app.GetMonitorRecommendation(r.Context(), req)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

// handleGetMonitorFacets serves the presentation-only facet read model used to build UI filters.
func (s *Server) handleGetMonitorFacets(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var since, until *time.Time
	if v := q.Get("since"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid since parameter: must be RFC3339")
			return
		}
		since = &t
	}
	if v := q.Get("until"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid until parameter: must be RFC3339")
			return
		}
		until = &t
	}

	facets, err := s.app.GetMonitorSampleFacets(r.Context(), since, until)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, facets)
}

func (s *Server) handleQueryMonitorSamplesCursor(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	filter := monitor.CursorFilter{
		NodeIdentityKey:        q.Get("node_identity_key"),
		ConfigRevisionKey:      q.Get("config_revision_key"),
		LegacyNodeKey:          q.Get("legacy_node_key"),
		NodeKey:                q.Get("node_key"),
		ProfileID:              q.Get("profile_id"),
		ProbeType:              q.Get("probe_type"),
		Target:                 q.Get("target"),
		Cursor:                 q.Get("cursor"),
		SamplingTier:           monitor.SamplingTier(q.Get("sampling_tier")),
		RegularObservationOnly: q.Get("regular_observation_only") == "true" || q.Get("regular_observation_only") == "1",
	}

	if filter.Cursor != "" && len(filter.Cursor) > 512 {
		writeError(w, http.StatusBadRequest, "cursor token exceeds maximum length of 512 bytes")
		return
	}

	if limitStr := q.Get("limit"); limitStr != "" {
		limit, err := strconv.Atoi(limitStr)
		if err != nil || limit <= 0 || limit > 1000 {
			writeError(w, http.StatusBadRequest, "limit must be between 1 and 1000")
			return
		}
		filter.Limit = limit
	}
	if successStr := q.Get("success"); successStr != "" {
		val := successStr == "true" || successStr == "1"
		filter.Success = &val
	}
	if orderDescStr := q.Get("order_desc"); orderDescStr != "" {
		filter.OrderDesc = orderDescStr == "true" || orderDescStr == "1"
	} else {
		filter.OrderDesc = true // Default newest first
	}
	if sinceStr := q.Get("since"); sinceStr != "" {
		t, err := time.Parse(time.RFC3339, sinceStr)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid since parameter: must be RFC3339")
			return
		}
		filter.Since = &t
	}
	if untilStr := q.Get("until"); untilStr != "" {
		t, err := time.Parse(time.RFC3339, untilStr)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid until parameter: must be RFC3339")
			return
		}
		filter.Until = &t
	}
	if filter.Since != nil && filter.Until != nil && filter.Since.After(*filter.Until) {
		writeError(w, http.StatusBadRequest, monitor.ErrInvalidTimeRange.Error())
		return
	}

	page, err := s.app.QueryMonitorSamplesCursor(r.Context(), filter)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, page)
}

func (s *Server) handleGetMonitorStats(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	query := monitor.StatsQuery{
		NodeIdentityKey:        q.Get("node_identity_key"),
		ConfigRevisionKey:      q.Get("config_revision_key"),
		LegacyNodeKey:          q.Get("legacy_node_key"),
		NodeKey:                q.Get("node_key"),
		ProfileID:              q.Get("profile_id"),
		ProbeType:              q.Get("probe_type"),
		Target:                 q.Get("target"),
		SamplingTier:           monitor.SamplingTier(q.Get("sampling_tier")),
		RegularObservationOnly: q.Get("regular_observation_only") == "true" || q.Get("regular_observation_only") == "1",
	}
	if sinceStr := q.Get("since"); sinceStr != "" {
		t, err := time.Parse(time.RFC3339, sinceStr)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid since parameter: must be RFC3339")
			return
		}
		query.Since = &t
	}
	if untilStr := q.Get("until"); untilStr != "" {
		t, err := time.Parse(time.RFC3339, untilStr)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid until parameter: must be RFC3339")
			return
		}
		query.Until = &t
	}
	if query.Since != nil && query.Until != nil && query.Since.After(*query.Until) {
		writeError(w, http.StatusBadRequest, monitor.ErrInvalidTimeRange.Error())
		return
	}

	stats, err := s.app.GetMonitorStats(r.Context(), query)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (s *Server) handleApplyRetention(w http.ResponseWriter, r *http.Request) {
	var req monitor.RetentionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
		return
	}

	result, err := s.app.ApplyRetention(r.Context(), req)
	if err != nil {
		var retErr *monitor.RetentionError
		if errors.As(err, &retErr) && retErr.Result != nil && retErr.Result.Partial {
			writeJSON(w, http.StatusInternalServerError, map[string]any{
				"error":           retErr.Err.Error(),
				"partial":         true,
				"samples_deleted": retErr.Result.SamplesDeleted,
				"runs_deleted":    retErr.Result.RunsDeleted,
				"cutoff":          retErr.Result.Cutoff,
				"policy":          retErr.Result.Policy,
			})
			return
		}
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handlePreviewMonitorRetention(w http.ResponseWriter, r *http.Request) {
	var req monitor.RetentionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	preview, err := s.app.PreviewMonitorRetention(r.Context(), req)
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
		} else {
			writeError(w, http.StatusInternalServerError, err.Error())
		}
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

func (s *Server) handleGetMonitorStorage(w http.ResponseWriter, r *http.Request) {
	usage, err := s.app.GetMonitorStorageUsage()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, usage)
}

func (s *Server) handleGetMonitorBudget(w http.ResponseWriter, r *http.Request) {
	status, err := s.app.GetMonitorBudgetStatus(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *Server) isTokenValid(token string) bool {
	if s.config.WebPassword == "" {
		return true
	}
	token = strings.TrimSpace(token)
	if token == "" {
		return false
	}
	if token == s.config.WebPassword {
		return true
	}
	s.authMu.RLock()
	expiry, exists := s.authTokens[token]
	s.authMu.RUnlock()
	return exists && time.Now().Before(expiry)
}

func (s *Server) authMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.config.WebPassword == "" {
			next.ServeHTTP(w, r)
			return
		}

		path := r.URL.Path
		// Allow static assets, favicon, index.html
		if !strings.HasPrefix(path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}

		// Allow auth status and login
		if path == "/api/auth/status" || path == "/api/auth/login" {
			next.ServeHTTP(w, r)
			return
		}

		token := ""
		if authHeader := r.Header.Get("Authorization"); strings.HasPrefix(authHeader, "Bearer ") {
			token = strings.TrimPrefix(authHeader, "Bearer ")
		} else if customHeader := r.Header.Get("X-Auth-Token"); customHeader != "" {
			token = customHeader
		} else if qToken := r.URL.Query().Get("token"); qToken != "" {
			token = qToken
		} else if cookie, err := r.Cookie("cst_auth_token"); err == nil && cookie != nil {
			token = cookie.Value
		}

		if !s.isTokenValid(token) {
			writeError(w, http.StatusUnauthorized, "需要访问密码或授权令牌")
			return
		}

		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	if s.config.WebPassword == "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"auth_required": false,
			"authenticated": true,
		})
		return
	}

	token := ""
	if authHeader := r.Header.Get("Authorization"); strings.HasPrefix(authHeader, "Bearer ") {
		token = strings.TrimPrefix(authHeader, "Bearer ")
	} else if customHeader := r.Header.Get("X-Auth-Token"); customHeader != "" {
		token = customHeader
	} else if qToken := r.URL.Query().Get("token"); qToken != "" {
		token = qToken
	} else if cookie, err := r.Cookie("cst_auth_token"); err == nil && cookie != nil {
		token = cookie.Value
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"auth_required": true,
		"authenticated": s.isTokenValid(token),
	})
}

func (s *Server) handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	if s.config.WebPassword == "" {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": true,
			"token":         "",
		})
		return
	}

	var req struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的 JSON 请求")
		return
	}

	if req.Password != s.config.WebPassword {
		writeError(w, http.StatusUnauthorized, "密码错误")
		return
	}

	tokenBytes := make([]byte, 16)
	if _, err := io.ReadFull(crand.Reader, tokenBytes); err != nil {
		writeError(w, http.StatusInternalServerError, "生成令牌失败")
		return
	}
	token := hex.EncodeToString(tokenBytes)

	s.authMu.Lock()
	s.authTokens[token] = time.Now().Add(30 * 24 * time.Hour)
	s.authMu.Unlock()

	http.SetCookie(w, &http.Cookie{
		Name:     "cst_auth_token",
		Value:    token,
		Path:     "/",
		Expires:  time.Now().Add(30 * 24 * time.Hour),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": true,
		"token":         token,
	})
}

func (s *Server) handleExportWorkbenchClash(w http.ResponseWriter, r *http.Request) {
	var nodeKeys []string
	var selections []application.WorkbenchLatencyBatchSelection
	groupName := "PROXY"

	if r.Method == http.MethodGet {
		rawKeys := r.URL.Query().Get("node_keys")
		if rawKeys != "" {
			nodeKeys = strings.Split(rawKeys, ",")
		}
		if g := r.URL.Query().Get("group"); g != "" {
			groupName = g
		}
	} else {
		var req application.ExportClashConfigRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid json body: "+err.Error())
			return
		}
		nodeKeys = req.NodeKeys
		selections = req.Selections
		if req.GroupName != "" {
			groupName = req.GroupName
		}
	}

	resp, err := s.app.ExportNodesClashConfig(r.Context(), application.ExportClashConfigRequest{
		NodeKeys:   nodeKeys,
		Selections: selections,
		GroupName:  groupName,
	})
	if err != nil {
		if monitor.IsValidationError(err) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Direct YAML download if download=1 or format=yaml
	if r.URL.Query().Get("download") == "1" || r.URL.Query().Get("format") == "yaml" {
		w.Header().Set("Content-Type", "application/x-yaml; charset=utf-8")
		w.Header().Set("Content-Disposition", "attachment; filename=\"clash-speedtest-export.yaml\"")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(resp.YAMLContent))
		return
	}

	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleCleanupWorkbenchHistory(w http.ResponseWriter, r *http.Request) {
	var req struct {
		OlderThanDays int `json:"older_than_days"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	deleted, err := s.app.CleanupWorkbenchHistory(r.Context(), req.OlderThanDays)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"deleted_count": deleted,
	})
}

func (s *Server) handleSubscriptionNodeChanges(w http.ResponseWriter, r *http.Request) {
	changes, err := s.app.GetSubscriptionNodeChanges(r.PathValue("id"), r.PathValue("subId"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, changes)
}
