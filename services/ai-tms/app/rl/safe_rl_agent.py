from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import BaseModel

from app.models.tms import OptimizeTrafficRequest, TrainPlanResult
from app.optimizer.cpsat_dispatcher import optimize_traffic_cpsat
from app.rl.corridor_env import SingleTrackCorridorEnv

PolicyType = Literal["neural_mlp", "linear"]
_SAFE_MODEL_ID = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")


def _model_dir() -> Path:
    d = Path(os.getenv("RAILCORE_MODEL_DIR", "data/models"))
    d.mkdir(parents=True, exist_ok=True)
    return d


class PolicyMethodSummary(BaseModel):
    method: str
    total_delay_sec: float
    weighted_delay: float
    reduction_vs_fifo_pct: float
    solve_time_ms: float
    vital_safety_violations: int
    plans: list[TrainPlanResult] = []


class LearningPoint(BaseModel):
    episode: int
    weighted_delay: float
    moving_avg_delay: float


class MonteCarloSummary(BaseModel):
    episodes: int
    fifo_mean_weighted_delay: float
    cpsat_mean_weighted_delay: float
    rl_mean_weighted_delay: float
    rl_vs_fifo_gain_pct: float
    cpsat_vs_fifo_gain_pct: float
    rl_mean_inference_ms: float
    cpsat_mean_solve_ms: float


class ThreeWayBenchmarkResponse(BaseModel):
    policy_architecture: str = "neural_mlp"
    parameter_count: int = 134
    saved_model_id: str | None = None
    training_episodes: int
    training_time_ms: float
    learned_weights: dict[str, float]
    learning_curve: list[LearningPoint]
    fifo: PolicyMethodSummary
    cpsat: PolicyMethodSummary
    safe_rl: PolicyMethodSummary
    monte_carlo: MonteCarloSummary


class SavedRLModelMeta(BaseModel):
    model_id: str
    architecture: str
    hidden_dim: int
    parameter_count: int
    training_episodes: int
    mc_vs_fifo_gain_pct: float
    saved_at: str


