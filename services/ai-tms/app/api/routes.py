from fastapi import APIRouter, HTTPException

from app.capacity.headway import analyze_capacity
from app.models.topology import (
    AutoSignalingResponse,
    CapacityAnalysisRequest,
    CapacityAnalysisResponse,
    CorridorBlueprint,
)
from app.signaling_rules.auto_signaling import (
    build_preset_ir_3station_corridor,
    generate_corridor_signaling,
)

router = APIRouter(prefix="/api/v1", tags=["Signaling & Capacity"])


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