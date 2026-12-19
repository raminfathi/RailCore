package interlocking_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/compiler"
	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
)

func loadTestEngine(t *testing.T) (*interlocking.Engine, *model.ControlTable) {
	t.Helper()
	scenarioPath := filepath.Join("..", "..", "..", "..", "scenarios", "single_station_3track.json")
	raw, err := os.ReadFile(scenarioPath)
	if err != nil {
		t.Fatalf("failed to read scenario %s: %v", scenarioPath, err)
	}
	var net model.Network
	if err := json.Unmarshal(raw, &net); err != nil {
		t.Fatalf("failed to unmarshal scenario: %v", err)
	}
	ct, err := compiler.CompileNetwork(&net)
	if err != nil {
		t.Fatalf("CompileNetwork failed: %v", err)
	}
	return interlocking.NewEngine(&net, ct), ct
}

func Test01_ControlTableAutoGenerationAndFlankProtection(t *testing.T) {
	_, ct := loadTestEngine(t)

	if len(ct.Routes) < 12 {
		t.Fatalf("expected at least 12 auto-generated routes, got %d", len(ct.Routes))
	}

	// Verify Eastbound Main Departure (S_E1 -> S_BLK_E_EXIT) automatically discovered
	// Priority-1 Flank Protection (P103=REVERSE) and Priority-2 (S_E2=RED)
	var foundDep *model.Route
	for i := range ct.Routes {
		if ct.Routes[i].ID == "R_S_E1_TO_S_BLK_E_EXIT_MAIN" {
			foundDep = &ct.Routes[i]
			break
		}
	}
	if foundDep == nil {
		t.Fatalf("R_S_E1_TO_S_BLK_E_EXIT_MAIN not auto-generated")
	}

	hasP103Flank := false
	hasSE2Flank := false
	for _, f := range foundDep.FlankProtection {
		if f.ElementType == "POINT" && f.ElementID == "P103" && f.RequiredState == "REVERSE" && f.Priority == 1 {
			hasP103Flank = true
		}
		if f.ElementType == "SIGNAL" && f.ElementID == "S_E2" && f.RequiredState == "RED" && f.Priority == 2 {
			hasSE2Flank = true
		}
	}
	if !hasP103Flank || !hasSE2Flank {
		t.Fatalf("expected P103=REVERSE (P1) and S_E2=RED (P2) flank protection, got: %+v", foundDep.FlankProtection)
	}
}

func Test02_ZeroHeadOnCollisionInSingleTrackBlock(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// Adjacent Station C locks single-track block BLK_E WESTBOUND (train approaching Station B)
	resLock := eng.LockBlockExternal("BLK_E", model.DirWestbound, "ST_C_DISPATCH")
	if !resLock.Accepted {
		t.Fatalf("expected ST_C block lock to succeed, got %+v", resLock)
	}

	// Station B attempts to dispatch Eastbound train from Track 1 into BLK_E -> MUST BE REJECTED!
	resDep := eng.CallRoute("S_E1", "S_BLK_E_EXIT", model.ClassMain)
	if resDep.Accepted || resDep.Code != model.RejectOpposingBlockLocked {
		t.Fatalf("VITAL VIOLATION: head-on dispatch into single-track block was not rejected with %s; got %+v",
			model.RejectOpposingBlockLocked, resDep)
	}
}

func Test03_SimultaneousOpposingArrivalsConflictVsSafeSimultaneousDepartures(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// 1. Simultaneous opposing arrivals (West->Track2 & East->Track1) conflict on P101 overlap -> MUST REJECT!
	r1 := eng.CallRoute("S_H_W", "S_E2", model.ClassMain)
	if !r1.Accepted {
		t.Fatalf("expected S_H_W -> S_E2 to succeed: %+v", r1)
	}
	r2 := eng.CallRoute("S_H_E", "S_W1", model.ClassMain)
	if r2.Accepted || r2.Code != model.RejectConflictingRoute {
		t.Fatalf("expected opposing arrival S_H_E -> S_W1 to be rejected due to P101 overlap conflict, got %+v", r2)
	}

	// Cancel r1 (approach clear -> immediate release)
	if c := eng.CancelRoute(r1.RouteID); !c.Accepted {
		t.Fatalf("cancel failed: %+v", c)
	}

	// 2. Simultaneous opposing departures (Track1->East Block & Track2->West Block) are 100% independent -> ALLOWED!
	d1 := eng.CallRoute("S_E1", "S_BLK_E_EXIT", model.ClassMain)
	d2 := eng.CallRoute("S_W2", "S_BLK_W_EXIT", model.ClassMain)
	if !d1.Accepted || !d2.Accepted {
		t.Fatalf("expected independent simultaneous departures to succeed: d1=%+v, d2=%+v", d1, d2)
	}
}

