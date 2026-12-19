package simulator

import "github.com/raminfathi/railcore/services/ixl-core/internal/model"

// DefaultCorridorTimetable returns a realistic 4-train opposing timetable
// for scenarios/corridor_3stations_ir.json with planned crossings at Station B.
func DefaultCorridorTimetable() []TrainConfig {
	return []TrainConfig{
		{
			ID:                "EXP-101",
			Name:              "Tehran-Mashhad Express 101",
			TrainType:         "PASSENGER",
			Direction:         model.DirEastbound,
			LengthM:           300,
			MaxSpeedKmh:       120,
			AccelMS2:          0.6,
			ServiceBrakeMS2:   0.55,
			EmergencyBrakeMS2: 1.3,
			StartTrackID:      "TC_A_EXT_W",
			SpawnTimeSec:      0,
			Stops: []TimetableStop{
				{StationID: "ST_A", PlatformTrackID: "TC_A_M1", ScheduledArrSec: 110, ScheduledDepSec: 125, DwellSec: 15},
				{StationID: "ST_B", PlatformTrackID: "TC_B_M1", ScheduledArrSec: 460, ScheduledDepSec: 480, DwellSec: 20},
				{StationID: "ST_C", PlatformTrackID: "TC_C_M1", ScheduledArrSec: 790, ScheduledDepSec: 805, DwellSec: 15},
			},
		},
		{
			ID:                "REG-102",
			Name:              "Shahroud Regional 102",
			TrainType:         "PASSENGER",
			Direction:         model.DirWestbound,
			LengthM:           260,
			MaxSpeedKmh:       100,
			AccelMS2:          0.55,
			ServiceBrakeMS2:   0.5,
			EmergencyBrakeMS2: 1.25,
			StartTrackID:      "TC_C_EXT_E",
			SpawnTimeSec:      20,
			Stops: []TimetableStop{
				{StationID: "ST_C", PlatformTrackID: "TC_C_L2", ScheduledArrSec: 140, ScheduledDepSec: 155, DwellSec: 15},
				{StationID: "ST_B", PlatformTrackID: "TC_B_L2", ScheduledArrSec: 470, ScheduledDepSec: 500, DwellSec: 20},
				{StationID: "ST_A", PlatformTrackID: "TC_A_L2", ScheduledArrSec: 870, ScheduledDepSec: 885, DwellSec: 15},
			},
		},
		{
			ID:                "FRT-201",
			Name:              "Heavy Freight 201",
			TrainType:         "FREIGHT",
			Direction:         model.DirEastbound,
			LengthM:           420,
			MaxSpeedKmh:       75,
			AccelMS2:          0.28,
			ServiceBrakeMS2:   0.38,
			EmergencyBrakeMS2: 0.95,
			StartTrackID:      "TC_A_EXT_W",
			SpawnTimeSec:      600,
			Stops: []TimetableStop{
				{StationID: "ST_A", PlatformTrackID: "TC_A_M1", ScheduledArrSec: 760, ScheduledDepSec: 780, DwellSec: 20},
				{StationID: "ST_B", PlatformTrackID: "TC_B_L2", ScheduledArrSec: 1260, ScheduledDepSec: 1290, DwellSec: 30},
				{StationID: "ST_C", PlatformTrackID: "TC_C_M1", ScheduledArrSec: 1700, ScheduledDepSec: 1720, DwellSec: 20},
			},
		},
		{
			ID:                "EXP-104",
			Name:              "Eastbound-Opposing Express 104",
			TrainType:         "PASSENGER",
			Direction:         model.DirWestbound,
			LengthM:           300,
			MaxSpeedKmh:       120,
			AccelMS2:          0.6,
			ServiceBrakeMS2:   0.55,
			EmergencyBrakeMS2: 1.3,
			StartTrackID:      "TC_C_EXT_E",
			SpawnTimeSec:      850,
			Stops: []TimetableStop{
				{StationID: "ST_C", PlatformTrackID: "TC_C_L2", ScheduledArrSec: 980, ScheduledDepSec: 1000, DwellSec: 20},
				{StationID: "ST_B", PlatformTrackID: "TC_B_M1", ScheduledArrSec: 1280, ScheduledDepSec: 1300, DwellSec: 20},
				{StationID: "ST_A", PlatformTrackID: "TC_A_M1", ScheduledArrSec: 1650, ScheduledDepSec: 1665, DwellSec: 15},
			},
		},
	}
}
