package simulator

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"

	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
)

type TrainStatus string

const (
	TrainScheduled  TrainStatus = "SCHEDULED"
	TrainRunning    TrainStatus = "RUNNING"
	TrainWaitingSig TrainStatus = "WAITING_SIGNAL"
	TrainDwelling   TrainStatus = "DWELLING"
	TrainATPHalted  TrainStatus = "ATP_EMERGENCY_HALT"
	TrainCompleted  TrainStatus = "COMPLETED"
)

type TimetableStop struct {
	StationID       string  `json:"station_id"`
	PlatformTrackID string  `json:"platform_track_id"`
	ScheduledArrSec float64 `json:"scheduled_arr_sec"`
	ScheduledDepSec float64 `json:"scheduled_dep_sec"`
	DwellSec        float64 `json:"dwell_sec"`
	NonStop         bool    `json:"non_stop,omitempty"`
	ActualArrSec    float64 `json:"actual_arr_sec,omitempty"`
	ActualDepSec    float64 `json:"actual_dep_sec,omitempty"`
	Arrived         bool    `json:"arrived"`
	Completed       bool    `json:"completed"`
}

type TrainConfig struct {
	ID                string          `json:"id"`
	Name              string          `json:"name"`
	TrainType         string          `json:"train_type"`
	Direction         model.Direction `json:"direction"`
	LengthM           float64         `json:"length_m"`
	MaxSpeedKmh       float64         `json:"max_speed_kmh"`
	AccelMS2          float64         `json:"accel_ms2"`
	ServiceBrakeMS2   float64         `json:"service_brake_ms2"`
	EmergencyBrakeMS2 float64         `json:"emergency_brake_ms2"`
	StartTrackID      string          `json:"start_track_id"`
	SpawnTimeSec      float64         `json:"spawn_time_sec"`
	Stops             []TimetableStop `json:"stops"`
}

type TrackVisit struct {
	TrackID    string
	StartDistM float64
	LengthM    float64
}

type TrainRuntime struct {
	Config            TrainConfig `json:"config"`
	Status            TrainStatus `json:"status"`
	CurrentTrackID    string      `json:"current_track_id"`
	TrackOffsetM      float64     `json:"track_offset_m"`
	HeadDistM         float64     `json:"head_dist_m"`
	SpeedMS           float64     `json:"speed_ms"`
	SpeedKmh          float64     `json:"speed_kmh"`
	KmPosition        float64     `json:"km_position"`
	OccupiedTracks    []string    `json:"occupied_tracks"`
	DelaySec          float64     `json:"delay_sec"`
	ExtraDelaySec     float64     `json:"extra_delay_sec"`
	HoldUntilSec      float64     `json:"hold_until_sec"`
	SPADActive        bool        `json:"spad_active"`
	ATPEmergencyBrake bool        `json:"atp_emergency_brake"`
	SPADCount         int         `json:"spad_count"`

	// Live ETCS Cab Signaling / DMI Telemetry
	NextSignalID      string  `json:"next_signal_id"`
	NextSignalAspect  string  `json:"next_signal_aspect"`
	DistanceToSigM    float64 `json:"distance_to_sig_m"`
	PermittedSpeedKmh float64 `json:"permitted_speed_kmh"`
	TargetSpeedKmh    float64 `json:"target_speed_kmh"`

	pathHistory []TrackVisit
}

type MareyPoint struct {
	TimeSec    float64 `json:"time_sec"`
	TrainID    string  `json:"train_id"`
	KmPosition float64 `json:"km_position"`
	SpeedKmh   float64 `json:"speed_kmh"`
	TrackID    string  `json:"track_id"`
	DelaySec   float64 `json:"delay_sec"`
}

type DispatchOverride struct {
	TrainID           string            `json:"train_id"`
	PlatformByStation map[string]string `json:"platform_by_station,omitempty"`
	HoldUntilSec      float64           `json:"hold_until_sec,omitempty"`
}

type SimulatorSnapshot struct {
	SimTimeSec      float64                     `json:"sim_time_sec"`
	SpeedMultiplier float64                     `json:"speed_multiplier"`
	Paused          bool                        `json:"paused"`
	ARSEnabled      bool                        `json:"ars_enabled"`
	CollisionCount  int                         `json:"collision_count"`
	DerailmentCount int                         `json:"derailment_count"`
	Interlocking    interlocking.EngineSnapshot `json:"interlocking"`
	Trains          []TrainRuntime              `json:"trains"`
	MareyHistory    []MareyPoint                `json:"marey_history"`
	NetworkVersion  int                         `json:"network_version"`
}

type trackMeta struct {
	track     model.TrackSection
	stationID string
	kmWest    float64
	kmEast    float64
}

type Simulator struct {
	mu              sync.RWMutex
	Net             *model.Network
	Engine          *interlocking.Engine
	InitialTrains   []TrainConfig
	Trains          map[string]*TrainRuntime
	SimTimeSec      float64
	SpeedMultiplier float64
	Paused          bool
	ARSEnabled      bool
	CollisionCount  int
	DerailmentCount int
	NetworkVersion  int
	MareyHistory    []MareyPoint

	tracksByID    map[string]trackMeta
	pointsByTrack map[string]model.Point
	exitSigLookup map[string]model.Signal
	prevOccupied  map[string]bool
	lastMareySec  float64
}

