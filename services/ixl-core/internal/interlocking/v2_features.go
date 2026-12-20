package interlocking

import (
	"fmt"
	"time"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
)

type LevelCrossingRuntime struct {
	Config   model.LevelCrossing
	State    model.GateState
	LockedBy map[string]bool
	Faulted  bool
}

type LevelCrossingSnapshot struct {
	ID       string          `json:"id"`
	Name     string          `json:"name"`
	TrackID  string          `json:"track_id"`
	State    model.GateState `json:"state"`
	LockedBy []string        `json:"locked_by"`
	Faulted  bool            `json:"faulted"`
}

func (e *Engine) initV2State() {
	e.LevelCrossings = make(map[string]*LevelCrossingRuntime)
	e.RouteQueue = []model.QueuedRoute{}
	for _, st := range e.Network.Stations {
		for _, lx := range st.LevelCrossings {
			e.LevelCrossings[lx.ID] = &LevelCrossingRuntime{
				Config:   lx,
				State:    model.GateOpen,
				LockedBy: make(map[string]bool),
			}
		}
	}
	e.recomputeSignalAspects()
}

// SetSignalingSystem switches live between THREE_ASPECT and FOUR_ASPECT cascading.
func (e *Engine) SetSignalingSystem(sys string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if sys != "THREE_ASPECT" && sys != "FOUR_ASPECT" && sys != "TWO_ASPECT" {
		return fmt.Errorf("unsupported signaling system: %s", sys)
	}
	e.Network.SignalingSystem = sys
	e.logEvent("SIGNALING_MODE", fmt.Sprintf("Signaling mode switched to %s", sys))
	e.recomputeSignalAspects()
	return nil
}

// InjectLevelCrossingFault simulates barrier/gate failure (FAULT_OPEN -> Fail-Safe RED!).
func (e *Engine) InjectLevelCrossingFault(lxID string, faulted bool) error {
	e.mu.Lock()
	defer e.mu.Unlock()

	lx, ok := e.LevelCrossings[lxID]
	if !ok {
		return fmt.Errorf("level crossing %s not found", lxID)
	}
	lx.Faulted = faulted
	if faulted {
		lx.State = model.GateFaultOpen
		e.logEvent("FAULT", fmt.Sprintf("Level Crossing %s FAULT_OPEN injected (Fail-Safe RED)", lxID))
		for _, rt := range e.ActiveRoutes {
			if contains(rt.Route.LevelCrossingsClosed, lxID) {
				e.Signals[rt.Route.EntrySignal].Aspect = model.AspectRed
			}
		}
	} else {
		if len(lx.LockedBy) > 0 {
			lx.State = model.GateClosedLocked
		} else {
			lx.State = model.GateOpen
		}
		e.logEvent("FAULT_CLEAR", fmt.Sprintf("Level Crossing %s restored", lxID))
	}
	e.recomputeSignalAspects()
	return nil
}

// QueueRoute adds a route to the stacking queue (Slide 30) and attempts immediate Vital execution.
func (e *Engine) QueueRoute(entrySignal, exitSignal string, class model.MovementClass) model.CommandResult {
	// First try immediate execution via Vital IXL
	res := e.CallRoute(entrySignal, exitSignal, class)
	if res.Accepted {
		return res
	}
	if res.Code == model.RejectRouteNotFound || res.Code == model.RejectRouteAlreadyActive {
		return res
	}

	e.mu.Lock()
	defer e.mu.Unlock()

	qID := fmt.Sprintf("Q_%s_TO_%s_%s", entrySignal, exitSignal, class)
	for _, q := range e.RouteQueue {
		if q.QueueID == qID {
			return model.CommandResult{Accepted: true, RouteID: qID, Message: "Route already queued"}
		}
	}
	e.RouteQueue = append(e.RouteQueue, model.QueuedRoute{
		QueueID:       qID,
		EntrySignal:   entrySignal,
		ExitSignal:    exitSignal,
		MovementClass: class,
		QueuedAt:      time.Now().UTC(),
	})
	e.logEvent("ROUTE_QUEUED", fmt.Sprintf("Queued %s -> %s (%s) waiting for clearance", entrySignal, exitSignal, class))
	return model.CommandResult{
		Accepted: true,
		RouteID:  qID,
		Message:  fmt.Sprintf("Route queued (%s): will auto-set once conflict clears", qID),
	}
}

