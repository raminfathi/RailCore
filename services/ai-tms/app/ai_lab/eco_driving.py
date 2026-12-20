from __future__ import annotations

import math
from pydantic import BaseModel, Field


class EcoDrivingRequest(BaseModel):
    train_id: str = "EXP-101"
    mass_tons: float = Field(450.0, gt=50, le=5000)
    distance_m: float = Field(8500.0, gt=1000, le=30000)
    max_speed_kmh: float = Field(120.0, gt=40, le=250)
    gradient_permille: float = Field(0.0, ge=-25.0, le=25.0)
    slack_time_sec: float = Field(45.0, ge=10.0, le=240.0, description="Available green-wave / timetable buffer (s)")
    accel_ms2: float = Field(0.55, gt=0.1, le=1.2)
    brake_ms2: float = Field(0.50, gt=0.1, le=1.2)


class SpeedProfilePoint(BaseModel):
    distance_km: float
    speed_kmh: float
    phase: str  # ACCEL, CRUISE, COAST, BRAKE


class EcoDrivingResponse(BaseModel):
    train_id: str
    min_run_time_sec: float
    target_green_wave_time_sec: float
    coasting_start_km: float
    recommended_cruise_kmh: float
    baseline_energy_kwh: float
    eco_energy_kwh: float
    energy_saved_kwh: float
    energy_saved_pct: float
    co2_saved_kg: float
    baseline_profile: list[SpeedProfilePoint]
    eco_profile: list[SpeedProfilePoint]
    advisory_message: str


def _davis_resistance_n(mass_tons: float, v_ms: float, gradient_permille: float) -> float:
    """Davis longitudinal train resistance (rolling + mechanical + aerodynamic + grade)."""
    r_davis = mass_tons * (12.0 + 0.15 * v_ms + 0.022 * (v_ms ** 2))
    r_grade = mass_tons * 9.81 * gradient_permille
    return r_davis + r_grade


def _simulate_trajectory(
    mass_tons: float,
    distance_m: float,
    v_cruise_ms: float,
    coast_start_m: float,
    gradient_permille: float,
    accel_ms2: float,
    brake_ms2: float,
) -> tuple[float, float, list[SpeedProfilePoint]]:
    """Integrates train motion (dt=1s) and returns (total_time_s, traction_energy_kwh, sampled_profile)."""
    mass_kg = mass_tons * 1000.0
    dt = 1.0
    x = 0.0
    v = 0.0
    t = 0.0
    energy_j = 0.0
    efficiency = 0.85
    profile: list[SpeedProfilePoint] = [SpeedProfilePoint(distance_km=0.0, speed_kmh=0.0, phase="ACCEL")]
    last_sample_x = 0.0

    while x < distance_m and t < 2400.0:
        rem = max(0.0, distance_m - x)
        d_brake = (v ** 2) / (2.0 * brake_ms2)
        r_total = _davis_resistance_n(mass_tons, v, gradient_permille)

        if rem <= d_brake + 15.0:
            phase = "BRAKE"
            a = -brake_ms2
            f_trac = 0.0
        elif x >= coast_start_m and v > 8.0:
            # ATO Coasting Vector: zero traction power, glide on kinetic momentum!
            phase = "COAST"
            a = -r_total / mass_kg
            f_trac = 0.0
        elif v < v_cruise_ms - 0.1:
            phase = "ACCEL"
            a = min(accel_ms2, (v_cruise_ms - v) / dt)
            f_trac = max(0.0, mass_kg * a + r_total)
        else:
            phase = "CRUISE"
            a = 0.0
            f_trac = max(0.0, r_total)

        v_next = max(0.0, v + a * dt)
        v_avg = 0.5 * (v + v_next)
        dx = v_avg * dt
        if f_trac > 0:
            energy_j += (f_trac * dx) / efficiency

        x += dx
        v = v_next
        t += dt

        if x - last_sample_x >= 250.0 or x >= distance_m:
            last_sample_x = x
            profile.append(
                SpeedProfilePoint(
                    distance_km=round(min(x, distance_m) / 1000.0, 2),
                    speed_kmh=round(v * 3.6, 1),
                    phase=phase,
                )
            )
        if phase == "BRAKE" and v <= 0.1 and rem < 40.0:
            break

    return t, energy_j / 3_600_000.0, profile


def optimize_ato_eco_driving(req: EcoDrivingRequest) -> EcoDrivingResponse:
    """
    Computes optimal ATO 4-Phase Green-Wave Driving (Accel -> Cruise -> Coasting Vector -> Brake)
    matching IUST Chapter 7.5 (ATO Coasting Vector for energy minimization).
    """
    v_max_ms = req.max_speed_kmh / 3.6

    # Baseline: Flat-out driving (no coasting)
    t_min, e_base, base_prof = _simulate_trajectory(
        req.mass_tons, req.distance_m, v_max_ms, req.distance_m + 100.0, req.gradient_permille, req.accel_ms2, req.brake_ms2
    )
    target_t = t_min + req.slack_time_sec

    best_e = e_base
    best_v_kmh = req.max_speed_kmh
    best_coast_m = req.distance_m
    best_prof = base_prof

    # Grid search over cruise speed & coasting start point within target_t
    for v_frac in [0.72, 0.78, 0.84, 0.90, 0.95, 1.0]:
        v_cand_ms = v_max_ms * v_frac
        for c_frac in [0.35, 0.45, 0.55, 0.65, 0.75, 0.85]:
            c_m = req.distance_m * c_frac
            t_run, e_run, prof = _simulate_trajectory(
                req.mass_tons, req.distance_m, v_cand_ms, c_m, req.gradient_permille, req.accel_ms2, req.brake_ms2
            )
            if t_run <= target_t + 3.0 and e_run < best_e:
                best_e = e_run
                best_v_kmh = v_cand_ms * 3.6
                best_coast_m = c_m
                best_prof = prof

    saved_kwh = max(0.0, e_base - best_e)
    saved_pct = round((saved_kwh / max(e_base, 0.1)) * 100.0, 1)
    co2_kg = round(saved_kwh * 0.45, 2)  # ~0.45 kg CO2 per kWh grid/diesel-electric equivalent

    advisory = (
        f"ATO Green-Wave Advisory: Cruise at {best_v_kmh:.0f} km/h, cut traction (COAST) at Km {best_coast_m/1000:.2f} "
        f"-> saves {saved_kwh:.1f} kWh ({saved_pct}%) and {co2_kg} kg CO2 with 0s extra delay!"
    )

    return EcoDrivingResponse(
        train_id=req.train_id,
        min_run_time_sec=round(t_min, 1),
        target_green_wave_time_sec=round(target_t, 1),
        coasting_start_km=round(best_coast_m / 1000.0, 2),
        recommended_cruise_kmh=round(best_v_kmh, 1),
        baseline_energy_kwh=round(e_base, 2),
        eco_energy_kwh=round(best_e, 2),
        energy_saved_kwh=round(saved_kwh, 2),
        energy_saved_pct=saved_pct,
        co2_saved_kg=co2_kg,
        baseline_profile=base_prof,
        eco_profile=best_prof,
        advisory_message=advisory,
    )