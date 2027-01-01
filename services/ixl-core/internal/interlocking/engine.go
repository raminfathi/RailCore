package interlocking

import (
	"fmt"
	"sync"
	"time"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
)

type RouteStatus string

const (
	RouteLocked            RouteStatus = "LOCKED"
	RouteOccupied          RouteStatus = "OCCUPIED"
	RouteApproachReleasing RouteStatus = "APPROACH_RELEASING"
)

type PointRuntime struct {
	Config   model.Point
	Position model.PointPosition
	LockedBy map[string]model.LockType
	Faulted  bool
}

type SignalRuntime struct {
	Config      model.Signal
	Aspect      model.SignalAspect
	Indicator   model.RouteIndicator
	LockedRedBy map[string]bool
}

type RouteRuntime struct {
	Route                  model.Route
	Status                 RouteStatus
	TrainEntered           bool
	VisitedTracks          map[string]bool
	ClearedTracks          map[string]bool
	OverlapReleased        bool
	ApproachTimerRemaining float64
	OverlapTimerRemaining  float64
}

type BlockRuntime struct {
	Config        model.InterstationBlock
	DirectionLock model.Direction
	LockedBy      string
}

type PointSnapshot struct {
	ID       string              `json:"id"`
	TrackID  string              `json:"track_id"`
	Position model.PointPosition `json:"position"`
	LockedBy []string            `json:"locked_by"`
	Faulted  bool                `json:"faulted"`
}

type SignalSnapshot struct {
	ID          string               `json:"id"`
	Type        model.SignalType     `json:"type"`
	Direction   model.Direction      `json:"direction"`
	Aspect      model.SignalAspect   `json:"aspect"`
	Indicator   model.RouteIndicator `json:"indicator"`
	LockedRedBy []string             `json:"locked_red_by"`
}

type BlockSnapshot struct {
	ID            string          `json:"id"`
	SingleTrack   bool            `json:"single_track"`
	DirectionLock model.Direction `json:"direction_lock"`
	LockedBy      string          `json:"locked_by"`
}

type ActiveRouteSnapshot struct {
	RouteID                string      `json:"route_id"`
	EntrySignal            string      `json:"entry_signal"`
	ExitSignal             string      `json:"exit_signal"`
	MovementClass          string      `json:"movement_class"`
	Status                 RouteStatus `json:"status"`
	TrainEntered           bool        `json:"train_entered"`
	ApproachTimerRemaining float64     `json:"approach_timer_remaining"`
	OverlapTimerRemaining  float64     `json:"overlap_timer_remaining"`
	MainTracks             []string    `json:"main_tracks"`
	OverlapTracks          []string    `json:"overlap_tracks"`
}

type EngineSnapshot struct {
	SignalingSystem string                           `json:"signaling_system"`
	TrackStates     map[string]model.TrackState      `json:"tracks"`
	Points          map[string]PointSnapshot         `json:"points"`
	Signals         map[string]SignalSnapshot        `json:"signals"`
	Blocks          map[string]BlockSnapshot         `json:"blocks"`
	LevelCrossings  map[string]LevelCrossingSnapshot `json:"level_crossings"`
	ActiveRoutes    []ActiveRouteSnapshot            `json:"active_routes"`
	RouteQueue      []model.QueuedRoute              `json:"route_queue"`
	AuditLog        []model.AuditEvent               `json:"audit_log"`
}

type Engine struct {
	mu           sync.RWMutex
	Network      *model.Network
	ControlTable *model.ControlTable

	routesByID     map[string]model.Route
	TrackStates    map[string]model.TrackState
	Points         map[string]*PointRuntime
	Signals        map[string]*SignalRuntime
	Blocks         map[string]*BlockRuntime
	LevelCrossings map[string]*LevelCrossingRuntime
	ActiveRoutes   map[string]*RouteRuntime
	RouteQueue     []model.QueuedRoute
	AuditLog       []model.AuditEvent
}

