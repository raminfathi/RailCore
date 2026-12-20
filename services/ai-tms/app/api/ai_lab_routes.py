from fastapi import APIRouter, HTTPException

from app.ai_lab.eco_driving import (
    EcoDrivingRequest,
    EcoDrivingResponse,
    optimize_ato_eco_driving,
)
from app.ai_lab.point_diagnostics import (
    FaultScenario,
    PointDiagnosticResponse,
    analyze_point_machine_current,
)
from app.models.tms import (
    BlockSpec,
    OptimizeTrafficRequest,
    StationSpec,
    StopInput,
    TrainScheduleInput,
)
from app.rl.safe_rl_agent import (
    PolicyType,
    SavedRLModelMeta,
    ThreeWayBenchmarkResponse,
    evaluate_saved_rl_model,
    list_saved_rl_models,
    run_three_way_benchmark,
)

ai_lab_router = APIRouter(prefix="/api/v1/ai-lab", tags=["Phase 9 AI & Safe-RL Lab"])


def _default_disruption_request() -> OptimizeTrafficRequest:
    return OptimizeTrafficRequest(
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
                id="FRT-201", name="Heavy Freight 201", train_type="FREIGHT", priority_weight=1.0,
                direction="EASTBOUND", max_speed_kmh=75, current_delay_sec=0,
                stops=[
                    StopInput(station_id="ST_A", platform_track_id="TC_A_L2", scheduled_arr_sec=60, scheduled_dep_sec=90, dwell_sec=20),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_L2", scheduled_arr_sec=570, scheduled_dep_sec=600, dwell_sec=30),
                    StopInput(station_id="ST_C", platform_track_id="TC_C_L2", scheduled_arr_sec=1010, scheduled_dep_sec=1030, dwell_sec=20),
                ],
            ),
            TrainScheduleInput(
                id="EXP-101", name="Express 101 (+90s)", train_type="PASSENGER", priority_weight=3.0,
                direction="EASTBOUND", max_speed_kmh=120, current_delay_sec=90,
                stops=[
                    StopInput(station_id="ST_A", platform_track_id="TC_A_M1", scheduled_arr_sec=15, scheduled_dep_sec=35, dwell_sec=15),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_M1", scheduled_arr_sec=335, scheduled_dep_sec=355, dwell_sec=20),
                    StopInput(station_id="ST_C", platform_track_id="TC_C_M1", scheduled_arr_sec=610, scheduled_dep_sec=625, dwell_sec=15),
                ],
            ),
            TrainScheduleInput(
                id="EXP-104", name="Opposing Express 104", train_type="PASSENGER", priority_weight=3.0,
                direction="WESTBOUND", max_speed_kmh=120, current_delay_sec=0,
                stops=[
                    StopInput(station_id="ST_C", platform_track_id="TC_C_M1", scheduled_arr_sec=120, scheduled_dep_sec=140, dwell_sec=15),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_M1", scheduled_arr_sec=395, scheduled_dep_sec=415, dwell_sec=20),
                    StopInput(station_id="ST_A", platform_track_id="TC_A_M1", scheduled_arr_sec=715, scheduled_dep_sec=730, dwell_sec=15),
                ],
            ),
            TrainScheduleInput(
                id="REG-102", name="Regional 102", train_type="PASSENGER", priority_weight=2.0,
                direction="WESTBOUND", max_speed_kmh=100, current_delay_sec=0,
                stops=[
                    StopInput(station_id="ST_C", platform_track_id="TC_C_L2", scheduled_arr_sec=480, scheduled_dep_sec=500, dwell_sec=15),
                    StopInput(station_id="ST_B", platform_track_id="TC_B_L2", scheduled_arr_sec=805, scheduled_dep_sec=825, dwell_sec=20),
                    StopInput(station_id="ST_A", platform_track_id="TC_A_L2", scheduled_arr_sec=1185, scheduled_dep_sec=1200, dwell_sec=15),
                ],
            ),
        ],
    )


@ai_lab_router.post("/rl-benchmark", response_model=ThreeWayBenchmarkResponse)
def post_rl_three_way_benchmark(
    episodes: int = 120,
    mc_runs: int = 15,
    policy_type: PolicyType = "neural_mlp",
    save_model: bool = True,
) -> ThreeWayBenchmarkResponse:
    return run_three_way_benchmark(
        _default_disruption_request(),
        episodes=min(max(episodes, 30), 300),
        mc_runs=min(max(mc_runs, 5), 30),
        policy_type=policy_type,
        save_model=save_model,
    )


@ai_lab_router.get("/rl-models", response_model=list[SavedRLModelMeta])
def get_saved_rl_models() -> list[SavedRLModelMeta]:
    return list_saved_rl_models()


@ai_lab_router.post("/rl-models/{model_id}/evaluate", response_model=ThreeWayBenchmarkResponse)
def post_evaluate_saved_rl_model(model_id: str, mc_runs: int = 15) -> ThreeWayBenchmarkResponse:
    try:
        return evaluate_saved_rl_model(_default_disruption_request(), model_id=model_id, mc_runs=min(max(mc_runs, 5), 30))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@ai_lab_router.post("/eco-driving", response_model=EcoDrivingResponse)
def post_eco_driving(req: EcoDrivingRequest) -> EcoDrivingResponse:
    return optimize_ato_eco_driving(req)


@ai_lab_router.get("/point-diagnostics", response_model=PointDiagnosticResponse)
def get_point_diagnostics(point_id: str = "P_B_101", condition: FaultScenario = "HEALTHY") -> PointDiagnosticResponse:
    return analyze_point_machine_current(point_id=point_id, condition=condition)