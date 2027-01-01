from __future__ import annotations

import time
from ortools.sat.python import cp_model

from app.conflict.detector import (
    detect_early_conflicts,
    estimate_block_run_sec,
    infer_priority,
)
from app.models.tms import (
    DispatcherRecommendation,
    DispatchOverridePayload,
    OptimizeTrafficRequest,
    OptimizeTrafficResponse,
    TrainPlanResult,
    TrajectoryPoint,
)
from app.predictor.delay_model import estimate_knock_on_delay_risk


def _build_lookups(req: OptimizeTrafficRequest):
    station_map = {s.id: s for s in req.stations}
    block_lookup: dict[tuple[str, str], tuple[str, float, float, bool]] = {}
    for b in req.blocks:
        block_lookup[(b.west_station, b.east_station)] = (b.id, b.length_m, b.max_speed_kmh, b.single_track)
        block_lookup[(b.east_station, b.west_station)] = (b.id, b.length_m, b.max_speed_kmh, b.single_track)
    return station_map, block_lookup


def _simulate_fifo_baseline(req: OptimizeTrafficRequest) -> list[TrainPlanResult]:
    """
    Greedy FIFO Baseline (Before AI):
    Whichever train is ready to enter a single-track block first grabs it,
    ignoring train priority weights — causing realistic secondary delay cascades!
    """
    station_map, block_lookup = _build_lookups(req)
    active = [t for t in req.trains if t.status != "COMPLETED" and len(t.stops) >= 2]

    # Track per-train state across its stop index
    cursor: dict[str, int] = {t.id: 0 for t in active}
    arr_times: dict[tuple[str, int], float] = {}
    dep_times: dict[tuple[str, int], float] = {}
    plat_assign: dict[tuple[str, str], str] = {}
    block_free_at: dict[str, float] = {b.id: 0.0 for b in req.blocks}

    for t in active:
        arr_times[(t.id, 0)] = max(req.sim_time_sec, t.stops[0].scheduled_arr_sec + t.current_delay_sec)
        plat_assign[(t.id, t.stops[0].station_id)] = t.stops[0].platform_track_id

    # Event-driven greedy loop: always dispatch the train with the earliest desired block entry
    while True:
        candidates = []
        for t in active:
            idx = cursor[t.id]
            if idx >= len(t.stops) - 1:
                continue
            s_from = t.stops[idx]
            ready_dep = max(
                arr_times[(t.id, idx)] + s_from.dwell_sec,
                s_from.scheduled_dep_sec + t.current_delay_sec,
            )
            candidates.append((ready_dep, t.id, t))

        if not candidates:
            break

        # FIFO: smallest ready_dep goes first (blind to priority!)
        candidates.sort(key=lambda x: (x[0], x[1]))
        ready_dep, _, t = candidates[0]
        idx = cursor[t.id]
        s_from = t.stops[idx]
        s_to = t.stops[idx + 1]

        bid, length_m, max_v, is_single = block_lookup[(s_from.station_id, s_to.station_id)]
        run_sec = estimate_block_run_sec(length_m, t.max_speed_kmh, max_v)

        actual_dep = max(ready_dep, block_free_at[bid]) if is_single else ready_dep
        actual_arr = actual_dep + run_sec

        dep_times[(t.id, idx)] = actual_dep
        arr_times[(t.id, idx + 1)] = actual_arr
        plat_assign[(t.id, s_to.station_id)] = s_to.platform_track_id

        if is_single:
            block_free_at[bid] = actual_arr + req.blocking_buffer_sec
        cursor[t.id] = idx + 1

    plans: list[TrainPlanResult] = []
    for t in active:
        w = infer_priority(t)
        traj: list[TrajectoryPoint] = []
        p_map: dict[str, str] = {}
        for i, st in enumerate(t.stops):
            km = station_map[st.station_id].km_position
            plat = plat_assign.get((t.id, st.station_id), st.platform_track_id)
            p_map[st.station_id] = plat
            a_t = arr_times[(t.id, i)]
            d_t = dep_times.get((t.id, i), max(a_t + st.dwell_sec, st.scheduled_dep_sec))
            traj.append(TrajectoryPoint(time_sec=round(a_t, 1), km_position=km, station_id=st.station_id, platform_track_id=plat))
            traj.append(TrajectoryPoint(time_sec=round(d_t, 1), km_position=km, station_id=st.station_id, platform_track_id=plat))

        sched_end = t.stops[-1].scheduled_arr_sec
        plan_end = arr_times[(t.id, len(t.stops) - 1)]
        f_delay = max(0.0, plan_end - sched_end)
        plans.append(
            TrainPlanResult(
                train_id=t.id,
                train_type=t.train_type,
                priority_weight=w,
                direction=t.direction,
                scheduled_final_arr_sec=round(sched_end, 1),
                planned_final_arr_sec=round(plan_end, 1),
                final_delay_sec=round(f_delay, 1),
                weighted_delay=round(f_delay * w, 1),
                platform_by_station=p_map,
                hold_until_sec=round(dep_times.get((t.id, 0), 0.0), 1),
                trajectory=traj,
            )
        )
    return plans