func NewEngine(net *model.Network, ct *model.ControlTable) *Engine {
	e := &Engine{
		Network:      net,
		ControlTable: ct,
		routesByID:   make(map[string]model.Route),
		TrackStates:  make(map[string]model.TrackState),
		Points:       make(map[string]*PointRuntime),
		Signals:      make(map[string]*SignalRuntime),
		Blocks:       make(map[string]*BlockRuntime),
		ActiveRoutes: make(map[string]*RouteRuntime),
		AuditLog:     []model.AuditEvent{},
	}

	for _, r := range ct.Routes {
		e.routesByID[r.ID] = r
	}
	for _, st := range net.Stations {
		for _, t := range st.Tracks {
			e.TrackStates[t.ID] = model.TrackClear
		}
		for _, p := range st.Points {
			e.Points[p.ID] = &PointRuntime{
				Config:   p,
				Position: model.PointNormal,
				LockedBy: make(map[string]model.LockType),
			}
		}
		for _, s := range st.Signals {
			e.Signals[s.ID] = &SignalRuntime{
				Config:      s,
				Aspect:      model.AspectRed,
				Indicator:   model.IndicatorNone,
				LockedRedBy: make(map[string]bool),
			}
		}
	}
	for _, b := range net.InterstationBlocks {
		e.Blocks[b.ID] = &BlockRuntime{Config: b}
		for _, tid := range b.TrackSections {
			if _, exists := e.TrackStates[tid]; !exists {
				e.TrackStates[tid] = model.TrackClear
			}
		}
	}
	e.initV2State()
	return e
}

func (e *Engine) logEvent(cat, msg string) {
	if n := len(e.AuditLog); n > 0 {
		last := e.AuditLog[n-1]
		if last.Category == cat && last.Message == msg {
			return
		}
	}
	e.AuditLog = append(e.AuditLog, model.AuditEvent{
		Timestamp: time.Now().UTC(),
		Category:  cat,
		Message:   msg,
	})
}

