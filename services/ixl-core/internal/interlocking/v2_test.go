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

func loadCorridorEngine(t *testing.T) *interlocking.Engine {
	t.Helper()
	p := filepath.Join("..", "..", "..", "..", "scenarios", "corridor_3stations_ir.json")
	raw, err := os.ReadFile(p)
	if err != nil {
		t.Fatalf("read corridor: %v", err)
	}
	var net model.Network
	if err := json.Unmarshal(raw, &net); err != nil {
		t.Fatalf("parse corridor: %v", err)
	}
	ct, err := compiler.CompileNetwork(&net)
	if err != nil {
		t.Fatalf("compile corridor: %v", err)
	}
	return interlocking.NewEngine(&net, ct)
}

func TestV2_ABSThreeAndFourAspectCascading(t *testing.T) {
	eng := loadCorridorEngine(t)

	// 1. THREE_ASPECT: S_B_H_W=RED -> S_BLK_A_B_2_E=YELLOW -> S_BLK_A_B_1_E=GREEN!
	if err := eng.SetSignalingSystem("THREE_ASPECT"); err != nil {
		t.Fatalf("SetSignalingSystem failed: %v", err)
	}
	if got := eng.GetSignalAspect("S_BLK_A_B_2_E"); got != model.AspectYellow {
		t.Fatalf("expected S_BLK_A_B_2_E=YELLOW approaching RED Home, got %s", got)
	}
	if got := eng.GetSignalAspect("S_BLK_A_B_1_E"); got != model.AspectGreen {
		t.Fatalf("expected S_BLK_A_B_1_E=GREEN in 3-aspect free block, got %s", got)
	}

	// 2. FOUR_ASPECT: behind YELLOW S_BLK_A_B_2_E -> S_BLK_A_B_1_E becomes DOUBLE_YELLOW!
	if err := eng.SetSignalingSystem("FOUR_ASPECT"); err != nil {
		t.Fatalf("SetSignalingSystem failed: %v", err)
	}
	if got := eng.GetSignalAspect("S_BLK_A_B_1_E"); got != model.AspectDoubleYellow {
		t.Fatalf("expected S_BLK_A_B_1_E=DOUBLE_YELLOW in 4-aspect, got %s", got)
	}

	// 3. Clear S_B_H_W (YELLOW) -> S_BLK_A_B_2_E=DOUBLE_YELLOW -> S_BLK_A_B_1_E upgrades to GREEN!
	r := eng.CallRoute("S_B_H_W", "S_B_E1", model.ClassMain)
	if !r.Accepted {
		t.Fatalf("CallRoute S_B_H_W failed: %+v", r)
	}
	if got := eng.GetSignalAspect("S_BLK_A_B_2_E"); got != model.AspectDoubleYellow {
		t.Fatalf("expected S_BLK_A_B_2_E=DOUBLE_YELLOW, got %s", got)
	}
	if got := eng.GetSignalAspect("S_BLK_A_B_1_E"); got != model.AspectGreen {
		t.Fatalf("expected S_BLK_A_B_1_E=GREEN, got %s", got)
	}

	// 4. Occupy TC_BLK_A_B_3 -> S_BLK_A_B_2_E drops to RED, S_BLK_A_B_1_E drops to YELLOW!
	_ = eng.SetTrackOccupancy("TC_BLK_A_B_3", true)
	if got := eng.GetSignalAspect("S_BLK_A_B_2_E"); got != model.AspectRed {
		t.Fatalf("expected S_BLK_A_B_2_E=RED on occupancy, got %s", got)
	}
	if got := eng.GetSignalAspect("S_BLK_A_B_1_E"); got != model.AspectYellow {
		t.Fatalf("expected S_BLK_A_B_1_E=YELLOW behind RED ABS, got %s", got)
	}
}

func TestV2_LevelCrossingInterlockingAndFailSafeFault(t *testing.T) {
	eng := loadCorridorEngine(t)

	res := eng.CallRoute("S_B_H_W", "S_B_E1", model.ClassMain)
	if !res.Accepted {
		t.Fatalf("expected route to succeed: %+v", res)
	}
	if eng.LevelCrossings["LX_B_W"].State != model.GateClosedLocked {
		t.Fatalf("expected LX_B_W CLOSED_LOCKED, got %s", eng.LevelCrossings["LX_B_W"].State)
	}
	if eng.Signals["S_B_H_W"].Indicator != model.IndicatorStraight {
		t.Fatalf("expected IndicatorStraight, got %s", eng.Signals["S_B_H_W"].Indicator)
	}

	_ = eng.InjectLevelCrossingFault("LX_B_W", true)
	if eng.GetSignalAspect("S_B_H_W") != model.AspectRed {
		t.Fatalf("VITAL VIOLATION: signal did not drop to RED on LX_B_W fault!")
	}

	_ = eng.CancelRoute(res.RouteID)
	retry := eng.CallRoute("S_B_H_W", "S_B_E2", model.ClassMain)
	if retry.Accepted || retry.Code != model.RejectLevelCrossingFault {
		t.Fatalf("expected REJECTED_LEVEL_CROSSING_FAULT, got %+v", retry)
	}

	_ = eng.InjectLevelCrossingFault("LX_B_W", false)
	rLoop := eng.CallRoute("S_B_H_W", "S_B_E2", model.ClassMain)
	if !rLoop.Accepted || eng.Signals["S_B_H_W"].Indicator != model.IndicatorDiverge {
		t.Fatalf("expected DIVERGE indicator on loop route, got %+v (%s)", rLoop, eng.Signals["S_B_H_W"].Indicator)
	}
}

func TestV2_RouteQueuingAutoExecutesWhenCleared(t *testing.T) {
	eng := loadCorridorEngine(t)

	r1 := eng.CallRoute("S_B_H_W", "S_B_E1", model.ClassMain)
	if !r1.Accepted {
		t.Fatalf("r1 failed: %+v", r1)
	}

	qRes := eng.QueueRoute("S_B_H_E", "S_B_W2", model.ClassMain)
	if !qRes.Accepted || len(eng.RouteQueue) != 1 {
		t.Fatalf("expected route queued, got %+v (queue len=%d)", qRes, len(eng.RouteQueue))
	}

	_ = eng.CancelRoute(r1.RouteID)
	eng.ProcessRouteQueue()

	if len(eng.RouteQueue) != 0 {
		t.Fatalf("expected queue empty after execution, got %d", len(eng.RouteQueue))
	}
	if _, active := eng.ActiveRoutes["R_S_B_H_E_TO_S_B_W2_MAIN"]; !active {
		t.Fatalf("expected queued route R_S_B_H_E_TO_S_B_W2_MAIN to auto-lock!")
	}
}
