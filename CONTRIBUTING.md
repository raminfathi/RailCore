# Contributing to RailCore

Thank you for your interest in contributing to **RailCore**!

## Development Prerequisites
- **Go 1.22+** (`services/ixl-core`)
- **Python 3.12+** (`services/ai-tms`)
- **Node.js 20+** (`web/ctc-dashboard`)
- Optional: **Docker & Docker Compose** for full-stack container runs

## Repository Layout
- `services/ixl-core/` — Zero-dependency Go Vital Interlocking Engine, Simulator, RBAC, Audit Chain, Scenario Store & WebSocket Gateway
- `services/ai-tms/` — Python FastAPI Auto-Signaling CAD (NetworkX), UIC Braking/Headway, OR-Tools CP-SAT, Safe-RL Lab, railML 3.2 & Ecosystem Bridges
- `web/ctc-dashboard/` — Bilingual English (LTR) / Persian (RTL) React + TypeScript + SVG CTC Dashboard
- `scenarios/` & `schemas/` — `railcore-ml` corridor definitions and JSON Schema
- `docs/` — Architecture Decision Records (`ARCHITECTURE.md`) and platform screenshots

## Running All Verification Suites

Before opening a pull request, please ensure all checks pass locally:

```bash
# 1. Go Vital IXL, Auth, Audit, Store & Gateway tests (with race detector)
cd services/ixl-core
go test -v -race ./...

# 2. Python Auto-Signaling, CP-SAT, Safe-RL & Integration tests
cd services/ai-tms
pytest -v

# 3. Frontend unit tests, TypeScript check & production build
cd web/ctc-dashboard
npm test
npm run build
```

## Branching & Commit Conventions
- Create a descriptive branch from `main` (e.g., `feat/...`, `fix/...`, `docs/...`).
- Follow Conventional Commits (`feat(ixl-core): ...`, `fix(ctc-dashboard): ...`, `docs(architecture): ...`).
- Keep **Vital safety invariants** intact: never bypass `services/ixl-core/internal/interlocking` safety checks from UI or AI layers.
- When adding UI strings to `web/ctc-dashboard`, add both English (`en`) and Persian (`fa`) translations in `src/i18n/I18nContext.tsx` (enforced by Vitest parity tests).
