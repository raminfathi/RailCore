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
	fmt.Printf("%-28s | %-10s | %-18s | %-16s | %-24s | %s\n",
		"ROUTE ID", "CLASS", "POINTS", "OVERLAP", "FLANK PROTECTION", "CONFLICTS")
	fmt.Println(strings.Repeat("-", 125))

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

		fmt.Printf("%-28s | %-10s | %-18s | %-16s | %-24s | %d routes\n",
			r.ID, r.MovementClass, strings.Join(pts, ","), ovl, flkStr, len(r.ConflictingRoutes))
	}

	// Quick Live Vital Safety Verification Demo
	fmt.Println("\n=== Vital Interlocking Live Safety Demo ===")
	eng := interlocking.NewEngine(&net, ct)

	fmt.Println("1) Setting Main Departure S_E1 -> S_BLK_E_EXIT:")
	fmt.Printf("   -> %+v\n", eng.CallRoute("S_E1", "S_BLK_E_EXIT", model.ClassMain))
	fmt.Printf("   -> Auto Flank Point P103 = %s | Flank Signal S_E2 LockedRed = %v\n",
		eng.Points["P103"].Position, len(eng.Signals["S_E2"].LockedRedBy) > 0)

	fmt.Println("2) Attempting Conflicting Shunt S_E2 -> S_BUF_S3 (must be REJECTED):")
	fmt.Printf("   -> %+v\n", eng.CallRoute("S_E2", "S_BUF_S3", model.ClassShunt))

	fmt.Println("3) Setting Independent Simultaneous Westbound Departure S_W2 -> S_BLK_W_EXIT (must be ACCEPTED):")
	fmt.Printf("   -> %+v\n", eng.CallRoute("S_W2", "S_BLK_W_EXIT", model.ClassMain))
}