func NewSimulator(net *model.Network, eng *interlocking.Engine, trains []TrainConfig) *Simulator {
	s := &Simulator{
		Net:             net,
		Engine:          eng,
		InitialTrains:   trains,
		Trains:          make(map[string]*TrainRuntime),
		SpeedMultiplier: 5.0,
		Paused:          false,
		ARSEnabled:      true,
		MareyHistory:    []MareyPoint{},
		tracksByID:      make(map[string]trackMeta),
		pointsByTrack:   make(map[string]model.Point),
		exitSigLookup:   make(map[string]model.Signal),
		prevOccupied:    make(map[string]bool),
		lastMareySec:    -999.0,
	}
	s.indexTopology()
	s.loadTrains(trains)
	return s
}

func (s *Simulator) indexTopology() {
	stationKm := make(map[string]float64)
	for _, st := range s.Net.Stations {
		stationKm[st.ID] = st.KmPosition
	}
	blockBounds := make(map[string][2]float64)
	for _, b := range s.Net.InterstationBlocks {
		wKm := stationKm[b.WestStation] + 0.6
		eKm := stationKm[b.EastStation] - 0.6
		n := float64(len(b.TrackSections))
		if n < 1 {
			n = 1
		}
		for idx, tid := range b.TrackSections {
			segW := wKm + (float64(idx)/n)*(eKm-wKm)
			segE := wKm + (float64(idx+1)/n)*(eKm-wKm)
			blockBounds[tid] = [2]float64{segW, segE}
		}
	}

	for _, st := range s.Net.Stations {
		baseKm := st.KmPosition
		for _, t := range st.Tracks {
			kmW, kmE := baseKm-0.25, baseKm+0.25
			switch t.Role {
			case "BLOCK":
				if b, ok := blockBounds[t.ID]; ok {
					kmW, kmE = b[0], b[1]
				} else if strings.Contains(t.ID, "EXT_W") || strings.Contains(t.ID, "BLK_W") {
					kmW, kmE = baseKm-1.8, baseKm-0.8
				} else {
					kmW, kmE = baseKm+0.8, baseKm+1.8
				}
			case "APPROACH":
				if strings.HasSuffix(t.ID, "_W") {
					kmW, kmE = baseKm-0.8, baseKm-0.35
				} else {
					kmW, kmE = baseKm+0.35, baseKm+0.8
				}
			case "POINT":
				if strings.Contains(t.ID, "101") {
					kmW, kmE = baseKm-0.35, baseKm-0.25
				} else {
					kmW, kmE = baseKm+0.25, baseKm+0.35
				}
			case "PLATFORM_MAIN", "PLATFORM_LOOP", "SIDING":
				kmW, kmE = baseKm-0.25, baseKm+0.25
			}
			s.tracksByID[t.ID] = trackMeta{track: t, stationID: st.ID, kmWest: kmW, kmEast: kmE}
		}
		for _, p := range st.Points {
			s.pointsByTrack[p.TrackID] = p
		}
		for _, sig := range st.Signals {
			key := fmt.Sprintf("%s:%s", sig.Direction, sig.ApproachTrack)
			s.exitSigLookup[key] = sig
		}
	}
}

func (s *Simulator) loadTrains(configs []TrainConfig) {
	s.Trains = make(map[string]*TrainRuntime)
	for _, cfg := range configs {
		stopsCopy := make([]TimetableStop, len(cfg.Stops))
		copy(stopsCopy, cfg.Stops)
		cfgCopy := cfg
		cfgCopy.Stops = stopsCopy
		startMeta := s.tracksByID[cfg.StartTrackID]
		initKm := startMeta.kmWest
		if cfg.Direction == model.DirWestbound {
			initKm = startMeta.kmEast
		}
		s.Trains[cfg.ID] = &TrainRuntime{
			Config:            cfgCopy,
			Status:            TrainScheduled,
			CurrentTrackID:    cfg.StartTrackID,
			KmPosition:        initKm,
			OccupiedTracks:    []string{},
			PermittedSpeedKmh: cfg.MaxSpeedKmh,
			TargetSpeedKmh:    cfg.MaxSpeedKmh,
		}
	}
}

func (s *Simulator) Reset() {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.Engine = interlocking.NewEngine(s.Net, s.Engine.ControlTable)
	s.SimTimeSec = 0
	s.CollisionCount = 0
	s.DerailmentCount = 0
	s.MareyHistory = []MareyPoint{}
	s.prevOccupied = make(map[string]bool)
	s.lastMareySec = -999.0
	s.loadTrains(s.InitialTrains)
}

