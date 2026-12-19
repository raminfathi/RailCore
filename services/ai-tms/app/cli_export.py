import json
from pathlib import Path

from app.signaling_rules.auto_signaling import (
    build_preset_ir_3station_corridor,
    generate_corridor_signaling,
)


def main() -> None:
    bp = build_preset_ir_3station_corridor()
    res = generate_corridor_signaling(bp)

    out_path = Path(__file__).resolve().parents[3] / "scenarios" / "corridor_3stations_ir.json"
    out_path.write_text(json.dumps(res.railcore_network, indent=2), encoding="utf-8")

    print(f"Exported auto-signaled corridor to: {out_path}")
    print(f"  Stations: {res.audit.total_stations} | Tracks: {res.audit.total_tracks} | "
          f"Points: {res.audit.total_points} | Signals: {res.audit.total_signals} | Blocks: {res.audit.total_blocks}")
    print(f"  Graph Connected: {res.audit.graph_is_connected}")
    print(f"  Chosen System: {res.railcore_network['signaling_system']} | "
          f"SBD: {res.audit.capacity_summary.service_braking_distance_m}m")
    print(f"  DC Track Circuit Limit -> Axle Counter Upgrades: {len(res.audit.dc_tc_limit_warnings)}")


if __name__ == "__main__":
    main()