func (e *Engine) CancelQueuedRoute(queueID string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	for i, q := range e.RouteQueue {
		if q.QueueID == queueID {
			e.RouteQueue = append(e.RouteQueue[:i], e.RouteQueue[i+1:]...)
			return true
		}
	}
	return false
}

// ProcessRouteQueue tries to execute queued routes safely through Vital CallRoute.
func (e *Engine) ProcessRouteQueue() {
	e.mu.RLock()
	if len(e.RouteQueue) == 0 {
		e.mu.RUnlock()
		return
	}
	pending := append([]model.QueuedRoute{}, e.RouteQueue...)
	e.mu.RUnlock()

	for _, q := range pending {
		res := e.CallRoute(q.EntrySignal, q.ExitSignal, q.MovementClass)
		if res.Accepted {
			e.CancelQueuedRoute(q.QueueID)
		}
	}
}

// checkLevelCrossingsForRoute validates all LX gates along route (IUST p.81 Rule #4).
func (e *Engine) checkLevelCrossingsForRoute(route *model.Route) model.CommandResult {
	for _, lxID := range route.LevelCrossingsClosed {
		lx, ok := e.LevelCrossings[lxID]
		if !ok {
			continue
		}
		if lx.Faulted || lx.State == model.GateFaultOpen {
			return model.CommandResult{
				Accepted: false,
				Code:     model.RejectLevelCrossingFault,
				Message:  fmt.Sprintf("Level crossing %s gate faulted OPEN", lxID),
				RouteID:  route.ID,
			}
		}
	}
	return model.CommandResult{Accepted: true}
}

func (e *Engine) lockLevelCrossings(route *model.Route) {
	for _, lxID := range route.LevelCrossingsClosed {
		if lx, ok := e.LevelCrossings[lxID]; ok {
			lx.LockedBy[route.ID] = true
			if !lx.Faulted {
				lx.State = model.GateClosedLocked
			}
		}
	}
}

func (e *Engine) unlockLevelCrossings(routeID string) {
	for _, lx := range e.LevelCrossings {
		delete(lx.LockedBy, routeID)
		if len(lx.LockedBy) == 0 && !lx.Faulted {
			lx.State = model.GateOpen
		}
	}
}

func (e *Engine) anyRouteLXFaulted(rt *RouteRuntime) bool {
	for _, lxID := range rt.Route.LevelCrossingsClosed {
		if lx, ok := e.LevelCrossings[lxID]; ok && (lx.Faulted || lx.State == model.GateFaultOpen) {
			return true
		}
	}
	return false
}

// computeRouteIndicator returns DIVERGE (feather lit) if any facing point in the route is REVERSE.
func computeRouteIndicator(r model.Route) model.RouteIndicator {
	for _, p := range r.PointsRequired {
		if p.Facing && p.Position == model.PointReverse {
			return model.IndicatorDiverge
		}
	}
	return model.IndicatorStraight
}

