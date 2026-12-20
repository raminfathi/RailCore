package etcs

import (
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func TestBuildMovementAuthoritiesSupervisionCurvesAndTrip(t *testing.T) {
	net := &model.Network{NetworkID: "corridor-etcs-test"}
	snap := simulator.SimulatorSnapshot{
		SimTimeSec: 120.0,
		Interlocking: interlocking.EngineSnapshot{
			SignalingSystem: "FOUR_ASPECT",
		},
		Trains: []simulator.TrainRuntime{
			{
				Config: simulator.TrainConfig{
					ID:                "EXP-101",
					MaxSpeedKmh:       160,
					ServiceBrakeMS2:   0.6,
					EmergencyBrakeMS2: 1.3,
				},
				Status:            simulator.TrainRunning,
				CurrentTrackID:    "TC_A_APP_E",
				SpeedKmh:          85,
				NextSignalID:      "S_A_HOME",
				NextSignalAspect:  "RED",
				DistanceToSigM:    350,
				PermittedSpeedKmh: 72,
			},
			{
				Config: simulator.TrainConfig{
					ID:                "FRT-201",
					MaxSpeedKmh:       80,
					ServiceBrakeMS2:   0.4,
					EmergencyBrakeMS2: 0.95,
				},
				Status:            simulator.TrainATPHalted,
				CurrentTrackID:    "TC_B_P101",
				SpeedKmh:          12,
				NextSignalID:      "S_B_EXIT",
				NextSignalAspect:  "RED",
				DistanceToSigM:    0,
				ATPEmergencyBrake: true,
			},
		},
	}

	mas := BuildMovementAuthorities(net, snap)
	if len(mas) != 2 {
		t.Fatalf("expected 2 MAs, got %d", len(mas))
	}

	exp := mas[0]
	if exp.ETCSLevel != "LEVEL_2" || exp.Mode != "FS" || exp.SupervisionStatus != "RSM" {
		t.Fatalf("unexpected EXP-101 ETCS state: %+v", exp)
	}
	if exp.OverlapM != 200 || exp.DangerPointM != 550 {
		t.Fatalf("expected 4-aspect overlap 200m and DP 550m, got overlap=%v DP=%v", exp.OverlapM, exp.DangerPointM)
	}
	if exp.EBISpeedKmh < exp.SBISpeedKmh || exp.SBISpeedKmh <= 0 {
		t.Fatalf("expected EBI >= SBI > 0, got EBI=%v SBI=%v", exp.EBISpeedKmh, exp.SBISpeedKmh)
	}

	frt := mas[1]
	if frt.Mode != "TR" || frt.SupervisionStatus != "INT" || !frt.ATPIntervention || frt.PermittedSpeedKmh != 0 {
		t.Fatalf("expected ATP Trip mode for FRT-201, got %+v", frt)
	}
}