func (e *Engine) CallRoute(entrySignal, exitSignal string, class model.MovementClass) model.CommandResult {
	e.mu.Lock()
	defer e.mu.Unlock()

	var target *model.Route
	for i := range e.ControlTable.Routes {
		r := e.ControlTable.Routes[i]
		if r.EntrySignal == entrySignal && r.ExitSignal == exitSignal && r.MovementClass == class {
			target = &r
			break
		}
	}
	if target == nil {
		return model.CommandResult{
			Accepted: false,
			Code:     model.RejectRouteNotFound,
			Message:  fmt.Sprintf("No %s route defined from %s to %s", class, entrySignal, exitSignal),
		}
	}
	if _, exists := e.ActiveRoutes[target.ID]; exists {
		return model.CommandResult{Accepted: false, Code: model.RejectRouteAlreadyActive, Message: "Route already active", RouteID: target.ID}
	}

	for _, conflictID := range target.ConflictingRoutes {
		if _, active := e.ActiveRoutes[conflictID]; active {
			e.logEvent("REJECT", fmt.Sprintf("Route %s rejected: conflicting route %s active", target.ID, conflictID))
			return model.CommandResult{Accepted: false, Code: model.RejectConflictingRoute, Message: fmt.Sprintf("Conflicting route %s is locked", conflictID), RouteID: target.ID}
		}
	}

	if es, ok := e.Signals[target.EntrySignal]; ok && len(es.LockedRedBy) > 0 {
		return model.CommandResult{Accepted: false, Code: model.RejectFlankConflict, Message: fmt.Sprintf("Entry signal %s flank-locked RED", target.EntrySignal), RouteID: target.ID}
	}

	for i, tid := range target.MainTracks {
		if i == len(target.MainTracks)-1 && target.DestAllowOccupied {
			continue
		}
		if e.isTrackOccupied(tid) {
			return model.CommandResult{Accepted: false, Code: model.RejectTrackOccupied, Message: fmt.Sprintf("Track %s occupied or faulted", tid), RouteID: target.ID}
		}
	}

	if target.Overlap.Required {
		for _, tid := range target.Overlap.TracksClear {
			if e.isTrackOccupied(tid) {
				return model.CommandResult{Accepted: false, Code: model.RejectOverlapOccupied, Message: fmt.Sprintf("Overlap track %s occupied or faulted", tid), RouteID: target.ID}
			}
		}
	}

	if target.ExitBlockID != "" {
		blk, ok := e.Blocks[target.ExitBlockID]
		if !ok {
			return model.CommandResult{Accepted: false, Code: model.RejectBlockNotFound, Message: "Block not found"}
		}
		// Vital Opposing Direction Lock: NEVER permit head-on entry into any shared physical block!
		if blk.DirectionLock != "" && blk.DirectionLock != target.Direction {
			e.logEvent("VITAL_BLOCK", fmt.Sprintf("Prevented head-on into %s (locked %s)", blk.Config.ID, blk.DirectionLock))
			return model.CommandResult{Accepted: false, Code: model.RejectOpposingBlockLocked, Message: fmt.Sprintf("Block %s locked opposing (%s)", blk.Config.ID, blk.DirectionLock), RouteID: target.ID}
		}
		if blk.Config.SingleTrack {
			for _, btid := range blk.Config.TrackSections {
				if e.isTrackOccupied(btid) {
					return model.CommandResult{Accepted: false, Code: model.RejectBlockOccupied, Message: fmt.Sprintf("Block %s track %s occupied", blk.Config.ID, btid), RouteID: target.ID}
				}
			}
		} else if len(blk.Config.TrackSections) > 0 {
			// High-capacity ABS following: entry sub-section must be clear (opposing already blocked above)
			entryTrack := blk.Config.TrackSections[0]
			if target.Direction == model.DirWestbound {
				entryTrack = blk.Config.TrackSections[len(blk.Config.TrackSections)-1]
			}
			if e.isTrackOccupied(entryTrack) {
				return model.CommandResult{Accepted: false, Code: model.RejectBlockOccupied, Message: fmt.Sprintf("Block %s entry section %s occupied", blk.Config.ID, entryTrack), RouteID: target.ID}
			}
		}
	}

	if res := e.checkPointsAvailability(target.PointsRequired); !res.Accepted {
		res.RouteID = target.ID
		return res
	}
	if target.Overlap.Required {
		if res := e.checkPointsAvailability(target.Overlap.PointsRequired); !res.Accepted {
			res.RouteID = target.ID
			return res
		}
	}
	for _, f := range target.FlankProtection {
		if f.ElementType == "POINT" {
			if res := e.checkPointsAvailability([]model.PointReq{{PointID: f.ElementID, Position: model.PointPosition(f.RequiredState)}}); !res.Accepted {
				return model.CommandResult{Accepted: false, Code: model.RejectFlankConflict, Message: fmt.Sprintf("Flank point %s unavailable", f.ElementID), RouteID: target.ID}
			}
		} else if f.ElementType == "SIGNAL" {
			if fs, ok := e.Signals[f.ElementID]; ok && fs.Aspect != model.AspectRed {
				return model.CommandResult{Accepted: false, Code: model.RejectFlankConflict, Message: fmt.Sprintf("Flank signal %s cleared", f.ElementID), RouteID: target.ID}
			}
		}
	}

	// Interlocked Level Crossing check (IUST p.81 Rule #4)
	if res := e.checkLevelCrossingsForRoute(target); !res.Accepted {
		return res
	}

	// Step 3: Route Setting
	for _, pr := range target.PointsRequired {
		e.Points[pr.PointID].Position = pr.Position
	}
	if target.Overlap.Required {
		for _, pr := range target.Overlap.PointsRequired {
			e.Points[pr.PointID].Position = pr.Position
		}
	}
	for _, f := range target.FlankProtection {
		if f.ElementType == "POINT" {
			e.Points[f.ElementID].Position = model.PointPosition(f.RequiredState)
		}
	}

	// Step 4: Route Locking (Points + Flanks + Level Crossings + Block Direction)
	for _, pr := range target.PointsRequired {
		e.Points[pr.PointID].LockedBy[target.ID] = model.LockRoute
	}
	if target.Overlap.Required {
		for _, pr := range target.Overlap.PointsRequired {
			if _, already := e.Points[pr.PointID].LockedBy[target.ID]; !already {
				e.Points[pr.PointID].LockedBy[target.ID] = model.LockOverlap
			}
		}
	}
	for _, f := range target.FlankProtection {
		if f.ElementType == "POINT" {
			if _, already := e.Points[f.ElementID].LockedBy[target.ID]; !already {
				e.Points[f.ElementID].LockedBy[target.ID] = model.LockFlank
			}
		} else if f.ElementType == "SIGNAL" {
			e.Signals[f.ElementID].LockedRedBy[target.ID] = true
		}
	}
	e.lockLevelCrossings(target)

	if target.ExitBlockID != "" {
		blk := e.Blocks[target.ExitBlockID]
		blk.DirectionLock = target.Direction
		blk.LockedBy = target.ID
	}

	e.ActiveRoutes[target.ID] = &RouteRuntime{
		Route:           *target,
		Status:          RouteLocked,
		VisitedTracks:   make(map[string]bool),
		ClearedTracks:   make(map[string]bool),
		OverlapReleased: !target.Overlap.Required,
	}

	// Step 5: Signal Control
	e.recomputeSignalAspects()
	e.logEvent("ROUTE_SET", fmt.Sprintf("Route %s locked; signal %s -> %s", target.ID, target.EntrySignal, e.Signals[target.EntrySignal].Aspect))
	return model.CommandResult{
		Accepted: true,
		RouteID:  target.ID,
		Message:  fmt.Sprintf("Route %s set and locked (%s = %s)", target.ID, target.EntrySignal, e.Signals[target.EntrySignal].Aspect),
	}
}