// recomputeAllAspectsV2 computes authentic 3-Aspect & 4-Aspect (Double Yellow) cascading
// across both Controlled Station Signals and Automatic Block Signals (ABS / APB).
func (e *Engine) recomputeAllAspectsV2() {
	isFourAspect := e.Network.SignalingSystem == "FOUR_ASPECT"

	// 1. Reset all signals to Fail-Safe RED and IndicatorNone
	for _, sig := range e.Signals {
		sig.Aspect = model.AspectRed
		sig.Indicator = model.IndicatorNone
	}

	// Build helper: signal guarding exit from (direction, approachTrack)
	sigAtExit := make(map[string]*SignalRuntime)
	trackByID := make(map[string]model.TrackSection)
	for _, st := range e.Network.Stations {
		for _, t := range st.Tracks {
			trackByID[t.ID] = t
		}
	}
	for _, sig := range e.Signals {
		k := fmt.Sprintf("%s:%s", sig.Config.Direction, sig.Config.ApproachTrack)
		sigAtExit[k] = sig
	}

	// 2. Initial pass for Active Controlled Station Routes
	for _, rt := range e.ActiveRoutes {
		if rt.Status != RouteLocked || rt.TrainEntered {
			continue
		}
		if e.anyProtectedTrackFaulted(rt) || e.anyRouteLXFaulted(rt) {
			continue
		}
		es := e.Signals[rt.Route.EntrySignal]
		es.Indicator = computeRouteIndicator(rt.Route)

		switch rt.Route.MovementClass {
		case model.ClassCallingOn:
			es.Aspect = model.AspectCallingOn
		case model.ClassShunt:
			es.Aspect = model.AspectShuntProceed
		case model.ClassMain, model.ClassWarning:
			exitSig := e.Signals[rt.Route.ExitSignal]
			if exitSig.Config.Type == model.SignalBlockBoundary {
				es.Aspect = model.AspectGreen
			} else {
				es.Aspect = model.AspectYellow
			}
		}
	}

	// 3. Multi-pass cascading for ABS (Automatic Block Signals) & Controlled Signals (3 iterations covers full block chain!)
	for pass := 0; pass < 4; pass++ {
		// 3a. Evaluate Automatic Block Signals (ABS / APB)
		for _, sig := range e.Signals {
			if sig.Config.Type != model.SignalAutomaticBlock {
				continue
			}
			// APB opposing direction tumble-down on single-track block
			if blk, ok := e.Blocks[sig.Config.BlockID]; ok && blk.Config.SingleTrack {
				if blk.DirectionLock != "" && blk.DirectionLock != sig.Config.Direction {
					sig.Aspect = model.AspectRed
					continue
				}
			}
			// Protected track occupied/faulted -> RED
			if e.isTrackOccupied(sig.Config.ProtectedTrack) {
				sig.Aspect = model.AspectRed
				continue
			}
			// Find next signal ahead in same direction (at end of ProtectedTrack, or one track past if approach)
			nextSig := e.findNextSignalAhead(sig.Config.ProtectedTrack, sig.Config.Direction, sigAtExit, trackByID)
			if nextSig == nil {
				sig.Aspect = model.AspectGreen
				continue
			}
			sig.Aspect = cascadeAspect(nextSig.Aspect, isFourAspect)
		}

		// 3b. Cascade Controlled Station Signals based on next signal aspect
		for _, rt := range e.ActiveRoutes {
			if rt.Status != RouteLocked || rt.TrainEntered || rt.Route.MovementClass != model.ClassMain {
				continue
			}
			if e.anyProtectedTrackFaulted(rt) || e.anyRouteLXFaulted(rt) {
				continue
			}
			es := e.Signals[rt.Route.EntrySignal]
			exitSig := e.Signals[rt.Route.ExitSignal]
			if exitSig.Config.Type == model.SignalBlockBoundary {
				// Look into the first ABS signal inside the interstation block!
				nextSig := e.findNextSignalAhead(exitSig.Config.ProtectedTrack, rt.Route.Direction, sigAtExit, trackByID)
				if nextSig == nil {
					es.Aspect = model.AspectGreen
				} else {
					es.Aspect = cascadeAspect(nextSig.Aspect, isFourAspect)
				}
			} else {
				es.Aspect = cascadeAspect(exitSig.Aspect, isFourAspect)
			}
		}
	}
}

func (e *Engine) findNextSignalAhead(
	trackID string,
	dir model.Direction,
	sigAtExit map[string]*SignalRuntime,
	trackByID map[string]model.TrackSection,
) *SignalRuntime {
	cur := trackID
	for hop := 0; hop < 2 && cur != ""; hop++ {
		k := fmt.Sprintf("%s:%s", dir, cur)
		if s, ok := sigAtExit[k]; ok && s.Config.Type != model.SignalBlockBoundary {
			return s
		}
		ts, ok := trackByID[cur]
		if !ok {
			break
		}
		if dir == model.DirEastbound {
			cur = ts.EastTrack
		} else {
			cur = ts.WestTrack
		}
	}
	return nil
}

func cascadeAspect(nextAspect model.SignalAspect, fourAspect bool) model.SignalAspect {
	switch nextAspect {
	case model.AspectRed:
		return model.AspectYellow
	case model.AspectYellow:
		if fourAspect {
			return model.AspectDoubleYellow
		}
		return model.AspectGreen
	case model.AspectDoubleYellow, model.AspectGreen:
		return model.AspectGreen
	default:
		return model.AspectYellow
	}
}
