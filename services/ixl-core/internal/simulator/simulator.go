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
	PlatformTrackID string  `json:"platform_track_id"` // e.g. TC_B_M1 or TC_B_L2
	ScheduledArrSec float64 `json:"scheduled_arr_sec"`
	ScheduledDepSec float64 `json:"scheduled_dep_sec"`
	DwellSec        float64 `json:"dwell_sec"`
	ActualArrSec    float64 `json:"actual_arr_sec,omitempty"`
	ActualDepSec    float64 `json:"actual_dep_sec,omitempty"`
	Arrived         bool    `json:"arrived"`
	Completed       bool    `json:"completed"`
}

type TrainConfig struct {
	ID                string          `json:"id"`
	Name              string          `json:"name"`
	TrainType         string          `json:"train_type"` // PASSENGER / FREIGHT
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

	pathHistory []TrackVisit
	dwellStart  float64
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
	MareyHistory    []MareyPoint

	tracksByID    map[string]trackMeta
	pointsByTrack map[string]model.Point
	exitSigLookup map[string]model.Signal // "DIR:ApproachTrack" -> signal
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
		wKm := stationKm[b.WestStation]
		eKm := stationKm[b.EastStation]
		for _, tid := range b.TrackSections {
			blockBounds[tid] = [2]float64{wKm + 0.6, eKm - 0.6}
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
		stopsCopy := append([]TimetableStop{}, cfg.Stops...)
		cfgCopy := cfg
		cfgCopy.Stops = stopsCopy
		startMeta := s.tracksByID[cfg.StartTrackID]
		initKm := startMeta.kmWest
		if cfg.Direction == model.DirWestbound {
			initKm = startMeta.kmEast
		}
		s.Trains[cfg.ID] = &TrainRuntime{
			Config:         cfgCopy,
			Status:         TrainScheduled,
			CurrentTrackID: cfg.StartTrackID,
			KmPosition:     initKm,
		}
	}
}

