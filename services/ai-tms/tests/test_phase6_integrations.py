import xml.etree.ElementTree as ET
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_railml_32_xml_export():
    res = client.get("/api/v1/export/railml")
    assert res.status_code == 200
    assert "application/xml" in res.headers["content-type"]
    root = ET.fromstring(res.text)
    assert root.attrib["version"] == "3.2"
    assert "ST_B" in res.text
    assert "P_B_103" in res.text


def test_railguard_pro_braking_bridge():
    res = client.post(
        "/api/v1/bridge/railguard-braking",
        json={
            "train_id": "FRT-201",
            "total_mass_tons": 2000,
            "braked_weight_tons": 1100,  # 55% braking weight
            "max_speed_kmh": 85,
            "gradient_permille": -8.0,
            "signal_spacing_m": 1000,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["braking_percentage_lambda"] == 55.0
    assert data["safe_for_corridor_spacing"] is False
    assert data["recommended_max_speed_kmh"] < 85.0


def test_railsight_etcs_dmi_bridge():
    res = client.get("/api/v1/bridge/railsight-etcs-dmi?next_signal_aspect=RED&distance_to_signal_m=420")
    assert res.status_code == 200
    data = res.json()
    assert data["target_speed_kmh"] == 0.0
    assert data["distance_to_go_m"] == 420.0