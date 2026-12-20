package gateway

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/raminfathi/railcore/services/ixl-core/internal/compiler"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/recorder"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

type Server struct {
	Sim *simulator.Simulator
	Hub *WSHub
	Rec *recorder.Recorder
	Mux *http.ServeMux
}

func NewServer(sim *simulator.Simulator) *Server {
	s := &Server{
		Sim: sim,
		Hub: NewWSHub(),
		Rec: recorder.NewRecorder("data", 600),
		Mux: http.NewServeMux(),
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
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		s.Mux.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	s.Mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "service": "railcore-ixl-core", "version": "2.0-phase10"})
	})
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
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.Sim.ReloadNetwork(&req.Network, ct, req.Trains)
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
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
		var cfg simulator.TrainConfig
		if err := json.NewDecoder(r.Body).Decode(&cfg); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		tr, err := s.Sim.AddTrain(cfg)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		writeJSON(w, http.StatusCreated, tr)
	})

	s.Mux.HandleFunc("DELETE /api/v1/trains/{id}", func(w http.ResponseWriter, r *http.Request) {
		if err := s.Sim.RemoveTrain(r.PathValue("id")); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		writeJSON(w, http.StatusOK, map[string]any{"removed": r.PathValue("id")})
	})

	s.Mux.HandleFunc("POST /api/v1/routes/call", func(w http.ResponseWriter, r *http.Request) {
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
		status := http.StatusOK
		if !res.Accepted {
			status = http.StatusConflict
		}
		writeJSON(w, status, res)
	})

	s.Mux.HandleFunc("POST /api/v1/routes/queue", func(w http.ResponseWriter, r *http.Request) {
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
		writeJSON(w, http.StatusOK, res)
	})

	s.Mux.HandleFunc("DELETE /api/v1/routes/queue/{id}", func(w http.ResponseWriter, r *http.Request) {
		removed := s.Sim.Engine.CancelQueuedRoute(r.PathValue("id"))
		s.broadcastState()
		writeJSON(w, http.StatusOK, map[string]bool{"removed": removed})
	})

	s.Mux.HandleFunc("POST /api/v1/routes/{id}/cancel", func(w http.ResponseWriter, r *http.Request) {
		res := s.Sim.Engine.CancelRoute(r.PathValue("id"))
		s.broadcastState()
		status := http.StatusOK
		if !res.Accepted {
			status = http.StatusConflict
		}
		writeJSON(w, status, res)
	})

	s.Mux.HandleFunc("POST /api/v1/points/{id}/throw", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Position model.PointPosition `json:"position"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		res := s.Sim.Engine.ThrowPointManual(r.PathValue("id"), req.Position)
		s.broadcastState()
		status := http.StatusOK
		if !res.Accepted {
			status = http.StatusConflict
		}
		writeJSON(w, status, res)
	})

	s.Mux.HandleFunc("POST /api/v1/sim/control", func(w http.ResponseWriter, r *http.Request) {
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
			p := false
			s.Sim.SetControl(&p, req.SpeedMultiplier, req.ARSEnabled)
		case "pause":
			p := true
			s.Sim.SetControl(&p, req.SpeedMultiplier, req.ARSEnabled)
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
		writeJSON(w, http.StatusOK, s.Sim.Snapshot())
	})

	s.Mux.HandleFunc("POST /api/v1/sim/signaling-mode", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			SignalingSystem string `json:"signaling_system"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.SetSignalingSystem(req.SignalingSystem); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/sim/dispatch-plan", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Overrides []simulator.DispatchOverride `json:"overrides"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.Sim.ApplyDispatchOverrides(req.Overrides)
		s.broadcastState()
		writeJSON(w, http.StatusOK, map[string]any{"applied": len(req.Overrides)})
	})

	s.Mux.HandleFunc("POST /api/v1/faults/track", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			TrackID string `json:"track_id"`
			Faulted bool   `json:"faulted"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.InjectTrackFault(req.TrackID, req.Faulted); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/point", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			PointID string `json:"point_id"`
			Faulted bool   `json:"faulted"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.InjectPointFault(req.PointID, req.Faulted); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/level-crossing", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			LevelCrossingID string `json:"level_crossing_id"`
			Faulted         bool   `json:"faulted"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.Engine.InjectLevelCrossingFault(req.LevelCrossingID, req.Faulted); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/delay", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			TrainID  string  `json:"train_id"`
			DelaySec float64 `json:"delay_sec"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.InjectTrainDelay(req.TrainID, req.DelaySec); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.broadcastState()
		writeJSON(w, http.StatusOK, req)
	})

	s.Mux.HandleFunc("POST /api/v1/faults/spad", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			TrainID string `json:"train_id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.Sim.InjectSPAD(req.TrainID); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		s.Rec.RecordIfDue(s.Sim.Snapshot(), true)
		s.broadcastState()
		writeJSON(w, http.StatusOK, req)
	})
}

func writeJSON(w http.ResponseWriter, code int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(payload)
}