// Reset restores simulation clock, Vital IXL, and initial train schedules.
func (s *Simulator) Reset() {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.Engine = interlocking.NewEngine(s.Net, s.Engine.ControlTable)
	s.SimTimeSec = 0
	s.CollisionCount = 0
	s.DerailmentCount = 0
	s.MareyHistory = nil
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

// ApplyDispatchOverrides lets Phase 5 AI-TMS adjust platform assignments & hold times cleanly.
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

// Step advances the entire simulation by dtSec simulated seconds.
func (s *Simulator) Step(dtSec float64) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.SimTimeSec += dtSec
	s.Engine.Tick(dtSec)

	// Deterministic train update order
	ids := make([]string, 0, len(s.Trains))
	for id := range s.Trains {
		ids = append(ids, id)
	}
	sort.Strings(ids)

	// 1. Spawn scheduled trains & run ARS if enabled
	for _, id := range ids {
		tr := s.Trains[id]
		if tr.Status == TrainScheduled && s.SimTimeSec >= tr.Config.SpawnTimeSec {
			s.spawnTrain(tr)
		}
	}

	if s.ARSEnabled {
		for _, id := range ids {
			s.runARSForTrain(s.Trains[id])
		}
	}

	// 2. Integrate train physics
	for _, id := range ids {
		s.stepTrainPhysics(s.Trains[id], dtSec)
	}

	// 3. Synchronize physical head+tail track occupancy with Vital IXL
	s.syncOccupancyAndVerifySafety(ids)

	// 4. Record Marey Time-Distance Graph points every 5 sim-seconds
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

	// Handle ATP Emergency Braking after SPAD
	if tr.ATPEmergencyBrake {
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

	// Check if dwelling at a scheduled station stop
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
				return
			}
		} else {
			tr.Status = TrainRunning
		}
	}

	meta := s.tracksByID[tr.CurrentTrackID]
	lineLimitMS := math.Min(tr.Config.MaxSpeedKmh, meta.track.MaxSpeedKmh) / 3.6

	// Enforce turnout reverse speed limit when physically on a point in REVERSE
	if pt, isPt := s.pointsByTrack[tr.CurrentTrackID]; isPt {
		if s.Engine.GetPointPosition(pt.ID) == model.PointReverse && pt.MaxSpeedReverseKmh > 0 {
			lineLimitMS = math.Min(lineLimitMS, pt.MaxSpeedReverseKmh/3.6)
		}
	}

	distToTrackEnd := math.Max(0, meta.track.LengthM-tr.TrackOffsetM)
	sig, hasSig := s.exitSigLookup[fmt.Sprintf("%s:%s", tr.Config.Direction, tr.CurrentTrackID)]

	// Determine target speed from upcoming stop OR upcoming signal aspect
	targetSpeedMS := lineLimitMS
	mustStopAtTrackEnd := false
	stopMarginM := 15.0

	// 1. Check scheduled platform stop on current track
	if stop := s.activeStopAtTrack(tr); stop != nil && !stop.Completed {
		mustStopAtTrackEnd = true
		stopMarginM = 30.0
	}

	// 2. Check exit signal aspect on current track (if not a virtual block boundary)
	if hasSig && sig.Type != model.SignalBlockBoundary {
		aspect := s.Engine.GetSignalAspect(sig.ID)
		switch aspect {
		case model.AspectRed:
			if !tr.SPADActive {
				mustStopAtTrackEnd = true
			}
		case model.AspectYellow:
			// Approach next signal cautiously (prepare to stop within next section)
			targetSpeedMS = math.Min(targetSpeedMS, 45.0/3.6)
		case model.AspectCallingOn, model.AspectShuntProceed:
			targetSpeedMS = math.Min(targetSpeedMS, 20.0/3.6)
		}
	} else if !hasSig {
		// End of corridor track with no next track -> complete once cleared
		if s.nextTrackForTrain(tr) == "" {
			if distToTrackEnd <= 20.0 {
				tr.SpeedMS = 0
				tr.SpeedKmh = 0
				tr.Status = TrainCompleted
				tr.OccupiedTracks = nil
				return
			}
		}
	}

	// Apply smooth kinematic service braking curve v_allowed = sqrt(2 * b * d_rem)
	if mustStopAtTrackEnd {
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
	}

	// Update velocity with acceleration / service braking limits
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

		// Crossing track boundary! Check SPAD against signal if present
		if sig, hasSig := s.exitSigLookup[fmt.Sprintf("%s:%s", tr.Config.Direction, tr.CurrentTrackID)]; hasSig {
			if sig.Type != model.SignalBlockBoundary && s.Engine.GetSignalAspect(sig.ID) == model.AspectRed {
				if tr.SPADActive {
					// SPAD occurred! Trigger ATP Emergency Brake immediately!
					tr.SPADActive = false
					tr.ATPEmergencyBrake = true
					tr.SPADCount++
				} else {
					// Clamp safely before signal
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
			tr.OccupiedTracks = nil
			return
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

	// Compute occupied tracks from [TailDistM, HeadDistM]
	tailDist := math.Max(0, tr.HeadDistM-tr.Config.LengthM)
	var occ []string
	for _, v := range tr.pathHistory {
		if v.StartDistM+v.LengthM > tailDist && v.StartDistM <= tr.HeadDistM {
			occ = append(occ, v.TrackID)
		}
	}
	tr.OccupiedTracks = occ

	// Interpolate corridor KmPosition for Marey Graph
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
		// Trailing point: verify blade alignment (Safety monitor!)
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

// runARSForTrain implements Automatic Route Setting (ARS) — always vetted by Vital IXL!
func (s *Simulator) runARSForTrain(tr *TrainRuntime) {
	if tr.Status != TrainRunning && tr.Status != TrainWaitingSig {
		return
	}
	if tr.SPADActive || tr.ATPEmergencyBrake {
		return
	}
	if s.SimTimeSec < tr.HoldUntilSec {
		return
	}

	sig, hasSig := s.exitSigLookup[fmt.Sprintf("%s:%s", tr.Config.Direction, tr.CurrentTrackID)]
	if !hasSig || sig.Type == model.SignalBlockBoundary || sig.Type == model.SignalBuffer {
		return
	}
	if s.Engine.GetSignalAspect(sig.ID) != model.AspectRed {
		return // Signal already cleared!
	}

	// Only request route when approaching signal (within 1100m) or ready to depart platform
	meta := s.tracksByID[tr.CurrentTrackID]
	if meta.track.LengthM-tr.TrackOffsetM > 1100.0 {
		return
	}
	if stop := s.activeStopAtTrack(tr); stop != nil && !stop.Completed {
		return // Still approaching platform stop, don't clear departure signal yet
	}

	// Find candidate MAIN routes starting from sig.ID
	var candidates []model.Route
	for _, r := range s.Engine.ControlTable.Routes {
		if r.EntrySignal == sig.ID && r.MovementClass == model.ClassMain {
			candidates = append(candidates, r)
		}
	}
	if len(candidates) == 0 {
		return
	}

	// Prefer the platform assigned in the train's timetable/AI-TMS plan
	preferredTrack := ""
	for _, st := range tr.Config.Stops {
		if !st.Completed && st.StationID == candidates[0].StationID {
			preferredTrack = st.PlatformTrackID
			break
		}
	}

	// Sort candidates so preferred platform comes first
	sort.SliceStable(candidates, func(i, j int) bool {
		iPref := preferredTrack != "" && containsTrack(candidates[i].MainTracks, preferredTrack)
		jPref := preferredTrack != "" && containsTrack(candidates[j].MainTracks, preferredTrack)
		if iPref != jPref {
			return iPref
		}
		return candidates[i].ID < candidates[j].ID
	})

	for _, cand := range candidates {
		// Anti-deadlock guard for single-track departure: ensure target station has at least one free platform
		if cand.ExitBlockID != "" && !s.targetStationHasFreePlatform(cand.ExitBlockID, cand.Direction) {
			continue
		}
		res := s.Engine.CallRoute(cand.EntrySignal, cand.ExitSignal, model.ClassMain)
		if res.Accepted {
			return
		}
	}
}

func (s *Simulator) targetStationHasFreePlatform(blockID string, dir model.Direction) bool {
	var targetStationID string
	for _, b := range s.Net.InterstationBlocks {
		if b.ID == blockID {
			if !b.SingleTrack {
				return true
			}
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
	for _, st := range s.Net.Stations {
		if st.ID == targetStationID {
			for _, t := range st.Tracks {
				if strings.Contains(t.Role, "PLATFORM") && s.Engine.IsTrackFree(t.ID) {
					return true
				}
			}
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

	// Safety Monitor: detect any physical track collision
	for _, list := range trackToTrains {
		if len(list) > 1 {
			s.CollisionCount++
		}
	}

	// Notify Vital IXL of newly occupied tracks first (critical for SRR sequence!)
	for tid := range newOccupied {
		if !s.prevOccupied[tid] {
			_ = s.Engine.SetTrackOccupancy(tid, true)
		}
	}
	// Notify Vital IXL of vacated tracks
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
		tr.OccupiedTracks = append([]string{}, tr.OccupiedTracks...)
		trains = append(trains, tr)
	}

	return SimulatorSnapshot{
		SimTimeSec:      math.Round(s.SimTimeSec*10) / 10,
		SpeedMultiplier: s.SpeedMultiplier,
		Paused:          s.Paused,
		ARSEnabled:      s.ARSEnabled,
		CollisionCount:  s.CollisionCount,
		DerailmentCount: s.DerailmentCount,
		Interlocking:    s.Engine.Snapshot(),
		Trains:          trains,
		MareyHistory:    append([]MareyPoint{}, s.MareyHistory...),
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
