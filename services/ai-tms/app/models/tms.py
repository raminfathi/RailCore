from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class StopInput(BaseModel):
    station_id: str
    platform_track_id: str
    scheduled_arr_sec: float
    scheduled_dep_sec: float
    dwell_sec: float = 15.0
    arrived: bool = False
    completed: bool = False


class TrainScheduleInput(BaseModel):
    id: str
    name: str = ""
    train_type: Literal["PASSENGER", "FREIGHT"] = "PASSENGER"
    priority_weight: float | None = Field(None, description="Higher = more priority (default: EXP=3, REG=2, FRT=1)")
    direction: Literal["EASTBOUND", "WESTBOUND"]
    max_speed_kmh: float = 120.0
    current_delay_sec: float = 0.0
    spawn_time_sec: float = 0.0
    status: str = "SCHEDULED"
    stops: list[StopInput]


class BlockSpec(BaseModel):
    id: str
    west_station: str
    east_station: str
    length_m: float
    max_speed_kmh: float = 120.0
    single_track: bool = True


class StationSpec(BaseModel):
    id: str
    code: str
    km_position: float
    platform_tracks: list[str]  # e.g. ["TC_B_M1", "TC_B_L2"]


class OptimizeTrafficRequest(BaseModel):
    sim_time_sec: float = 0.0
    blocking_buffer_sec: int = Field(45, ge=15, le=180, description="Blocking time clearing + release buffer (Fig. 15)")
    stations: list[StationSpec]
    blocks: list[BlockSpec]
    trains: list[TrainScheduleInput]


class PredictedConflict(BaseModel):
    conflict_id: str
    conflict_type: Literal["SINGLE_TRACK_HEAD_ON", "SINGLE_TRACK_FOLLOWING", "STATION_CAPACITY"]
    resource_id: str
    train_a: str
    train_b: str
    window_start_sec: float
    window_end_sec: float
    severity: Literal["HIGH", "MEDIUM"]
    description: str


class TrajectoryPoint(BaseModel):
    time_sec: float
    km_position: float
    station_id: str
    platform_track_id: str


class TrainPlanResult(BaseModel):
    train_id: str
    train_type: str
    priority_weight: float
    direction: str
    scheduled_final_arr_sec: float
    planned_final_arr_sec: float
    final_delay_sec: float
    weighted_delay: float
    platform_by_station: dict[str, str]
    hold_until_sec: float
    trajectory: list[TrajectoryPoint]


class DispatcherRecommendation(BaseModel):
    train_id: str
    action: str
    reason: str
    platform_by_station: dict[str, str] = {}
    hold_until_sec: float = 0.0


class DispatchOverridePayload(BaseModel):
    train_id: str
    platform_by_station: dict[str, str]
    hold_until_sec: float


class DelayRiskReport(BaseModel):
    knock_on_risk_score: float = Field(..., ge=0, le=100)
    risk_level: Literal["LOW", "MODERATE", "HIGH", "CRITICAL"]
    bottleneck_block: str
    mixed_traffic_speed_ratio: float
    summary: str


class OptimizeTrafficResponse(BaseModel):
    solver_status: str
    solve_time_ms: float
    detected_conflicts: list[PredictedConflict]
    risk_report: DelayRiskReport

    # Before (FIFO) vs After (AI CP-SAT) KPIs
    baseline_total_delay_sec: float
    optimized_total_delay_sec: float
    baseline_weighted_delay: float
    optimized_weighted_delay: float
    delay_saved_sec: float
    weighted_delay_reduction_pct: float

    baseline_plans: list[TrainPlanResult]
    optimized_plans: list[TrainPlanResult]
    recommendations: list[DispatcherRecommendation]
    ixl_overrides: list[DispatchOverridePayload]