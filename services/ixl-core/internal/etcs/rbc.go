package etcs

import (
	"math"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

// MovementAuthority models an UNISIG Subset-026 ETCS Level 2 RBC Movement Authority (MA)
// with dynamic braking supervision curves (Permitted, Warning, SBI, EBI).
type MovementAuthority struct {
	RBCID             string  `json:"rbc_id"`
	ETCSLevel         string  `json:"etcs_level"`
	Mode              string  `json:"mode"`               // FS, TR, SR, SB
	SupervisionStatus string  `json:"supervision_status"` // CSM, TSM, RSM, INT
	TrainID           string  `json:"train_id"`
	SimTimeSec        float64 `json:"sim_time_sec"`
	CurrentTrackID    string  `json:"current_track_id"`
	NextSignalID      string  `json:"next_signal_id"`
	NextSignalAspect  string  `json:"next_signal_aspect"`
	EndOfAuthorityM   float64 `json:"end_of_authority_m"`
	OverlapM          float64 `json:"overlap_m"`
	DangerPointM      float64 `json:"danger_point_m"`
	ReleaseSpeedKmh   float64 `json:"release_speed_kmh"`
	CurrentSpeedKmh   float64 `json:"current_speed_kmh"`
	PermittedSpeedKmh float64 `json:"permitted_speed_kmh"`
	WarningSpeedKmh   float64 `json:"warning_speed_kmh"`
	SBISpeedKmh       float64 `json:"sbi_speed_kmh"`
	EBISpeedKmh       float64 `json:"ebi_speed_kmh"`
	ATPIntervention   bool    `json:"atp_intervention"`
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

// brakingCurveSpeedKmh computes v = sqrt(2 * a * d) in km/h clamped to vmax.
func brakingCurveSpeedKmh(distM, decelMS2, vmaxKmh float64) float64 {
	if distM <= 0 || decelMS2 <= 0 {
		return 0
	}
	vKmh := math.Sqrt(2.0*decelMS2*distM) * 3.6
	if vKmh > vmaxKmh {
		return vmaxKmh
	}
	return vKmh
}

// BuildMovementAuthorities derives ETCS Level 2 Movement Authorities for all trains from Vital IXL state.
func BuildMovementAuthorities(net *model.Network, snap simulator.SimulatorSnapshot) []MovementAuthority {
	overlapM := 300.0
	if snap.Interlocking.SignalingSystem == "FOUR_ASPECT" {
		overlapM = 200.0
	}
	rbcID := "RBC-RAILCORE-01"
	if net != nil && net.NetworkID != "" {
		rbcID = "RBC-" + net.NetworkID
	}

	out := make([]MovementAuthority, 0, len(snap.Trains))
	for _, tr := range snap.Trains {
		vmax := tr.Config.MaxSpeedKmh
		if vmax <= 0 {
			vmax = 120.0
		}
		aService := tr.Config.ServiceBrakeMS2
		if aService <= 0 {
			aService = 0.55
		}
		aEmerg := tr.Config.EmergencyBrakeMS2
		if aEmerg <= 0 {
			aEmerg = 1.2
		}

		distSig := math.Max(0, tr.DistanceToSigM)
		eoaM := distSig
		mode := "FS"
		status := "TSM"
		releaseSpeed := 0.0

		switch tr.NextSignalAspect {
		case "GREEN":
			eoaM = distSig + 2400.0
			status = "CSM"
		case "DOUBLE_YELLOW":
			eoaM = distSig + 1400.0
			status = "TSM"
		case "YELLOW":
			eoaM = distSig + 700.0
			status = "TSM"
		case "CALLING_ON", "SHUNT_PROCEED":
			eoaM = math.Max(150.0, distSig+250.0)
			mode = "SR"
			status = "RSM"
			releaseSpeed = 30.0
		default: // RED or unset
			eoaM = distSig
			if eoaM <= 400.0 {
				status = "RSM"
				releaseSpeed = 30.0
			}
		}

		dangerPointM := eoaM + overlapM

		sbi := brakingCurveSpeedKmh(eoaM, aService, vmax)
		ebi := brakingCurveSpeedKmh(dangerPointM, aEmerg, vmax)
		if ebi < sbi {
			ebi = sbi
		}

		perm := tr.PermittedSpeedKmh
		if perm <= 0 && status != "INT" && tr.Status != simulator.TrainATPHalted {
			perm = math.Min(vmax, sbi)
		}
		if status == "RSM" && perm < releaseSpeed && eoaM > 15 {
			perm = math.Min(releaseSpeed, sbi+10)
		}
		warn := math.Min(vmax, math.Max(perm, ebi-5.0))

		if tr.Status == simulator.TrainScheduled {
			mode = "SB"
			status = "CSM"
		}
		if tr.ATPEmergencyBrake || tr.Status == simulator.TrainATPHalted {
			mode = "TR"
			status = "INT"
			perm = 0
			warn = 0
			releaseSpeed = 0
		}

		out = append(out, MovementAuthority{
			RBCID:             rbcID,
			ETCSLevel:         "LEVEL_2",
			Mode:              mode,
			SupervisionStatus: status,
			TrainID:           tr.Config.ID,
			SimTimeSec:        round1(snap.SimTimeSec),
			CurrentTrackID:    tr.CurrentTrackID,
			NextSignalID:      tr.NextSignalID,
			NextSignalAspect:  tr.NextSignalAspect,
			EndOfAuthorityM:   round1(eoaM),
			OverlapM:          overlapM,
			DangerPointM:      round1(dangerPointM),
			ReleaseSpeedKmh:   round1(releaseSpeed),
			CurrentSpeedKmh:   round1(tr.SpeedKmh),
			PermittedSpeedKmh: round1(perm),
			WarningSpeedKmh:   round1(warn),
			SBISpeedKmh:       round1(sbi),
			EBISpeedKmh:       round1(ebi),
			ATPIntervention:   tr.ATPEmergencyBrake,
		})
	}
	return out
}
