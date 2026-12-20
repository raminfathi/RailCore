from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_iran_national_network_corridors_and_auto_signaling():
    res = client.get("/api/v1/national/network")
    assert res.status_code == 200
    corridors = res.json()["corridors"]
    assert len(corridors) == 5

    # Generate High-Speed Kashan-Badroud-Isfahan (4-Aspect 160 km/h) & Semnan-Shahroud
    for cid, expected_sys in [
        ("corridor-semnan-shahroud", "THREE_ASPECT"),
        ("corridor-tehran-isfahan", "FOUR_ASPECT"),
        ("corridor-bafgh-bandar", "THREE_ASPECT"),
    ]:
        g = client.get(f"/api/v1/national/corridors/{cid}/generate")
        assert g.status_code == 200
        body = g.json()
        assert body["audit"]["graph_is_connected"] is True
        assert body["railcore_network"]["signaling_system"] == expected_sys