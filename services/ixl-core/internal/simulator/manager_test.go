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

func TestMultipleBurstSpawnedTrainsNeverStackBeforeStation(t *testing.T) {
	sim := loadCorridorSim(t, simulator.DefaultCorridorTimetable())

	// Burst-spawn 4 extra eastbound trains back-to-back from the same outer entry track
	for i := 1; i <= 4; i++ {
		_, err := sim.AddTrain(simulator.TrainConfig{
			ID:           "BURST-" + string(rune('0'+i)),
			Name:         "Burst Express",
			TrainType:    "PASSENGER",
			Direction:    model.DirEastbound,
			MaxSpeedKmh:  120,
			LengthM:      280,
			SpawnTimeSec: float64(i * 5),
		})
		if err != nil {
			t.Fatalf("AddTrain burst %d failed: %v", i, err)
		}
	}

	// Simulate up to 6000s (12000 ticks) -> ALL 8 trains (4 default + 4 burst Eastbound) MUST complete with 0 collisions and 0 deadlocks!
	completedAt := 0.0
	for step := 0; step < 12000; step++ {
		sim.Step(0.5)
		allDone := true
		for _, tr := range sim.Trains {
			if tr.Status != simulator.TrainCompleted {
				allDone = false
				break
			}
		}
		if allDone {
			completedAt = sim.SimTimeSec
			break
		}
	}
	snap := sim.Snapshot()
	if snap.CollisionCount != 0 {
		t.Fatalf("VITAL VIOLATION: burst-spawned trains stacked/collided (%d collisions)", snap.CollisionCount)
	}
	for _, tr := range snap.Trains {
		if tr.Status != simulator.TrainCompleted {
			t.Fatalf("DEADLOCK DETECTED under burst load at t=%.1fs: train %s stuck at %s (status=%s, km=%.2f, v=%.1f)",
				snap.SimTimeSec, tr.Config.ID, tr.CurrentTrackID, tr.Status, tr.KmPosition, tr.SpeedKmh)
		}
	}
	t.Logf("8-train unidirectional burst completed cleanly in %.1fs with 0 collisions and 0 deadlocks", completedAt)
}

func TestBidirectionalBurstSpawnZeroDeadlockZeroCollisions(t *testing.T) {
	sim := loadCorridorSim(t, simulator.DefaultCorridorTimetable())

	// Stress test: burst-spawn 3 Eastbound + 3 Westbound trains AT THE SAME TIME (10 trains total on 3-station single-track!)
	for i := 1; i <= 3; i++ {
		if _, err := sim.AddTrain(simulator.TrainConfig{
			ID: "EB-BURST-" + string(rune('0'+i)), Name: "EB Burst", TrainType: "PASSENGER",
			Direction: model.DirEastbound, MaxSpeedKmh: 120, LengthM: 280, SpawnTimeSec: float64(i * 5),
		}); err != nil {
			t.Fatalf("AddTrain EB %d failed: %v", i, err)
		}
		if _, err := sim.AddTrain(simulator.TrainConfig{
			ID: "WB-BURST-" + string(rune('0'+i)), Name: "WB Burst", TrainType: "PASSENGER",
			Direction: model.DirWestbound, MaxSpeedKmh: 120, LengthM: 280, SpawnTimeSec: float64(i * 5),
		}); err != nil {
			t.Fatalf("AddTrain WB %d failed: %v", i, err)
		}
	}

	completedAt := 0.0
	for step := 0; step < 16000; step++ {
		sim.Step(0.5)
		allDone := true
		for _, tr := range sim.Trains {
			if tr.Status != simulator.TrainCompleted {
				allDone = false
				break
			}
		}
		if allDone {
			completedAt = sim.SimTimeSec
			break
		}
	}
	snap := sim.Snapshot()
	if snap.CollisionCount != 0 {
		t.Fatalf("VITAL VIOLATION: bidirectional burst caused %d collisions", snap.CollisionCount)
	}
	for _, tr := range snap.Trains {
		if tr.Status != simulator.TrainCompleted {
			t.Fatalf("DEADLOCK DETECTED under 10-train bidirectional burst at t=%.1fs: train %s stuck at %s (status=%s, km=%.2f, v=%.1f)",
				snap.SimTimeSec, tr.Config.ID, tr.CurrentTrackID, tr.Status, tr.KmPosition, tr.SpeedKmh)
		}
	}
	t.Logf("10-train bidirectional burst completed cleanly in %.1fs with 0 collisions and 0 deadlocks", completedAt)
}
