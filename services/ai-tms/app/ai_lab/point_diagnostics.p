from __future__ import annotations

from typing import Literal
import numpy as np
from pydantic import BaseModel


FaultScenario = Literal["HEALTHY", "DRY_SLIDE_CHAIRS", "BLADE_OBSTRUCTION", "MOTOR_WINDING_WEAR"]


class WaveformSample(BaseModel):
    time_sec: float
    healthy_ref_amp: float
    measured_amp: float
    phase: int  # 1..5 matching IUST Fig. 4-3


class PointDiagnosticResponse(BaseModel):
    point_id: str
    simulated_condition: FaultScenario
    predicted_condition: str
    health_score: float
    anomaly_z_score: float
    remaining_useful_throws: int
    throw_duration_sec: float
    peak_current_amp: float
    phase3_mean_amp: float
    maintenance_action: str
    waveform: list[WaveformSample]


def _healthy_reference_curve(times: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """
    Reproduces the exact 5-phase 380V 3-phase Point Machine motor current signature
    from Dr. Mirabadi IUST Textbook Fig. 4-3 (p. 79):
    Phase 1 (0.0-0.35s): Inrush unlock peak ~7.0A
    Phase 2 (0.35-1.1s): Blade breakaway plateau ~3.95A
    Phase 3 (1.1-3.1s): Switch travel across slide chairs 3.95->4.35A
    Phase 4 (3.1-4.4s): Tongue seating & locking 4.35->4.85A
    Phase 5 (4.4-4.8s): Mechanical lock peak ~7.0A -> motor cut-off 0A
    """
    amps = np.zeros_like(times)
    phases = np.zeros_like(times, dtype=int)

    for i, t in enumerate(times):
        if t < 0.35:
            phases[i] = 1
            amps[i] = 7.0 * np.exp(-((t - 0.14) / 0.11) ** 2) + 3.9 * (t / 0.35)
            amps[i] = min(7.1, max(3.8, amps[i]))
        elif t < 1.1:
            phases[i] = 2
            amps[i] = 3.95
        elif t < 3.1:
            phases[i] = 3
            amps[i] = 3.95 + 0.40 * ((t - 1.1) / 2.0)
        elif t < 4.4:
            phases[i] = 4
            amps[i] = 4.35 + 0.45 * np.sin(np.pi * (t - 3.1) / 1.3)
        elif t < 4.8:
            phases[i] = 5
            amps[i] = 7.0 if 4.52 <= t <= 4.72 else 4.4
        else:
            phases[i] = 5
            amps[i] = 0.0
    return amps, phases


def analyze_point_machine_current(point_id: str, condition: FaultScenario = "HEALTHY") -> PointDiagnosticResponse:
    rng = np.random.default_rng(abs(hash((point_id, condition))) % (2**32))
    times = np.linspace(0.0, 6.0, 101)
    ref_amps, phases = _healthy_reference_curve(times)
    meas = ref_amps.copy()

    if condition == "HEALTHY":
        noise = rng.normal(0.0, 0.07, size=len(times))
        meas = np.where(ref_amps > 0.1, np.maximum(0.0, ref_amps + noise), 0.0)
        duration = 4.8
    elif condition == "DRY_SLIDE_CHAIRS":
        # High sliding friction in Phase 3 + sluggish prolonged throw (5.5s)
        for i, t in enumerate(times):
            if 1.1 <= t < 3.6:
                meas[i] = 5.45 + 0.35 * ((t - 1.1) / 2.5) + rng.normal(0.0, 0.22)
            elif 3.6 <= t < 4.9:
                meas[i] = 5.2 + rng.normal(0.0, 0.15)
            elif 4.9 <= t < 5.45:
                meas[i] = 7.2 if 5.05 <= t <= 5.30 else 4.8
            elif t >= 5.45:
                meas[i] = 0.0
        duration = 5.45
    elif condition == "BLADE_OBSTRUCTION":
        # Ballast stone wedged between tongue & stock rail -> friction clutch stalls at 8.3A until 6.0s cutout!
        for i, t in enumerate(times):
            if t >= 3.2:
                meas[i] = 8.35 + rng.normal(0.0, 0.18)
            elif ref_amps[i] > 0.1:
                meas[i] = ref_amps[i] + rng.normal(0.0, 0.08)
        duration = 6.0
    else:  # MOTOR_WINDING_WEAR
        ripple = 0.70 * np.sin(2.0 * np.pi * 4.5 * times) + rng.normal(0.0, 0.15, size=len(times))
        meas = np.where(ref_amps > 0.1, np.maximum(0.5, ref_amps + 1.05 + ripple), 0.0)
        duration = 5.0

    # Feature Extraction & Standardized Anomaly Scoring (vs Healthy Manifold)
    p3_mask = (times >= 1.1) & (times < 3.1)
    p4_mask = (times >= 3.2) & (times <= 5.8)

    p3_mean = float(np.mean(meas[p3_mask]))
    p3_std = float(np.std(meas[p3_mask]))
    peak_amp = float(np.max(meas))
    p4_tail_mean = float(np.mean(meas[p4_mask]))
    residual_rms = float(np.sqrt(np.mean((meas - ref_amps) ** 2)))

    # Standardized Mahalanobis-style Z-score
    z_score = float(
        np.sqrt(
            ((p3_mean - 4.15) / 0.20) ** 2
            + ((p3_std - 0.14) / 0.12) ** 2
            + ((peak_amp - 7.05) / 0.35) ** 2
            + ((residual_rms - 0.08) / 0.18) ** 2
        )
    )
    z_score = round(z_score, 2)

    # AI Classifier + Health Score + RUL (Remaining Useful Throws)
    if p4_tail_mean > 7.2 and duration >= 5.9:
        pred = "BLADE_OBSTRUCTION (Clutch Slip / Failed Lock)"
        health = max(5.0, round(18.0 - (peak_amp - 7.5) * 8.0, 1))
        rul = 0
        action = "IMMEDIATE INTERVENTION: Dispatch track crew to inspect switch blade for ballast/debris obstruction; route blocked by Vital IXL."
    elif p3_std > 0.45 and p3_mean > 4.7:
        pred = "MOTOR_WINDING_WEAR (3-Phase Ripple Anomaly)"
        health = round(max(25.0, 62.0 - z_score * 2.2), 1)
        rul = 180
        action = "SCHEDULED OVERHAUL: Inspect 3-phase motor insulation resistance and gearbox bearings within 48 hours."
    elif p3_mean > 4.9 or duration > 5.2:
        pred = "DRY_SLIDE_CHAIRS (Excessive Friction Drag)"
        health = round(max(35.0, 72.0 - z_score * 1.8), 1)
        rul = 420
        action = "PREVENTIVE LUBRICATION: Clean & lubricate slide chairs (صفحات سرسره) before mechanical wear causes lock timeout."
    else:
        pred = "HEALTHY (Nominal 5-Phase Signature)"
        health = round(min(99.5, max(88.0, 99.0 - z_score * 2.5)), 1)
        rul = 4800
        action = "NO ACTION REQUIRED: Motor current signature within nominal IUST/UIC envelope."

    waveform = [
        WaveformSample(
            time_sec=round(float(times[i]), 2),
            healthy_ref_amp=round(float(ref_amps[i]), 2),
            measured_amp=round(float(meas[i]), 2),
            phase=int(phases[i]),
        )
        for i in range(len(times))
    ]

    return PointDiagnosticResponse(
        point_id=point_id,
        simulated_condition=condition,
        predicted_condition=pred,
        health_score=health,
        anomaly_z_score=z_score,
        remaining_useful_throws=rul,
        throw_duration_sec=duration,
        peak_current_amp=round(peak_amp, 2),
        phase3_mean_amp=round(p3_mean, 2),
        maintenance_action=action,
        waveform=waveform,
    )