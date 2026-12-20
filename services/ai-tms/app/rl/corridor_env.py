from __future__ import annotations

from dataclasses import dataclass, field
import numpy as np

from app.conflict.detector import estimate_block_run_sec, infer_priority
from app.models.tms import OptimizeTrafficRequest, TrainPlanResult, TrajectoryPoint


@dataclass
class TrainSimState:
    train_id: str
    train_type: str
    priority: float
    direction: str
    max_speed_kmh: float
    stops: list
    cursor: int = 0
    arr_times: dict[int, float] = field(default_factory=dict)
    dep_times: dict[int, float] = field(default_factory=dict)
    platforms: dict[str, str] = field(default_factory=dict)
    current_delay: float = 0.0


class SingleTrackCorridorEnv:
    """
    Gymnasium-style Railway Dispatching MDP with Vital IXL Safety Shield (Action Masking).
    At every single-track block contention event, the RL agent selects WHICH safety-masked
    candidate train receives the next movement authority slot (preventing collisions & deadlocks).
    """

    FEATURE_DIM = 6

    def __init__(self, req: OptimizeTrafficRequest, lookahead_sec: float = 240.0):
        self.req = req
        self.lookahead_sec = lookahead_sec
        self.station_map = {s.id: s for s in req.stations}
        self.block_lookup: dict[tuple[str, str], tuple[str, float, float, bool]] = {}
        for b in req.blocks:
            self.block_lookup[(b.west_station, b.east_station)] = (b.id, b.length_m, b.max_speed_kmh, b.single_track)
            self.block_lookup[(b.east_station, b.west_station)] = (b.id, b.length_m, b.max_speed_kmh, b.single_track)

        self.trains: list[TrainSimState] = []
        self.block_free_at: dict[str, float] = {}
        self.platform_free_at: dict[str, float] = {}
        self.safety_violations: int = 0
        self.done: bool = False

    def reset(self, delay_perturbations: dict[str, float] | None = None) -> tuple[list[tuple[str, np.ndarray]], bool]:
        self.trains = []
        self.block_free_at = {b.id: 0.0 for b in self.req.blocks}
        self.platform_free_at = {p: 0.0 for s in self.req.stations for p in s.platform_tracks}
        self.safety_violations = 0
        self.done = False

        for t in self.req.trains:
            if t.status == "COMPLETED" or len(t.stops) < 2:
                continue
            extra = (delay_perturbations or {}).get(t.id, 0.0)
            eff_delay = max(0.0, t.current_delay_sec + extra)
            st = TrainSimState(
                train_id=t.id,
                train_type=t.train_type,
                priority=infer_priority(t),
                direction=t.direction,
                max_speed_kmh=t.max_speed_kmh,
                stops=t.stops,
                current_delay=eff_delay,
            )
            st.arr_times[0] = max(self.req.sim_time_sec, t.stops[0].scheduled_arr_sec + eff_delay)
            st.platforms[t.stops[0].station_id] = t.stops[0].platform_track_id
            self.trains.append(st)

        return self._get_decision_candidates()

    def _ready_dep(self, tr: TrainSimState) -> float:
        idx = tr.cursor
        s_from = tr.stops[idx]
        return max(
            tr.arr_times[idx] + s_from.dwell_sec,
            s_from.scheduled_dep_sec + tr.current_delay,
        )

    def _get_decision_candidates(self) -> tuple[list[tuple[str, np.ndarray]], bool]:
        """
        Finds the next bottleneck single-track block event and returns
        safety-shielded candidate trains along with their 6D feature vectors.
        """
        pending = [tr for tr in self.trains if tr.cursor < len(tr.stops) - 1]
        if not pending:
            self.done = True
            return [], True

        # Pick the block with the earliest feasible dispatch event
        best_evt_time = float("inf")
        target_block_id = ""
        for tr in pending:
            s_from = tr.stops[tr.cursor]
            s_to = tr.stops[tr.cursor + 1]
            bid, _, _, is_single = self.block_lookup[(s_from.station_id, s_to.station_id)]
            r_dep = self._ready_dep(tr)
            eff_dep = max(r_dep, self.block_free_at[bid]) if is_single else r_dep
            if eff_dep < best_evt_time:
                best_evt_time = eff_dep
                target_block_id = bid

        # Gather all trains wanting target_block_id within lookahead window (Safety-Masked!)
        competing: list[tuple[TrainSimState, float, int]] = []
        for tr in pending:
            s_from = tr.stops[tr.cursor]
            s_to = tr.stops[tr.cursor + 1]
            bid, length_m, max_v, is_single = self.block_lookup[(s_from.station_id, s_to.station_id)]
            if bid != target_block_id:
                continue
            r_dep = self._ready_dep(tr)
            eff_dep = max(r_dep, self.block_free_at[bid]) if is_single else r_dep
            if eff_dep <= best_evt_time + self.lookahead_sec:
                run_sec = estimate_block_run_sec(length_m, tr.max_speed_kmh, max_v)
                competing.append((tr, eff_dep, run_sec))

        if not competing:
            self.done = True
            return [], True

        earliest_eff = min(x[1] for x in competing)
        candidates: list[tuple[str, np.ndarray]] = []

        for tr, eff_dep, run_sec in competing:
            s_from = tr.stops[tr.cursor]
            s_to = tr.stops[tr.cursor + 1]
            cur_delay = max(0.0, eff_dep - s_from.scheduled_dep_sec)
            wait_gap = max(0.0, eff_dep - earliest_eff)

            # Opposing priority pressure waiting on the same block
            opp_prio = sum(
                other.priority for other, _, _ in competing
                if other.train_id != tr.train_id and other.direction != tr.direction
            )
            # Estimated weighted delay imposed on all OTHER competing trains if we pick `tr` now
            imposed_cost = 0.0
            new_free = eff_dep + run_sec + self.req.blocking_buffer_sec
            for other, other_eff, _ in competing:
                if other.train_id == tr.train_id:
                    continue
                extra_wait = max(0.0, new_free - other_eff)
                imposed_cost += other.priority * extra_wait

            # 6D rich domain feature vector phi(s, a)
            feats = np.array(
                [
                    tr.priority / 3.0,                          # f0: normalized priority weight
                    min(2.0, cur_delay / 300.0),                # f1: current lateness urgency
                    tr.max_speed_kmh / 140.0,                   # f2: block clearing speed
                    -min(2.0, wait_gap / 180.0),                # f3: idle time penalty to wait for this train
                    -min(3.0, imposed_cost / 1000.0),           # f4: knock-on weighted delay inflicted on others!
                    -min(1.5, opp_prio / 6.0) * (run_sec / 500.0),  # f5: blocking duration under opposing pressure
                ],
                dtype=np.float64,
            )
            candidates.append((tr.train_id, feats))

        return candidates, False

    def step(self, chosen_train_id: str) -> tuple[list[tuple[str, np.ndarray]], float, bool]:
        tr = next(t for t in self.trains if t.train_id == chosen_train_id)
        idx = tr.cursor
        s_from = tr.stops[idx]
        s_to = tr.stops[idx + 1]
        bid, length_m, max_v, is_single = self.block_lookup[(s_from.station_id, s_to.station_id)]
        run_sec = estimate_block_run_sec(length_m, tr.max_speed_kmh, max_v)

        r_dep = self._ready_dep(tr)
        # Vital Safety Shield guarantees zero single-track overlap
        actual_dep = max(r_dep, self.block_free_at[bid]) if is_single else r_dep
        actual_arr = actual_dep + run_sec

        # Choose free platform at destination station (Express prefers M1, else earliest-free)
        dest_spec = self.station_map[s_to.station_id]
        chosen_plat = dest_spec.platform_tracks[0]
        if tr.priority < 3.0 and len(dest_spec.platform_tracks) > 1:
            chosen_plat = dest_spec.platform_tracks[1]
        # Ensure platform NoOverlap via Vital check
        if self.platform_free_at[chosen_plat] > actual_arr:
            alt = min(dest_spec.platform_tracks, key=lambda p: self.platform_free_at[p])
            chosen_plat = alt
            if self.platform_free_at[chosen_plat] > actual_arr:
                actual_arr = self.platform_free_at[chosen_plat]
                actual_dep = max(actual_dep, actual_arr - run_sec)

        tr.dep_times[idx] = actual_dep
        tr.arr_times[idx + 1] = actual_arr
        tr.platforms[s_to.station_id] = chosen_plat

        if is_single:
            self.block_free_at[bid] = actual_arr + self.req.blocking_buffer_sec
        self.platform_free_at[chosen_plat] = actual_arr + s_to.dwell_sec + 20.0
        tr.cursor = idx + 1

        step_delay_increase = max(0.0, actual_arr - s_to.scheduled_arr_sec) - max(0.0, tr.arr_times[idx] - s_from.scheduled_arr_sec)
        step_reward = -(tr.priority * max(0.0, step_delay_increase)) / 300.0

        next_cands, done = self._get_decision_candidates()
        if done:
            # Terminal reward aligns with global weighted network delay objective
            total_w = self.total_weighted_delay()
            step_reward = -total_w / 1000.0
        return next_cands, step_reward, done

    def total_weighted_delay(self) -> float:
        total = 0.0
        for tr in self.trains:
            last_idx = len(tr.stops) - 1
            if last_idx in tr.arr_times:
                f_delay = max(0.0, tr.arr_times[last_idx] - tr.stops[last_idx].scheduled_arr_sec)
                total += f_delay * tr.priority
        return round(total, 1)

    def build_plans(self) -> list[TrainPlanResult]:
        plans: list[TrainPlanResult] = []
        for tr in self.trains:
            traj: list[TrajectoryPoint] = []
            for i, st in enumerate(tr.stops):
                km = self.station_map[st.station_id].km_position
                plat = tr.platforms.get(st.station_id, st.platform_track_id)
                a_t = tr.arr_times.get(i, st.scheduled_arr_sec)
                d_t = tr.dep_times.get(i, max(a_t + st.dwell_sec, st.scheduled_dep_sec))
                traj.append(TrajectoryPoint(time_sec=round(a_t, 1), km_position=km, station_id=st.station_id, platform_track_id=plat))
                traj.append(TrajectoryPoint(time_sec=round(d_t, 1), km_position=km, station_id=st.station_id, platform_track_id=plat))

            sched_end = tr.stops[-1].scheduled_arr_sec
            plan_end = tr.arr_times.get(len(tr.stops) - 1, sched_end)
            f_delay = max(0.0, plan_end - sched_end)
            plans.append(
                TrainPlanResult(
                    train_id=tr.train_id,
                    train_type=tr.train_type,
                    priority_weight=tr.priority,
                    direction=tr.direction,
                    scheduled_final_arr_sec=round(sched_end, 1),
                    planned_final_arr_sec=round(plan_end, 1),
                    final_delay_sec=round(f_delay, 1),
                    weighted_delay=round(f_delay * tr.priority, 1),
                    platform_by_station=dict(tr.platforms),
                    hold_until_sec=round(tr.dep_times.get(0, 0.0), 1),
                    trajectory=traj,
                )
            )
        return plans