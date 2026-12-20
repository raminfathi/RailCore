from fastapi import APIRouter, HTTPException

from app.capacity.headway import analyze_capacity
from app.models.tms import (
    BlockSpec,
    OptimizeTrafficRequest,
    OptimizeTrafficResponse,
    StationSpec,
    StopInput,
    TrainScheduleInput,
)
from app.models.topology import (
    AutoSignalingResponse,
    CapacityAnalysisRequest,
    CapacityAnalysisResponse,
    CorridorBlueprint,
)
from app.optimizer.cpsat_dispatcher import optimize_traffic_cpsat
from app.signaling_rules.auto_signaling import (
    build_preset_ir_3station_corridor,
    generate_corridor_signaling,
)

router = APIRouter(prefix="/api/v1", tags=["Signaling, Capacity & AI TMS"])


@router.post("/capacity/analyze", response_model=CapacityAnalysisResponse)
def post_capacity_analyze(req: CapacityAnalysisRequest) -> CapacityAnalysisResponse:
    try:
        return analyze_capacity(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/signaling/generate", response_model=AutoSignalingResponse)
def post_generate_signaling(bp: CorridorBlueprint) -> AutoSignalingResponse:
    try:
        return generate_corridor_signaling(bp)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/signaling/presets/corridor-3station", response_model=AutoSignalingResponse)
def get_preset_3station_corridor() -> AutoSignalingResponse:
    return generate_corridor_signaling(build_preset_ir_3station_corridor())


@router.post("/tms/optimize", response_model=OptimizeTrafficResponse)
def post_tms_optimize(req: OptimizeTrafficRequest) -> OptimizeTrafficResponse:
    return optimize_traffic_cpsat(req)


@router.get("/tms/demo-disruption", response_model=OptimizeTrafficResponse)
def get_tms_demo_disruption() -> OptimizeTrafficResponse:
    """
    Ready-made high-conflict single-track disruption benchmark:
    Slow Freight FRT-201 enters ST_A just before delayed Express EXP-101,
    while opposing Express EXP-104 & Regional REG-102 approach from ST_C!
    FIFO blindly dispatches FRT-201 first; CP-SAT shifts crossing & overtaking to slash weighted delay!
    """
    req = OptimizeTrafficRequest(
        sim_time_sec=0.0,
        blocking_buffer_sec=45,
        stations=[
            StationSpec(id="ST_A", code="A", km_position=0.0, platform_tracks=["TC_A_M1", "TC_A_L2"]),
            StationSpec(id="ST_B", code="B", km_position=10.0, platform_tracks=["TC_B_M1", "TC_B_L2"]),
            StationSpec(id="ST_C", code="C", km_position=20.0, platform_tracks=["TC_C_M1", "TC_C_L2"]),
        ],
        blocks=[
            BlockSpec(id="BLK_A_B", west_station="ST_A", east_station="ST_B", length_m=8500, max_speed_kmh=120, single_track=True),
            BlockSpec(id="BLK_B_C", west_station="ST_B", east_station="ST_C", length_m=7200, max_speed_kmh=120, single_track=True),
        ],
        trains=[
            TrainScheduleInput(
                id="FRT-201",
                name="Heavy Freight 201",
                train_type="FREIGHT",
                priority_weight=1.0,
                direction="EASTBOUND",
                max_speed_kmh=75,
                current_delay_sec=0,
                stops=[
                    StopInput(station_id="ST_A", platform_track_id="TC_A_L2", scheduled_arr_sec=60, scheduled_dep_sec=90, dwell_sec=20),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_L2", scheduled_arr_sec=570, scheduled_dep_sec=600, dwell_sec=30),
                    StopInput(station_id="ST_C", platform_track_id="TC_C_L2", scheduled_arr_sec=1010, scheduled_dep_sec=1030, dwell_sec=20),
                ],
            ),
            TrainScheduleInput(
                id="EXP-101",
                name="Tehran-Mashhad Express 101 (Delayed +90s)",
                train_type="PASSENGER",
                priority_weight=3.0,
                direction="EASTBOUND",
                max_speed_kmh=120,
                current_delay_sec=90,
                stops=[
                    StopInput(station_id="ST_A", platform_track_id="TC_A_M1", scheduled_arr_sec=15, scheduled_dep_sec=35, dwell_sec=15),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_M1", scheduled_arr_sec=335, scheduled_dep_sec=355, dwell_sec=20),
                    StopInput(station_id="ST_C", platform_track_id="TC_C_M1", scheduled_arr_sec=610, scheduled_dep_sec=625, dwell_sec=15),
                ],
            ),
            TrainScheduleInput(
                id="EXP-104",
                name="Opposing Express 104",
                train_type="PASSENGER",
                priority_weight=3.0,
                direction="WESTBOUND",
                max_speed_kmh=120,
                current_delay_sec=0,
                stops=[
                    StopInput(station_id="ST_C", platform_track_id="TC_C_M1", scheduled_arr_sec=120, scheduled_dep_sec=140, dwell_sec=15),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_M1", scheduled_arr_sec=395, scheduled_dep_sec=415, dwell_sec=20),
                    StopInput(station_id="ST_A", platform_track_id="TC_A_M1", scheduled_arr_sec=715, scheduled_dep_sec=730, dwell_sec=15),
                ],
            ),
            TrainScheduleInput(
                id="REG-102",
                name="Shahroud Regional 102",
                train_type="PASSENGER",
                priority_weight=2.0,
                direction="WESTBOUND",
                max_speed_kmh=100,
                current_delay_sec=0,
                stops=[
                    StopInput(station_id="ST_C", platform_track_id="TC_C_L2", scheduled_arr_sec=480, scheduled_dep_sec=500, dwell_sec=15),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_L2", scheduled_arr_sec=805, scheduled_dep_sec=825, dwell_sec=20),
                    StopInput(station_id="ST_A", platform_track_id="TC_A_L2", scheduled_arr_sec=1185, scheduled_dep_sec=1200, dwell_sec=15),
                ],
            ),
        ],
    )
    return optimize_traffic_cpsat(req)