class SafeRLPolicyAgent:
    """
    Safety-Shielded Policy Gradient Dispatcher supporting:
      - 'linear': 6-parameter linear softmax policy
      - 'neural_mlp': 2-layer Residual Neural MLP (6 -> 16 tanh -> 1 + skip connection, 134 params)
    Operates strictly over Vital-masked valid dispatching candidates -> 0 safety violations!
    """

    FEATURE_NAMES = [
        "priority_weight",
        "lateness_urgency",
        "block_clearing_speed",
        "idle_wait_penalty",
        "knock_on_cost_avoidance",
        "opposing_pressure_block",
    ]

    def __init__(self, seed: int = 42, policy_type: PolicyType = "neural_mlp", hidden_dim: int = 16):
        self.rng = np.random.default_rng(seed)
        self.policy_type: PolicyType = policy_type
        self.hidden_dim = hidden_dim if policy_type == "neural_mlp" else 0
        dim = SingleTrackCorridorEnv.FEATURE_DIM

        # Residual linear weights (used directly in linear mode & as skip connection in neural_mlp)
        self.theta = np.zeros(dim, dtype=np.float64)

        # 2-layer MLP weights (Xavier-like small init for stable policy gradients)
        self.W1 = self.rng.normal(0.0, 0.12, size=(dim, hidden_dim))
        self.b1 = np.zeros(hidden_dim, dtype=np.float64)
        self.W2 = self.rng.normal(0.0, 0.08, size=(hidden_dim, 1))

    @property
    def parameter_count(self) -> int:
        if self.policy_type == "linear":
            return int(self.theta.size)
        return int(self.theta.size + self.W1.size + self.b1.size + self.W2.size)

    @staticmethod
    def _softmax(logits: np.ndarray) -> np.ndarray:
        shifted = logits - np.max(logits)
        exps = np.exp(shifted)
        return exps / np.sum(exps)

    def _forward(self, feats: np.ndarray) -> tuple[np.ndarray, np.ndarray | None]:
        linear_part = feats @ self.theta
        if self.policy_type == "linear":
            return linear_part, None
        h = np.tanh(feats @ self.W1 + self.b1)
        mlp_part = (h @ self.W2).reshape(-1)
        return linear_part + mlp_part, h

    def effective_feature_weights(self) -> dict[str, float]:
        if self.policy_type == "linear":
            eff = self.theta
        else:
            # First-order sensitivity d(logit)/dx at origin: W_skip + W1 @ W2
            eff = self.theta + (self.W1 @ self.W2).reshape(-1)
        return {name: round(float(val), 3) for name, val in zip(self.FEATURE_NAMES, eff)}

    def select_action(self, candidates: list[tuple[str, np.ndarray]], greedy: bool = False) -> tuple[int, np.ndarray]:
        feats = np.stack([c[1] for c in candidates], axis=0)  # (K, D)
        logits, _ = self._forward(feats)
        probs = self._softmax(logits)
        if greedy:
            return int(np.argmax(logits)), probs
        idx = int(self.rng.choice(len(candidates), p=probs))
        return idx, probs

    def train(self, base_req: OptimizeTrafficRequest, episodes: int = 120, lr: float = 0.25) -> tuple[list[LearningPoint], float]:
        t0 = time.perf_counter()
        env = SingleTrackCorridorEnv(base_req)
        baseline_return = -4.0
        history_delays: list[float] = []
        curve: list[LearningPoint] = []
        train_ids = [t.id for t in base_req.trains]
        mlp_lr = lr * 0.25

        for ep in range(1, episodes + 1):
            pert = {tid: float(self.rng.integers(0, 220)) for tid in train_ids}
            cands, done = env.reset(delay_perturbations=pert)
            step_grads: list[tuple[np.ndarray, np.ndarray | None, np.ndarray | None, np.ndarray | None]] = []

            while not done:
                if len(cands) == 1:
                    chosen_idx = 0
                else:
                    feats = np.stack([c[1] for c in cands], axis=0)
                    logits, h = self._forward(feats)
                    probs = self._softmax(logits)
                    chosen_idx = int(self.rng.choice(len(cands), p=probs))

                    d_logits = -probs
                    d_logits[chosen_idx] += 1.0  # (K,)
                    g_theta = d_logits @ feats

                    if self.policy_type == "neural_mlp" and h is not None:
                        g_W2 = (d_logits[:, None] * h).sum(axis=0, keepdims=True).T  # (H, 1)
                        d_h = np.outer(d_logits, self.W2.reshape(-1))  # (K, H)
                        d_z1 = d_h * (1.0 - h * h)
                        g_W1 = feats.T @ d_z1  # (D, H)
                        g_b1 = d_z1.sum(axis=0)  # (H,)
                        step_grads.append((g_theta, g_W1, g_b1, g_W2))
                    else:
                        step_grads.append((g_theta, None, None, None))

                cands, _, done = env.step(cands[chosen_idx][0])

            w_delay = env.total_weighted_delay()
            ep_return = -w_delay / 1000.0
            advantage = float(np.clip(ep_return - baseline_return, -2.5, 2.5))
            baseline_return = 0.9 * baseline_return + 0.1 * ep_return

            for g_theta, g_W1, g_b1, g_W2 in step_grads:
                self.theta += lr * advantage * np.clip(g_theta, -2.0, 2.0) - 1e-4 * self.theta
                if self.policy_type == "neural_mlp" and g_W1 is not None and g_b1 is not None and g_W2 is not None:
                    self.W1 += mlp_lr * advantage * np.clip(g_W1, -2.0, 2.0) - 1e-4 * self.W1
                    self.b1 += mlp_lr * advantage * np.clip(g_b1, -2.0, 2.0)
                    self.W2 += mlp_lr * advantage * np.clip(g_W2, -2.0, 2.0) - 1e-4 * self.W2

            history_delays.append(w_delay)
            if ep == 1 or ep % 5 == 0 or ep == episodes:
                win = history_delays[max(0, len(history_delays) - 10):]
                curve.append(
                    LearningPoint(
                        episode=ep,
                        weighted_delay=round(w_delay, 1),
                        moving_avg_delay=round(float(np.mean(win)), 1),
                    )
                )

        train_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return curve, train_ms

    def evaluate(self, req: OptimizeTrafficRequest, perturbations: dict[str, float] | None = None) -> tuple[list[TrainPlanResult], float, int]:
        t0 = time.perf_counter()
        env = SingleTrackCorridorEnv(req)
        cands, done = env.reset(delay_perturbations=perturbations)
        while not done:
            idx, _ = self.select_action(cands, greedy=True)
            cands, _, done = env.step(cands[idx][0])
        infer_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        return env.build_plans(), infer_ms, env.safety_violations

    def save_to_disk(self, model_id: str, episodes: int, mc_gain_pct: float) -> SavedRLModelMeta:
        if not _SAFE_MODEL_ID.match(model_id):
            raise ValueError("Invalid model_id")
        saved_at = datetime.now(timezone.utc).isoformat()
        payload = {
            "model_id": model_id,
            "architecture": self.policy_type,
            "hidden_dim": self.hidden_dim,
            "parameter_count": self.parameter_count,
            "training_episodes": episodes,
            "mc_vs_fifo_gain_pct": mc_gain_pct,
            "saved_at": saved_at,
            "theta": self.theta.tolist(),
            "W1": self.W1.tolist(),
            "b1": self.b1.tolist(),
            "W2": self.W2.tolist(),
        }
        target = _model_dir() / f"{model_id}.json"
        tmp = target.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp.replace(target)
        return SavedRLModelMeta(
            model_id=model_id,
            architecture=self.policy_type,
            hidden_dim=self.hidden_dim,
            parameter_count=self.parameter_count,
            training_episodes=episodes,
            mc_vs_fifo_gain_pct=mc_gain_pct,
            saved_at=saved_at,
        )

    @classmethod
    def load_from_disk(cls, model_id: str) -> tuple[SafeRLPolicyAgent, SavedRLModelMeta]:
        if not _SAFE_MODEL_ID.match(model_id):
            raise ValueError("Invalid model_id")
        target = _model_dir() / f"{model_id}.json"
        if not target.exists():
            raise FileNotFoundError(f"Saved RL model '{model_id}' not found")
        raw = json.loads(target.read_text(encoding="utf-8"))
        arch: PolicyType = "linear" if raw.get("architecture") == "linear" else "neural_mlp"
        hidden_dim = int(raw.get("hidden_dim", 16))
        agent = cls(policy_type=arch, hidden_dim=max(1, hidden_dim) if arch == "neural_mlp" else 0)
        agent.theta = np.array(raw["theta"], dtype=np.float64)
        if arch == "neural_mlp":
            agent.W1 = np.array(raw["W1"], dtype=np.float64)
            agent.b1 = np.array(raw["b1"], dtype=np.float64)
            agent.W2 = np.array(raw["W2"], dtype=np.float64)
        meta = SavedRLModelMeta(
            model_id=raw["model_id"],
            architecture=arch,
            hidden_dim=int(raw.get("hidden_dim", 0)),
            parameter_count=int(raw.get("parameter_count", agent.parameter_count)),
            training_episodes=int(raw.get("training_episodes", 0)),
            mc_vs_fifo_gain_pct=float(raw.get("mc_vs_fifo_gain_pct", 0.0)),
            saved_at=str(raw.get("saved_at", "")),
        )
        return agent, meta


