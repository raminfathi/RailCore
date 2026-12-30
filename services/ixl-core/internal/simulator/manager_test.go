package simulator_test

import (
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func TestPhase8_LiveAddRemoveTrainAndHotReload(t *testing.T) {
	sim := loadCorridorSim(t, simulator.DefaultCorridorTimetable())

	// Dynamically add a new Non-Stop Express train LIVE
	tr, err := sim.AddTrain(simulator.TrainConfig{
		ID:           "EXP-999",
		Name:         "VIP Express 999",
		TrainType:    "PASSENGER",
		Direction:    model.DirEastbound,
		MaxSpeedKmh:  120,
		SpawnTimeSec: 0,
	})
	if err != nil || tr == nil {
		t.Fatalf("AddTrain failed: %v", err)
	}
	sim.Step(2.0)

	if err := sim.RemoveTrain("EXP-999"); err != nil {
		t.Fatalf("RemoveTrain failed: %v", err)
	}

	// Hot-reload network cleanly
	prevVer := sim.NetworkVersion
	sim.ReloadNetwork(sim.Net, sim.Engine.ControlTable, nil)
	if sim.NetworkVersion != prevVer+1 {
		t.Fatalf("expected NetworkVersion increment, got %d", sim.NetworkVersion)
	}
	if len(sim.Trains) != 4 {
		t.Fatalf("expected 4 auto-synthesized trains after reload, got %d", len(sim.Trains))
	}
}

func TestSafeSpawnWaitsUntilFeederTrackIsClear(t *testing.T) {
	sim := loadCorridorSim(t, simulator.DefaultCorridorTimetable())
	sim.Step(1.0) // EXP-101 spawns onto TC_A_EXT_W

	_, err := sim.AddTrain(simulator.TrainConfig{
		ID:           "EXP-FOLLOW",
		Name:         "Following Express",
		TrainType:    "PASSENGER",
		Direction:    model.DirEastbound,
		MaxSpeedKmh:  120,
		LengthM:      280,
		SpawnTimeSec: 1.0,
	})
	if err != nil {
		t.Fatalf("AddTrain failed: %v", err)
	}

	for i := 0; i < 20; i++ {
		sim.Step(0.5)
	}
	snap := sim.Snapshot()
	if snap.CollisionCount != 0 {
		t.Fatalf("VITAL VIOLATION: spawning onto occupied feeder track caused %d collisions", snap.CollisionCount)
	}
}
