package simulator

import (
	"fmt"
	"strings"

	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
)

// BuildAutoTimetableForNetwork synthesizes a realistic 4-train opposing timetable
// matching ANY compiled railcore-ml corridor (2, 3, or more stations).
func BuildAutoTimetableForNetwork(net *model.Network) []TrainConfig {
	if net == nil || len(net.Stations) == 0 {
		return nil
	}
	firstSt := net.Stations[0]
	lastSt := net.Stations[len(net.Stations)-1]

	findTrackByRole := func(st model.Station, substr string) string {
		for _, t := range st.Tracks {
			if strings.Contains(t.ID, substr) || strings.Contains(t.Role, substr) {
				return t.ID
			}
		}
		if len(st.Tracks) > 0 {
			return st.Tracks[0].ID
		}
		return ""
	}

	startEast := findTrackByRole(firstSt, "EXT_W")
	if startEast == "" {
		startEast = findTrackByRole(firstSt, "APP_W")
	}
	startWest := findTrackByRole(lastSt, "EXT_E")
	if startWest == "" {
		startWest = findTrackByRole(lastSt, "APP_E")
	}

	buildStops := func(dir model.Direction, preferLoop bool, t0, stepSec, dwell float64) []TimetableStop {
		var stops []TimetableStop
		n := len(net.Stations)
		for k := 0; k < n; k++ {
			idx := k
			if dir == model.DirWestbound {
				idx = n - 1 - k
			}
			st := net.Stations[idx]
			plat := findTrackByRole(st, "M1")
			if preferLoop {
				if l2 := findTrackByRole(st, "L2"); l2 != "" {
					plat = l2
				}
			}
			arr := t0 + float64(k)*stepSec
			stops = append(stops, TimetableStop{
				StationID:       st.ID,
				PlatformTrackID: plat,
				ScheduledArrSec: arr,
				ScheduledDepSec: arr + dwell,
				DwellSec:        dwell,
			})
		}
		return stops
	}

	maxV := 120.0
	if len(firstSt.Tracks) > 0 && firstSt.Tracks[0].MaxSpeedKmh > 0 {
		maxV = firstSt.Tracks[0].MaxSpeedKmh
	}

	return []TrainConfig{
		{
			ID: "EXP-101", Name: fmt.Sprintf("%s Express 101", net.NetworkID), TrainType: "PASSENGER",
			Direction: model.DirEastbound, LengthM: 300, MaxSpeedKmh: maxV,
			AccelMS2: 0.6, ServiceBrakeMS2: 0.55, EmergencyBrakeMS2: 1.3,
			StartTrackID: startEast, SpawnTimeSec: 0,
			Stops: buildStops(model.DirEastbound, false, 110, 340, 20),
		},
		{
			ID: "REG-102", Name: fmt.Sprintf("%s Regional 102", net.NetworkID), TrainType: "PASSENGER",
			Direction: model.DirWestbound, LengthM: 260, MaxSpeedKmh: 100,
			AccelMS2: 0.55, ServiceBrakeMS2: 0.5, EmergencyBrakeMS2: 1.25,
			StartTrackID: startWest, SpawnTimeSec: 20,
			Stops: buildStops(model.DirWestbound, true, 140, 360, 20),
		},
		{
			ID: "FRT-201", Name: fmt.Sprintf("%s Heavy Freight 201", net.NetworkID), TrainType: "FREIGHT",
			Direction: model.DirEastbound, LengthM: 420, MaxSpeedKmh: 75,
			AccelMS2: 0.28, ServiceBrakeMS2: 0.38, EmergencyBrakeMS2: 0.95,
			StartTrackID: startEast, SpawnTimeSec: 580,
			Stops: buildStops(model.DirEastbound, true, 740, 480, 25),
		},
		{
			ID: "EXP-104", Name: fmt.Sprintf("%s Opposing Express 104", net.NetworkID), TrainType: "PASSENGER",
			Direction: model.DirWestbound, LengthM: 300, MaxSpeedKmh: maxV,
			AccelMS2: 0.6, ServiceBrakeMS2: 0.55, EmergencyBrakeMS2: 1.3,
			StartTrackID: startWest, SpawnTimeSec: 820,
			Stops: buildStops(model.DirWestbound, false, 950, 340, 20),
		},
	}
}

// ReloadNetwork hot-swaps the corridor infrastructure, recompiles Vital IXL, and resets trains cleanly.
func (s *Simulator) ReloadNetwork(net *model.Network, ct *model.ControlTable, customTrains []TrainConfig) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.Net = net
	s.Engine = interlocking.NewEngine(net, ct)
	s.tracksByID = make(map[string]trackMeta)
	s.pointsByTrack = make(map[string]model.Point)
	s.exitSigLookup = make(map[string]model.Signal)
	s.indexTopology()

	if len(customTrains) == 0 {
		customTrains = BuildAutoTimetableForNetwork(net)
	}
	s.InitialTrains = customTrains
	s.SimTimeSec = 0
	s.CollisionCount = 0
	s.DerailmentCount = 0
	s.MareyHistory = []MareyPoint{}
	s.prevOccupied = make(map[string]bool)
	s.lastMareySec = -999.0
	s.NetworkVersion++
	s.loadTrains(customTrains)
}