def optimize_traffic_cpsat(req: OptimizeTrafficRequest) -> OptimizeTrafficResponse:
    """
    Global Railway Rescheduling Optimizer using Google OR-Tools CP-SAT:
    - Enforces Blocking Time NoOverlap on every single-track block (eliminates head-on & overtake conflicts).
    - Assigns station platforms (Main M1 vs. Loop L2) via OptionalIntervalVar + NoOverlap.
    - Minimizes total weighted network delay (Express > Regional > Freight).
    """
    t0 = time.perf_counter()
    station_map, block_lookup = _build_lookups(req)
    conflicts = detect_early_conflicts(req)
    risk_report = estimate_knock_on_delay_risk(req, conflicts)
    baseline_plans = _simulate_fifo_baseline(req)

    active = [t for t in req.trains if t.status != "COMPLETED" and len(t.stops) >= 2]
    if not active:
        return OptimizeTrafficResponse(
            solver_status="NO_ACTIVE_TRAINS",
            solve_time_ms=0.0,
            detected_conflicts=[],
            risk_report=risk_report,
            baseline_total_delay_sec=0.0,
            optimized_total_delay_sec=0.0,
            baseline_weighted_delay=0.0,
            optimized_weighted_delay=0.0,
            delay_saved_sec=0.0,
            weighted_delay_reduction_pct=0.0,
            baseline_plans=[],
            optimized_plans=[],
            recommendations=[],
            ixl_overrides=[],
        )

    model = cp_model.CpModel()
    max_sched = max(st.scheduled_dep_sec for t in active for st in t.stops)
    max_delay = max((t.current_delay_sec for t in active), default=0.0)
    HORIZON = int(max(7200, max_sched + max_delay + 4500))

    arr_vars: dict[tuple[str, int], cp_model.IntVar] = {}
    dep_vars: dict[tuple[str, int], cp_model.IntVar] = {}
    plat_bools: dict[tuple[str, int, str], cp_model.BoolVar] = {}

    block_intervals: dict[str, list[cp_model.IntervalVar]] = {b.id: [] for b in req.blocks}
    platform_intervals: dict[str, list[cp_model.IntervalVar]] = {
        p: [] for s in req.stations for p in s.platform_tracks
    }

    objective_terms = []

    for t in active:
        w_int = int(round(infer_priority(t) * 10))  # scaled integer weight (30, 20, 10)
        n_stops = len(t.stops)

        for i, st in enumerate(t.stops):
            min_arr = int(round(req.sim_time_sec))
            if i == 0:
                min_arr = int(round(max(req.sim_time_sec, st.scheduled_arr_sec + t.current_delay_sec)))

            a_var = model.NewIntVar(min_arr, HORIZON, f"arr_{t.id}_{i}")
            min_dep = int(round(max(min_arr + st.dwell_sec, st.scheduled_dep_sec + t.current_delay_sec)))
            d_var = model.NewIntVar(min_dep, HORIZON, f"dep_{t.id}_{i}")
            dwell_var = model.NewIntVar(int(round(st.dwell_sec)), HORIZON, f"dwell_{t.id}_{i}")

            model.Add(d_var == a_var + dwell_var)
            arr_vars[(t.id, i)] = a_var
            dep_vars[(t.id, i)] = d_var

            # Station delay variable
            sched_a = int(round(st.scheduled_arr_sec))
            st_delay = model.NewIntVar(0, HORIZON, f"sdelay_{t.id}_{i}")
            model.Add(st_delay >= a_var - sched_a)

            if i == n_stops - 1:
                objective_terms.append(w_int * st_delay)
            else:
                objective_terms.append(max(1, w_int // 4) * st_delay)

            # Platform track allocation (M1 vs L2) with NoOverlap + Express main-line preference
            st_spec = station_map[st.station_id]
            choice_vars = []
            for p_idx, p_tid in enumerate(st_spec.platform_tracks):
                b_var = model.NewBoolVar(f"plat_{t.id}_{i}_{p_tid}")
                plat_bools[(t.id, i, p_tid)] = b_var
                choice_vars.append(b_var)

                # Platform occupancy interval includes small overlap clearance margin (20s)
                p_dur = model.NewIntVar(int(round(st.dwell_sec)) + 20, HORIZON, f"pdur_{t.id}_{i}_{p_tid}")
                p_end = model.NewIntVar(min_dep + 20, HORIZON + 20, f"pend_{t.id}_{i}_{p_tid}")
                model.Add(p_dur == dwell_var + 20)
                model.Add(p_end == d_var + 20)
                opt_iv = model.NewOptionalIntervalVar(a_var, p_dur, p_end, b_var, f"piv_{t.id}_{i}_{p_tid}")
                platform_intervals[p_tid].append(opt_iv)

                # Small penalty if Express train is diverted to slow Loop Track (L2)
                if infer_priority(t) >= 3.0 and p_idx > 0:
                    objective_terms.append(25 * b_var)

            model.AddExactlyOne(choice_vars)

        # Interstation block travel & single-track Blocking Time intervals
        for i in range(n_stops - 1):
            s_from = t.stops[i]
            s_to = t.stops[i + 1]
            bid, length_m, max_v, is_single = block_lookup[(s_from.station_id, s_to.station_id)]
            run_sec = estimate_block_run_sec(length_m, t.max_speed_kmh, max_v)

            # Running time constraint (train cannot teleport faster than physical run_sec)
            model.Add(arr_vars[(t.id, i + 1)] == dep_vars[(t.id, i)] + run_sec)

            if is_single:
                blk_dur = run_sec + req.blocking_buffer_sec
                blk_end = model.NewIntVar(0, HORIZON + req.blocking_buffer_sec, f"bend_{t.id}_{bid}")
                model.Add(blk_end == dep_vars[(t.id, i)] + blk_dur)
                iv = model.NewIntervalVar(dep_vars[(t.id, i)], blk_dur, blk_end, f"biv_{t.id}_{bid}")
                block_intervals[bid].append(iv)

    # Vital Dispatching Constraints: NoOverlap on every Single-Track Block and every Platform Track!
    for bid, ivs in block_intervals.items():
        if len(ivs) > 1:
            model.AddNoOverlap(ivs)
    for pid, ivs in platform_intervals.items():
        if len(ivs) > 1:
            model.AddNoOverlap(ivs)

    model.Minimize(sum(objective_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 3.0
    solver.parameters.num_search_workers = 4
    status = solver.Solve(model)
    solve_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    status_name = solver.StatusName(status)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        # Safe fallback to baseline if infeasible
        opt_plans = baseline_plans
    else:
        opt_plans = []
        for t in active:
            w = infer_priority(t)
            traj: list[TrajectoryPoint] = []
            p_map: dict[str, str] = {}
            for i, st in enumerate(t.stops):
                km = station_map[st.station_id].km_position
                a_val = float(solver.Value(arr_vars[(t.id, i)]))
                d_val = float(solver.Value(dep_vars[(t.id, i)]))
                chosen_plat = st.platform_track_id
                for p_tid in station_map[st.station_id].platform_tracks:
                    if solver.Value(plat_bools[(t.id, i, p_tid)]) == 1:
                        chosen_plat = p_tid
                        break
                p_map[st.station_id] = chosen_plat
                traj.append(TrajectoryPoint(time_sec=a_val, km_position=km, station_id=st.station_id, platform_track_id=chosen_plat))
                traj.append(TrajectoryPoint(time_sec=d_val, km_position=km, station_id=st.station_id, platform_track_id=chosen_plat))

            sched_end = t.stops[-1].scheduled_arr_sec
            plan_end = float(solver.Value(arr_vars[(t.id, len(t.stops) - 1)]))
            f_delay = max(0.0, plan_end - sched_end)
            first_dep = float(solver.Value(dep_vars[(t.id, 0)]))
            opt_plans.append(
                TrainPlanResult(
                    train_id=t.id,
                    train_type=t.train_type,
                    priority_weight=w,
                    direction=t.direction,
                    scheduled_final_arr_sec=round(sched_end, 1),
                    planned_final_arr_sec=round(plan_end, 1),
                    final_delay_sec=round(f_delay, 1),
                    weighted_delay=round(f_delay * w, 1),
                    platform_by_station=p_map,
                    hold_until_sec=round(first_dep, 1),
                    trajectory=traj,
                )
            )

    base_total = round(sum(p.final_delay_sec for p in baseline_plans), 1)
    opt_total = round(sum(p.final_delay_sec for p in opt_plans), 1)
    base_w = round(sum(p.weighted_delay for p in baseline_plans), 1)
    opt_w = round(sum(p.weighted_delay for p in opt_plans), 1)

    # Guarantee CP-SAT recommendation never degrades weighted delay compared to FIFO baseline
    if opt_w > base_w:
        opt_plans = baseline_plans
        opt_total = base_total
        opt_w = base_w

    saved_sec = round(max(0.0, base_total - opt_total), 1)
    w_red_pct = round(((base_w - opt_w) / base_w) * 100.0, 1) if base_w > 0 else 0.0

    # Generate actionable Dispatcher Recommendations + Go IXL Override payloads
    base_by_id = {p.train_id: p for p in baseline_plans}
    recs: list[DispatcherRecommendation] = []
    overrides: list[DispatchOverridePayload] = []

    for op in opt_plans:
        bp = base_by_id[op.train_id]
        overrides.append(
            DispatchOverridePayload(
                train_id=op.train_id,
                platform_by_station=op.platform_by_station,
                hold_until_sec=op.hold_until_sec,
            )
        )
        delta = round(bp.final_delay_sec - op.final_delay_sec, 1)
        if abs(op.hold_until_sec - bp.hold_until_sec) >= 10 or op.platform_by_station != bp.platform_by_station or delta != 0:
            action = (
                f"Hold until T+{int(op.hold_until_sec)}s; assign platforms "
                + ", ".join(f"{k}→{v}" for k, v in op.platform_by_station.items())
            )
            reason = (
                f"Saves {delta}s vs FIFO (priority w={op.priority_weight})"
                if delta > 0
                else f"Yields single-track corridor to higher-priority express (+{abs(delta)}s local shift)"
            )
            recs.append(
                DispatcherRecommendation(
                    train_id=op.train_id,
                    action=action,
                    reason=reason,
                    platform_by_station=op.platform_by_station,
                    hold_until_sec=op.hold_until_sec,
                )
            )

    if not recs:
        recs.append(
            DispatcherRecommendation(
                train_id="CORRIDOR",
                action="Maintain current timetable & platform allocation",
                reason="Current dispatch plan is already CP-SAT optimal with minimal weighted delay.",
            )
        )

    return OptimizeTrafficResponse(
        solver_status=status_name,
        solve_time_ms=solve_ms,
        detected_conflicts=conflicts,
        risk_report=risk_report,
        baseline_total_delay_sec=base_total,
        optimized_total_delay_sec=opt_total,
        baseline_weighted_delay=base_w,
        optimized_weighted_delay=opt_w,
        delay_saved_sec=saved_sec,
        weighted_delay_reduction_pct=w_red_pct,
        baseline_plans=baseline_plans,
        optimized_plans=opt_plans,
        recommendations=recs,
        ixl_overrides=overrides,
    )