from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_iran_national_network_corridors_and_auto_signaling():
    res = client.get("/api/v1/national/network")
    assert res.status_code == 200
    corridors = res.json()["corridors"]
    assert len(corridors) == 6
    double_track = [c for c in corridors if not c["single_track"]]
    assert len(double_track) == 1 and double_track[0]["id"] == "corridor-tehran-garmsar-double"

    # Generate High-Speed Kashan-Badroud-Isfahan (4-Aspect 160 km/h), Double-Track Tehran-Garmsar & Semnan-Shahroud
    for cid, expected_sys in [
        ("corridor-semnan-shahroud", "THREE_ASPECT"),
        ("corridor-tehran-isfahan", "FOUR_ASPECT"),
        ("corridor-bafgh-bandar", "THREE_ASPECT"),
        ("corridor-tehran-garmsar-double", "FOUR_ASPECT"),
    ]:
        g = client.get(f"/api/v1/national/corridors/{cid}/generate")
        assert g.status_code == 200
        body = g.json()
        assert body["audit"]["graph_is_connected"] is True
        assert body["railcore_network"]["signaling_system"] == expected_sys