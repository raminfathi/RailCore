# RailCore 🚆🚦

**Open-Source Electronic Interlocking (Vital IXL), Auto-Signaling Rule Engine, Interactive CTC Simulator & AI Traffic Management Platform (OR-Tools CP-SAT)**

[![CI](https://github.com/raminfathi/railcore/actions/workflows/ci.yml/badge.svg)](https://github.com/raminfathi/railcore/actions)
![Go](https://img.shields.io/badge/Vital_IXL-Go_1.22-00ADD8?logo=go)
![Python](https://img.shields.io/badge/AI_TMS-FastAPI_+_OR--Tools-3776AB?logo=python)
![React](https://img.shields.io/badge/CTC_HMI-React_+_TypeScript_+_SVG-61DAFB?logo=react)
![railML](https://img.shields.io/badge/Schema-railML_3.2_Inspired-10B981)
![License](https://img.shields.io/badge/License-MIT-yellow.svg)

> Built by **Ramin Fathi** (M.Sc. Railway Control & Signaling, Iran University of Science & Technology — IUST) as the infrastructure and traffic-control pillar of the **Rail Ecosystem** alongside [**RailGuard Pro**](https://github.com/raminfathi) (freight brake inspection) and [**RailSight**](https://github.com/raminfathi) (cab ADAS & ETCS DMI).

---
## Live CTC & AI-TMS Screenshot

![RailCore Interactive CTC Dashboard, Vital IXL Mimic & OR-Tools CP-SAT Optimizer](docs/screenshots/ctc-dashboard-ai.png)

*Live 3-station single-track corridor (`corridor-3stations-ir`): Vital IXL zero-collision enforcement (`VITAL SAFE`), real-time single-track block direction locks, passing-loop crossing, and Google OR-Tools CP-SAT cutting weighted network delay by **29%** (`4398 → 3122`) in **79 ms**.*
## Architecture — Strict Vital vs. Non-Vital Separation

In industrial railway signaling, neither the human CTC dispatcher nor the AI optimizer can directly command trackside turnouts or signals. Both submit **Non-Vital requests** to the deterministic **Vital IXL Core (Go)**, which independently enforces safety invariants and rejects unsafe operations with structured reason codes.

```text
┌────────────────────────────────────────────────────────────────────┐
│                     NON-VITAL LAYER (UI & AI)                      │
│  CTC Web Dashboard (React/TS/SVG)  │  AI TMS & Auto-Signaling (Py) │
│  • Interactive NX Mimic Panel      │  • NetworkX Auto-Signaling    │
│  • Live Control Table Viewer       │  • UIC SBD & Headway Analyzer │
│  • Marey Before/After Graph        │  • OR-Tools CP-SAT Optimizer  │
│  • Technician Fault Terminal       │  • railML 3.2 & DMI Bridges   │
└─────────────────┬──────────────────┴───────────────┬───────────────┘
                  │ REST + WebSocket (5 Hz)          │ REST
══════════════════╪═════════ VITAL BOUNDARY ═════════╪════════════════
                  ▼                                  ▼
┌────────────────────────────────────────────────────────────────────┐
│               VITAL & REAL-TIME CORE (Go — Zero Deps)              │
│  • Geographical-to-Tabular Control Table Compiler (Geo -> Table)   │
│  • 5-Step Route Setting FSM (Calling->Checking->Setting->Lock->Sig)│
│  • Flank Protection (P1 Point / P2 Signal), Overlap, Through-Route │
│  • Approach Locking (60s), Route Holding, Track Locking & SRR      │
│  • Single-Track Block Direction Lock (Zero Head-On Collisions)     │
│  • Kinematic Train Physics, ARS, SPAD -> ATP Emergency Brake       │
└────────────────────────────────────────────────────────────────────┘
```

---

## Core Modules

1. **Topology & Auto-Signaling Engine (`services/ai-tms` — Python / NetworkX):**
   - Compiles raw multi-station blueprints into `railcore-ml` corridors and `railML 3.2` XML.
   - Enforces signaling rules: DC Track Circuit length cap (`<= 1000 m` -> automatic `AXLE_COUNTER` upgrade) and automatic placement of `HOME`, `EXIT`, `SHUNT`, `BUFFER`, and `BLOCK_BOUNDARY` signals.
   - Computes **UIC Passenger & Freight Service Braking Distance** (with braking percentage $\lambda$ & gradient $i$), driver sighting distance (`10 s`), 2/3/4-aspect & moving-block headways, and operational headway margins (`+66%` mainline / `+33%` metro).

2. **Vital Electronic Interlocking & Geo-to-Tabular Compiler (`services/ixl-core` — Go):**
   - Automatically compiles station/corridor graphs into complete **Control Tables** (`MAIN`, `CALLING_ON`, `SHUNT`), including **Priority-1 Flank Protection (escape/lateral points)**, **Priority-2 Flank Protection (signals locked at RED)**, **Overlap**, **Through-Route Overlap Exemption**, **Sectional Route Release (SRR)** groups, and **Conflicting Route matrices**.
   - Verified with deterministic **Zero-Collision**, **Track Locking**, **Fail-Safe TC Fault**, **Approach Locking (60s)**, **Route Holding**, and **SPAD -> ATP Emergency Stop** tests.

3. **Real-Time Physics Simulator & CTC Gateway (`services/ixl-core` — Go):**
   - Continuous head-and-tail multi-track occupancy, turnout reverse speed enforcement (`40 km/h`), 3-aspect cascading (`RED -> YELLOW -> GREEN`), ARS with single-track anti-deadlock guard, fault injection, and a zero-dependency RFC 6455 WebSocket server.

4. **Interactive CTC Dashboard (`web/ctc-dashboard` — React + TypeScript + Tailwind + SVG):**
   - Dynamic SVG Mimic Panel with **NX (Entry-Exit)** route setting, manual point clicking, live single-track block direction badges, live **Marey Time-Distance Graph**, searchable **Control Table Viewer**, and **Technician Fault Terminal**.

5. **AI Traffic Management & Delay Minimization (`services/ai-tms` — Google OR-Tools CP-SAT):**
   - Early single-track conflict detection & knock-on delay risk scoring.
   - Global **Blocking-Time CP-SAT rescheduler** with `NoOverlap` on single-track blocks and `OptionalIntervalVar` platform allocation (`M1` vs. `L2`).
   - Visualizes **Before (FIFO) vs. After (AI CP-SAT)** on the Marey Graph and pushes approved overrides to Vital IXL.

---

## Repository Structure

```text
railcore/
├── schemas/railcore-ml/          # railML-inspired JSON schemas
├── scenarios/                    # Single-station & 3-station corridor scenarios
├── services/
│   ├── ixl-core/                 # Go: Vital IXL, Geo-to-Tabular compiler, Physics Sim & WS Gateway
│   └── ai-tms/                   # Python: Auto-Signaling, UIC Capacity, OR-Tools CP-SAT & Bridges
├── web/ctc-dashboard/            # React + TypeScript + Tailwind + SVG CTC HMI
├── .github/workflows/ci.yml      # GitHub Actions CI (Go + Python + TypeScript)
└── docker-compose.yml            # One-command full-stack launch
```

---

## Quick Start

### Option A: One-Command Docker Compose
```bash
docker compose up --build
```
- **CTC Dashboard:** `http://127.0.0.1:5173`
- **Vital IXL REST / WebSocket:** `http://127.0.0.1:8080/api/v1/state` | `ws://127.0.0.1:8080/ws`
- **AI-TMS Swagger Docs:** `http://127.0.0.1:8000/docs`

### Option B: Local Development (3 Terminals)
```bash
# 1. Go Vital IXL Core + Train Simulator (Port 8080)
cd services/ixl-core
go test -v ./...
go run ./cmd/railcore-server

# 2. Python Auto-Signaling & OR-Tools AI-TMS (Port 8000)
cd services/ai-tms
pip install -r requirements.txt
pytest -v
uvicorn app.main:app --host 0.0.0.0 --port 8000

# 3. React + TypeScript CTC Dashboard (Port 5173)
cd web/ctc-dashboard
npm install
npm run dev
```

---

## API Overview

| Service | Endpoint | Description |
| :--- | :--- | :--- |
| `ixl-core` | `GET /api/v1/network` | Full `railcore-ml` corridor infrastructure |
| `ixl-core` | `GET /api/v1/control-table` | Auto-compiled Geo-to-Tabular Control Table |
| `ixl-core` | `GET /api/v1/state` & `WS /ws` | Real-time IXL, trains, Marey history & audit log |
| `ixl-core` | `POST /api/v1/routes/call` | NX Entry-Exit route request (Vital-validated) |
| `ixl-core` | `POST /api/v1/routes/{id}/cancel` | Cancel route (enforces 60s Approach Locking) |
| `ixl-core` | `POST /api/v1/faults/{track\|point\|delay\|spad}` | Technician fault & SPAD/ATP injection |
| `ai-tms` | `POST /api/v1/capacity/analyze` | UIC braking distance & 2/3/4-aspect headway analysis |
| `ai-tms` | `POST /api/v1/signaling/generate` | NetworkX auto-signaling corridor generator |
| `ai-tms` | `POST /api/v1/tms/optimize` | OR-Tools CP-SAT delay minimization (Before vs. After) |
| `ai-tms` | `GET /api/v1/export/railml` | Export corridor infrastructure to `railML 3.2` XML |

---

## Railway Ecosystem Integration

- **RailGuard Pro Bridge (`POST /api/v1/bridge/railguard-braking`):** Converts inspected freight braked weight into UIC braking percentage $\lambda$, computes corridor Service Braking Distance, and flags speed restrictions when SBD exceeds signal spacing.
- **RailSight Bridge (`GET /api/v1/bridge/railsight-etcs-dmi`):** Streams ETCS Cab Signaling / DMI packets (`permitted_speed_kmh`, `target_speed_kmh`, `distance_to_go_m`, `atp_intervention`) directly from live IXL states.
- **railML 3.2 Export (`GET /api/v1/export/railml`):** Exports auto-signaled corridors to standard `railML 3.2` XML.

---

## License

MIT License — Copyright (c) 2026 Ramin Fathi