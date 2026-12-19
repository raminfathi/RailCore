package main

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"github.com/raminfathi/railcore/services/ixl-core/internal/compiler"
	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
)

func main() {
	scenarioPath := "../../scenarios/single_station_3track.json"
	if len(os.Args) > 1 {
		scenarioPath = os.Args[1]
	}

	raw, err := os.ReadFile(scenarioPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error reading scenario %s: %v\n", scenarioPath, err)
		os.Exit(1)
	}

	var net model.Network
	if err := json.Unmarshal(raw, &net); err != nil {
		fmt.Fprintf(os.Stderr, "Invalid JSON: %v\n", err)
		os.Exit(1)
	}

	ct, err := compiler.CompileNetwork(&net)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Compilation failed: %v\n", err)
		os.Exit(1)
	}

	fmt.Printf("=== RailCore Auto-Generated Control Table (%s | %d Routes) ===\n\n", ct.NetworkID, len(ct.Routes))
	fmt.Printf("%-32s | %-10s | %-22s | %-18s | %-30s | %s\n",
		"ROUTE ID", "CLASS", "POINTS", "OVERLAP", "FLANK PROTECTION", "CONFLICTS")
	fmt.Println(strings.Repeat("-", 138))

	for _, r := range ct.Routes {
		var pts []string
		for _, p := range r.PointsRequired {
			tag := "T"
			if p.Facing {
				tag = "F"
			}
			pts = append(pts, fmt.Sprintf("%s=%s(%s)", p.PointID, p.Position[:1], tag))
		}
		ovl := "-"
		if r.Overlap.Required {
			ovl = strings.Join(r.Overlap.TracksClear, ",")
		}
		var flk []string
		for _, f := range r.FlankProtection {
			flk = append(flk, fmt.Sprintf("P%d:%s=%s", f.Priority, f.ElementID, f.RequiredState))
		}
		flkStr := "-"
		if len(flk) > 0 {
			flkStr = strings.Join(flk, ", ")
		}

		fmt.Printf("%-32s | %-10s | %-22s | %-18s | %-30s | %d routes\n",
			r.ID, r.MovementClass, strings.Join(pts, ","), ovl, flkStr, len(r.ConflictingRoutes))
	}

	// Dynamic Vital Safety Smoke Test on the first MAIN route and its first conflict
	fmt.Println("\n=== Vital Interlocking Live Safety Demo ===")
	eng := interlocking.NewEngine(&net, ct)
	var sampleMain *model.Route
	for i := range ct.Routes {
		if ct.Routes[i].MovementClass == model.ClassMain && len(ct.Routes[i].ConflictingRoutes) > 0 {
			sampleMain = &ct.Routes[i]
			break
		}
	}
	if sampleMain != nil {
		fmt.Printf("1) Setting route %s:\n", sampleMain.ID)
		fmt.Printf("   -> %+v\n", eng.CallRoute(sampleMain.EntrySignal, sampleMain.ExitSignal, sampleMain.MovementClass))

		conflictID := sampleMain.ConflictingRoutes[0]
		for _, r := range ct.Routes {
			if r.ID == conflictID {
				fmt.Printf("2) Attempting conflicting route %s (must be REJECTED):\n", r.ID)
				fmt.Printf("   -> %+v\n", eng.CallRoute(r.EntrySignal, r.ExitSignal, r.MovementClass))
				break
			}
		}
	}
}
