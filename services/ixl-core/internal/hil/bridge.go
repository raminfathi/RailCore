package hil

import (
	"sort"

	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

// RegisterEntry represents an industrial PLC / Modbus-style I/O register mapped to a Vital element.
type RegisterEntry struct {
	Address   int    `json:"address"`
	Bank      string `json:"bank"` // DISCRETE_INPUT (1xxxx), HOLDING_REGISTER (4xxxx)
	ElementID string `json:"element_id"`
	Kind      string `json:"kind"` // TRACK_CIRCUIT, POINT, SIGNAL, LEVEL_CROSSING, SYSTEM
	Value     int    `json:"value"`
	StateText string `json:"state_text"`
}

// IOMapSnapshot exposes the entire Vital IXL field I/O image for Hardware-in-the-Loop (HIL) / PLC integration.
type IOMapSnapshot struct {
	Protocol         string          `json:"protocol"`
	NetworkID        string          `json:"network_id"`
	SimTimeSec       float64         `json:"sim_time_sec"`
	DiscreteInputs   []RegisterEntry `json:"discrete_inputs"`
	HoldingRegisters []RegisterEntry `json:"holding_registers"`
}

func aspectCode(a model.SignalAspect) int {
	switch a {
	case model.AspectRed:
		return 0
	case model.AspectYellow:
		return 1
	case model.AspectDoubleYellow:
		return 2
	case model.AspectGreen:
		return 3
	case model.AspectCallingOn:
		return 4
	case model.AspectShuntProceed:
		return 5
	default:
		return 0
	}
}

// BuildIOMapSnapshot projects Vital IXL state into deterministic Modbus/OPC-UA style I/O registers.
func BuildIOMapSnapshot(net *model.Network, snap simulator.SimulatorSnapshot) IOMapSnapshot {
	netID := ""
	if net != nil {
		netID = net.NetworkID
	}

	var di []RegisterEntry
	addrDI := 10001

	trackIDs := make([]string, 0, len(snap.Interlocking.TrackStates))
	for id := range snap.Interlocking.TrackStates {
		trackIDs = append(trackIDs, id)
	}
	sort.Strings(trackIDs)
	for _, id := range trackIDs {
		st := snap.Interlocking.TrackStates[id]
		val := 0
		if st != model.TrackClear {
			val = 1
		}
		di = append(di, RegisterEntry{
			Address:   addrDI,
			Bank:      "DISCRETE_INPUT",
			ElementID: id,
			Kind:      "TRACK_CIRCUIT",
			Value:     val,
			StateText: string(st),
		})
		addrDI++
	}

	pointIDs := make([]string, 0, len(snap.Interlocking.Points))
	for id := range snap.Interlocking.Points {
		pointIDs = append(pointIDs, id)
	}
	sort.Strings(pointIDs)
	for _, id := range pointIDs {
		pt := snap.Interlocking.Points[id]
		val := 1 // NORMAL
		if pt.Position == model.PointReverse {
			val = 2
		}
		if pt.Faulted {
			val = 0 // Out of correspondence (Fail-Safe)
		}
		di = append(di, RegisterEntry{
			Address:   addrDI,
			Bank:      "DISCRETE_INPUT",
			ElementID: id,
			Kind:      "POINT",
			Value:     val,
			StateText: string(pt.Position),
		})
		addrDI++
	}

	lxIDs := make([]string, 0, len(snap.Interlocking.LevelCrossings))
	for id := range snap.Interlocking.LevelCrossings {
		lxIDs = append(lxIDs, id)
	}
	sort.Strings(lxIDs)
	for _, id := range lxIDs {
		lx := snap.Interlocking.LevelCrossings[id]
		val := 0
		if lx.State == "CLOSED" && !lx.Faulted {
			val = 1
		}
		di = append(di, RegisterEntry{
			Address:   addrDI,
			Bank:      "DISCRETE_INPUT",
			ElementID: id,
			Kind:      "LEVEL_CROSSING",
			Value:     val,
			StateText: string(lx.State),
		})
		addrDI++
	}

	// Holding registers (40001+): system counters + signal aspects
	hr := []RegisterEntry{
		{Address: 40001, Bank: "HOLDING_REGISTER", ElementID: "SYS_ACTIVE_ROUTES", Kind: "SYSTEM", Value: len(snap.Interlocking.ActiveRoutes), StateText: "ACTIVE_ROUTES"},
		{Address: 40002, Bank: "HOLDING_REGISTER", ElementID: "SYS_COLLISIONS", Kind: "SYSTEM", Value: snap.CollisionCount, StateText: "COLLISIONS"},
		{Address: 40003, Bank: "HOLDING_REGISTER", ElementID: "SYS_SIM_TIME_SEC", Kind: "SYSTEM", Value: int(snap.SimTimeSec), StateText: "SIM_TIME"},
	}
	addrHR := 40101
	sigIDs := make([]string, 0, len(snap.Interlocking.Signals))
	for id := range snap.Interlocking.Signals {
		sigIDs = append(sigIDs, id)
	}
	sort.Strings(sigIDs)
	for _, id := range sigIDs {
		asp := snap.Interlocking.Signals[id].Aspect
		hr = append(hr, RegisterEntry{
			Address:   addrHR,
			Bank:      "HOLDING_REGISTER",
			ElementID: id,
			Kind:      "SIGNAL",
			Value:     aspectCode(asp),
			StateText: string(asp),
		})
		addrHR++
	}

	return IOMapSnapshot{
		Protocol:         "RAILCORE-HIL-MODBUS-JSON/1.0",
		NetworkID:        netID,
		SimTimeSec:       snap.SimTimeSec,
		DiscreteInputs:   di,
		HoldingRegisters: hr,
	}
}