func (s *Simulator) SetControl(paused *bool, speedMult *float64, ars *bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if paused != nil {
		s.Paused = *paused
	}
	if speedMult != nil && *speedMult >= 0.5 && *speedMult <= 50.0 {
		s.SpeedMultiplier = *speedMult
	}
	if ars != nil {
		s.ARSEnabled = *ars
	}
}

func (s *Simulator) ApplyDispatchOverrides(overrides []DispatchOverride) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, ov := range overrides {
		tr, ok := s.Trains[ov.TrainID]
		if !ok {
			continue
		}
		if ov.HoldUntilSec > tr.HoldUntilSec {
			tr.HoldUntilSec = ov.HoldUntilSec
		}
		for stID, platTrack := range ov.PlatformByStation {
			for i := range tr.Config.Stops {
				if tr.Config.Stops[i].StationID == stID && !tr.Config.Stops[i].Arrived {
					tr.Config.Stops[i].PlatformTrackID = platTrack
				}
			}
		}
	}
}

func (s *Simulator) InjectTrainDelay(trainID string, delaySec float64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	tr, ok := s.Trains[trainID]
	if !ok {
		return fmt.Errorf("train %s not found", trainID)
	}
	tr.ExtraDelaySec += delaySec
	return nil
}

func (s *Simulator) InjectSPAD(trainID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	tr, ok := s.Trains[trainID]
	if !ok {
		return fmt.Errorf("train %s not found", trainID)
	}
	tr.SPADActive = true
	return nil
}

func (s *Simulator) Step(dtSec float64) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.SimTimeSec += dtSec
	s.Engine.Tick(dtSec)
	s.Engine.ProcessRouteQueue()

	ids := make([]string, 0, len(s.Trains))
	for id := range s.Trains {
		ids = append(ids, id)
	}
	sort.Strings(ids)

	for _, id := range ids {
		tr := s.Trains[id]
		if tr.Status == TrainScheduled && s.SimTimeSec >= tr.Config.SpawnTimeSec {
			if s.canSafelySpawnAtPortal(tr) {
				s.spawnTrain(tr)
			}
		}
	}

	if s.ARSEnabled {
		for _, id := range ids {
			s.runARSForTrain(s.Trains[id])
		}
	}

	for _, id := range ids {
		s.stepTrainPhysics(s.Trains[id], dtSec)
	}

	s.syncOccupancyAndVerifySafety(ids)

	if s.SimTimeSec-s.lastMareySec >= 5.0 {
		s.lastMareySec = s.SimTimeSec
		for _, id := range ids {
			tr := s.Trains[id]
			if tr.Status != TrainScheduled && tr.Status != TrainCompleted {
				s.MareyHistory = append(s.MareyHistory, MareyPoint{
					TimeSec:    math.Round(s.SimTimeSec*10) / 10,
					TrainID:    tr.Config.ID,
					KmPosition: math.Round(tr.KmPosition*1000) / 1000,
					SpeedKmh:   math.Round(tr.SpeedKmh*10) / 10,
					TrackID:    tr.CurrentTrackID,
					DelaySec:   math.Round(tr.DelaySec*10) / 10,
				})
			}
		}
	}
}

func (s *Simulator) isTrackOccupiedByActiveTrain(trackID string) bool {
	if s.Engine != nil && s.Engine.TrackStates[trackID] != model.TrackClear {
		return true
	}
	for _, other := range s.Trains {
		if other.Status == TrainScheduled || other.Status == TrainCompleted {
			continue
		}
		for _, tid := range other.OccupiedTracks {
			if tid == trackID {
				return true
			}
		}
	}
	return false
}

func (s *Simulator) isTrackOccupiedByOtherTrain(trackID, selfID string) bool {
	for _, other := range s.Trains {
		if other.Config.ID == selfID || other.Status == TrainScheduled || other.Status == TrainCompleted {
			continue
		}
		if other.CurrentTrackID == trackID {
			return true
		}
		for _, tid := range other.OccupiedTracks {
			if tid == trackID {
				return true
			}
		}
	}
	return false
}

func (s *Simulator) hasPendingOrActiveOpposingTrain(dir model.Direction) bool {
	for _, other := range s.Trains {
		if other.Status == TrainCompleted {
			continue
		}
		if other.Config.Direction != dir {
			return true
		}
	}
	return false
}

