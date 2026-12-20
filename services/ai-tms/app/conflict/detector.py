from __future__ import annotations

from app.models.tms import OptimizeTrafficRequest, PredictedConflict, TrainScheduleInput


def infer_priority(tr: TrainScheduleInput) -> float:
    if tr.priority_weight is not None:
        return tr.priority_weight
    if tr.train_type == "FREIGHT" or tr.id.startswith("FRT"):
        return 1.0
    if tr.id.startswith("EXP"):
        return 3.0
    return 2.0


def estimate_block_run_sec(length_m: float, train_max_kmh: float, block_max_kmh: float) -> int:
    """Effective running time accounting for acceleration/deceleration ramps."""
    eff_ms = (min(train_max_kmh, block_max_kmh) * 0.85) / 3.6
    return max(30, int(round(length_m / max(eff_ms, 5.0))))


def detect_early_conflicts(req: OptimizeTrafficRequest) -> list[PredictedConflict]:
    """
    Projects unoptimized (free-running with current delays) trajectories across all
    single-track blocks and detects Head-On and Overtake/Following conflicts early.
    """
    block_lookup: dict[tuple[str, str], tuple[str, float, float, bool]] = {}
    for b in req.blocks:
        block_lookup[(b.west_station, b.east_station)] = (b.id, b.length_m, b.max_speed_kmh, b.single_track)
        block_lookup[(b.east_station, b.west_station)] = (b.id, b.length_m, b.max_speed_kmh, b.single_track)

    # Projected free-running block occupancies: (block_id, train_id, dir, start_t, end_t)
    usages: list[tuple[str, str, str, float, float]] = []

    for tr in req.trains:
        if tr.status == "COMPLETED" or len(tr.stops) < 2:
            continue
        cur_t = max(req.sim_time_sec, tr.stops[0].scheduled_arr_sec + tr.current_delay_sec)
        for i in range(len(tr.stops) - 1):
            s_from = tr.stops[i]
            s_to = tr.stops[i + 1]
            if s_from.completed and s_to.arrived:
                continue
            dep_t = max(cur_t + s_from.dwell_sec, s_from.scheduled_dep_sec + tr.current_delay_sec)
            blk = block_lookup.get((s_from.station_id, s_to.station_id))
            if not blk:
                continue
            bid, length_m, max_v, is_single = blk
            run_sec = estimate_block_run_sec(length_m, tr.max_speed_kmh, max_v)
            arr_next = dep_t + run_sec
            if is_single:
                usages.append((bid, tr.id, tr.direction, dep_t, arr_next + req.blocking_buffer_sec))
            cur_t = arr_next

    conflicts: list[PredictedConflict] = []
    idx = 1
    for i in range(len(usages)):
        b1, t1, d1, s1, e1 = usages[i]
        for j in range(i + 1, len(usages)):
            b2, t2, d2, s2, e2 = usages[j]
            if b1 != b2:
                continue
            ov_start = max(s1, s2)
            ov_end = min(e1, e2)
            if ov_start < ov_end:
                ctype = "SINGLE_TRACK_HEAD_ON" if d1 != d2 else "SINGLE_TRACK_FOLLOWING"
                sev = "HIGH" if d1 != d2 else "MEDIUM"
                conflicts.append(
                    PredictedConflict(
                        conflict_id=f"CONF-{idx:02d}",
                        conflict_type=ctype,
                        resource_id=b1,
                        train_a=t1,
                        train_b=t2,
                        window_start_sec=round(ov_start, 1),
                        window_end_sec=round(ov_end, 1),
                        severity=sev,
                        description=(
                            f"{ctype.replace('_', ' ')} on {b1}: {t1} ({d1}) overlaps {t2} ({d2}) "
                            f"for {round(ov_end - ov_start)}s"
                        ),
                    )
                )
                idx += 1

    return conflicts