func Test04_TrackLockingPreventsPointThrowUnderTrain(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// Train occupies point track TC_P101
	_ = eng.SetTrackOccupancy("TC_P101", true)

	// Attempt to manually throw P101 -> MUST BE REJECTED (Track Locking)
	res := eng.ThrowPointManual("P101", model.PointReverse)
	if res.Accepted || res.Code != model.RejectPointTrackOccupied {
		t.Fatalf("VITAL VIOLATION: point thrown while track occupied! got %+v", res)
	}
}

func Test05_FailSafeTrackCircuitFaultDropsSignalAndBlocksRoute(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// Set Main arrival into Track 1
	r := eng.CallRoute("S_H_W", "S_E1", model.ClassMain)
	if !r.Accepted || eng.Signals["S_H_W"].Aspect != model.AspectYellow {
		t.Fatalf("expected S_H_W=YELLOW, got %s (%+v)", eng.Signals["S_H_W"].Aspect, r)
	}

	// Broken rail / power loss on TC_M1 -> Fail-Safe drops S_H_W to RED immediately!
	_ = eng.InjectTrackFault("TC_M1", true)
	if eng.Signals["S_H_W"].Aspect != model.AspectRed {
		t.Fatalf("VITAL VIOLATION: signal did not drop to RED on track fault! aspect=%s", eng.Signals["S_H_W"].Aspect)
	}

	// Cancel and retry -> route must be rejected while TC_M1 is faulted
	_ = eng.CancelRoute(r.RouteID)
	rRetry := eng.CallRoute("S_H_W", "S_E1", model.ClassMain)
	if rRetry.Accepted || rRetry.Code != model.RejectTrackOccupied {
		t.Fatalf("expected faulted track to reject new route, got %+v", rRetry)
	}
}

func Test06_FlankProtectionEnforcedOnMainDeparture(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// Lock Main Eastbound departure from Track 1 -> sets & locks P103=REVERSE and S_E2=RED
	r := eng.CallRoute("S_E1", "S_BLK_E_EXIT", model.ClassMain)
	if !r.Accepted {
		t.Fatalf("expected departure route to succeed: %+v", r)
	}
	if eng.Points["P103"].Position != model.PointReverse {
		t.Fatalf("expected flank point P103 to be auto-thrown to REVERSE, got %s", eng.Points["P103"].Position)
	}

	// Manual attempt to move flank point P103 back to NORMAL -> MUST BE REJECTED!
	pm := eng.ThrowPointManual("P103", model.PointNormal)
	if pm.Accepted || pm.Code != model.RejectPointLocked {
		t.Fatalf("VITAL VIOLATION: flank point P103 was moved while protecting main route! got %+v", pm)
	}

	// Shunt from S_E2 into Siding 3 while S_E2 is locked RED as flank -> MUST BE REJECTED!
	sh := eng.CallRoute("S_E2", "S_BUF_S3", model.ClassShunt)
	if sh.Accepted {
		t.Fatalf("VITAL VIOLATION: flank-locked signal S_E2 cleared for shunt! got %+v", sh)
	}
}

func Test07_ApproachLocking60sTimerWhenTrainApproaching(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// Train is on Approach Track TC_APP_W
	_ = eng.SetTrackOccupancy("TC_APP_W", true)

	r := eng.CallRoute("S_H_W", "S_E1", model.ClassMain)
	if !r.Accepted {
		t.Fatalf("expected route to lock: %+v", r)
	}

	// Operator cancels route while train is approaching
	c := eng.CancelRoute(r.RouteID)
	if !c.Accepted {
		t.Fatalf("cancel should initiate approach locking: %+v", c)
	}

	// Signal must be RED immediately, but P101 must STAY LOCKED for 60s!
	if eng.Signals["S_H_W"].Aspect != model.AspectRed {
		t.Fatalf("signal must drop to RED immediately on cancel")
	}
	if len(eng.Points["P101"].LockedBy) == 0 {
		t.Fatalf("VITAL VIOLATION: P101 released immediately despite train on approach track!")
	}

	// Advance 30s -> still locked
	eng.Tick(30.0)
	if len(eng.Points["P101"].LockedBy) == 0 {
		t.Fatalf("P101 released too early (30s < 60s)")
	}

	// Advance another 30s (total 60s) -> approach lock expires and releases P101
	eng.Tick(30.0)
	if len(eng.Points["P101"].LockedBy) != 0 {
		t.Fatalf("expected P101 to release after 60s approach timer expired")
	}
}

