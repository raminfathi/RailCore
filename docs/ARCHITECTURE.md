# RailCore Architecture & Design Records (ADR)

This document summarizes the key architectural decisions, safety boundaries, and security controls of **RailCore v3.0**.

---

## 1. System Topology & Strict Vital Boundary

RailCore enforces a hard separation between **Non-Vital layers** (human CTC HMI, AI/OR-Tools optimizer, Safe-RL policy agent, CAD generator) and the **Vital Interlocking Core (`services/ixl-core`)**:

```mermaid
flowchart TB
    subgraph NonVital["Non-Vital Layer (Untrusted / Advisory)"]
        HMI["React + TypeScript CTC HMI\n(Nginx Reverse Proxy :5173)"]
        AI["Python AI-TMS & Safe-RL Lab\n(FastAPI + OR-Tools + NetworkX :8000)"]
    end

    subgraph Vital["Vital & Real-Time Layer (Deterministic Go :8080)"]
        GW["HTTP/WS Gateway + RBAC\n+ SHA-256 Audit Chain"]
        IXL["Vital IXL Engine\n(Geo->Tabular Compiler + 5-Step FSM)"]
        SIM["Train Kinematics & ATP Simulator"]
        STORE["Black-Box Recorder (.jsonl)\n& Scenario Store (/app/data)"]
    end

    HMI -- "REST + WS (5 Hz)" --> GW
    HMI -- "REST (/api/v1/tms, /ai-lab, /national)" --> AI
    AI -- "Advisory Dispatch Overrides" --> GW
    GW --> IXL
    IXL <--> SIM
    SIM --> STORE
```

---

## 2. Architecture Decision Records (ADRs)

### ADR-001: Zero-External-Dependency Go Vital Core
- **Decision:** `services/ixl-core` uses **only the Go standard library** (zero third-party modules in `go.mod`), including custom RFC-6455 WebSocket framing, HMAC-SHA256 session tokens, SHA-256 audit hash chaining, and atomic JSON persistence.
- **Rationale:** Minimizes supply-chain attack surface, keeps container builds sub-second and deterministic, and mirrors the verifiable simplicity expected of safety-critical railway interlocking software.

### ADR-002: Non-Blocking WebSocket Telemetry Fan-Out
- **Decision:** Every WebSocket client owns a bounded send channel (`16` frames) served by a dedicated `writeLoop` with a 3-second `SetWriteDeadline`. `WSHub.Broadcast` uses a non-blocking `select` that drops stale telemetry frames for slow clients.
- **Rationale:** A stalled network client must never back-pressure or freeze the 5 Hz Vital simulator loop.

### ADR-003: Role-Based Access Control (RBAC) & Tamper-Evident Audit Chain
- **Decision:** Operational endpoints enforce a 3-tier RBAC hierarchy with HMAC-SHA256 signed session tokens and a SHA-256 hash-chained audit trail (`data/audit_log.jsonl`):

| Role | Read Telemetry / Replay / Audit | Route Setting, Points, Sim Control, Scenarios | Fault Injection & Signaling Mode |
| :--- | :---: | :---: | :---: |
| **`OBSERVER`** | Yes | No (`403`) | No (`403`) |
| **`DISPATCHER`** | Yes | Yes | No (`403`) |
| **`TECHNICIAN`** | Yes | Yes | Yes |

- **Deployment Controls:**
  - `RAILCORE_AUTH_ENFORCE=true`: Requires valid Bearer token issued by `POST /api/v1/auth/login` for all mutating operations and disables demo role switching.
  - `RAILCORE_AUTH_SECRET`: Production HMAC signing secret.
  - `RAILCORE_CORS_ORIGIN`: Comma-separated allowed CORS origins (defaults to `*` for local development).

### ADR-004: Safety-Shielded AI & Safe-RL Dispatching
- **Decision:** Both `OR-Tools CP-SAT` and the `Safe-RL` policy gradient agent operate exclusively as non-vital advisors. Inside the RL MDP, an explicit Vital Action Mask prevents unsafe single-track head-on entries (`0` collisions), and every override pushed to the live simulator is still re-validated by the Go Vital IXL engine.

### ADR-005: Bounded Persistent Storage
- **Decision:** Black-box snapshots (`blackbox_events.jsonl`), audit trails (`audit_log.jsonl`), and user-saved scenarios (`scenarios/*.json`) live under `RAILCORE_DATA_DIR` (mounted via Docker volume `railcore-blackbox-data`), while trained Neural MLP Safe-RL models persist under `RAILCORE_MODEL_DIR` (`railcore-ai-models`). Log files rotate automatically at 10 MiB, and scenario/model writes use atomic temp-file + rename with strict ID sanitization (`^[a-zA-Z0-9_-]{1,64}$`).

### ADR-006: ETCS Level 2 RBC & Hardware-in-the-Loop (HIL/PLC) Bridge
- **Decision:** `internal/etcs` derives UNISIG Subset-026 Movement Authorities (`EoA`, `Danger Point`, `SBI`/`EBI` braking curves) directly from Vital IXL snapshots, while `internal/hil` projects track circuits, points, level crossings, and signal aspects into deterministic Modbus-style discrete inputs (`10001+`) and holding registers (`40001+`), with write coils strictly gated by `TECHNICIAN` RBAC and audited.
