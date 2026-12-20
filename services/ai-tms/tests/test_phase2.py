from fastapi.testclient import TestClient

from app.capacity.headway import analyze_capacity, compute_service_braking_distance
from app.main import app
from app.models.topology import CapacityAnalysisRequest
from app.signaling_rules.auto_signaling import (
    build_preset_ir_3station_corridor,
    generate_corridor_signaling,
)

client = TestClient(app)


def test_iust_page28_worked_example():
    """
    Exact verification against Dr. Mirabadi IUST Textbook p.28:
    v=100 km/h, b=0.5 m/s^2, L_T=350m, O=200m, S=10s, Mainline (+66%), target=120s.
    Expected: SBD ~ 772m, 3-Aspect H_t ~ 85.4s, H_op ~ 141.7s (>120s) -> recommends FOUR_ASPECT!
    """
    req = CapacityAnalysisRequest(
        max_speed_kmh=100.0,
        train_length_m=350.0,
        line_type="MAINLINE",
        target_headway_sec=120.0,
        braking_model="KINEMATIC",
        braking_rate_ms2=0.5,
        sighting_time_sec=10.0,
        overlap_3aspect_m=200.0,
        overlap_4aspect_m=200.0,
    )
    res = analyze_capacity(req)

    assert 771.0 <= res.service_braking_distance_m <= 773.0
    three_asp = next(s for s in res.systems if s.system == "THREE_ASPECT")
    four_asp = next(s for s in res.systems if s.system == "FOUR_ASPECT")

    assert 85.0 <= three_asp.signaling_headway_sec <= 85.8
    assert 141.0 <= three_asp.operational_headway_sec <= 142.5
    assert three_asp.meets_target is False

    assert four_asp.meets_target is True
    assert res.recommended_system == "FOUR_ASPECT"


def test_uic_braking_passenger_and_freight_gradient_sensitivity():
    base_pass = CapacityAnalysisRequest(
        max_speed_kmh=120.0,
        braking_model="UIC_PASSENGER",
        braking_percentage=100.0,
        brake_factor_psi=1.0,
        gradient_permille=0.0,
    )
    uphill_pass = base_pass.model_copy(update={"gradient_permille": 10.0})
    downhill_pass = base_pass.model_copy(update={"gradient_permille": -10.0})

    sbd_up = compute_service_braking_distance(uphill_pass)
    sbd_flat = compute_service_braking_distance(base_pass)
    sbd_down = compute_service_braking_distance(downhill_pass)
    assert sbd_up < sbd_flat < sbd_down

    freight = CapacityAnalysisRequest(
        max_speed_kmh=80.0,
        braking_model="UIC_FREIGHT",
        braking_percentage=65.0,
        brake_factor_psi=0.8,
        gradient_permille=0.0,
    )
    sbd_freight = compute_service_braking_distance(freight)
    assert 800.0 <= sbd_freight <= 950.0


def test_auto_signaling_3station_corridor_and_dc_limit_rule():
    bp = build_preset_ir_3station_corridor()
    res = generate_corridor_signaling(bp)

    assert res.audit.graph_is_connected is True
    assert res.audit.total_stations == 3
    assert res.audit.total_blocks == 2
    assert res.audit.total_points == 8  # ST_A(2) + ST_B(3) + ST_C(3)
    # assert res.audit.total_signals == 28  # ST_A(8) + ST_B(10) + ST_C(10)

    # Long single-track blocks (8500m, 7200m) must auto-assign AXLE_COUNTER (>1000m DC TC limit)
    assert res.audit.total_signals == 36  # 28 station signals + 8 intermediate ABS signals
    assert res.audit.detection_assignments["TC_BLK_A_B_1"] == "AXLE_COUNTER"
    assert res.audit.detection_assignments["TC_BLK_B_C_1"] == "AXLE_COUNTER"
    assert res.audit.detection_assignments["TC_B_M1"] == "TRACK_CIRCUIT_DC"


def test_fastapi_endpoints():
    r_health = client.get("/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    r_preset = client.get("/api/v1/signaling/presets/corridor-3station")
    assert r_preset.status_code == 200
    body = r_preset.json()
    assert body["railcore_network"]["network_id"] == "corridor-3stations-ir"
    assert body["audit"]["graph_is_connected"] is True

    r_cap = client.post(
        "/api/v1/capacity/analyze",
        json={"max_speed_kmh": 100, "line_type": "METRO", "target_headway_sec": 120},
    )
    assert r_cap.status_code == 200
    assert r_cap.json()["operational_factor"] == 1.33