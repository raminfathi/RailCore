from __future__ import annotations

from app.models.tms import DelayRiskReport, OptimizeTrafficRequest, PredictedConflict


def estimate_knock_on_delay_risk(
    req: OptimizeTrafficRequest, conflicts: list[PredictedConflict]
) -> DelayRiskReport:
    """
    Computes corridor secondary (knock-on) delay propagation risk from:
    1. Mixed-traffic speed heterogeneity (Express vs. Freight ratio — IUST Ch. 2.7.1).
    2. Single-track conflict density and overlap duration.
    3. Current primary delay magnitude.
    """
    active_trains = [t for t in req.trains if t.status != "COMPLETED"]
    if not active_trains:
        return DelayRiskReport(
            knock_on_risk_score=0.0,
            risk_level="LOW",
            bottleneck_block="NONE",
            mixed_traffic_speed_ratio=1.0,
            summary="No active trains in corridor.",
        )

    speeds = [t.max_speed_kmh for t in active_trains]
    speed_ratio = round(max(speeds) / max(min(speeds), 1.0), 2)
    total_primary_delay = sum(max(0.0, t.current_delay_sec) for t in active_trains)

    # Identify most conflicted single-track block
    blk_counts: dict[str, int] = {b.id: 0 for b in req.blocks}
    total_overlap_sec = 0.0
    for c in conflicts:
        blk_counts[c.resource_id] = blk_counts.get(c.resource_id, 0) + 1
        total_overlap_sec += max(0.0, c.window_end_sec - c.window_start_sec)

    bottleneck = max(blk_counts, key=lambda k: blk_counts[k]) if blk_counts else "NONE"
    if blk_counts.get(bottleneck, 0) == 0 and req.blocks:
        bottleneck = max(req.blocks, key=lambda b: b.length_m).id

    # Weighted risk score [0..100]
    score = (
        min(45.0, len(conflicts) * 18.0)
        + min(25.0, (speed_ratio - 1.0) * 30.0)
        + min(20.0, total_primary_delay / 30.0)
        + min(10.0, total_overlap_sec / 60.0)
    )
    score = round(min(100.0, max(0.0, score)), 1)

    if score >= 75:
        level = "CRITICAL"
    elif score >= 50:
        level = "HIGH"
    elif score >= 25:
        level = "MODERATE"
    else:
        level = "LOW"

    summary = (
        f"Knock-on risk {level} ({score}/100): {len(conflicts)} conflict(s) predicted; "
        f"bottleneck={bottleneck}; mixed-traffic speed ratio={speed_ratio}x."
    )
    return DelayRiskReport(
        knock_on_risk_score=score,
        risk_level=level,
        bottleneck_block=bottleneck,
        mixed_traffic_speed_ratio=speed_ratio,
        summary=summary,
    )