// AddTrain dynamically injects a new train into the live running corridor!
func (s *Simulator) AddTrain(cfg TrainConfig) (*TrainRuntime, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if cfg.ID == "" {
		return nil, fmt.Errorf("train id is required")
	}
	if _, exists := s.Trains[cfg.ID]; exists {
		return nil, fmt.Errorf("train %s already exists", cfg.ID)
	}
	if cfg.Direction == "" {
		cfg.Direction = model.DirEastbound
	}
	if cfg.LengthM <= 0 {
		cfg.LengthM = 280
	}
	if cfg.MaxSpeedKmh <= 0 {
		cfg.MaxSpeedKmh = 110
	}
	if cfg.AccelMS2 <= 0 {
		cfg.AccelMS2 = 0.55
	}
	if cfg.ServiceBrakeMS2 <= 0 {
		cfg.ServiceBrakeMS2 = 0.5
	}
	if cfg.EmergencyBrakeMS2 <= 0 {
		cfg.EmergencyBrakeMS2 = 1.25
	}

	// Auto-select start feeder track if omitted
	if cfg.StartTrackID == "" && len(s.Net.Stations) > 0 {
		if cfg.Direction == model.DirEastbound {
			cfg.StartTrackID = s.Net.Stations[0].Tracks[0].ID
		} else {
			last := s.Net.Stations[len(s.Net.Stations)-1]
			cfg.StartTrackID = last.Tracks[len(last.Tracks)-1].ID
		}
	}
	startMeta, ok := s.tracksByID[cfg.StartTrackID]
	if !ok {
		return nil, fmt.Errorf("start track %s not found", cfg.StartTrackID)
	}

	// Auto-build timetable stops across corridor if omitted
	if len(cfg.Stops) == 0 {
		n := len(s.Net.Stations)
		for k := 0; k < n; k++ {
			idx := k
			if cfg.Direction == model.DirWestbound {
				idx = n - 1 - k
			}
			st := s.Net.Stations[idx]
			plat := ""
			for _, t := range st.Tracks {
				if strings.HasSuffix(t.ID, "M1") {
					plat = t.ID
					break
				}
			}
			arr := cfg.SpawnTimeSec + 110 + float64(k)*360
			cfg.Stops = append(cfg.Stops, TimetableStop{
				StationID:       st.ID,
				PlatformTrackID: plat,
				ScheduledArrSec: arr,
				ScheduledDepSec: arr + 20,
				DwellSec:        20,
			})
		}
	}

	initKm := startMeta.kmWest
	if cfg.Direction == model.DirWestbound {
		initKm = startMeta.kmEast
	}
	tr := &TrainRuntime{
		Config:            cfg,
		Status:            TrainScheduled,
		CurrentTrackID:    cfg.StartTrackID,
		KmPosition:        initKm,
		OccupiedTracks:    []string{},
		PermittedSpeedKmh: cfg.MaxSpeedKmh,
		TargetSpeedKmh:    cfg.MaxSpeedKmh,
	}
	s.Trains[cfg.ID] = tr
	s.InitialTrains = append(s.InitialTrains, cfg)
	return tr, nil
}

// RemoveTrain cancels a train and safely clears any exclusively occupied tracks in Vital IXL.
func (s *Simulator) RemoveTrain(trainID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	tr, exists := s.Trains[trainID]
	if !exists {
		return fmt.Errorf("train %s not found", trainID)
	}
	oldTracks := append([]string{}, tr.OccupiedTracks...)
	delete(s.Trains, trainID)

	// Recompute occupancy of remaining trains before vacating removed train's tracks
	stillOcc := make(map[string]bool)
	for _, other := range s.Trains {
		for _, tid := range other.OccupiedTracks {
			stillOcc[tid] = true
		}
	}
	for _, tid := range oldTracks {
		if !stillOcc[tid] {
			delete(s.prevOccupied, tid)
			_ = s.Engine.SetTrackOccupancy(tid, false)
		}
	}
	return nil
}

// CurrentConfigSnapshot returns a thread-safe copy of the active network and train schedule for persistence.
func (s *Simulator) CurrentConfigSnapshot() (model.Network, []TrainConfig) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	var netCopy model.Network
	if s.Net != nil {
		netCopy = *s.Net
	}
	trainsCopy := make([]TrainConfig, len(s.InitialTrains))
	copy(trainsCopy, s.InitialTrains)
	return netCopy, trainsCopy
}
