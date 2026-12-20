package gateway

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/raminfathi/railcore/services/ixl-core/internal/audit"
	"github.com/raminfathi/railcore/services/ixl-core/internal/auth"
	"github.com/raminfathi/railcore/services/ixl-core/internal/compiler"
	"github.com/raminfathi/railcore/services/ixl-core/internal/etcs"
	"github.com/raminfathi/railcore/services/ixl-core/internal/hil"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/recorder"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
	"github.com/raminfathi/railcore/services/ixl-core/internal/store"
)

type Server struct {
	Sim   *simulator.Simulator
	Hub   *WSHub
	Rec   *recorder.Recorder
	Auth  *auth.Manager
	Audit *audit.Logger
	Store *store.ScenarioStore
	Mux   *http.ServeMux
}

func NewServer(sim *simulator.Simulator) *Server {
	dataDir := os.Getenv("RAILCORE_DATA_DIR")
	if strings.TrimSpace(dataDir) == "" {
		dataDir = "data"
	}
	return NewServerWithOptions(sim, dataDir, auth.NewManagerFromEnv())
}

func NewServerWithOptions(sim *simulator.Simulator, dataDir string, authMgr *auth.Manager) *Server {
	if authMgr == nil {
		authMgr = auth.NewManagerFromEnv()
	}
	s := &Server{
		Sim:   sim,
		Hub:   NewWSHub(),
		Rec:   recorder.NewRecorder(dataDir, 600),
		Auth:  authMgr,
		Audit: audit.NewLogger(dataDir, 1000),
		Store: store.NewScenarioStore(dataDir),
		Mux:   http.NewServeMux(),
	}
	s.Rec.RecordIfDue(sim.Snapshot(), true)
	s.registerRoutes()
	return s
}

func (s *Server) StartSimulationLoop(stopCh <-chan struct{}) {
	ticker := time.NewTicker(200 * time.Millisecond)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-stopCh:
				return
			case <-ticker.C:
				snap := s.Sim.Snapshot()
				if !snap.Paused {
					totalDt := 0.2 * snap.SpeedMultiplier
					steps := int(totalDt/0.5) + 1
					subDt := totalDt / float64(steps)
					for i := 0; i < steps; i++ {
						s.Sim.Step(subDt)
					}
				}
				s.broadcastState()
			}
		}
	}()
}

func (s *Server) broadcastState() {
	snap := s.Sim.Snapshot()
	s.Rec.RecordIfDue(snap, false)
	if raw, err := json.Marshal(snap); err == nil {
		s.Hub.Broadcast(raw)
	}
}

func (s *Server) Handler() http.Handler {
	corsOrigin := strings.TrimSpace(os.Getenv("RAILCORE_CORS_ORIGIN"))
	if corsOrigin == "" {
		corsOrigin = "*"
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", corsOrigin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-RailCore-Role, X-RailCore-Actor")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		s.Mux.ServeHTTP(w, r)
	})
}

func (s *Server) authorize(w http.ResponseWriter, r *http.Request, required auth.Role, action, target string) (auth.Principal, bool) {
	p, err := s.Auth.ResolveRequest(r)
	if err != nil {
		simT := s.Sim.Snapshot().SimTimeSec
		s.Audit.Record(simT, "anonymous", "NONE", action, target, false, "AUTH_REQUIRED", err.Error())
		writeJSON(w, http.StatusUnauthorized, map[string]any{
			"accepted": false,
			"code":     "AUTH_REQUIRED",
			"message":  err.Error(),
			"error":    err.Error(),
		})
		return auth.Principal{}, false
	}
	if !auth.HasPermission(p.Role, required) {
		msg := fmt.Sprintf("Role %s cannot execute %s (requires %s)", p.Role, action, required)
		simT := s.Sim.Snapshot().SimTimeSec
		s.Audit.Record(simT, p.Username, string(p.Role), action, target, false, "RBAC_FORBIDDEN", msg)
		writeJSON(w, http.StatusForbidden, map[string]any{
			"accepted": false,
			"code":     "RBAC_FORBIDDEN",
			"message":  msg,
			"error":    msg,
		})
		return auth.Principal{}, false
	}
	return p, true
}

