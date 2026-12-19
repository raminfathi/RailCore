# RailCore

**Modular Electronic Interlocking (IXL), Auto-Signaling, CTC Simulator & AI Traffic Management Platform**

Inspired by `railML 3.x` and industrial railway signaling principles (UIC / IUST Control & Signaling standards).

## Architecture (Vital vs. Non-Vital Separation)
- **`services/ixl-core` (Go):** Vital Electronic Interlocking kernel, Geographical-to-Tabular Control Table compiler, real-time train physics simulator & CTC WebSocket gateway.
- **`services/ai-tms` (Python / FastAPI):** NetworkX auto-signaling rule engine, UIC braking & operational headway analyzer, OR-Tools CP-SAT delay minimization & conflict resolution.
- **`web/ctc-dashboard` (React + TS + Tailwind):** Interactive SVG NX Mimic Panel, live Control Table viewer, Marey time-distance graph & diagnostics terminal.

## Quick Start (Phase 1 — Vital IXL & Auto Control Table)
```bash
cd services/ixl-core
go test -v ./...
go run ./cmd/railcore-cli