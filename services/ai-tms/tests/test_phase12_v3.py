from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_neural_mlp_safe_rl_persistence_and_zero_training_reload(tmp_path, monkeypatch):
    monkeypatch.setenv("RAILCORE_MODEL_DIR", str(tmp_path))

    # 1. Train & persist a 2-layer Neural MLP Safe-RL policy
    res = client.post("/api/v1/ai-lab/rl-benchmark?episodes=80&mc_runs=8&policy_type=neural_mlp&save_model=true")
    assert res.status_code == 200
    body = res.json()
    assert body["policy_architecture"] == "neural_mlp"
    assert body["parameter_count"] > 100
    assert body["saved_model_id"] == "safe-rl-neural_mlp-ep80"
    assert body["safe_rl"]["vital_safety_violations"] == 0
    assert body["monte_carlo"]["rl_mean_weighted_delay"] < body["monte_carlo"]["fifo_mean_weighted_delay"]

    # 2. List persisted models
    models_res = client.get("/api/v1/ai-lab/rl-models")
    assert models_res.status_code == 200
    models = models_res.json()
    assert len(models) == 1 and models[0]["model_id"] == "safe-rl-neural_mlp-ep80"

    # 3. Reload saved neural weights and evaluate immediately (0 ms training)
    eval_res = client.post("/api/v1/ai-lab/rl-models/safe-rl-neural_mlp-ep80/evaluate?mc_runs=8")
    assert eval_res.status_code == 200
    eval_body = eval_res.json()
    assert eval_body["training_time_ms"] == 0.0
    assert eval_body["safe_rl"]["vital_safety_violations"] == 0
    assert eval_body["monte_carlo"]["rl_mean_weighted_delay"] == body["monte_carlo"]["rl_mean_weighted_delay"]


def test_double_track_corridor_generates_non_single_track_blocks():
    g = client.get("/api/v1/national/corridors/corridor-tehran-garmsar-double/generate")
    assert g.status_code == 200
    net = g.json()["railcore_network"]
    assert net["signaling_system"] == "FOUR_ASPECT"
    assert len(net["interstation_blocks"]) == 2
    assert all(b["single_track"] is False for b in net["interstation_blocks"])
