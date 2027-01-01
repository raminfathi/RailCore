<div align="right">
  <a href="README.fa.md">🇮🇷 نسخه فارسی (Persian README)</a>
</div>

# RailCore v3.0 🚆🚦

**Open-Source Electronic Interlocking (Vital IXL), ETCS Level 2 RBC, HIL/PLC Bridge, Auto-Signaling CAD Engine, National OCC Map, Interactive CTC Simulator & Neural Safe-RL Traffic Management Platform**

[![CI](https://github.com/raminfathi/RailCore/actions/workflows/ci.yml/badge.svg)](https://github.com/raminfathi/RailCore/actions)
![Release](https://img.shields.io/badge/Release-v3.0.3-10B981)
![Go](https://img.shields.io/badge/Vital_IXL-Go_1.22_(Zero_Deps)-00ADD8?logo=go)
![Python](https://img.shields.io/badge/AI_&_Safe--RL-FastAPI_+_OR--Tools_+_NumPy-3776AB?logo=python)
![React](https://img.shields.io/badge/CTC_HMI-React_+_TypeScript_+_SVG-61DAFB?logo=react)
![railML](https://img.shields.io/badge/Standard-railML_3.2_&_UIC-f59e0b)
![Bilingual](https://img.shields.io/badge/UI-English_LTR_|_Persian_RTL-6366f1)
![License](https://img.shields.io/badge/License-MIT-yellow.svg)

> Created by **Ramin Fathi** (M.Sc. Railway Control & Signaling, Iran University of Science & Technology — IUST) as the infrastructure, interlocking, and AI dispatching pillar of the **Rail Ecosystem**, alongside [**RailGuard Pro**](https://github.com/raminfathi) (freight brake inspection) and [**RailSight**](https://github.com/raminfathi) (cab ADAS & ETCS DMI).

---

## Live Platform Screenshots

### 1. Vital Electronic Interlocking, Multi-Aspect ABS Signals & ETCS Cab DMI
![RailCore Interactive CTC Mimic Panel & ETCS Cab DMI](docs/screenshots/01-ctc-mimic-live.png)

### 2. National OCC — Iran Railway Network Map (Hot-Reload Corridors)
![Iran National Railway Network Map](docs/screenshots/02-iran-national-map.png)

### 3. OR-Tools CP-SAT Delay Minimization & Marey Before/After Comparison
![AI TMS OR-Tools CP-SAT & Marey Graph](docs/screenshots/03-ai-cpsat-marey.png)

### 4. AI & Safe-RL Research Lab (3-Way Benchmark, ATO Eco-Driving & Point Machine Oscilloscope)
![Safe-RL Benchmark, ATO Eco-Driving & Point Machine AI Diagnostics](docs/screenshots/04-safe-rl-ai-lab.png)

---

## Architecture — Strict Vital vs. Non-Vital Separation

In real-world railway signaling, neither a human CTC dispatcher nor an AI/RL agent can directly command trackside turnouts, signals, or level-crossing barriers. Both submit **Non-Vital requests** to the deterministic **Vital IXL Core (Go)**, which independently verifies every safety invariant and rejects unsafe operations with structured reason codes.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                       NON-VITAL LAYER (UI & AI)                         │
│  CTC Multi-Workspace HMI (React/TS)  │  AI TMS & Safe-RL Lab (Python)   │
│  • Interactive SVG NX Mimic + Zoom   │  • NetworkX Auto-Signaling CAD   │
│  • Iran National OCC Corridor Map    │  • UIC SBD & Operational Headway │
│  • Station & Fleet Live Manager      │  • OR-Tools CP-SAT Rescheduler   │
│  • Marey Graph + ETCS Cab DMI        │  • Safe-RL Policy (Action-Mask)  │
│  • Black-Box Time-Travel Replay      │  • ATO Eco-Driving & Point AI    │
│  • Bilingual English LTR / Persian   │  • railML 3.2 & DMI/Brake Bridge │
└──────────────────┬───────────────────┴─────────────────┬────────────────┘
                   │ REST + WebSocket (5 Hz)             │ REST
═══════════════════╪══════════ VITAL BOUNDARY ═══════════╪═════════════════
                   ▼                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│               VITAL & REAL-TIME CORE (Go — Zero External Deps)          │
│  • Geographical-to-Tabular Control Table Compiler (Geo -> Table + CSV)  │
│  • 5-Step Route Setting FSM (Calling->Checking->Setting->Lock->Signal)  │
│  • 3/4-Aspect Cascading (R / Y / YY / G) + ABS/APB Block Signals        │
│  • Flank Protection (P1 Escape Point / P2 Red Signal), Overlap, Feather │
│  • Interlocked Level Crossings, Route Queuing, Approach Lock (60s), SRR │
│  • Single-Track Direction Lock (Zero Head-On Collisions) + Hot-Reload   │
│  • Train Kinematics, ARS, SPAD -> ATP Emergency Brake, NDJSON Black-Box │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Key Capabilities

### 1. Vital Electronic Interlocking, ETCS Level 2 RBC & Security (`services/ixl-core` — Go)
- **Automatic Control Table Compilation:** Traverses any station/corridor graph to auto-generate `MAIN`, `CALLING_ON`, and `SHUNT` routes with **Priority-1 Flank Protection (escape/lateral points)**, **Priority-2 Flank Protection (signals locked at RED)**, **Overlap**, **Through-Route Overlap Exemption**, **Interlocked Level Crossings**, **Sectional Route Release (SRR)** groups, and full **Conflicting Route** matrices.
- **3-Aspect & 4-Aspect Signaling + ABS/APB:** Live switching between `THREE_ASPECT` and `FOUR_ASPECT (Double Yellow)` with 3-section Automatic Block Signals (`ABS`) and opposing single-track tumble-down (`APB`).
- **ETCS Level 2 RBC & HIL/PLC Bridge:** Computes UNISIG Subset-026 **Movement Authorities (EoA, Danger Point, Release Speed, SBI/EBI braking curves)** via `/api/v1/etcs/rbc/ma` and exposes a deterministic Modbus-style Hardware-in-the-Loop I/O register map (`/api/v1/hil/io-map`, `/api/v1/hil/coil`).
- **Deterministic Vital Safety & Zero-Dep Security:** Enforces Zero-Collision direction lock, Track Locking, Fail-Safe faults, 60s Approach Locking, Route Queuing, **SPAD -> ATP Emergency Braking**, 3-tier **RBAC (`OBSERVER` / `DISPATCHER` / `TECHNICIAN`)** with HMAC-SHA256 signed tokens, **SHA-256 hash-chained Audit Log**, atomic **Persistent Scenario Storage**, and rotating `.jsonl` Black-Box snapshots.

### 2. Auto-Signaling CAD & National OCC Registry (`services/ai-tms` — Python / NetworkX)
- **Automated Signaling Design:** Converts raw multi-station blueprints into `railcore-ml` corridors and `railML 3.2` XML, automatically placing `HOME`, `EXIT`, `SHUNT`, `BUFFER`, `BLOCK_BOUNDARY`, and `AUTO_BLOCK` signals plus interlocked Level Crossings.
- **UIC Braking & Operational Headway Engine:** Implements kinematic & UIC passenger/freight Service Braking Distance formulas (with braking weight $\lambda$ and gradient $i$), driver sighting distance (`10 s`), DC Track Circuit `≤ 1000 m` auto-upgrade to `AXLE_COUNTER`, and operational headway multipliers (`+66%` mainline / `+33%` metro).
- **National Iran Rail Network Map:** Interactive macro OCC map featuring **6 real Iranian railway corridors** — including the **Tehran–Varamin–Garmsar Double-Track ETCS L2 (160 km/h)** corridor alongside **Semnan–Damghan–Shahroud**, **Qom–Arak–Andimeshk**, **Bafgh–Sirjan–Bandar Abbas**, **Kashan–Badroud–Isfahan (160 km/h 4-Aspect)**, and **Qazvin–Zanjan–Tabriz** — with 1-click Hot-Reload into live CTC.

### 3. AI Traffic Management & Neural Safe-RL Research Lab (`services/ai-tms` — OR-Tools + NumPy)
- **OR-Tools CP-SAT Global Rescheduler:** Models single-track Blocking Time (`NoOverlap`) and platform allocation (`OptionalIntervalVar` M1 vs. L2) to minimize weighted network delay, displaying **Before (FIFO) vs. After (CP-SAT)** trajectories on the Marey Graph and pushing approved overrides to Vital IXL.
- **Neural MLP Safe-RL Dispatcher & Model Persistence:** Gymnasium-style corridor MDP protected by a **Vital Action-Masking Safety Shield (`0` collisions)** supporting both a **2-Layer Residual Neural MLP (`134` params)** and **Linear (`6` params)** policy, with atomic JSON weight persistence (`/api/v1/ai-lab/rl-models`), zero-training reload evaluation, and a **3-way Monte Carlo benchmark (`FIFO` vs. `Safe-RL` vs. `OR-Tools CP-SAT`)**.
- **ATO Green-Wave Eco-Driving:** Longitudinal Davis resistance physics optimizing 4-phase driving (**Accelerate → Cruise → Coasting Vector → Brake**) to cut traction energy (`kWh`) and `CO₂` with zero extra delay.
- **Point Machine Predictive Maintenance AI:** Reproduces the 5-phase 380V 3-phase motor current signature (healthy, dry slide chairs, blade obstruction, motor winding wear) with anomaly Z-score, Health Score (`0–100`), and Remaining Useful Throws (`RUL`).

### 4. Multi-Workspace Bilingual CTC Dashboard (`web/ctc-dashboard` — React + TypeScript + SVG)
- Dedicated fullscreen workspaces: **OCC Overview**, **Iran National Map**, **AI & Safe-RL Lab**, **Stations & Fleet Designer (with Saved Scenarios)**, **Mimic Fullscreen (with per-station HD zoom)**, **Marey & Timetable**, **Control Table**, **Audit & Security (SHA-256 Chain)**, and **Black-Box Time-Travel Replay**.
- Full **English (LTR) / Persian (RTL)** interface (100% dictionary parity verified by Vitest) with domain-accurate railway signaling terminology while preserving LTR engineering geometry on all SVG diagrams, served behind a production **Nginx Reverse Proxy** for REST and WebSocket.

---

## Quick Start

### Option A: One-Command Docker Compose
```bash
docker compose up --build
```
- **CTC Dashboard:** `http://127.0.0.1:5173`
- **Go Vital IXL REST / WebSocket:** `http://127.0.0.1:8080/api/v1/state` | `ws://127.0.0.1:8080/ws`
- **Python AI-TMS & Safe-RL Swagger:** `http://127.0.0.1:8000/docs`

### Option B: Local Development (3 Terminals)
```bash
# 1. Go Vital IXL Core, Simulator & Black-Box Recorder (Port 8080)
cd services/ixl-core
go test -v ./...
go run ./cmd/railcore-server

# 2. Python Auto-Signaling, OR-Tools CP-SAT & Safe-RL Lab (Port 8000)
cd services/ai-tms
pip install -r requirements.txt
pytest -v
uvicorn app.main:app --host 0.0.0.0 --port 8000

# 3. React + TypeScript Bilingual CTC Dashboard (Port 5173)
cd web/ctc-dashboard
npm install
npm run dev
```

---

## Railway Ecosystem Integration

- **RailGuard Pro Bridge (`POST /api/v1/bridge/railguard-braking`):** Converts inspected freight braked weight into UIC braking percentage $\lambda$, computes corridor SBD, and flags speed restrictions when SBD exceeds signal spacing.
- **RailSight Bridge (`GET /api/v1/bridge/railsight-etcs-dmi`):** Streams live ETCS Cab Signaling / DMI packets (`permitted_speed_kmh`, `target_speed_kmh`, `distance_to_go_m`, `atp_intervention`) directly from Vital IXL.
- **railML 3.2 Export (`GET /api/v1/export/railml`):** Exports generated corridors to standard `railML 3.2` XML.

---

## Verification Suite (**46 Automated Tests**)

| Service | Test Suite | Coverage |
| :--- | :--- | :--- |
| `services/ixl-core` | `go test -v -race ./...` (**27 tests**) | Control Table compilation, Zero Head-On, Shared ABS Zero-Deadlock, Safe Entry Spawn, Track Locking, Flank Protection, 60s Approach Lock, SRR, 3/4-Aspect ABS, Level Crossings, Route Queue, SPAD/ATP, Hot-Reload, Black-Box Recorder, **ETCS L2 RBC MA/Curves**, **HIL/PLC I/O Bridge**, **RBAC HMAC Auth**, **SHA-256 Audit Chain**, **Persistent Scenario Store** |
| `services/ai-tms` | `pytest -v` (**14 tests**) | UIC Passenger/Freight SBD, IUST Headway Worked Example, NetworkX Auto-Signaling, **Iran 6-Corridor Catalog (incl. Double-Track ETCS L2)**, OR-Tools CP-SAT, **Neural MLP Safe-RL Persistence & 3-Way Monte Carlo**, ATO Eco-Driving, Point Machine 4-Fault AI, railML 3.2, RailGuard/RailSight Bridges |
| `web/ctc-dashboard` | `npm test && npm run build` (**5 tests**) | Vitest **EN/FA 100% i18n parity**, API client auth/error checks, strict TypeScript type-checking & Vite production bundle |

> See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for Architecture Decision Records (ADRs) and [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

---

## License

MIT License — Copyright (c) 2026 **Ramin Fathi**