func (e *Engine) checkPointsAvailability(reqs []model.PointReq) model.CommandResult {
	for _, pr := range reqs {
		pt, ok := e.Points[pr.PointID]
		if !ok {
			return model.CommandResult{Accepted: false, Code: model.RejectPointNotFound, Message: "Point not found"}
		}
		if pt.Faulted || pt.Position == model.PointFault {
			return model.CommandResult{Accepted: false, Code: model.RejectPointFault, Message: "Point faulted"}
		}
		if pt.Position != pr.Position {
			if len(pt.LockedBy) > 0 {
				return model.CommandResult{Accepted: false, Code: model.RejectPointLocked, Message: "Point locked"}
			}
			if e.isTrackOccupied(pt.Config.TrackID) {
				return model.CommandResult{Accepted: false, Code: model.RejectPointTrackOccupied, Message: "Point track occupied"}
			}
		}
	}
	return model.CommandResult{Accepted: true}
}

func (e *Engine) CancelRoute(routeID string) model.CommandResult {
	e.mu.Lock()
	defer e.mu.Unlock()

	rt, exists := e.ActiveRoutes[routeID]
	if !exists {
		return model.CommandResult{Accepted: false, Code: model.RejectRouteNotFound, Message: "Route not active"}
	}
	if rt.TrainEntered {
		return model.CommandResult{Accepted: false, Code: model.RejectTrainAlreadyInRoute, Message: "Train already in route", RouteID: routeID}
	}

	e.Signals[rt.Route.EntrySignal].Aspect = model.AspectRed
	appTrack := rt.Route.ApproachLocking.ApproachTrack
	timerSec := rt.Route.ApproachLocking.ReleaseTimerSec

	if appTrack != "" && timerSec > 0 && e.isTrackOccupied(appTrack) {
		rt.Status = RouteApproachReleasing
		rt.ApproachTimerRemaining = timerSec
		e.recomputeSignalAspects()
		e.logEvent("APPROACH_LOCK", fmt.Sprintf("Route %s held %.0fs (approach %s occupied)", routeID, timerSec, appTrack))
		return model.CommandResult{Accepted: true, RouteID: routeID, Message: fmt.Sprintf("Approach Locking active (%.0fs)", timerSec)}
	}

	e.releaseRouteInternal(routeID)
	e.recomputeSignalAspects()
	e.logEvent("ROUTE_CANCEL", fmt.Sprintf("Route %s cancelled immediately", routeID))
	return model.CommandResult{Accepted: true, RouteID: routeID, Message: "Route cancelled immediately"}
}

func (e *Engine) ThrowPointManual(pointID string, pos model.PointPosition) model.CommandResult {
	e.mu.Lock()
	defer e.mu.Unlock()

	pt, ok := e.Points[pointID]
	if !ok {
		return model.CommandResult{Accepted: false, Code: model.RejectPointNotFound, Message: "Point not found"}
	}
	if pt.Faulted {
		return model.CommandResult{Accepted: false, Code: model.RejectPointFault, Message: "Point faulted"}
	}
	if len(pt.LockedBy) > 0 {
		return model.CommandResult{Accepted: false, Code: model.RejectPointLocked, Message: "Point locked"}
	}
	if e.isTrackOccupied(pt.Config.TrackID) {
		return model.CommandResult{Accepted: false, Code: model.RejectPointTrackOccupied, Message: "Point track occupied"}
	}
	pt.Position = pos
	if pt.Config.CoupledWith != "" {
		if coupled, ok := e.Points[pt.Config.CoupledWith]; ok {
			coupled.Position = pos
		}
	}
	return model.CommandResult{Accepted: true, Message: fmt.Sprintf("Point %s -> %s", pointID, pos)}
}