// stationPlatformStats returns total platforms, free platforms (accounting for trains already inside
// or approaching this station's entry throat and faulted track circuits), and same-direction count.
func (s *Simulator) stationPlatformStats(stationID string, dir model.Direction, excludeTrainID string) (totalPlat, freePlat, sameDir int) {
	platIDs := make(map[string]bool)
	baseKm := 0.0
	for _, st := range s.Net.Stations {
		if st.ID == stationID {
			baseKm = st.KmPosition
			for _, t := range st.Tracks {
				if strings.Contains(t.Role, "PLATFORM") {
					totalPlat++
					platIDs[t.ID] = true
				}
			}
			break
		}
	}
	if totalPlat == 0 {
		return 0, 0, 0
	}

	claimed := 0
	platOccupiedByAnyTrain := make(map[string]bool)
	for _, other := range s.Trains {
		if other.Status == TrainScheduled || other.Status == TrainCompleted {
			continue
		}
		onPlat := false
		if platIDs[other.CurrentTrackID] {
			onPlat = true
			platOccupiedByAnyTrain[other.CurrentTrackID] = true
		}
		for _, tid := range other.OccupiedTracks {
			if platIDs[tid] {
				onPlat = true
				platOccupiedByAnyTrain[tid] = true
			}
		}
		if other.Config.ID == excludeTrainID {
			continue
		}
		claims := onPlat
		if !claims {
			if om, ok := s.tracksByID[other.CurrentTrackID]; ok && om.stationID == stationID {
				if (other.Config.Direction == model.DirEastbound && om.kmEast <= baseKm+0.251) ||
					(other.Config.Direction == model.DirWestbound && om.kmWest >= baseKm-0.251) {
					claims = true
				}
			}
		}
		if claims {
			claimed++
			if other.Config.Direction == dir {
				sameDir++
			}
		}
	}
	// Account for fault-occupied platform track circuits with no train on them
	for pid := range platIDs {
		if !platOccupiedByAnyTrain[pid] && !s.Engine.IsTrackFree(pid) {
			claimed++
		}
	}

	freePlat = totalPlat - claimed
	if freePlat < 0 {
		freePlat = 0
	}
	return totalPlat, freePlat, sameDir
}

// canAdmitDirectionToStation enforces Banker's Algorithm crossing-pocket reservation:
// when opposing trains exist or are scheduled in the corridor, same-direction trains may claim at most
// (P - 1) platforms at any station with P >= 2 platforms, keeping >= 1 passing pocket always open.
func (s *Simulator) canAdmitDirectionToStation(stationID string, dir model.Direction, excludeTrainID string) bool {
	totalPlat, freePlat, sameDir := s.stationPlatformStats(stationID, dir, excludeTrainID)
	if freePlat <= 0 {
		return false
	}
	if totalPlat >= 2 && s.hasPendingOrActiveOpposingTrain(dir) {
		if sameDir >= totalPlat-1 {
			return false
		}
	}
	return true
}

// canSafelySpawnAtPortal prevents terminal-portal deadlocks by staging excess trains in SCHEDULED
// until entry tracks are clear, no opposing train is exiting through this portal, and station buffer has room.
func (s *Simulator) canSafelySpawnAtPortal(tr *TrainRuntime) bool {
	startID := tr.Config.StartTrackID
	if s.isTrackOccupiedByActiveTrain(startID) {
		return false
	}
	meta, ok := s.tracksByID[startID]
	if !ok {
		return false
	}
	// Approach track immediately ahead of feeder track must also be clear
	nextTrack := meta.track.EastTrack
	if tr.Config.Direction == model.DirWestbound {
		nextTrack = meta.track.WestTrack
	}
	if nextTrack != "" && s.isTrackOccupiedByActiveTrain(nextTrack) {
		return false
	}

	entryStationID := meta.stationID
	if entryStationID == "" && nextTrack != "" {
		entryStationID = s.tracksByID[nextTrack].stationID
	}
	if entryStationID == "" {
		return true
	}

	// Never clog the terminal entry/exit portal while an opposing train is inside or arriving at this terminal to exit!
	for _, other := range s.Trains {
		if other.Status == TrainScheduled || other.Status == TrainCompleted || other.Config.Direction == tr.Config.Direction {
			continue
		}
		if om, exists := s.tracksByID[other.CurrentTrackID]; exists && om.stationID == entryStationID {
			return false
		}
		for _, b := range s.Net.InterstationBlocks {
			approachingPortal := (other.Config.Direction == model.DirWestbound && b.WestStation == entryStationID) ||
				(other.Config.Direction == model.DirEastbound && b.EastStation == entryStationID)
			if !approachingPortal {
				continue
			}
			for _, bt := range b.TrackSections {
				if other.CurrentTrackID == bt {
					return false
				}
			}
		}
	}

	// Banker's headroom check: ensure entry station can admit this direction without filling the opposing crossing pocket
	return s.canAdmitDirectionToStation(entryStationID, tr.Config.Direction, tr.Config.ID)
}

func (s *Simulator) spawnTrain(tr *TrainRuntime) {
	meta := s.tracksByID[tr.Config.StartTrackID]
	initHead := math.Min(tr.Config.LengthM+50.0, meta.track.LengthM-100.0)
	if initHead < 50.0 {
		initHead = 50.0
	}
	tr.Status = TrainRunning
	tr.CurrentTrackID = tr.Config.StartTrackID
	tr.TrackOffsetM = initHead
	tr.HeadDistM = initHead
	tr.pathHistory = []TrackVisit{{TrackID: tr.Config.StartTrackID, StartDistM: 0, LengthM: meta.track.LengthM}}
	tr.OccupiedTracks = []string{tr.Config.StartTrackID}
}

