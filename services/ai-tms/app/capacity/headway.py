from __future__ import annotations

import math

from app.models.topology import (
    CapacityAnalysisRequest,
    CapacityAnalysisResponse,
    SystemHeadwayMetrics,
)


def compute_service_braking_distance(req: CapacityAnalysisRequest) -> float:
    """
    Computes Service Braking Distance (SBD / L_BD) in meters.
    - KINEMATIC: v^2 / (2 * b)  [IUST Ch. 2, Eq. 2.1]
    - UIC_PASSENGER: 3.85 * v_kmh^2 / ([6.1 * psi * (1 + lambda/10)] + i)  [IUST Ch. 2, Eq. 2.2]
    - UIC_FREIGHT:   3.85 * v_kmh^2 / ((5.1 * psi * sqrt(lambda) - 5) + i) [IUST Ch. 2, Eq. 2.3]
      where lambda = braking percentage (>0), i = gradient permille (+uphill reduces SBD, -downhill increases SBD).
    """
    v_kmh = req.max_speed_kmh
    v_ms = v_kmh / 3.6

    if req.braking_model == "KINEMATIC":
        return (v_ms ** 2) / (2.0 * req.braking_rate_ms2)

    if req.braking_model == "UIC_PASSENGER":
        denom = (6.1 * req.brake_factor_psi * (1.0 + req.braking_percentage / 10.0)) + req.gradient_permille
    elif req.braking_model == "UIC_FREIGHT":
        denom = (5.1 * req.brake_factor_psi * math.sqrt(req.braking_percentage) - 5.0) + req.gradient_permille
    else:
        raise ValueError(f"Unsupported braking model: {req.braking_model}")

    if denom <= 1.0:
        raise ValueError(
            f"Unsafe braking denominator ({denom:.2f}): insufficient braking percentage for gradient {req.gradient_permille}‰"
        )
    return (3.85 * (v_kmh ** 2)) / denom


def analyze_capacity(req: CapacityAnalysisRequest) -> CapacityAnalysisResponse:
    """
    Evaluates 2-Aspect, 3-Aspect, 4-Aspect, and Moving Block headways & capacities
    strictly following IUST Control & Signaling Chapter 2 (Eq. 2.4 - 2.12, Section 2.7).
    """
    v_ms = req.max_speed_kmh / 3.6
    sbd = compute_service_braking_distance(req)
    sighting_m = v_ms * req.sighting_time_sec

    # Operational Headway multiplier per IUST Section 2.7: +66% Mainline, +33% Metro
    op_factor = 1.66 if req.line_type == "MAINLINE" else 1.33

    def build_metrics(name: str, spacing_m: float, overlap_m: float, spatial_m: float) -> SystemHeadwayMetrics:
        sig_h_sec = spatial_m / v_ms
        op_h_sec = sig_h_sec * op_factor
        sig_cap = 3600.0 / sig_h_sec
        op_cap = 3600.0 / op_h_sec
        meets = None if req.target_headway_sec is None else (op_h_sec <= req.target_headway_sec)
        return SystemHeadwayMetrics(
            system=name,
            signal_spacing_m=round(spacing_m, 1),
            overlap_m=round(overlap_m, 1),
            spatial_headway_m=round(spatial_m, 1),
            signaling_headway_sec=round(sig_h_sec, 2),
            operational_headway_sec=round(op_h_sec, 2),
            signaling_capacity_tph=round(sig_cap, 2),
            operational_capacity_tph=round(op_cap, 2),
            meets_target=meets,
        )

    # 1. Two-Aspect (Eq. 2.4): H_L = L_T + O + X + L_BD + S
    h2_spatial = req.train_length_m + req.overlap_3aspect_m + req.two_aspect_block_length_m + sbd + sighting_m
    m_two = build_metrics("TWO_ASPECT", req.two_aspect_block_length_m, req.overlap_3aspect_m, h2_spatial)

    # 2. Three-Aspect (Eq. 2.7): H_L = L_T + O + 2 * L_BD + S (spacing >= SBD)
    h3_spatial = req.train_length_m + req.overlap_3aspect_m + (2.0 * sbd) + sighting_m
    m_three = build_metrics("THREE_ASPECT", sbd, req.overlap_3aspect_m, h3_spatial)

    # 3. Four-Aspect (Eq. 2.11): H_L = L_T + O + 1.5 * L_BD + S (spacing >= 0.5 * SBD)
    h4_spatial = req.train_length_m + req.overlap_4aspect_m + (1.5 * sbd) + sighting_m
    m_four = build_metrics("FOUR_ASPECT", 0.5 * sbd, req.overlap_4aspect_m, h4_spatial)

    # 4. Moving Block (Eq. 4.14): H_L = L_T + L_BD + SafetyMargin
    hmb_spatial = req.train_length_m + sbd + req.moving_block_safety_margin_m
    m_mb = build_metrics("MOVING_BLOCK", 0.0, 0.0, hmb_spatial)

    systems = [m_two, m_three, m_four, m_mb]

    # Recommend the simplest (most economical) signaling system meeting target operational headway
    recommended = "THREE_ASPECT"
    if req.target_headway_sec is not None:
        recommended = "MOVING_BLOCK"
        for sys_m in systems:
            if sys_m.meets_target:
                recommended = sys_m.system
                break
    else:
        recommended = "FOUR_ASPECT" if req.max_speed_kmh >= 140 else "THREE_ASPECT"

    return CapacityAnalysisResponse(
        max_speed_kmh=req.max_speed_kmh,
        line_type=req.line_type,
        operational_factor=op_factor,
        service_braking_distance_m=round(sbd, 2),
        # Per IUST p.19: recommended distant signal placement is 1.1*SBD to 1.5*SBD
        recommended_distant_spacing_min_m=round(1.1 * sbd, 1),
        recommended_distant_spacing_max_m=round(1.5 * sbd, 1),
        sighting_distance_m=round(sighting_m, 1),
        recommended_system=recommended,
        systems=systems,
    )