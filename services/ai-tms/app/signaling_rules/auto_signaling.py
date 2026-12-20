from __future__ import annotations

import networkx as nx

from app.capacity.headway import analyze_capacity
from app.models.topology import (
    AutoSignalingAudit,
    AutoSignalingResponse,
    CapacityAnalysisRequest,
    CorridorBlueprint,
    InterstationSegmentBlueprint,
    StationBlueprint,
)

MAX_DC_TRACK_CIRCUIT_M = 1000.0  # IUST Ch. 3.1.4 (p. 42): DC track circuit practical upper limit
MIN_TRACK_CIRCUIT_M = 25.0       # IUST Ch. 3.1.4 (p. 42): Must exceed max inner wagon wheelbase


def generate_corridor_signaling(bp: CorridorBlueprint) -> AutoSignalingResponse:
    """
    Auto-Signaling Rule Engine (v2.0):
    1. Computes UIC/Kinematic SBD, optimal aspect system, and operational headway.
    2. Builds station layouts, turnouts, interlocked Level Crossings, and 3-section ABS blocks.
    3. Automatically places Home, Exit/Starter, Shunt, Buffer, Block Boundary, and AUTO_BLOCK signals.
    4. Selects Track Circuit vs. Axle Counter per segment (enforcing DC TC <= 1000m rule).
    5. Verifies topological graph integrity via NetworkX and emits railcore-ml JSON.
    """
    if not bp.stations:
        raise ValueError("Corridor must contain at least one station")

    max_speed = max(
        [s.max_speed_main_kmh for s in bp.stations] + [seg.max_speed_kmh for seg in bp.segments]
    )
    cap_req = CapacityAnalysisRequest(
        max_speed_kmh=max_speed,
        train_length_m=bp.train_length_m,
        line_type=bp.line_type,
        target_headway_sec=bp.target_headway_sec,
        braking_model="KINEMATIC",
        braking_rate_ms2=bp.braking_rate_ms2,
    )
    cap = analyze_capacity(cap_req)

    chosen_system = bp.signaling_system
    if chosen_system == "AUTO":
        chosen_system = cap.recommended_system if cap.recommended_system != "MOVING_BLOCK" else "FOUR_ASPECT"

    min_pt_zone = min(s.point_zone_length_m for s in bp.stations)
    nominal_overlap = 200.0 if chosen_system == "FOUR_ASPECT" else 300.0
    default_overlap_m = min(nominal_overlap, min_pt_zone)
    approach_length_m = max(1000.0, round(cap.recommended_distant_spacing_min_m, 0))

    seg_east_of: dict[str, InterstationSegmentBlueprint] = {seg.west_station: seg for seg in bp.segments}
    seg_west_of: dict[str, InterstationSegmentBlueprint] = {seg.east_station: seg for seg in bp.segments}

    railcore_stations: list[dict] = []
    railcore_blocks: list[dict] = []
    detection_assignments: dict[str, str] = {}
    dc_warnings: list[str] = []

    G = nx.Graph()

    def register_track(track_dict: dict, station_id: str) -> None:
        tid = track_dict["id"]
        length_m = track_dict["length_m"]
        if length_m < MIN_TRACK_CIRCUIT_M:
            raise ValueError(f"Track {tid} length ({length_m}m) violates minimum wheelbase limit ({MIN_TRACK_CIRCUIT_M}m)")
        if length_m > MAX_DC_TRACK_CIRCUIT_M:
            detection_assignments[tid] = "AXLE_COUNTER"
            dc_warnings.append(
                f"{tid} ({length_m:.0f}m > {MAX_DC_TRACK_CIRCUIT_M:.0f}m DC limit) -> auto-assigned AXLE_COUNTER"
            )
        else:
            detection_assignments[tid] = "TRACK_CIRCUIT_DC"
        G.add_node(tid, station=station_id, role=track_dict["role"], length_m=length_m)

    # Divide every interstation block into 3 ABS sub-sections for live GREEN/YELLOW/2-YELLOW/RED cascading
    block_tracks_by_id: dict[str, list[str]] = {}
    for seg in bp.segments:
        sub_tracks = [f"TC_{seg.id}_1", f"TC_{seg.id}_2", f"TC_{seg.id}_3"]
        block_tracks_by_id[seg.id] = sub_tracks
        railcore_blocks.append(
            {
                "id": seg.id,
                "west_station": seg.west_station,
                "east_station": seg.east_station,
                "single_track": seg.single_track,
                "track_sections": sub_tracks,
            }
        )

    for idx_st, st in enumerate(bp.stations):
        c = st.code
        west_seg = seg_west_of.get(st.id)
        east_seg = seg_east_of.get(st.id)

        west_blk_tid = block_tracks_by_id[west_seg.id][-1] if west_seg else f"TC_{c}_EXT_W"
        east_blk_tid = block_tracks_by_id[east_seg.id][0] if east_seg else f"TC_{c}_EXT_E"
        west_blk_id = west_seg.id if west_seg else ""
        east_blk_id = east_seg.id if east_seg else ""

        t_app_w = f"TC_{c}_APP_W"
        t_p101 = f"TC_{c}_P101"
        t_m1 = f"TC_{c}_M1"
        t_l2 = f"TC_{c}_L2"
        t_p102 = f"TC_{c}_P102"
        t_app_e = f"TC_{c}_APP_E"

        p101 = f"P_{c}_101"
        p102 = f"P_{c}_102"

        tracks: list[dict] = []
        points: list[dict] = []
        signals: list[dict] = []

        if west_seg is None:
            ext_w = {
                "id": west_blk_tid,
                "role": "BLOCK",
                "length_m": 2000.0,
                "max_speed_kmh": st.max_speed_main_kmh,
                "west_track": "",
                "east_track": t_app_w,
            }
            tracks.append(ext_w)
            register_track(ext_w, st.id)
            G.add_edge(west_blk_tid, t_app_w)

        app_w = {
            "id": t_app_w,
            "role": "APPROACH",
            "length_m": approach_length_m,
            "max_speed_kmh": st.max_speed_main_kmh,
            "west_track": west_blk_tid,
            "east_track": t_p101,
        }
        pt101_t = {
            "id": t_p101,
            "role": "POINT",
            "length_m": st.point_zone_length_m,
            "max_speed_kmh": st.max_speed_main_kmh,
        }
        m1_t = {
            "id": t_m1,
            "role": "PLATFORM_MAIN",
            "length_m": st.platform_length_m,
            "max_speed_kmh": st.max_speed_main_kmh,
            "west_track": t_p101,
            "east_track": t_p102,
        }
        pt102_t = {
            "id": t_p102,
            "role": "POINT",
            "length_m": st.point_zone_length_m,
            "max_speed_kmh": st.max_speed_main_kmh,
        }
        app_e = {
            "id": t_app_e,
            "role": "APPROACH",
            "length_m": approach_length_m,
            "max_speed_kmh": st.max_speed_main_kmh,
            "west_track": t_p102,
            "east_track": east_blk_tid,
        }

        has_siding = st.has_siding_trap or st.passing_tracks == 3
        if has_siding:
            t_p103 = f"TC_{c}_P103"
            t_s3 = f"TC_{c}_S3"
            p103 = f"P_{c}_103"

            l2_t = {
                "id": t_l2,
                "role": "PLATFORM_LOOP",
                "length_m": max(450.0, st.platform_length_m - 50.0),
                "max_speed_kmh": st.max_speed_loop_kmh,
                "west_track": t_p101,
                "east_track": t_p103,
            }
            pt103_t = {
                "id": t_p103,
                "role": "POINT",
                "length_m": 150.0,
                "max_speed_kmh": st.max_speed_loop_kmh,
            }
            s3_t = {
                "id": t_s3,
                "role": "SIDING",
                "length_m": 350.0,
                "max_speed_kmh": 25.0,
                "west_track": t_p103,
                "east_track": "",
            }
            tracks.extend([app_w, pt101_t, m1_t, l2_t, pt103_t, s3_t, pt102_t, app_e])

            points.extend(
                [
                    {
                        "id": p101,
                        "track_id": t_p101,
                        "stem_side": "WEST",
                        "stem_track": t_app_w,
                        "normal_track": t_m1,
                        "reverse_track": t_l2,
                        "trailable": False,
                        "throw_time_sec": 6.0,
                        "max_speed_reverse_kmh": st.max_speed_loop_kmh,
                    },
                    {
                        "id": p103,
                        "track_id": t_p103,
                        "stem_side": "WEST",
                        "stem_track": t_l2,
                        "normal_track": t_p102,
                        "reverse_track": t_s3,
                        "flank_escape_reverse": True,
                        "trailable": False,
                        "throw_time_sec": 6.0,
                        "max_speed_reverse_kmh": 25.0,
                    },
                    {
                        "id": p102,
                        "track_id": t_p102,
                        "stem_side": "EAST",
                        "stem_track": t_app_e,
                        "normal_track": t_m1,
                        "reverse_track": t_p103,
                        "trailable": False,
                        "throw_time_sec": 6.0,
                        "max_speed_reverse_kmh": st.max_speed_loop_kmh,
                    },
                ]
            )

            signals.extend(
                [
                    {"id": f"S_{c}_H_W", "type": "HOME", "direction": "EASTBOUND", "approach_track": t_app_w, "protected_track": t_p101, "supports_calling_on": True},
                    {"id": f"S_{c}_E1", "type": "EXIT", "direction": "EASTBOUND", "approach_track": t_m1, "protected_track": t_p102},
                    {"id": f"S_{c}_E2", "type": "EXIT", "direction": "EASTBOUND", "approach_track": t_l2, "protected_track": t_p103, "supports_shunt": True},
                    {"id": f"S_{c}_BLK_E_EXIT", "type": "BLOCK_BOUNDARY", "direction": "EASTBOUND", "approach_track": t_app_e, "protected_track": east_blk_tid, "block_id": east_blk_id},
                    {"id": f"S_{c}_BUF_S3", "type": "BUFFER", "direction": "EASTBOUND", "approach_track": t_s3, "protected_track": ""},
                    {"id": f"S_{c}_H_E", "type": "HOME", "direction": "WESTBOUND", "approach_track": t_app_e, "protected_track": t_p102, "supports_calling_on": True},
                    {"id": f"S_{c}_W1", "type": "EXIT", "direction": "WESTBOUND", "approach_track": t_m1, "protected_track": t_p101},
                    {"id": f"S_{c}_W2", "type": "EXIT", "direction": "WESTBOUND", "approach_track": t_l2, "protected_track": t_p101},
                    {"id": f"S_{c}_SH_S3", "type": "SHUNT", "direction": "WESTBOUND", "approach_track": t_s3, "protected_track": t_p103, "supports_shunt": True},
                    {"id": f"S_{c}_BLK_W_EXIT", "type": "BLOCK_BOUNDARY", "direction": "WESTBOUND", "approach_track": t_app_w, "protected_track": west_blk_tid, "block_id": west_blk_id},
                ]
            )
            G.add_edges_from(
                [(t_app_w, t_p101), (t_p101, t_m1), (t_p101, t_l2), (t_m1, t_p102), (t_l2, t_p103), (t_p103, t_p102), (t_p103, t_s3), (t_p102, t_app_e)]
            )
        else:
            l2_t = {
                "id": t_l2,
                "role": "PLATFORM_LOOP",
                "length_m": max(450.0, st.platform_length_m - 50.0),
                "max_speed_kmh": st.max_speed_loop_kmh,
                "west_track": t_p101,
                "east_track": t_p102,
            }
            tracks.extend([app_w, pt101_t, m1_t, l2_t, pt102_t, app_e])

            points.extend(
                [
                    {
                        "id": p101,
                        "track_id": t_p101,
                        "stem_side": "WEST",
                        "stem_track": t_app_w,
                        "normal_track": t_m1,
                        "reverse_track": t_l2,
                        "trailable": False,
                        "throw_time_sec": 6.0,
                        "max_speed_reverse_kmh": st.max_speed_loop_kmh,
                    },
                    {
                        "id": p102,
                        "track_id": t_p102,
                        "stem_side": "EAST",
                        "stem_track": t_app_e,
                        "normal_track": t_m1,
                        "reverse_track": t_l2,
                        "trailable": False,
                        "throw_time_sec": 6.0,
                        "max_speed_reverse_kmh": st.max_speed_loop_kmh,
                    },
                ]
            )

            signals.extend(
                [
                    {"id": f"S_{c}_H_W", "type": "HOME", "direction": "EASTBOUND", "approach_track": t_app_w, "protected_track": t_p101, "supports_calling_on": True},
                    {"id": f"S_{c}_E1", "type": "EXIT", "direction": "EASTBOUND", "approach_track": t_m1, "protected_track": t_p102},
                    {"id": f"S_{c}_E2", "type": "EXIT", "direction": "EASTBOUND", "approach_track": t_l2, "protected_track": t_p102},
                    {"id": f"S_{c}_BLK_E_EXIT", "type": "BLOCK_BOUNDARY", "direction": "EASTBOUND", "approach_track": t_app_e, "protected_track": east_blk_tid, "block_id": east_blk_id},
                    {"id": f"S_{c}_H_E", "type": "HOME", "direction": "WESTBOUND", "approach_track": t_app_e, "protected_track": t_p102, "supports_calling_on": True},
                    {"id": f"S_{c}_W1", "type": "EXIT", "direction": "WESTBOUND", "approach_track": t_m1, "protected_track": t_p101},
                    {"id": f"S_{c}_W2", "type": "EXIT", "direction": "WESTBOUND", "approach_track": t_l2, "protected_track": t_p101},
                    {"id": f"S_{c}_BLK_W_EXIT", "type": "BLOCK_BOUNDARY", "direction": "WESTBOUND", "approach_track": t_app_w, "protected_track": west_blk_tid, "block_id": west_blk_id},
                ]
            )
            G.add_edges_from(
                [(t_app_w, t_p101), (t_p101, t_m1), (t_p101, t_l2), (t_m1, t_p102), (t_l2, t_p102), (t_p102, t_app_e)]
            )

        for t in tracks:
            if t["id"] not in detection_assignments:
                register_track(t, st.id)

        # Register 3-section interstation ABS block & intermediate automatic signals
        if east_seg is not None:
            next_st = next(s for s in bp.stations if s.id == east_seg.east_station)
            sub_tids = block_tracks_by_id[east_seg.id]
            seg_len = round(east_seg.length_m / 3.0, 1)
            next_app_w = f"TC_{next_st.code}_APP_W"

            sub_defs = [
                {"id": sub_tids[0], "role": "BLOCK", "length_m": seg_len, "max_speed_kmh": east_seg.max_speed_kmh, "west_track": t_app_e, "east_track": sub_tids[1]},
                {"id": sub_tids[1], "role": "BLOCK", "length_m": seg_len, "max_speed_kmh": east_seg.max_speed_kmh, "west_track": sub_tids[0], "east_track": sub_tids[2]},
                {"id": sub_tids[2], "role": "BLOCK", "length_m": seg_len, "max_speed_kmh": east_seg.max_speed_kmh, "west_track": sub_tids[1], "east_track": next_app_w},
            ]
            for bt in sub_defs:
                tracks.append(bt)
                register_track(bt, east_seg.id)
            G.add_edges_from(
                [(t_app_e, sub_tids[0]), (sub_tids[0], sub_tids[1]), (sub_tids[1], sub_tids[2]), (sub_tids[2], next_app_w)]
            )

            signals.extend(
                [
                    {"id": f"S_{east_seg.id}_1_E", "type": "AUTO_BLOCK", "direction": "EASTBOUND", "approach_track": sub_tids[0], "protected_track": sub_tids[1], "block_id": east_seg.id},
                    {"id": f"S_{east_seg.id}_2_E", "type": "AUTO_BLOCK", "direction": "EASTBOUND", "approach_track": sub_tids[1], "protected_track": sub_tids[2], "block_id": east_seg.id},
                    {"id": f"S_{east_seg.id}_2_W", "type": "AUTO_BLOCK", "direction": "WESTBOUND", "approach_track": sub_tids[2], "protected_track": sub_tids[1], "block_id": east_seg.id},
                    {"id": f"S_{east_seg.id}_1_W", "type": "AUTO_BLOCK", "direction": "WESTBOUND", "approach_track": sub_tids[1], "protected_track": sub_tids[0], "block_id": east_seg.id},
                ]
            )
        else:
            ext_e = {
                "id": east_blk_tid,
                "role": "BLOCK",
                "length_m": 2000.0,
                "max_speed_kmh": st.max_speed_main_kmh,
                "west_track": t_app_e,
                "east_track": "",
            }
            tracks.append(ext_e)
            register_track(ext_e, st.id)
            G.add_edge(t_app_e, east_blk_tid)

        level_crossings = []
        if idx_st > 0:
            level_crossings.append(
                {
                    "id": f"LX_{c}_W",
                    "name": f"Highway Crossing West {st.id}",
                    "track_id": t_p101,
                }
            )

        railcore_stations.append(
            {
                "id": st.id,
                "name": st.name,
                "km_position": st.km_position,
                "tracks": tracks,
                "points": points,
                "signals": signals,
                "level_crossings": level_crossings,
            }
        )

    network_payload = {
        "network_id": bp.network_id,
        "signaling_system": chosen_system,
        "default_overlap_m": default_overlap_m,
        "default_approach_timer_sec": bp.default_approach_timer_sec,
        "stations": railcore_stations,
        "interstation_blocks": railcore_blocks,
    }

    audit = AutoSignalingAudit(
        total_stations=len(railcore_stations),
        total_tracks=sum(len(s["tracks"]) for s in railcore_stations),
        total_points=sum(len(s["points"]) for s in railcore_stations),
        total_signals=sum(len(s["signals"]) for s in railcore_stations),
        total_blocks=len(railcore_blocks),
        graph_is_connected=nx.is_connected(G),
        dc_tc_limit_warnings=dc_warnings,
        detection_assignments=detection_assignments,
        capacity_summary=cap,
    )

    return AutoSignalingResponse(railcore_network=network_payload, audit=audit)


def build_preset_ir_3station_corridor() -> CorridorBlueprint:
    return CorridorBlueprint(
        network_id="corridor-3stations-ir",
        line_type="MAINLINE",
        signaling_system="AUTO",
        target_headway_sec=300.0,
        braking_rate_ms2=0.5,
        train_length_m=350.0,
        default_approach_timer_sec=60.0,
        stations=[
            StationBlueprint(id="ST_A", code="A", name="Station A (West Hub)", km_position=0.0, passing_tracks=2, has_siding_trap=False, max_speed_main_kmh=120.0),
            StationBlueprint(id="ST_B", code="B", name="Station B (Passing Loop & Siding)", km_position=10.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=120.0),
            StationBlueprint(id="ST_C", code="C", name="Station C (East Hub & Siding)", km_position=20.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=120.0),
        ],
        segments=[
            InterstationSegmentBlueprint(id="BLK_A_B", west_station="ST_A", east_station="ST_B", length_m=8500.0, single_track=True, max_speed_kmh=120.0, gradient_permille=-3.0),
            InterstationSegmentBlueprint(id="BLK_B_C", west_station="ST_B", east_station="ST_C", length_m=7200.0, single_track=True, max_speed_kmh=120.0, gradient_permille=2.0),
        ],
    )