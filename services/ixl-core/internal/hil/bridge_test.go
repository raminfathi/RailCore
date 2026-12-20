package hil

import (
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func TestBuildIOMapSnapshotDeterministicMapping(t *testing.T) {
	net := &model.Network{NetworkID: "hil-test"}
	snap := simulator.SimulatorSnapshot{
		SimTimeSec: 42,
		Interlocking: interlocking.EngineSnapshot{
			TrackStates: map[string]model.TrackState{
				"TC_A_M1": model.TrackOccupied,
				"TC_A_L2": model.TrackClear,
			},
			Points: map[string]interlocking.PointSnapshot{
				"P_A_101": {ID: "P_A_101", Position: model.PointNormal, Faulted: false},
			},
			Signals: map[string]interlocking.SignalSnapshot{
				"S_A_HOME": {ID: "S_A_HOME", Aspect: model.AspectGreen},
				"S_A_EXIT": {ID: "S_A_EXIT", Aspect: model.AspectRed},
			},
		},
	}

	ioMap := BuildIOMapSnapshot(net, snap)
	if len(ioMap.DiscreteInputs) != 3 {
		t.Fatalf("expected 3 discrete inputs (2 tracks + 1 point), got %d", len(ioMap.DiscreteInputs))
	}
	// Sorted alphabetically: TC_A_L2 (0), TC_A_M1 (1), P_A_101 (1)
	if ioMap.DiscreteInputs[0].ElementID != "TC_A_L2" || ioMap.DiscreteInputs[0].Value != 0 {
		t.Fatalf("unexpected DI[0]: %+v", ioMap.DiscreteInputs[0])
	}
	if ioMap.DiscreteInputs[1].ElementID != "TC_A_M1" || ioMap.DiscreteInputs[1].Value != 1 {
		t.Fatalf("unexpected DI[1]: %+v", ioMap.DiscreteInputs[1])
	}
	if len(ioMap.HoldingRegisters) != 5 {
		t.Fatalf("expected 5 holding registers (3 system + 2 signals), got %d", len(ioMap.HoldingRegisters))
	}
	// S_A_EXIT (0=RED), S_A_HOME (3=GREEN)
	if ioMap.HoldingRegisters[3].ElementID != "S_A_EXIT" || ioMap.HoldingRegisters[3].Value != 0 {
		t.Fatalf("unexpected HR[3]: %+v", ioMap.HoldingRegisters[3])
	}
	if ioMap.HoldingRegisters[4].ElementID != "S_A_HOME" || ioMap.HoldingRegisters[4].Value != 3 {
		t.Fatalf("unexpected HR[4]: %+v", ioMap.HoldingRegisters[4])
	}
}