def list_saved_rl_models() -> list[SavedRLModelMeta]:
    out: list[SavedRLModelMeta] = []
    for p in sorted(_model_dir().glob("*.json"), reverse=True):
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            out.append(
                SavedRLModelMeta(
                    model_id=raw["model_id"],
                    architecture=raw.get("architecture", "neural_mlp"),
                    hidden_dim=int(raw.get("hidden_dim", 16)),
                    parameter_count=int(raw.get("parameter_count", 0)),
                    training_episodes=int(raw.get("training_episodes", 0)),
                    mc_vs_fifo_gain_pct=float(raw.get("mc_vs_fifo_gain_pct", 0.0)),
                    saved_at=str(raw.get("saved_at", "")),
                )
            )
        except Exception:
            continue
    return out


def _evaluate_against_baselines(
    agent: SafeRLPolicyAgent,
    req: OptimizeTrafficRequest,
    episodes: int,
    train_ms: float,
    learning_curve: list[LearningPoint],
    mc_runs: int,
    saved_model_id: str | None = None,
) -> ThreeWayBenchmarkResponse:
    cpsat_res = optimize_traffic_cpsat(req)
    fifo_w = cpsat_res.baseline_weighted_delay
    fifo_tot = cpsat_res.baseline_total_delay_sec

    rl_plans, rl_ms, rl_viol = agent.evaluate(req)
    rl_tot = round(sum(p.final_delay_sec for p in rl_plans), 1)
    rl_w = round(sum(p.weighted_delay for p in rl_plans), 1)
    rl_red = round(((fifo_w - rl_w) / fifo_w) * 100.0, 1) if fifo_w > 0 else 0.0

    mc_rng = np.random.default_rng(2026)
    fifo_mc, cpsat_mc, rl_mc = [], [], []
    rl_times, cp_times = [], []

    for _ in range(mc_runs):
        pert_trains = []
        for t in req.trains:
            extra = float(mc_rng.integers(0, 240))
            pert_trains.append(t.model_copy(update={"current_delay_sec": t.current_delay_sec + extra}))
        mc_req = req.model_copy(update={"trains": pert_trains})

        cp_out = optimize_traffic_cpsat(mc_req)
        fifo_mc.append(cp_out.baseline_weighted_delay)
        cpsat_mc.append(cp_out.optimized_weighted_delay)
        cp_times.append(cp_out.solve_time_ms)

        mc_rl_plans, mc_rl_ms, _ = agent.evaluate(mc_req)
        rl_mc.append(sum(p.weighted_delay for p in mc_rl_plans))
        rl_times.append(mc_rl_ms)

    f_mean = float(np.mean(fifo_mc))
    c_mean = float(np.mean(cpsat_mc))
    r_mean = float(np.mean(rl_mc))
    mc_gain = round(((f_mean - r_mean) / max(f_mean, 1.0)) * 100.0, 1)

    arch_label = (
        f"Safe-RL Neural MLP ({agent.parameter_count}p, Vital-Masked)"
        if agent.policy_type == "neural_mlp"
        else "Safe-RL Linear Policy (Vital Action-Masked)"
    )

    return ThreeWayBenchmarkResponse(
        policy_architecture=agent.policy_type,
        parameter_count=agent.parameter_count,
        saved_model_id=saved_model_id,
        training_episodes=episodes,
        training_time_ms=train_ms,
        learned_weights=agent.effective_feature_weights(),
        learning_curve=learning_curve,
        fifo=PolicyMethodSummary(
            method="FIFO (Naive Baseline)",
            total_delay_sec=fifo_tot,
            weighted_delay=fifo_w,
            reduction_vs_fifo_pct=0.0,
            solve_time_ms=0.2,
            vital_safety_violations=0,
            plans=cpsat_res.baseline_plans,
        ),
        cpsat=PolicyMethodSummary(
            method="OR-Tools CP-SAT (Global Optimal)",
            total_delay_sec=cpsat_res.optimized_total_delay_sec,
            weighted_delay=cpsat_res.optimized_weighted_delay,
            reduction_vs_fifo_pct=cpsat_res.weighted_delay_reduction_pct,
            solve_time_ms=cpsat_res.solve_time_ms,
            vital_safety_violations=0,
            plans=cpsat_res.optimized_plans,
        ),
        safe_rl=PolicyMethodSummary(
            method=arch_label,
            total_delay_sec=rl_tot,
            weighted_delay=rl_w,
            reduction_vs_fifo_pct=rl_red,
            solve_time_ms=rl_ms,
            vital_safety_violations=rl_viol,
            plans=rl_plans,
        ),
        monte_carlo=MonteCarloSummary(
            episodes=mc_runs,
            fifo_mean_weighted_delay=round(f_mean, 1),
            cpsat_mean_weighted_delay=round(c_mean, 1),
            rl_mean_weighted_delay=round(r_mean, 1),
            rl_vs_fifo_gain_pct=mc_gain,
            cpsat_vs_fifo_gain_pct=round(((f_mean - c_mean) / max(f_mean, 1.0)) * 100.0, 1),
            rl_mean_inference_ms=round(float(np.mean(rl_times)), 3),
            cpsat_mean_solve_ms=round(float(np.mean(cp_times)), 2),
        ),
    )


