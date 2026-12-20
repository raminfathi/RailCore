from fastapi import APIRouter, HTTPException

from app.models.topology import AutoSignalingResponse
from app.signaling_rules.auto_signaling import generate_corridor_signaling
from app.signaling_rules.national_network import (
    NATIONAL_CORRIDORS,
    NationalNetworkResponse,
)

national_router = APIRouter(prefix="/api/v1/national", tags=["National Rail Network"])


@national_router.get("/network", response_model=NationalNetworkResponse)
def get_national_network() -> NationalNetworkResponse:
    return NationalNetworkResponse(corridors=[item[0] for item in NATIONAL_CORRIDORS.values()])


@national_router.get("/corridors/{corridor_id}/generate", response_model=AutoSignalingResponse)
def get_generate_national_corridor(corridor_id: str) -> AutoSignalingResponse:
    item = NATIONAL_CORRIDORS.get(corridor_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"Corridor '{corridor_id}' not found")
    return generate_corridor_signaling(item[1])