func (s *Simulator) stepTrainPhysics(tr *TrainRuntime, dtSec float64) {
	if tr.Status == TrainScheduled || tr.Status == TrainCompleted {
		return
	}

	meta := s.tracksByID[tr.CurrentTrackID]
	lineLimitMS := math.Min(tr.Config.MaxSpeedKmh, meta.track.MaxSpeedKmh) / 3.6
	if pt, isPt := s.pointsByTrack[tr.CurrentTrackID]; isPt {
		if s.Engine.GetPointPosition(pt.ID) == model.PointReverse && pt.MaxSpeedReverseKmh > 0 {
			lineLimitMS = math.Min(lineLimitMS, pt.MaxSpeedReverseKmh/3.6)
		}
	}

	distToTrackEnd := math.Max(0, meta.track.LengthM-tr.TrackOffsetM)
	sig, hasSig := s.exitSigLookup[fmt.Sprintf("%s:%s", tr.Config.Direction, tr.CurrentTrackID)]

	// Populate live Cab DMI telemetry
	tr.PermittedSpeedKmh = math.Round(lineLimitMS*3.6*10) / 10
	tr.DistanceToSigM = math.Round(distToTrackEnd*10) / 10
	if hasSig {
		tr.NextSignalID = sig.ID
		tr.NextSignalAspect = string(s.Engine.GetSignalAspect(sig.ID))
	} else {
		tr.NextSignalID = "-"
		tr.NextSignalAspect = "GREEN"
	}

	if tr.ATPEmergencyBrake {
		tr.TargetSpeedKmh = 0
		tr.SpeedMS = math.Max(0, tr.SpeedMS-tr.Config.EmergencyBrakeMS2*dtSec)
		tr.SpeedKmh = tr.SpeedMS * 3.6
		s.advanceTrainDistance(tr, tr.SpeedMS*dtSec)
		if tr.SpeedMS <= 0.01 {
			tr.SpeedMS = 0
			tr.SpeedKmh = 0
			tr.Status = TrainATPHalted
		}
		return
	}

	if tr.Status == TrainDwelling {
		stop := s.activeStopAtTrack(tr)
		if stop != nil {
			depTarget := math.Max(stop.ScheduledDepSec, stop.ActualArrSec+stop.DwellSec) + tr.ExtraDelaySec
			depTarget = math.Max(depTarget, tr.HoldUntilSec)
			if s.SimTimeSec >= depTarget {
				stop.Completed = true
				stop.ActualDepSec = s.SimTimeSec
				tr.DelaySec = math.Max(0, s.SimTimeSec-stop.ScheduledDepSec)
				tr.ExtraDelaySec = 0
				tr.Status = TrainRunning
			} else {
				tr.DelaySec = math.Max(0, s.SimTimeSec-stop.ScheduledDepSec)
				tr.TargetSpeedKmh = 0
				return
			}
		} else {
			tr.Status = TrainRunning
		}
	}

	targetSpeedMS := lineLimitMS
	mustStopAtTrackEnd := false
	stopMarginM := 15.0

	if stop := s.activeStopAtTrack(tr); stop != nil && !stop.Completed {
		if stop.NonStop {
			stop.Arrived = true
			stop.Completed = true
			stop.ActualArrSec = s.SimTimeSec
			stop.ActualDepSec = s.SimTimeSec
		} else {
			mustStopAtTrackEnd = true
			stopMarginM = 30.0
		}
	}

	allowOccupiedEntry := false
	if hasSig && sig.Type != model.SignalBlockBoundary {
		aspect := s.Engine.GetSignalAspect(sig.ID)
		switch aspect {
		case model.AspectRed:
			if !tr.SPADActive {
				mustStopAtTrackEnd = true
			}
		case model.AspectYellow:
			targetSpeedMS = math.Min(targetSpeedMS, 55.0/3.6)
		case model.AspectDoubleYellow:
			targetSpeedMS = math.Min(targetSpeedMS, 85.0/3.6)
		case model.AspectCallingOn, model.AspectShuntProceed:
			targetSpeedMS = math.Min(targetSpeedMS, 20.0/3.6)
			allowOccupiedEntry = true
		}
	} else if !hasSig && s.nextTrackForTrain(tr) == "" {
		if distToTrackEnd <= 20.0 {
			tr.SpeedMS = 0
			tr.SpeedKmh = 0
			tr.Status = TrainCompleted
			tr.OccupiedTracks = []string{}
			return
		}
	}

	// Block-to-block headway safety guard: NEVER rear-end or stack onto another train
	// across an unsignaled boundary (e.g., EXT_W -> APP_W or block exit -> station approach).
	if !tr.SPADActive && !allowOccupiedEntry {
		if nxt := s.nextTrackForTrain(tr); nxt != "" && s.isTrackOccupiedByOtherTrain(nxt, tr.Config.ID) {
			mustStopAtTrackEnd = true
			if !hasSig {
				tr.NextSignalAspect = "RED"
			}
		}
	}

	if mustStopAtTrackEnd {
		tr.TargetSpeedKmh = 0
		dRem := math.Max(0, distToTrackEnd-stopMarginM)
		if dRem <= 1.0 && tr.SpeedMS <= 0.5 {
			tr.SpeedMS = 0
			tr.SpeedKmh = 0
			if stop := s.activeStopAtTrack(tr); stop != nil && !stop.Completed {
				if !stop.Arrived {
					stop.Arrived = true
					stop.ActualArrSec = s.SimTimeSec
					tr.DelaySec = math.Max(0, s.SimTimeSec-stop.ScheduledArrSec)
				}
				tr.Status = TrainDwelling
			} else {
				tr.Status = TrainWaitingSig
			}
			return
		}
		brakeAllowed := math.Sqrt(2.0 * tr.Config.ServiceBrakeMS2 * dRem)
		targetSpeedMS = math.Min(targetSpeedMS, brakeAllowed)
	} else {
		tr.TargetSpeedKmh = math.Round(targetSpeedMS*3.6*10) / 10
	}

	if tr.SpeedMS < targetSpeedMS {
		tr.SpeedMS = math.Min(targetSpeedMS, tr.SpeedMS+tr.Config.AccelMS2*dtSec)
		tr.Status = TrainRunning
	} else if tr.SpeedMS > targetSpeedMS {
		tr.SpeedMS = math.Max(targetSpeedMS, tr.SpeedMS-tr.Config.ServiceBrakeMS2*dtSec)
	}
	tr.SpeedKmh = tr.SpeedMS * 3.6
	s.advanceTrainDistance(tr, tr.SpeedMS*dtSec)
}

