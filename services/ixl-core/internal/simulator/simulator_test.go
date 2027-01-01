package simulator_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/compiler"
	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func loadCorridorSim(t *testing.T, trains []simulator.TrainConfig) *simulator.Simulator {
	t.Helper()
	path := filepath.Join("..", "..", "..", "..", "scenarios", "corridor_3stations_ir.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("failed to load 3-station corridor: %v", err)
	}
	var net model.Network
	if err := json.Unmarshal(raw, &net); err != nil {
		t.Fatalf("failed to parse scenario: %v", err)
	}
	ct, err := compiler.CompileNetwork(&net)
	if err != nil {
		t.Fatalf("compile failed: %v", err)
	}
	eng := interlocking.NewEngine(&net, ct)
	return simulator.NewSimulator(&net, eng, trains)
}

func TestPhase3_OpposingMultiTrainCorridorZeroCollisions(t *testing.T) {
	sim := loadCorridorSim(t, simulator.DefaultCorridorTimetable())

	// Simulate 3600 seconds (1 hour) in 0.5s increments
	for i := 0; i < 7200; i++ {
		sim.Step(0.5)
	}

	snap := sim.Snapshot()
	if snap.CollisionCount != 0 {
		t.Fatalf("VITAL VIOLATION: detected %d collisions during multi-train corridor run!", snap.CollisionCount)
	}
	if snap.DerailmentCount != 0 {
		t.Fatalf("VITAL VIOLATION: detected %d point derailments!", snap.DerailmentCount)
	}

	completed := 0
	for _, tr := range snap.Trains {
		if tr.Status == simulator.TrainCompleted {
			completed++
		} else {
			t.Errorf("train %s did not complete corridor (status=%s, track=%s, km=%.2f)",
				tr.Config.ID, tr.Status, tr.CurrentTrackID, tr.KmPosition)
		}
	}
	if completed != len(snap.Trains) {
		t.Fatalf("expected all %d trains to complete safely, only %d completed", len(snap.Trains), completed)
	}
	if len(snap.MareyHistory) < 100 {
		t.Fatalf("expected rich Marey trajectory points, got %d", len(snap.MareyHistory))
	}
}

func TestPhase3_SPADTriggersATPEmergencyStopInsideOverlap(t *testing.T) {
	// Single train approaching RED Home signal S_A_H_W with ARS disabled
	trains := []simulator.TrainConfig{
		{
			ID:                "TEST-SPAD",
			Name:              "SPAD Test Train",
			TrainType:         "PASSENGER",
			Direction:         model.DirEastbound,
			LengthM:           200,
			MaxSpeedKmh:       60, // 16.67 m/s -> emergency stop ~107m (< 200m point/overlap zone!)
			AccelMS2:          0.8,
			ServiceBrakeMS2:   0.5,
			EmergencyBrakeMS2: 1.3,
			StartTrackID:      "TC_A_APP_W",
			SpawnTimeSec:      0,
		},
	}
	sim := loadCorridorSim(t, trains)
	arsOff := false
	sim.SetControl(nil, nil, &arsOff)

	// Arm SPAD so train ignores RED signal S_A_H_W
	if err := sim.InjectSPAD("TEST-SPAD"); err != nil {
		t.Fatalf("InjectSPAD failed: %v", err)
	}

	for i := 0; i < 600; i++ { // 300s
		sim.Step(0.5)
	}

	snap := sim.Snapshot()
	tr := snap.Trains[0]
	if tr.SPADCount != 1 {
		t.Fatalf("expected SPADCount=1, got %d (track=%s, status=%s)", tr.SPADCount, tr.CurrentTrackID, tr.Status)
	}
	if tr.Status != simulator.TrainATPHalted {
		t.Fatalf("expected train halted by ATP (%s), got %s", simulator.TrainATPHalted, tr.Status)
	}
	// Must have stopped within TC_A_P101 (200m protected/overlap zone behind S_A_H_W)
	if tr.CurrentTrackID != "TC_A_P101" {
		t.Fatalf("expected ATP emergency stop inside TC_A_P101 (200m), stopped on %s at %.1fm", tr.CurrentTrackID, tr.TrackOffsetM)
	}
}

func TestSharedBidirectionalCorridorZeroDeadlockZeroCollisions(t *testing.T) {
	// Load 3-station corridor and set SingleTrack=false (like Tehran-Varamin-Garmsar high-capacity ABS)
	// Opposing trains MUST still obey Vital Direction Lock and ALL complete without head-on deadlock!
	path := filepath.Join("..", "..", "..", "..", "scenarios", "corridor_3stations_ir.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read corridor: %v", err)
	}
	var net model.Network
	if err := json.Unmarshal(raw, &net); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	for i := range net.InterstationBlocks {
		net.InterstationBlocks[i].SingleTrack = false
	}
	ct, err := compiler.CompileNetwork(&net)
	if err != nil {
		t.Fatalf("compile: %v", err)
	}
	eng := interlocking.NewEngine(&net, ct)
	sim := simulator.NewSimulator(&net, eng, simulator.DefaultCorridorTimetable())

	for i := 0; i < 7200; i++ {
		sim.Step(0.5)
	}
	snap := sim.Snapshot()
	if snap.CollisionCount != 0 {
		t.Fatalf("VITAL VIOLATION: %d collisions on shared ABS corridor!", snap.CollisionCount)
	}
	for _, tr := range snap.Trains {
		if tr.Status != simulator.TrainCompleted {
			t.Fatalf("DEADLOCK DETECTED: train %s stuck at %s (status=%s, km=%.2f)",
				tr.Config.ID, tr.CurrentTrackID, tr.Status, tr.KmPosition)
		}
	}
}