func (e *Engine) SetTrackOccupancy(trackID string, occupied bool) error {
	e.mu.Lock()
	defer e.mu.Unlock()

	cur, ok := e.TrackStates[trackID]
	if !ok {
		return fmt.Errorf("track %s not found", trackID)
	}
	if cur == model.TrackFaultOccupied {
		return nil
	}
	if occupied {
		e.TrackStates[trackID] = model.TrackOccupied
		e.onTrackOccupied(trackID)
	} else {
		e.TrackStates[trackID] = model.TrackClear
		e.onTrackCleared(trackID)
	}
	e.recomputeSignalAspects()
	return nil
}

func (e *Engine) InjectTrackFault(trackID string, faulted bool) error {
	e.mu.Lock()
	defer e.mu.Unlock()

	if _, ok := e.TrackStates[trackID]; !ok {
		return fmt.Errorf("track %s not found", trackID)
	}
	if faulted {
		e.TrackStates[trackID] = model.TrackFaultOccupied
		e.logEvent("FAULT", fmt.Sprintf("Track %s FAULT injected (Fail-Safe OCCUPIED)", trackID))
		for _, rt := range e.ActiveRoutes {
			if contains(rt.Route.MainTracks, trackID) || contains(rt.Route.Overlap.TracksClear, trackID) {
				e.Signals[rt.Route.EntrySignal].Aspect = model.AspectRed
			}
		}
	} else {
		e.TrackStates[trackID] = model.TrackClear
		e.logEvent("FAULT_CLEAR", fmt.Sprintf("Track %s fault cleared", trackID))
	}
	e.recomputeSignalAspects()
	return nil
}

func (e *Engine) InjectPointFault(pointID string, faulted bool) error {
	e.mu.Lock()
	defer e.mu.Unlock()

	pt, ok := e.Points[pointID]
	if !ok {
		return fmt.Errorf("point %s not found", pointID)
	}
	pt.Faulted = faulted
	if faulted {
		pt.Position = model.PointFault
		e.logEvent("FAULT", fmt.Sprintf("Point %s FAULT injected", pointID))
		for _, rt := range e.ActiveRoutes {
			if isPointInList(rt.Route.PointsRequired, pointID) || isPointInList(rt.Route.Overlap.PointsRequired, pointID) {
				e.Signals[rt.Route.EntrySignal].Aspect = model.AspectRed
			}
		}
	} else {
		pt.Position = model.PointNormal
		e.logEvent("FAULT_CLEAR", fmt.Sprintf("Point %s restored", pointID))
	}
	e.recomputeSignalAspects()
	return nil
}

func (e *Engine) LockBlockExternal(blockID string, dir model.Direction, holderID string) model.CommandResult {
	e.mu.Lock()
	defer e.mu.Unlock()
	blk, ok := e.Blocks[blockID]
	if !ok {
		return model.CommandResult{Accepted: false, Code: model.RejectBlockNotFound, Message: "Block not found"}
	}
	if blk.DirectionLock != "" && blk.DirectionLock != dir {
		return model.CommandResult{Accepted: false, Code: model.RejectOpposingBlockLocked, Message: "Block locked opposing"}
	}
	for _, tid := range blk.Config.TrackSections {
		if e.isTrackOccupied(tid) {
			return model.CommandResult{Accepted: false, Code: model.RejectBlockOccupied, Message: "Block occupied"}
		}
	}
	blk.DirectionLock = dir
	blk.LockedBy = holderID
	e.recomputeSignalAspects()
	return model.CommandResult{Accepted: true, Message: "Block locked"}
}

func (e *Engine) ReleaseBlockExternal(blockID, holderID string) model.CommandResult {
	e.mu.Lock()
	defer e.mu.Unlock()
	blk, ok := e.Blocks[blockID]
	if !ok {
		return model.CommandResult{Accepted: false, Code: model.RejectBlockNotFound, Message: "Block not found"}
	}
	for _, tid := range blk.Config.TrackSections {
		if e.isTrackOccupied(tid) {
			return model.CommandResult{Accepted: false, Code: model.RejectBlockOccupied, Message: "Block occupied"}
		}
	}
	if blk.LockedBy == holderID {
		blk.DirectionLock = ""
		blk.LockedBy = ""
	}
	e.recomputeSignalAspects()
	return model.CommandResult{Accepted: true, Message: "Block released"}
}