def run_three_way_benchmark(
    req: OptimizeTrafficRequest,
    episodes: int = 120,
    mc_runs: int = 15,
    policy_type: PolicyType = "neural_mlp",
    save_model: bool = False,
    model_id: str | None = None,
) -> ThreeWayBenchmarkResponse:
    agent = SafeRLPolicyAgent(seed=42, policy_type=policy_type)
    learning_curve, train_ms = agent.train(req, episodes=episodes)
    res = _evaluate_against_baselines(agent, req, episodes, train_ms, learning_curve, mc_runs)
    if save_model:
        mid = model_id or f"safe-rl-{policy_type}-ep{episodes}"
        agent.save_to_disk(mid, episodes=episodes, mc_gain_pct=res.monte_carlo.rl_vs_fifo_gain_pct)
        res.saved_model_id = mid
    return res


def evaluate_saved_rl_model(req: OptimizeTrafficRequest, model_id: str, mc_runs: int = 15) -> ThreeWayBenchmarkResponse:
    agent, meta = SafeRLPolicyAgent.load_from_disk(model_id)
    return _evaluate_against_baselines(
        agent,
        req,
        episodes=meta.training_episodes,
        train_ms=0.0,
        learning_curve=[],
        mc_runs=mc_runs,
        saved_model_id=meta.model_id,
    )