func Test08_RouteHoldingAndSectionalRouteRelease_SRR(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// Set arrival into Track 1 (S_H_W -> S_E1): tracks [TC_P101, TC_M1], overlap [TC_P102]
	r := eng.CallRoute("S_H_W", "S_E1", model.ClassMain)
	if !r.Accepted {
		t.Fatalf("route failed: %+v", r)
	}

	// Train enters TC_P101 -> Signal drops to RED, Route Holding blocks cancel!
	_ = eng.SetTrackOccupancy("TC_P101", true)
	if eng.Signals["S_H_W"].Aspect != model.AspectRed {
		t.Fatalf("expected S_H_W=RED upon train entry")
	}
	if c := eng.CancelRoute(r.RouteID); c.Accepted || c.Code != model.RejectTrainAlreadyInRoute {
		t.Fatalf("VITAL VIOLATION: route cancelled while train inside! got %+v", c)
	}

	// Front of train enters TC_M1, then rear clears TC_P101 -> SRR unlocks P101 progressively!
	_ = eng.SetTrackOccupancy("TC_M1", true)
	_ = eng.SetTrackOccupancy("TC_P101", false)

	if len(eng.Points["P101"].LockedBy) != 0 {
		t.Fatalf("expected SRR to unlock P101 after TC_P101 cleared and TC_M1 occupied")
	}
	// Meanwhile overlap point P102 MUST STILL BE LOCKED until delayed overlap release expires!
	if len(eng.Points["P102"].LockedBy) == 0 {
		t.Fatalf("expected overlap point P102 to remain locked until train settles")
	}

	// After 30s overlap timer, P102 unlocks cleanly while TC_M1 remains occupied
	eng.Tick(30.0)
	if len(eng.Points["P102"].LockedBy) != 0 {
		t.Fatalf("expected overlap point P102 to release after 30s")
	}
}

func Test09_ThreeAspectCascadingYellowToGreen(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// 1. Set arrival S_H_W -> S_E1 while S_E1 is RED => S_H_W must show YELLOW (Caution)
	rArr := eng.CallRoute("S_H_W", "S_E1", model.ClassMain)
	if !rArr.Accepted || eng.Signals["S_H_W"].Aspect != model.AspectYellow {
		t.Fatalf("expected S_H_W=YELLOW, got %s (%+v)", eng.Signals["S_H_W"].Aspect, rArr)
	}

	// 2. Chain through-route departure S_E1 -> S_BLK_E_EXIT => S_E1 turns GREEN and S_H_W upgrades to GREEN!
	rDep := eng.CallRoute("S_E1", "S_BLK_E_EXIT", model.ClassMain)
	if !rDep.Accepted {
		t.Fatalf("expected chained through-route departure S_E1 -> S_BLK_E_EXIT to succeed, got %+v", rDep)
	}
	if eng.Signals["S_E1"].Aspect != model.AspectGreen {
		t.Fatalf("expected S_E1=GREEN, got %s", eng.Signals["S_E1"].Aspect)
	}
	if eng.Signals["S_H_W"].Aspect != model.AspectGreen {
		t.Fatalf("expected S_H_W to cascade from YELLOW to GREEN, got %s", eng.Signals["S_H_W"].Aspect)
	}
}
func Test10_CallingOnAndShuntIntoOccupiedTrackAllowed(t *testing.T) {
	eng, _ := loadTestEngine(t)

	// Track 1 is occupied by stationary wagons
	_ = eng.SetTrackOccupancy("TC_M1", true)

	// MAIN route into occupied TC_M1 MUST BE REJECTED
	rMain := eng.CallRoute("S_H_W", "S_E1", model.ClassMain)
	if rMain.Accepted || rMain.Code != model.RejectTrackOccupied {
		t.Fatalf("MAIN route must reject occupied destination track")
	}

	// CALLING-ON route into occupied TC_M1 MUST BE ALLOWED (no overlap required)
	rCO := eng.CallRoute("S_H_W", "S_E1", model.ClassCallingOn)
	if !rCO.Accepted || eng.Signals["S_H_W"].Aspect != model.AspectCallingOn {
		t.Fatalf("expected CALLING_ON route to succeed into occupied TC_M1, got %+v", rCO)
	}
	_ = eng.CancelRoute(rCO.RouteID)

	// SHUNT route from S_E2 into occupied Siding TC_S3 MUST BE ALLOWED
	_ = eng.SetTrackOccupancy("TC_S3", true)
	rShunt := eng.CallRoute("S_E2", "S_BUF_S3", model.ClassShunt)
	if !rShunt.Accepted || eng.Signals["S_E2"].Aspect != model.AspectShuntProceed {
		t.Fatalf("expected SHUNT route into occupied siding TC_S3 to succeed, got %+v", rShunt)
	}
}