func (s *Simulator) advanceTrainDistance(tr *TrainRuntime, deltaM float64) {
	if deltaM <= 0 {
		return
	}
	tr.HeadDistM += deltaM
	tr.TrackOffsetM += deltaM

	for {
		meta := s.tracksByID[tr.CurrentTrackID]
		if tr.TrackOffsetM < meta.track.LengthM {
			break
		}
		if sig, hasSig := s.exitSigLookup[fmt.Sprintf("%s:%s", tr.Config.Direction, tr.CurrentTrackID)]; hasSig {
			if sig.Type != model.SignalBlockBoundary && s.Engine.GetSignalAspect(sig.ID) == model.AspectRed {
				if tr.SPADActive {
					tr.SPADActive = false
					tr.ATPEmergencyBrake = true
					tr.SPADCount++
				} else {
					tr.TrackOffsetM = meta.track.LengthM - 1.0
					tr.SpeedMS = 0
					tr.SpeedKmh = 0
					tr.Status = TrainWaitingSig
					break
				}
			}
		}

		nxt := s.nextTrackForTrain(tr)
		if nxt == "" {
			tr.Status = TrainCompleted
			tr.SpeedMS = 0
			tr.SpeedKmh = 0
			tr.OccupiedTracks = []string{}
			return
		}

		// Hard physical protection: never cross into a track occupied by another train
		// unless explicitly authorized by CALLING_ON / SHUNT aspect or active SPAD test.
		allowOcc := tr.SPADActive
		if sig, hasSig := s.exitSigLookup[fmt.Sprintf("%s:%s", tr.Config.Direction, tr.CurrentTrackID)]; hasSig {
			asp := s.Engine.GetSignalAspect(sig.ID)
			if asp == model.AspectCallingOn || asp == model.AspectShuntProceed {
				allowOcc = true
			}
		}
		if !allowOcc && s.isTrackOccupiedByOtherTrain(nxt, tr.Config.ID) {
			tr.TrackOffsetM = meta.track.LengthM - 1.0
			tr.SpeedMS = 0
			tr.SpeedKmh = 0
			tr.Status = TrainWaitingSig
			break
		}

		overflow := tr.TrackOffsetM - meta.track.LengthM
		nextMeta := s.tracksByID[nxt]
		prevEnd := tr.pathHistory[len(tr.pathHistory)-1].StartDistM + tr.pathHistory[len(tr.pathHistory)-1].LengthM

		tr.CurrentTrackID = nxt
		tr.TrackOffsetM = overflow
		tr.pathHistory = append(tr.pathHistory, TrackVisit{
			TrackID:    nxt,
			StartDistM: prevEnd,
			LengthM:    nextMeta.track.LengthM,
		})
	}

	tailDist := math.Max(0, tr.HeadDistM-tr.Config.LengthM)
	occ := []string{}
	for _, v := range tr.pathHistory {
		if v.StartDistM+v.LengthM > tailDist && v.StartDistM <= tr.HeadDistM {
			occ = append(occ, v.TrackID)
		}
	}
	tr.OccupiedTracks = occ

	meta := s.tracksByID[tr.CurrentTrackID]
	frac := math.Max(0, math.Min(1, tr.TrackOffsetM/math.Max(1, meta.track.LengthM)))
	if tr.Config.Direction == model.DirEastbound {
		tr.KmPosition = meta.kmWest + frac*(meta.kmEast-meta.kmWest)
	} else {
		tr.KmPosition = meta.kmEast - frac*(meta.kmEast-meta.kmWest)
	}
}