func (e *Engine) Tick(dtSec float64) {
	e.mu.Lock()
	defer e.mu.Unlock()

	var toRelease []string
	for id, rt := range e.ActiveRoutes {
		if rt.Status == RouteApproachReleasing {
			rt.ApproachTimerRemaining -= dtSec
			if rt.ApproachTimerRemaining <= 0 {
				toRelease = append(toRelease, id)
				e.logEvent("APPROACH_EXPIRED", fmt.Sprintf("Approach timer expired; route %s released", id))
			}
		}
		if rt.OverlapTimerRemaining > 0 && !rt.OverlapReleased {
			rt.OverlapTimerRemaining -= dtSec
			if rt.OverlapTimerRemaining <= 0 {
				e.releaseOverlapLocks(rt)
				e.logEvent("OVERLAP_RELEASED", fmt.Sprintf("Delayed overlap released for %s", id))
				if e.allPrecedingTracksCleared(rt) {
					toRelease = append(toRelease, id)
				}
			}
		}
	}
	for _, id := range toRelease {
		e.releaseRouteInternal(id)
	}
	e.recomputeSignalAspects()
}

func (e *Engine) onTrackOccupied(trackID string) {
	for _, rt := range e.ActiveRoutes {
		if !contains(rt.Route.MainTracks, trackID) {
			continue
		}
		rt.VisitedTracks[trackID] = true
		if trackID == rt.Route.MainTracks[0] && !rt.TrainEntered {
			rt.TrainEntered = true
			rt.Status = RouteOccupied
			rt.ApproachTimerRemaining = 0
			e.Signals[rt.Route.EntrySignal].Aspect = model.AspectRed
			e.logEvent("ROUTE_HOLDING", fmt.Sprintf("Train entered %s (%s -> RED)", trackID, rt.Route.EntrySignal))
		}
	}
}

func (e *Engine) onTrackCleared(trackID string) {
	var completedRoutes []string
	for id, rt := range e.ActiveRoutes {
		if !rt.TrainEntered {
			continue
		}
		tracks := rt.Route.MainTracks
		idx := indexOf(tracks, trackID)
		if idx == -1 || !rt.VisitedTracks[trackID] {
			continue
		}
		if idx < len(tracks)-1 && rt.VisitedTracks[tracks[idx+1]] {
			rt.ClearedTracks[trackID] = true
			e.applySRRForTrack(rt, trackID)
			if e.allPrecedingTracksCleared(rt) && e.isTrackOccupied(tracks[len(tracks)-1]) {
				if rt.Route.Overlap.Required && !rt.OverlapReleased && rt.OverlapTimerRemaining == 0 {
					rt.OverlapTimerRemaining = 30.0
				} else if !rt.Route.Overlap.Required && rt.Route.ExitBlockID == "" {
					completedRoutes = append(completedRoutes, id)
				}
			}
		}
		if idx == len(tracks)-1 && e.allPrecedingTracksCleared(rt) {
			rt.ClearedTracks[trackID] = true
			completedRoutes = append(completedRoutes, id)
		}
	}
	for _, id := range completedRoutes {
		e.releaseRouteInternal(id)
	}

	for _, blk := range e.Blocks {
		if contains(blk.Config.TrackSections, trackID) && blk.DirectionLock != "" {
			allClear := true
			for _, btid := range blk.Config.TrackSections {
				if e.isTrackOccupied(btid) {
					allClear = false
					break
				}
			}
			if allClear {
				if _, stillActive := e.ActiveRoutes[blk.LockedBy]; !stillActive && len(blk.LockedBy) >= 2 && blk.LockedBy[:2] == "R_" {
					blk.DirectionLock = ""
					blk.LockedBy = ""
				}
			}
		}
	}
}

