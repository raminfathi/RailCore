from fastapi import APIRouter, HTTPException, Response

from app.integrations.railml_bridge import (
    RailGuardBrakingResult,
    RailGuardInspectionPayload,
    RailSightDMIPacket,
    build_railsight_dmi_packet,
    evaluate_railguard_braking,
    export_network_to_railml32,
)
from app.signaling_rules.auto_signaling import (
    build_preset_ir_3station_corridor,
    generate_corridor_signaling,
)

integrations_router = APIRouter(prefix="/api/v1", tags=["railML & Ecosystem Bridges"])


@integrations_router.get("/export/railml")
def get_export_preset_railml() -> Response:
    corridor = generate_corridor_signaling(build_preset_ir_3station_corridor())
    xml_text = export_network_to_railml32(corridor.railcore_network)
    return Response(content=xml_text, media_type="application/xml")


@integrations_router.post("/bridge/railguard-braking", response_model=RailGuardBrakingResult)
def post_railguard_braking(payload: RailGuardInspectionPayload) -> RailGuardBrakingResult:
    try:
        return evaluate_railguard_braking(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@integrations_router.get("/bridge/railsight-etcs-dmi", response_model=RailSightDMIPacket)
def get_railsight_dmi_sample(
    train_id: str = "EXP-101",
    current_speed_kmh: float = 112.0,
    track_max_speed_kmh: float = 120.0,
    next_signal_aspect: str = "YELLOW",
    distance_to_signal_m: float = 840.0,
    atp_emergency: bool = False,
) -> RailSightDMIPacket:
    return build_railsight_dmi_packet(
        train_id=train_id,
        current_speed_kmh=current_speed_kmh,
        track_max_speed_kmh=track_max_speed_kmh,
        next_signal_aspect=next_signal_aspect,
        distance_to_signal_m=distance_to_signal_m,
        atp_emergency=atp_emergency,
    )