func (s *Simulator) nextTrackForTrain(tr *TrainRuntime) string {
	cur := tr.CurrentTrackID
	if pt, isPt := s.pointsByTrack[cur]; isPt {
		pos := s.Engine.GetPointPosition(pt.ID)
		prevTrack := ""
		if len(tr.pathHistory) >= 2 {
			prevTrack = tr.pathHistory[len(tr.pathHistory)-2].TrackID
		}
		enteringFromStem := (prevTrack == pt.StemTrack) ||
			(prevTrack == "" && ((tr.Config.Direction == model.DirEastbound && pt.StemSide == model.SideWest) ||
				(tr.Config.Direction == model.DirWestbound && pt.StemSide == model.SideEast)))
		if enteringFromStem {
			if pos == model.PointReverse {
				return pt.ReverseTrack
			}
			return pt.NormalTrack
		}
		if (prevTrack == pt.NormalTrack && pos != model.PointNormal) ||
			(prevTrack == pt.ReverseTrack && pos != model.PointReverse) {
			s.DerailmentCount++
		}
		return pt.StemTrack
	}

	meta := s.tracksByID[cur]
	if tr.Config.Direction == model.DirEastbound {
		return meta.track.EastTrack
	}
	return meta.track.WestTrack
}

func (s *Simulator) activeStopAtTrack(tr *TrainRuntime) *TimetableStop {
	stID := s.tracksByID[tr.CurrentTrackID].stationID
	for i := range tr.Config.Stops {
		st := &tr.Config.Stops[i]
		if st.Completed {
			continue
		}
		if st.PlatformTrackID == tr.CurrentTrackID || (st.StationID == stID && strings.Contains(s.tracksByID[tr.CurrentTrackID].track.Role, "PLATFORM")) {
			return st
		}
	}
	return nil
}

// runARSForTrain implements ARS with 15-second GREEN Departure Pre-Clearing and Non-Stop Through-Route Lookahead.
func (s *Simulator) runARSForTrain(tr *TrainRuntime) {
	if tr.Status == TrainScheduled || tr.Status == TrainCompleted || tr.Status == TrainATPHalted {
		return
	}
	if tr.SPADActive || tr.ATPEmergencyBrake {
		return
	}

	// Pre-clear EXIT signal 15s before departure so GREEN is clearly visible!
	if tr.Status == TrainDwelling {
		stop := s.activeStopAtTrack(tr)
		if stop == nil {
			return
		}
		depTarget := math.Max(stop.ScheduledDepSec, stop.ActualArrSec+stop.DwellSec) + tr.ExtraDelaySec
		depTarget = math.Max(depTarget, tr.HoldUntilSec)
		if depTarget-s.SimTimeSec > 15.0 {
			return
		}
	} else if s.SimTimeSec < tr.HoldUntilSec {
		return
	}

	sig, hasSig := s.exitSigLookup[fmt.Sprintf("%s:%s", tr.Config.Direction, tr.CurrentTrackID)]
	if !hasSig || sig.Type == model.SignalBlockBoundary || sig.Type == model.SignalBuffer || sig.Type == model.SignalAutomaticBlock {
		return
	}
	if s.Engine.GetSignalAspect(sig.ID) != model.AspectRed {
		return
	}

	meta := s.tracksByID[tr.CurrentTrackID]
	if tr.Status != TrainDwelling && meta.track.LengthM-tr.TrackOffsetM > 1100.0 {
		return
	}
	if tr.Status != TrainDwelling {
		if stop := s.activeStopAtTrack(tr); stop != nil && !stop.Completed && !stop.NonStop {
			return
		}
	}

	var candidates []model.Route
	for _, r := range s.Engine.ControlTable.Routes {
		if r.EntrySignal == sig.ID && r.MovementClass == model.ClassMain {
			candidates = append(candidates, r)
		}
	}
	if len(candidates) == 0 {
		return
	}

	preferredTrack := ""
	isNonStopStation := false
	for _, st := range tr.Config.Stops {
		if !st.Completed && st.StationID == candidates[0].StationID {
			preferredTrack = st.PlatformTrackID
			isNonStopStation = st.NonStop
			break
		}
	}

	sort.SliceStable(candidates, func(i, j int) bool {
		iPref := preferredTrack != "" && containsTrack(candidates[i].MainTracks, preferredTrack)
		jPref := preferredTrack != "" && containsTrack(candidates[j].MainTracks, preferredTrack)
		if iPref != jPref {
			return iPref
		}
		return candidates[i].ID < candidates[j].ID
	})

	for _, cand := range candidates {
		// Banker's Algorithm anti-deadlock guard when entering a station via Home signal:
		// never allow same-direction trains to occupy all platforms if an opposing train is active/pending!
		if sig.Type == model.SignalHome && !s.canAdmitDirectionToStation(cand.StationID, tr.Config.Direction, tr.Config.ID) {
			continue
		}
		if cand.ExitBlockID != "" && !s.targetStationHasFreePlatform(cand.ExitBlockID, cand.Direction, tr.Config.ID) {
			continue
		}
		res := s.Engine.CallRoute(cand.EntrySignal, cand.ExitSignal, model.ClassMain)
		if res.Accepted {
			// Through-Route Lookahead: if train is NonStop, also pre-clear exit signal so HOME signal cascades GREEN!
			if sig.Type == model.SignalHome && isNonStopStation {
				for _, dep := range s.Engine.ControlTable.Routes {
					if dep.EntrySignal == cand.ExitSignal && dep.MovementClass == model.ClassMain {
						if dep.ExitBlockID == "" || s.targetStationHasFreePlatform(dep.ExitBlockID, dep.Direction, tr.Config.ID) {
							_ = s.Engine.CallRoute(dep.EntrySignal, dep.ExitSignal, model.ClassMain)
						}
						break
					}
				}
			}
			return
		}
	}
}