func (e *Engine) applySRRForTrack(rt *RouteRuntime, clearedTrackID string) {
	for _, grp := range rt.Route.SRRGroups {
		if grp.TrackID != clearedTrackID {
			continue
		}
		for _, pid := range grp.UnlockPoints {
			if e.isPointNeededForRemainingFlank(rt, pid) {
				continue
			}
			if pt, ok := e.Points[pid]; ok {
				delete(pt.LockedBy, rt.Route.ID)
				e.logEvent("SRR", fmt.Sprintf("SRR unlocked %s after %s cleared", pid, clearedTrackID))
			}
			for _, f := range rt.Route.FlankProtection {
				if f.ElementType == "SIGNAL" && f.ProtectedBy == pid && !e.isFlankSignalNeededByRemaining(rt, f.ElementID, pid) {
					delete(e.Signals[f.ElementID].LockedRedBy, rt.Route.ID)
				}
			}
		}
	}
}

func (e *Engine) isPointNeededForRemainingFlank(rt *RouteRuntime, pointID string) bool {
	for _, f := range rt.Route.FlankProtection {
		if f.ElementType == "POINT" && f.ElementID == pointID {
			return true
		}
	}
	return false
}

func (e *Engine) isFlankSignalNeededByRemaining(rt *RouteRuntime, sigID, releasedPointID string) bool {
	for _, f := range rt.Route.FlankProtection {
		if f.ElementType == "SIGNAL" && f.ElementID == sigID && f.ProtectedBy != releasedPointID {
			return true
		}
	}
	return false
}

func (e *Engine) releaseOverlapLocks(rt *RouteRuntime) {
	rt.OverlapReleased = true
	for _, pr := range rt.Route.Overlap.PointsRequired {
		if pt, ok := e.Points[pr.PointID]; ok && pt.LockedBy[rt.Route.ID] == model.LockOverlap {
			delete(pt.LockedBy, rt.Route.ID)
		}
	}
	for _, f := range rt.Route.FlankProtection {
		if isPointInList(rt.Route.Overlap.PointsRequired, f.ProtectedBy) && !isPointInList(rt.Route.PointsRequired, f.ProtectedBy) {
			if f.ElementType == "POINT" {
				delete(e.Points[f.ElementID].LockedBy, rt.Route.ID)
			} else if f.ElementType == "SIGNAL" {
				delete(e.Signals[f.ElementID].LockedRedBy, rt.Route.ID)
			}
		}
	}
}

func (e *Engine) releaseRouteInternal(routeID string) {
	rt, exists := e.ActiveRoutes[routeID]
	if !exists {
		return
	}
	for _, pt := range e.Points {
		delete(pt.LockedBy, routeID)
	}
	for _, sig := range e.Signals {
		delete(sig.LockedRedBy, routeID)
	}
	e.unlockLevelCrossings(routeID)
	e.Signals[rt.Route.EntrySignal].Aspect = model.AspectRed

	if rt.Route.ExitBlockID != "" {
		if blk, ok := e.Blocks[rt.Route.ExitBlockID]; ok && blk.LockedBy == routeID {
			blockClear := true
			for _, btid := range blk.Config.TrackSections {
				if e.isTrackOccupied(btid) {
					blockClear = false
					break
				}
			}
			if blockClear {
				blk.DirectionLock = ""
				blk.LockedBy = ""
			}
		}
	}
	delete(e.ActiveRoutes, routeID)
}

func (e *Engine) recomputeSignalAspects() {
	e.recomputeAllAspectsV2()
}

func (e *Engine) anyProtectedTrackFaulted(rt *RouteRuntime) bool {
	for i, tid := range rt.Route.MainTracks {
		if i == len(rt.Route.MainTracks)-1 && rt.Route.DestAllowOccupied {
			continue
		}
		if e.TrackStates[tid] == model.TrackFaultOccupied {
			return true
		}
	}
	if rt.Route.Overlap.Required && !rt.OverlapReleased {
		for _, tid := range rt.Route.Overlap.TracksClear {
			if e.TrackStates[tid] == model.TrackFaultOccupied {
				return true
			}
		}
	}
	return false
}

func (e *Engine) allPrecedingTracksCleared(rt *RouteRuntime) bool {
	for i := 0; i < len(rt.Route.MainTracks)-1; i++ {
		if !rt.ClearedTracks[rt.Route.MainTracks[i]] {
			return false
		}
	}
	return true
}

func (e *Engine) isTrackOccupied(trackID string) bool {
	ts, ok := e.TrackStates[trackID]
	if !ok {
		return true
	}
	return ts.IsOccupied()
}

