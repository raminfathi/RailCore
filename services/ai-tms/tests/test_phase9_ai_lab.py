from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_safe_rl_three_way_benchmark_beats_fifo_with_zero_violations():
    res = client.post("/api/v1/ai-lab/rl-benchmark?episodes=100&mc_runs=10")
    assert res.status_code == 200
    body = res.json()

    # Safety Shield invariant: ZERO Vital safety violations!
    assert body["safe_rl"]["vital_safety_violations"] == 0

    # Safe-RL must strictly beat naive FIFO and run sub-5ms inference
    assert body["safe_rl"]["weighted_delay"] < body["fifo"]["weighted_delay"]
    assert body["safe_rl"]["solve_time_ms"] < body["cpsat"]["solve_time_ms"]
    assert len(body["learning_curve"]) >= 10

    # Monte Carlo average must also show improvement over FIFO
    assert body["monte_carlo"]["rl_mean_weighted_delay"] < body["monte_carlo"]["fifo_mean_weighted_delay"]


def test_ato_green_wave_eco_driving_saves_energy():
    res = client.post(
        "/api/v1/ai-lab/eco-driving",
        json={
            "train_id": "EXP-101",
            "mass_tons": 450,
            "distance_m": 8500,
            "max_speed_kmh": 120,
            "gradient_permille": 0.0,
            "slack_time_sec": 50.0,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["eco_energy_kwh"] < body["baseline_energy_kwh"]
    assert body["energy_saved_pct"] >= 10.0
    assert body["co2_saved_kg"] > 0
    assert len(body["eco_profile"]) > 10


def test_point_machine_ai_diagnostics_classifies_all_4_faults():
    h = client.get("/api/v1/ai-lab/point-diagnostics?point_id=P_B_101&condition=HEALTHY").json()
    dry = client.get("/api/v1/ai-lab/point-diagnostics?point_id=P_B_101&condition=DRY_SLIDE_CHAIRS").json()
    obs = client.get("/api/v1/ai-lab/point-diagnostics?point_id=P_B_101&condition=BLADE_OBSTRUCTION").json()
    wear = client.get("/api/v1/ai-lab/point-diagnostics?point_id=P_B_101&condition=MOTOR_WINDING_WEAR").json()

    assert h["health_score"] >= 85.0 and "HEALTHY" in h["predicted_condition"]
    assert dry["health_score"] < h["health_score"] and "DRY_SLIDE_CHAIRS" in dry["predicted_condition"]
    assert obs["health_score"] < 25.0 and "BLADE_OBSTRUCTION" in obs["predicted_condition"]
    assert "MOTOR_WINDING_WEAR" in wear["predicted_condition"]
    assert len(obs["waveform"]) == 101