func (s *Simulator) targetStationHasFreePlatform(blockID string, dir model.Direction, selfID string) bool {
	var targetStationID string
	for _, b := range s.Net.InterstationBlocks {
		if b.ID == blockID {
			if dir == model.DirEastbound {
				targetStationID = b.EastStation
			} else {
				targetStationID = b.WestStation
			}
			break
		}
	}
	if targetStationID == "" {
		return true
	}

	totalPlat, freePlatforms, sameDirAtTarget := s.stationPlatformStats(targetStationID, dir, selfID)
	if freePlatforms <= 0 {
		return false
	}

	// Reserve platform capacity for trains ALREADY traveling toward targetStationID in adjacent blocks
	// AND enforce Banker's Algorithm (P - 1) same-direction cap so an opposing crossing pocket stays free!
	inboundCount := 0
	inboundSameDir := 0
	for _, tr := range s.Trains {
		if tr.Status == TrainScheduled || tr.Status == TrainCompleted || tr.Config.ID == selfID {
			continue
		}
		for _, b := range s.Net.InterstationBlocks {
			headingToTarget := (tr.Config.Direction == model.DirEastbound && b.EastStation == targetStationID) ||
				(tr.Config.Direction == model.DirWestbound && b.WestStation == targetStationID)
			if !headingToTarget {
				continue
			}
			for _, bt := range b.TrackSections {
				if tr.CurrentTrackID == bt {
					inboundCount++
					if tr.Config.Direction == dir {
						inboundSameDir++
					}
					break
				}
			}
		}
	}
	if freePlatforms <= inboundCount {
		return false
	}
	if totalPlat >= 2 && s.hasPendingOrActiveOpposingTrain(dir) {
		if sameDirAtTarget+inboundSameDir >= totalPlat-1 {
			return false
		}
	}
	return true
}

func (s *Simulator) syncOccupancyAndVerifySafety(trainIDs []string) {
	trackToTrains := make(map[string][]string)
	newOccupied := make(map[string]bool)

	for _, id := range trainIDs {
		tr := s.Trains[id]
		if tr.Status == TrainScheduled || tr.Status == TrainCompleted {
			continue
		}
		for _, tid := range tr.OccupiedTracks {
			newOccupied[tid] = true
			trackToTrains[tid] = append(trackToTrains[tid], id)
		}
	}

	for _, list := range trackToTrains {
		if len(list) > 1 {
			s.CollisionCount++
		}
	}

	for tid := range newOccupied {
		if !s.prevOccupied[tid] {
			_ = s.Engine.SetTrackOccupancy(tid, true)
		}
	}
	for tid := range s.prevOccupied {
		if !newOccupied[tid] {
			_ = s.Engine.SetTrackOccupancy(tid, false)
		}
	}
	s.prevOccupied = newOccupied
}

func (s *Simulator) Snapshot() SimulatorSnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()

	ids := make([]string, 0, len(s.Trains))
	for id := range s.Trains {
		ids = append(ids, id)
	}
	sort.Strings(ids)

	trains := make([]TrainRuntime, 0, len(ids))
	for _, id := range ids {
		tr := *s.Trains[id]
		occ := make([]string, len(tr.OccupiedTracks))
		copy(occ, tr.OccupiedTracks)
		tr.OccupiedTracks = occ

		stops := make([]TimetableStop, len(tr.Config.Stops))
		copy(stops, tr.Config.Stops)
		tr.Config.Stops = stops

		trains = append(trains, tr)
	}

	marey := make([]MareyPoint, len(s.MareyHistory))
	copy(marey, s.MareyHistory)

	return SimulatorSnapshot{
		SimTimeSec:      math.Round(s.SimTimeSec*10) / 10,
		SpeedMultiplier: s.SpeedMultiplier,
		Paused:          s.Paused,
		ARSEnabled:      s.ARSEnabled,
		CollisionCount:  s.CollisionCount,
		DerailmentCount: s.DerailmentCount,
		Interlocking:    s.Engine.Snapshot(),
		Trains:          trains,
		MareyHistory:    marey,
		NetworkVersion:  s.NetworkVersion,
	}
}

func containsTrack(tracks []string, target string) bool {
	for _, t := range tracks {
		if t == target {
			return true
		}
	}
	return false
}
