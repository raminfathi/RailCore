from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_cpsat_disruption_benchmark_reduces_weighted_delay():
    res = client.get("/api/v1/tms/demo-disruption")
    assert res.status_code == 200
    body = res.json()

    assert body["solver_status"] == "OPTIMAL"
    assert len(body["detected_conflicts"]) >= 2
    assert body["risk_report"]["knock_on_risk_score"] > 30.0

    # CP-SAT MUST strictly improve weighted network delay vs naive FIFO!
    assert body["optimized_weighted_delay"] < body["baseline_weighted_delay"]
    assert body["weighted_delay_reduction_pct"] > 10.0

    # Verify actionable IXL overrides & trajectories returned for Marey Before/After graph
    assert len(body["ixl_overrides"]) == 4
    assert len(body["optimized_plans"]) == 4
    assert len(body["optimized_plans"][0]["trajectory"]) == 6