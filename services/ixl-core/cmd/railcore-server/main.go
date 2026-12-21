package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/raminfathi/railcore/services/ixl-core/internal/auth"
	"github.com/raminfathi/railcore/services/ixl-core/internal/compiler"
	"github.com/raminfathi/railcore/services/ixl-core/internal/gateway"
	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func main() {
	_ = auth.LoadDotEnv(".env", "../../.env")

	scenarioPath := "../../scenarios/corridor_3stations_ir.json"
	if envPath := os.Getenv("RAILCORE_SCENARIO"); envPath != "" {
		scenarioPath = envPath
	}
	port := "8080"
	if envPort := os.Getenv("PORT"); envPort != "" {
		port = envPort
	}

	raw, err := os.ReadFile(scenarioPath)
	if err != nil {
		log.Fatalf("Failed to read scenario %s: %v", scenarioPath, err)
	}
	var net model.Network
	if err := json.Unmarshal(raw, &net); err != nil {
		log.Fatalf("Invalid scenario JSON: %v", err)
	}

	ct, err := compiler.CompileNetwork(&net)
	if err != nil {
		log.Fatalf("Control Table compilation failed: %v", err)
	}

	eng := interlocking.NewEngine(&net, ct)
	sim := simulator.NewSimulator(&net, eng, simulator.DefaultCorridorTimetable())
	srv := gateway.NewServer(sim)

	stopCh := make(chan struct{})
	defer close(stopCh)
	srv.StartSimulationLoop(stopCh)

	addr := ":" + port
	fmt.Printf("============================================================\n")
	fmt.Printf(" RailCore Vital IXL + CTC Gateway Server\n")
	fmt.Printf(" Scenario: %s (%d stations, %d auto-compiled routes)\n", net.NetworkID, len(net.Stations), len(ct.Routes))
	fmt.Printf(" REST API:  http://localhost%s/api/v1/state\n", addr)
	fmt.Printf(" WebSocket: ws://localhost%s/ws\n", addr)
	fmt.Printf("============================================================\n")

	log.Fatal(http.ListenAndServe(addr, srv.Handler()))
}