func (s *Server) auditAction(p auth.Principal, action, target string, accepted bool, code, message string) {
	simT := s.Sim.Snapshot().SimTimeSec
	s.Audit.Record(simT, p.Username, string(p.Role), action, target, accepted, code, message)
}

func (s *Server) registerRoutes() {
	s.Mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"status":       "ok",
			"service":      "railcore-ixl-core",
			"version":      "3.0.0",
			"auth_enforce": s.Auth.EnforceEnabled(),
		})
	})

	// v3.0: ETCS Level 2 Radio Block Centre (RBC) Movement Authorities (UNISIG Subset-026)
	s.Mux.HandleFunc("GET /api/v1/etcs/rbc/ma", func(w http.ResponseWriter, r *http.Request) {
		snap := s.Sim.Snapshot()
		mas := etcs.BuildMovementAuthorities(s.Sim.Net, snap)
		writeJSON(w, http.StatusOK, map[string]any{
			"etcs_level":            "LEVEL_2",
			"sim_time_sec":          snap.SimTimeSec,
			"movement_authorities":  mas,
		})
	})

	s.Mux.HandleFunc("GET /api/v1/etcs/rbc/ma/{trainId}", func(w http.ResponseWriter, r *http.Request) {
		trainID := r.PathValue("trainId")
		snap := s.Sim.Snapshot()
		for _, ma := range etcs.BuildMovementAuthorities(s.Sim.Net, snap) {
			if ma.TrainID == trainID {
				writeJSON(w, http.StatusOK, ma)
				return
			}
		}
		writeJSON(w, http.StatusNotFound, map[string]string{"error": fmt.Sprintf("train %s not found", trainID)})
	})

	// v3.0: Hardware-in-the-Loop (HIL) / PLC Modbus-Compatible Register Bridge
	s.Mux.HandleFunc("GET /api/v1/hil/io-map", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, hil.BuildIOMapSnapshot(s.Sim.Net, s.Sim.Snapshot()))
	})

	s.Mux.HandleFunc("POST /api/v1/hil/coil", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleTechnician, "HIL_COIL_WRITE", "plc-bridge")
		if !ok {
			return
		}
		var req struct {
			Kind      string `json:"kind"` // TRACK_FAULT, POINT_NORMAL, POINT_REVERSE, LX_FAULT
			ElementID string `json:"element_id"`
			Value     bool   `json:"value"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		var err error
		switch strings.ToUpper(strings.TrimSpace(req.Kind)) {
		case "TRACK_FAULT":
			err = s.Sim.Engine.InjectTrackFault(req.ElementID, req.Value)
		case "LX_FAULT":
			err = s.Sim.Engine.InjectLevelCrossingFault(req.ElementID, req.Value)
		case "POINT_NORMAL":
			res := s.Sim.Engine.ThrowPointManual(req.ElementID, model.PointNormal)
			if !res.Accepted {
				err = fmt.Errorf("%s: %s", res.Code, res.Message)
			}
		case "POINT_REVERSE":
			res := s.Sim.Engine.ThrowPointManual(req.ElementID, model.PointReverse)
			if !res.Accepted {
				err = fmt.Errorf("%s: %s", res.Code, res.Message)
			}
		default:
			err = fmt.Errorf("unsupported HIL coil kind %q", req.Kind)
		}
		if err != nil {
			s.auditAction(p, "HIL_COIL_WRITE", req.ElementID, false, "HIL_ERROR", err.Error())
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		s.auditAction(p, "HIL_COIL_WRITE", fmt.Sprintf("%s:%s=%t", req.Kind, req.ElementID, req.Value), true, "OK", "Applied PLC HIL coil write")
		writeJSON(w, http.StatusOK, map[string]any{"applied": true, "kind": req.Kind, "element_id": req.ElementID, "value": req.Value})
	})

	// Phase 12 / v2.1: RBAC Authentication Endpoints
	s.Mux.HandleFunc("POST /api/v1/auth/login", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		tok, principal, err := s.Auth.Login(req.Username, req.Password)
		if err != nil {
			s.Audit.Record(s.Sim.Snapshot().SimTimeSec, req.Username, "NONE", "AUTH_LOGIN", req.Username, false, "INVALID_CREDENTIALS", err.Error())
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": err.Error()})
			return
		}
		s.auditAction(principal, "AUTH_LOGIN", principal.Username, true, "OK", "Operator authenticated via password")
		writeJSON(w, http.StatusOK, map[string]any{
			"token":     tok,
			"principal": principal,
			"enforce":   s.Auth.EnforceEnabled(),
		})
	})

	s.Mux.HandleFunc("POST /api/v1/auth/session", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Role     string `json:"role"`
			Username string `json:"username"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		role, ok := auth.ParseRole(req.Role)
		if !ok {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "role must be OBSERVER, DISPATCHER, or TECHNICIAN"})
			return
		}
		tok, principal, err := s.Auth.IssueRoleSessionToken(role, req.Username)
		if err != nil {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": err.Error()})
			return
		}
		s.auditAction(principal, "AUTH_ROLE_SWITCH", string(role), true, "OK", "Issued signed session token")
		writeJSON(w, http.StatusOK, map[string]any{
			"token":     tok,
			"principal": principal,
			"enforce":   s.Auth.EnforceEnabled(),
		})
	})

	s.Mux.HandleFunc("GET /api/v1/auth/me", func(w http.ResponseWriter, r *http.Request) {
		p, err := s.Auth.ResolveRequest(r)
		if err != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"principal": p,
			"enforce":   s.Auth.EnforceEnabled(),
		})
	})

	// Phase 12 / v2.1: Immutable Hash-Chained Audit Log Endpoints
	s.Mux.HandleFunc("GET /api/v1/audit/logs", func(w http.ResponseWriter, r *http.Request) {
		limit := 100
		if rawLimit := r.URL.Query().Get("limit"); rawLimit != "" {
			if n, err := strconv.Atoi(rawLimit); err == nil && n > 0 {
				limit = n
			}
		}
		valid, count, broken := s.Audit.VerifyChain()
		writeJSON(w, http.StatusOK, map[string]any{
			"entries":        s.Audit.List(limit),
			"chain_valid":    valid,
			"total_retained": count,
			"broken_seq":     broken,
		})
	})

	s.Mux.HandleFunc("GET /api/v1/audit/verify", func(w http.ResponseWriter, r *http.Request) {
		valid, count, broken := s.Audit.VerifyChain()
		writeJSON(w, http.StatusOK, map[string]any{
			"valid":      valid,
			"count":      count,
			"broken_seq": broken,
		})
	})

	// Phase 12 / v2.1: Persistent Scenario Store Endpoints
	s.Mux.HandleFunc("GET /api/v1/scenarios", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Store.List()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"scenarios": list})
	})

	s.Mux.HandleFunc("POST /api/v1/scenarios", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "SCENARIO_SAVE", "scenarios")
		if !ok {
			return
		}
		var req struct {
			ID          string `json:"id"`
			Name        string `json:"name"`
			Description string `json:"description"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		netCopy, trainsCopy := s.Sim.CurrentConfigSnapshot()
		if strings.TrimSpace(req.ID) == "" {
			req.ID = netCopy.NetworkID
		}
		meta, err := s.Store.Save(store.SavedScenario{
			ID:          req.ID,
			Name:        req.Name,
			Description: req.Description,
			SavedBy:     p.Username,
			Network:     netCopy,
			Trains:      trainsCopy,
		})
		if err != nil {
			s.auditAction(p, "SCENARIO_SAVE", req.ID, false, "SAVE_ERROR", err.Error())
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.auditAction(p, "SCENARIO_SAVE", meta.ID, true, "OK", fmt.Sprintf("Saved scenario %s (%d stations, %d trains)", meta.Name, meta.StationsCount, meta.TrainsCount))
		writeJSON(w, http.StatusCreated, meta)
	})

	s.Mux.HandleFunc("POST /api/v1/scenarios/{id}/load", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "SCENARIO_LOAD", id)
		if !ok {
			return
		}
		sc, err := s.Store.Get(id)
		if err != nil {
			s.auditAction(p, "SCENARIO_LOAD", id, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		ct, err := compiler.CompileNetwork(&sc.Network)
		if err != nil {
			s.auditAction(p, "SCENARIO_LOAD", id, false, "COMPILE_ERROR", err.Error())
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.Sim.ReloadNetwork(&sc.Network, ct, sc.Trains)
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		s.auditAction(p, "SCENARIO_LOAD", sc.ID, true, "OK", fmt.Sprintf("Loaded saved scenario %s (%d routes)", sc.Name, len(ct.Routes)))
		writeJSON(w, http.StatusOK, map[string]any{
			"id":              sc.ID,
			"network_id":      sc.Network.NetworkID,
			"routes_compiled": len(ct.Routes),
			"network_version": s.Sim.NetworkVersion,
		})
	})

	s.Mux.HandleFunc("DELETE /api/v1/scenarios/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "SCENARIO_DELETE", id)
		if !ok {
			return
		}
		if err := s.Store.Delete(id); err != nil {
			s.auditAction(p, "SCENARIO_DELETE", id, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.auditAction(p, "SCENARIO_DELETE", id, true, "OK", "Deleted saved scenario")
		writeJSON(w, http.StatusOK, map[string]any{"deleted": id})
	})

	// Read-only telemetry & topology endpoints (accessible to OBSERVER+)
	s.Mux.HandleFunc("GET /api/v1/network", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, s.Sim.Net)
	})
	s.Mux.HandleFunc("GET /api/v1/control-table", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, s.Sim.Engine.ControlTable)
	})
	s.Mux.HandleFunc("GET /api/v1/state", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, s.Sim.Snapshot())
	})
	s.Mux.HandleFunc("GET /ws", func(w http.ResponseWriter, r *http.Request) {
		initRaw, _ := json.Marshal(s.Sim.Snapshot())
		s.Hub.ServeWS(w, r, initRaw)
	})

	// Phase 10: Black-Box Event Recorder & Time-Travel Replay APIs
	s.Mux.HandleFunc("GET /api/v1/recorder/status", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, s.Rec.Status())
	})
	s.Mux.HandleFunc("GET /api/v1/recorder/frame/{idx}", func(w http.ResponseWriter, r *http.Request) {
		idx, err := strconv.Atoi(r.PathValue("idx"))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid frame index"})
			return
		}
		fr, ok := s.Rec.GetFrame(idx)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "frame not found"})
			return
		}
		writeJSON(w, http.StatusOK, fr)
	})
	s.Mux.HandleFunc("GET /api/v1/recorder/export.jsonl", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-ndjson")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%s_blackbox.jsonl", s.Sim.Net.NetworkID))
		_, _ = w.Write(s.Rec.ExportJSONL())
	})

	s.Mux.HandleFunc("POST /api/v1/network/reload", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "NETWORK_RELOAD", "network")
		if !ok {
			return
		}
		var req struct {
			Network model.Network           `json:"network"`
			Trains  []simulator.TrainConfig `json:"trains,omitempty"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		ct, err := compiler.CompileNetwork(&req.Network)
		if err != nil {
			s.auditAction(p, "NETWORK_RELOAD", req.Network.NetworkID, false, "COMPILE_ERROR", err.Error())
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.Sim.ReloadNetwork(&req.Network, ct, req.Trains)
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		s.auditAction(p, "NETWORK_RELOAD", req.Network.NetworkID, true, "OK", fmt.Sprintf("Compiled %d routes", len(ct.Routes)))
		writeJSON(w, http.StatusOK, map[string]any{
			"network_id":      req.Network.NetworkID,
			"routes_compiled": len(ct.Routes),
			"network_version": s.Sim.NetworkVersion,
		})
	})

	s.Mux.HandleFunc("GET /api/v1/control-table/export.csv", func(w http.ResponseWriter, r *http.Request) {
		ct := s.Sim.Engine.ControlTable
		w.Header().Set("Content-Type", "text/csv")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%s_control_table.csv", ct.NetworkID))
		cw := csv.NewWriter(w)
		_ = cw.Write([]string{"Route ID", "Station", "Class", "Entry Signal", "Exit Signal", "Main Tracks", "Points", "Overlap", "Flank Protection", "Level Crossings", "Conflicts Count"})
		for _, rt := range ct.Routes {
			var pts, flk []string
			for _, p := range rt.PointsRequired {
				pts = append(pts, fmt.Sprintf("%s=%s", p.PointID, p.Position))
			}
			for _, f := range rt.FlankProtection {
				flk = append(flk, fmt.Sprintf("P%d:%s=%s", f.Priority, f.ElementID, f.RequiredState))
			}
			_ = cw.Write([]string{
				rt.ID, rt.StationID, string(rt.MovementClass), rt.EntrySignal, rt.ExitSignal,
				strings.Join(rt.MainTracks, ";"), strings.Join(pts, ";"),
				strings.Join(rt.Overlap.TracksClear, ";"), strings.Join(flk, ";"),
				strings.Join(rt.LevelCrossingsClosed, ";"), fmt.Sprintf("%d", len(rt.ConflictingRoutes)),
			})
		}
		cw.Flush()
	})

	s.Mux.HandleFunc("POST /api/v1/trains", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "TRAIN_ADD", "fleet")
		if !ok {
			return
		}
		var cfg simulator.TrainConfig
		if err := json.NewDecoder(r.Body).Decode(&cfg); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		tr, err := s.Sim.AddTrain(cfg)
		if err != nil {
			s.auditAction(p, "TRAIN_ADD", cfg.ID, false, "INVALID_TRAIN", err.Error())
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		s.auditAction(p, "TRAIN_ADD", cfg.ID, true, "OK", fmt.Sprintf("Spawned %s (%s)", cfg.ID, cfg.Direction))
		writeJSON(w, http.StatusCreated, tr)
	})

	s.Mux.HandleFunc("DELETE /api/v1/trains/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "TRAIN_REMOVE", id)
		if !ok {
			return
		}
		if err := s.Sim.RemoveTrain(id); err != nil {
			s.auditAction(p, "TRAIN_REMOVE", id, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		s.auditAction(p, "TRAIN_REMOVE", id, true, "OK", "Removed train from active corridor")
		writeJSON(w, http.StatusOK, map[string]any{"removed": id})
	})

	s.Mux.HandleFunc("POST /api/v1/routes/call", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "ROUTE_CALL", "route")
		if !ok {
			return
		}
		var req struct {
			EntrySignal   string              `json:"entry_signal"`
			ExitSignal    string              `json:"exit_signal"`
			MovementClass model.MovementClass `json:"movement_class"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if req.MovementClass == "" {
			req.MovementClass = model.ClassMain
		}
		res := s.Sim.Engine.CallRoute(req.EntrySignal, req.ExitSignal, req.MovementClass)
		s.broadcastState()
		target := fmt.Sprintf("%s->%s (%s)", req.EntrySignal, req.ExitSignal, req.MovementClass)
		s.auditAction(p, "ROUTE_CALL", target, res.Accepted, string(res.Code), res.Message)
		status := http.StatusOK
		if !res.Accepted {
			status = http.StatusConflict
		}
		writeJSON(w, status, res)
	})

	s.Mux.HandleFunc("POST /api/v1/routes/queue", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "ROUTE_QUEUE", "route")
		if !ok {
			return
		}
		var req struct {
			EntrySignal   string              `json:"entry_signal"`
			ExitSignal    string              `json:"exit_signal"`
			MovementClass model.MovementClass `json:"movement_class"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if req.MovementClass == "" {
			req.MovementClass = model.ClassMain
		}
		res := s.Sim.Engine.QueueRoute(req.EntrySignal, req.ExitSignal, req.MovementClass)
		s.broadcastState()
		target := fmt.Sprintf("%s->%s (%s)", req.EntrySignal, req.ExitSignal, req.MovementClass)
		s.auditAction(p, "ROUTE_QUEUE", target, res.Accepted, string(res.Code), res.Message)
		writeJSON(w, http.StatusOK, res)
	})

	s.Mux.HandleFunc("DELETE /api/v1/routes/queue/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "ROUTE_QUEUE_CANCEL", id)
		if !ok {
			return
		}
		removed := s.Sim.Engine.CancelQueuedRoute(id)
		s.broadcastState()
		s.auditAction(p, "ROUTE_QUEUE_CANCEL", id, removed, "OK", "Cancelled queued route")
		writeJSON(w, http.StatusOK, map[string]bool{"removed": removed})
	})

	s.Mux.HandleFunc("POST /api/v1/routes/{id}/cancel", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "ROUTE_CANCEL", id)
		if !ok {
			return
		}
		res := s.Sim.Engine.CancelRoute(id)
		s.broadcastState()
		s.auditAction(p, "ROUTE_CANCEL", id, res.Accepted, string(res.Code), res.Message)
		status := http.StatusOK
		if !res.Accepted {
			status = http.StatusConflict
		}
		writeJSON(w, status, res)
	})

	s.Mux.HandleFunc("POST /api/v1/points/{id}/throw", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "POINT_THROW", id)
		if !ok {
			return
		}
		var req struct {
			Position model.PointPosition `json:"position"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		res := s.Sim.Engine.ThrowPointManual(id, req.Position)
		s.broadcastState()
		s.auditAction(p, "POINT_THROW", fmt.Sprintf("%s=%s", id, req.Position), res.Accepted, string(res.Code), res.Message)
		status := http.StatusOK
		if !res.Accepted {
			status = http.StatusConflict
		}
		writeJSON(w, status, res)
	})

	s.Mux.HandleFunc("POST /api/v1/sim/control", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "SIM_CONTROL", "simulator")
		if !ok {
			return
		}
		var req struct {
			Action          string   `json:"action"`
			SpeedMultiplier *float64 `json:"speed_multiplier"`
			ARSEnabled      *bool    `json:"ars_enabled"`
			StepSec         float64  `json:"step_sec"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		switch req.Action {
		case "reset":
			s.Sim.Reset()
			s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		case "play":
			pFlag := false
			s.Sim.SetControl(&pFlag, req.SpeedMultiplier, req.ARSEnabled)
		case "pause":
			pFlag := true
			s.Sim.SetControl(&pFlag, req.SpeedMultiplier, req.ARSEnabled)
		case "step":
			dt := req.StepSec
			if dt <= 0 {
				dt = 5.0
			}
			s.Sim.Step(dt)
		default:
			s.Sim.SetControl(nil, req.SpeedMultiplier, req.ARSEnabled)
		}
		s.broadcastState()
		desc := req.Action
		if desc == "" {
			desc = "params"
		}
		s.auditAction(p, "SIM_CONTROL", desc, true, "OK", "Updated simulator control")
		writeJSON(w, http.StatusOK, s.Sim.Snapshot())
	})

	s.Mux.HandleFunc("POST /api/v1/sim/signaling-mode", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleTechnician, "SIGNALING_MODE", "interlocking")
		if !ok {
			return
		}
		var req struct {
			SignalingSystem string `json:"signaling_system"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.SetSignalingSystem(req.SignalingSystem); err != nil {
			s.auditAction(p, "SIGNALING_MODE", req.SignalingSystem, false, "INVALID_MODE", err.Error())
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		s.auditAction(p, "SIGNALING_MODE", req.SignalingSystem, true, "OK", "Switched signaling aspect mode")
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/sim/dispatch-plan", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleDispatcher, "DISPATCH_PLAN_APPLY", "ai-tms")
		if !ok {
			return
		}
		var req struct {
			Overrides []simulator.DispatchOverride `json:"overrides"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.Sim.ApplyDispatchOverrides(req.Overrides)
		s.broadcastState()
		s.auditAction(p, "DISPATCH_PLAN_APPLY", "ai-overrides", true, "OK", fmt.Sprintf("Applied %d AI dispatch overrides", len(req.Overrides)))
		writeJSON(w, http.StatusOK, map[string]any{"applied": len(req.Overrides)})
	})

	// Technician-only Maintenance & Fault Injection endpoints
	s.Mux.HandleFunc("POST /api/v1/faults/track", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleTechnician, "FAULT_TRACK", "track")
		if !ok {
			return
		}
		var req struct {
			TrackID string `json:"track_id"`
			Faulted bool   `json:"faulted"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.InjectTrackFault(req.TrackID, req.Faulted); err != nil {
			s.auditAction(p, "FAULT_TRACK", req.TrackID, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		s.auditAction(p, "FAULT_TRACK", req.TrackID, true, "OK", fmt.Sprintf("faulted=%t", req.Faulted))
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/point", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleTechnician, "FAULT_POINT", "point")
		if !ok {
			return
		}
		var req struct {
			PointID string `json:"point_id"`
			Faulted bool   `json:"faulted"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.InjectPointFault(req.PointID, req.Faulted); err != nil {
			s.auditAction(p, "FAULT_POINT", req.PointID, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		s.auditAction(p, "FAULT_POINT", req.PointID, true, "OK", fmt.Sprintf("faulted=%t", req.Faulted))
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/level-crossing", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleTechnician, "FAULT_LX", "level-crossing")
		if !ok {
			return
		}
		var req struct {
			LevelCrossingID string `json:"level_crossing_id"`
			Faulted         bool   `json:"faulted"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.InjectLevelCrossingFault(req.LevelCrossingID, req.Faulted); err != nil {
			s.auditAction(p, "FAULT_LX", req.LevelCrossingID, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		s.auditAction(p, "FAULT_LX", req.LevelCrossingID, true, "OK", fmt.Sprintf("faulted=%t", req.Faulted))
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/delay", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleTechnician, "FAULT_DELAY", "train")
		if !ok {
			return
		}
		var req struct {
			TrainID  string  `json:"train_id"`
			DelaySec float64 `json:"delay_sec"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.InjectTrainDelay(req.TrainID, req.DelaySec); err != nil {
			s.auditAction(p, "FAULT_DELAY", req.TrainID, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		s.auditAction(p, "FAULT_DELAY", req.TrainID, true, "OK", fmt.Sprintf("delay_sec=%.0f", req.DelaySec))
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/spad", func(w http.ResponseWriter, r *http.Request) {
		p, ok := s.authorize(w, r, auth.RoleTechnician, "FAULT_SPAD", "train")
		if !ok {
			return
		}
		var req struct {
			TrainID string `json:"train_id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.InjectSPAD(req.TrainID); err != nil {
			s.auditAction(p, "FAULT_SPAD", req.TrainID, false, "NOT_FOUND", err.Error())
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		s.auditAction(p, "FAULT_SPAD", req.TrainID, true, "OK", "Injected SPAD to trigger ATP emergency brake")
		writeJSON(w, http.StatusOK, req)
	})
}

func writeJSON(w http.ResponseWriter, code int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(payload)
}