func (e *Engine) GetSignalAspect(sigID string) model.SignalAspect {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if s, ok := e.Signals[sigID]; ok {
		return s.Aspect
	}
	return model.AspectRed
}

func (e *Engine) GetPointPosition(pointID string) model.PointPosition {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if p, ok := e.Points[pointID]; ok {
		return p.Position
	}
	return model.PointFault
}

func (e *Engine) IsTrackFree(trackID string) bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return !e.isTrackOccupied(trackID)
}

func (e *Engine) Snapshot() EngineSnapshot {
	e.mu.RLock()
	defer e.mu.RUnlock()

	tracks := make(map[string]model.TrackState, len(e.TrackStates))
	for k, v := range e.TrackStates {
		tracks[k] = v
	}
	points := make(map[string]PointSnapshot, len(e.Points))
	for id, p := range e.Points {
		locks := make([]string, 0, len(p.LockedBy))
		for rID := range p.LockedBy {
			locks = append(locks, rID)
		}
		points[id] = PointSnapshot{ID: id, TrackID: p.Config.TrackID, Position: p.Position, LockedBy: locks, Faulted: p.Faulted}
	}
	signals := make(map[string]SignalSnapshot, len(e.Signals))
	for id, s := range e.Signals {
		locks := make([]string, 0, len(s.LockedRedBy))
		for rID := range s.LockedRedBy {
			locks = append(locks, rID)
		}
		signals[id] = SignalSnapshot{ID: id, Type: s.Config.Type, Direction: s.Config.Direction, Aspect: s.Aspect, Indicator: s.Indicator, LockedRedBy: locks}
	}
	blocks := make(map[string]BlockSnapshot, len(e.Blocks))
	for id, b := range e.Blocks {
		blocks[id] = BlockSnapshot{ID: id, SingleTrack: b.Config.SingleTrack, DirectionLock: b.DirectionLock, LockedBy: b.LockedBy}
	}
	lxs := make(map[string]LevelCrossingSnapshot, len(e.LevelCrossings))
	for id, lx := range e.LevelCrossings {
		locks := make([]string, 0, len(lx.LockedBy))
		for rID := range lx.LockedBy {
			locks = append(locks, rID)
		}
		lxs[id] = LevelCrossingSnapshot{ID: id, Name: lx.Config.Name, TrackID: lx.Config.TrackID, State: lx.State, LockedBy: locks, Faulted: lx.Faulted}
	}
	routes := make([]ActiveRouteSnapshot, 0, len(e.ActiveRoutes))
	for _, rt := range e.ActiveRoutes {
		ovl := rt.Route.Overlap.TracksClear
		if rt.OverlapReleased {
			ovl = []string{}
		}
		routes = append(routes, ActiveRouteSnapshot{
			RouteID: rt.Route.ID, EntrySignal: rt.Route.EntrySignal, ExitSignal: rt.Route.ExitSignal,
			MovementClass: string(rt.Route.MovementClass), Status: rt.Status, TrainEntered: rt.TrainEntered,
			ApproachTimerRemaining: rt.ApproachTimerRemaining, OverlapTimerRemaining: rt.OverlapTimerRemaining,
			MainTracks: rt.Route.MainTracks, OverlapTracks: ovl,
		})
	}
	queue := make([]model.QueuedRoute, len(e.RouteQueue))
	copy(queue, e.RouteQueue)

	start := 0
	if len(e.AuditLog) > 40 {
		start = len(e.AuditLog) - 40
	}
	audit := make([]model.AuditEvent, len(e.AuditLog)-start)
	copy(audit, e.AuditLog[start:])

	return EngineSnapshot{
		SignalingSystem: e.Network.SignalingSystem,
		TrackStates:     tracks,
		Points:          points,
		Signals:         signals,
		Blocks:          blocks,
		LevelCrossings:  lxs,
		ActiveRoutes:    routes,
		RouteQueue:      queue,
		AuditLog:        audit,
	}
}

func contains(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

func indexOf(list []string, target string) int {
	for i, item := range list {
		if item == target {
			return i
		}
	}
	return -1
}

func isPointInList(list []model.PointReq, pid string) bool {
	for _, p := range list {
		if p.PointID == pid {
			return true
		}
	}
	return false
}
