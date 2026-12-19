from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


# --- Capacity & Braking Request/Response Models ---

class CapacityAnalysisRequest(BaseModel):
    max_speed_kmh: float = Field(..., gt=0, le=350, description="Maximum line speed (km/h)")
    train_length_m: float = Field(350.0, gt=0, description="Train length L_T (m)")
    line_type: Literal["MAINLINE", "METRO"] = "MAINLINE"
    target_headway_sec: float | None = Field(
        None, gt=0, description="Desired operational headway (sec) to auto-select signaling system"
    )

    # Braking model selection: KINEMATIC (Eq 2.1) or UIC (Eq 2.2 / 2.3)
    braking_model: Literal["KINEMATIC", "UIC_PASSENGER", "UIC_FREIGHT"] = "KINEMATIC"
    braking_rate_ms2: float = Field(0.5, gt=0.1, le=2.0, description="Service braking rate b (m/s^2)")
    braking_percentage: float = Field(100.0, gt=10, le=250, description="UIC braking weight percentage (lambda)")
    brake_factor_psi: float = Field(1.0, ge=0.5, le=1.25, description="UIC brake type factor (psi: 0.5..1.25)")
    gradient_permille: float = Field(0.0, ge=-40.0, le=40.0, description="Gradient in permille (+uphill, -downhill)")

    # Signaling parameters
    sighting_time_sec: float = Field(10.0, ge=0, description="Driver sighting time S (default 10s per IUST)")
    overlap_3aspect_m: float = Field(300.0, ge=0)
    overlap_4aspect_m: float = Field(200.0, ge=0)
    two_aspect_block_length_m: float = Field(1500.0, gt=0)
    moving_block_safety_margin_m: float = Field(150.0, ge=0)


class SystemHeadwayMetrics(BaseModel):
    system: str
    signal_spacing_m: float
    overlap_m: float
    spatial_headway_m: float
    signaling_headway_sec: float
    operational_headway_sec: float
    signaling_capacity_tph: float
    operational_capacity_tph: float
    meets_target: bool | None = None


class CapacityAnalysisResponse(BaseModel):
    max_speed_kmh: float
    line_type: str
    operational_factor: float
    service_braking_distance_m: float
    recommended_distant_spacing_min_m: float
    recommended_distant_spacing_max_m: float
    sighting_distance_m: float
    recommended_system: str
    systems: list[SystemHeadwayMetrics]


# --- Raw Station & Corridor Blueprint Models (Auto-Signaling Input) ---

class StationBlueprint(BaseModel):
    id: str = Field(..., description="Unique station ID, e.g., ST_A")
    code: str = Field(..., description="Short prefix for equipment IDs, e.g., A")
    name: str
    km_position: float = Field(..., ge=0)
    passing_tracks: Literal[2, 3] = Field(
        2, description="Number of running tracks (2 = Main + Loop; 3 = Main + Loop + Siding/Trap)"
    )
    has_siding_trap: bool = Field(
        False, description="If true, adds Siding Track 3 with Priority-1 Flank Escape turnout"
    )
    platform_length_m: float = Field(650.0, ge=150)
    point_zone_length_m: float = Field(200.0, ge=50)
    max_speed_main_kmh: float = Field(120.0, gt=0)
    max_speed_loop_kmh: float = Field(40.0, gt=0)


class InterstationSegmentBlueprint(BaseModel):
    id: str = Field(..., description="Block ID, e.g., BLK_A_B")
    west_station: str
    east_station: str
    length_m: float = Field(..., gt=200)
    single_track: bool = True
    max_speed_kmh: float = Field(120.0, gt=0)
    gradient_permille: float = 0.0


class CorridorBlueprint(BaseModel):
    network_id: str = "corridor-ir-3station"
    line_type: Literal["MAINLINE", "METRO"] = "MAINLINE"
    signaling_system: Literal["AUTO", "TWO_ASPECT", "THREE_ASPECT", "FOUR_ASPECT"] = "AUTO"
    target_headway_sec: float = Field(300.0, gt=30)
    braking_rate_ms2: float = Field(0.5, gt=0.1)
    train_length_m: float = Field(350.0, gt=50)
    default_approach_timer_sec: float = Field(60.0, ge=0)
    stations: list[StationBlueprint]
    segments: list[InterstationSegmentBlueprint]


class AutoSignalingAudit(BaseModel):
    total_stations: int
    total_tracks: int
    total_points: int
    total_signals: int
    total_blocks: int
    graph_is_connected: bool
    dc_tc_limit_warnings: list[str]
    detection_assignments: dict[str, str]
    capacity_summary: CapacityAnalysisResponse


class AutoSignalingResponse(BaseModel):
    railcore_network: dict
    audit: AutoSignalingAudit