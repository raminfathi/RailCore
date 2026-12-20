from __future__ import annotations

import xml.etree.ElementTree as ET
from xml.dom import minidom

from pydantic import BaseModel, Field

from app.capacity.headway import compute_service_braking_distance
from app.models.topology import CapacityAnalysisRequest


# --- 1. railML 3.2 Infrastructure XML Exporter ---

def export_network_to_railml32(network: dict) -> str:
    """
    Exports a RailCore corridor JSON into a clean railML 3.2-inspired XML document
    containing <infrastructure>, <topology>, <functionalInfrastructure> (operationalPoints,
    switchesIS, signalsIS, trainDetectionElements).
    """
    railml = ET.Element(
        "railML",
        attrib={
            "version": "3.2",
            "xmlns": "https://www.railml.org/schemas/3.2",
        },
    )
    meta = ET.SubElement(railml, "metadata")
    ET.SubElement(meta, "name").text = network.get("network_id", "railcore-corridor")
    ET.SubElement(meta, "signalingSystem").text = network.get("signaling_system", "THREE_ASPECT")

    infra = ET.SubElement(railml, "infrastructure", attrib={"id": f"inf_{network.get('network_id', '01')}"})
    topo = ET.SubElement(infra, "topology")
    net_elems = ET.SubElement(topo, "netElements")

    func = ET.SubElement(infra, "functionalInfrastructure")
    op_points = ET.SubElement(func, "operationalPoints")
    switches = ET.SubElement(func, "switchesIS")
    signals = ET.SubElement(func, "signalsIS")
    tdes = ET.SubElement(func, "trainDetectionElements")

    for st in network.get("stations", []):
        op = ET.SubElement(op_points, "operationalPoint", attrib={"id": st["id"]})
        ET.SubElement(op, "name", attrib={"name": st["name"], "language": "en"})
        ET.SubElement(op, "kmPosition").text = str(st.get("km_position", 0.0))

        for t in st.get("tracks", []):
            ne = ET.SubElement(
                net_elems,
                "netElement",
                attrib={"id": t["id"], "length": str(t.get("length_m", 0))},
            )
            ET.SubElement(ne, "role").text = t.get("role", "TRACK")
            det_type = "axleCounter" if t.get("length_m", 0) > 1000 else "trackCircuit"
            ET.SubElement(
                tdes,
                "trainDetectionElement",
                attrib={"id": f"tde_{t['id']}", "type": det_type, "trackRef": t["id"]},
            )

        for p in st.get("points", []):
            ET.SubElement(
                switches,
                "switchIS",
                attrib={
                    "id": p["id"],
                    "trackRef": p["track_id"],
                    "stemSide": p["stem_side"],
                    "normalBranchRef": p["normal_track"],
                    "reverseBranchRef": p["reverse_track"],
                },
            )

        for s in st.get("signals", []):
            ET.SubElement(
                signals,
                "signalIS",
                attrib={
                    "id": s["id"],
                    "type": s["type"],
                    "direction": s["direction"],
                    "approachTrackRef": s.get("approach_track", ""),
                    "protectedTrackRef": s.get("protected_track", ""),
                },
            )

    raw_xml = ET.tostring(railml, encoding="utf-8")
    return minidom.parseString(raw_xml).toprettyxml(indent="  ")


# --- 2. RailGuard Pro Bridge (Freight Inspection -> Braking % -> UIC SBD) ---

class RailGuardInspectionPayload(BaseModel):
    train_id: str = "FRT-201"
    total_mass_tons: float = Field(..., gt=50)
    braked_weight_tons: float = Field(..., gt=10)
    max_speed_kmh: float = Field(80.0, gt=10, le=160)
    gradient_permille: float = Field(-5.0, ge=-35.0, le=35.0)
    brake_factor_psi: float = Field(0.85, ge=0.5, le=1.25)
    signal_spacing_m: float = Field(1000.0, gt=200)


class RailGuardBrakingResult(BaseModel):
    train_id: str
    braking_percentage_lambda: float
    uic_freight_sbd_m: float
    safe_for_corridor_spacing: bool
    recommended_max_speed_kmh: float
    note: str


def evaluate_railguard_braking(req: RailGuardInspectionPayload) -> RailGuardBrakingResult:
    """Bridges RailGuard Pro freight braking percentage directly into RailCore UIC braking physics."""
    braking_pct = round((req.braked_weight_tons / req.total_mass_tons) * 100.0, 2)
    cap_req = CapacityAnalysisRequest(
        max_speed_kmh=req.max_speed_kmh,
        braking_model="UIC_FREIGHT",
        braking_percentage=braking_pct,
        brake_factor_psi=req.brake_factor_psi,
        gradient_permille=req.gradient_permille,
    )
    sbd = round(compute_service_braking_distance(cap_req), 1)
    safe = sbd <= req.signal_spacing_m

    # If SBD exceeds corridor signal spacing, compute reduced permitted speed (v scales with sqrt(spacing/sbd))
    rec_speed = req.max_speed_kmh if safe else round(req.max_speed_kmh * ((req.signal_spacing_m / sbd) ** 0.5), 1)
    note = (
        f"Braking weight {braking_pct}% meets {req.signal_spacing_m}m signal spacing (SBD={sbd}m)."
        if safe
        else f"WARNING: SBD ({sbd}m) exceeds {req.signal_spacing_m}m spacing! Restrict speed to {rec_speed} km/h."
    )
    return RailGuardBrakingResult(
        train_id=req.train_id,
        braking_percentage_lambda=braking_pct,
        uic_freight_sbd_m=sbd,
        safe_for_corridor_spacing=safe,
        recommended_max_speed_kmh=rec_speed,
        note=note,
    )


# --- 3. RailSight Bridge (ETCS DMI Cab Signaling Packet) ---

class RailSightDMIPacket(BaseModel):
    train_id: str
    etcs_level: str = "L2_CAB_SIGNALING"
    current_speed_kmh: float
    permitted_speed_kmh: float
    target_speed_kmh: float
    distance_to_go_m: float
    movement_authority_aspect: str
    atp_intervention: bool


def build_railsight_dmi_packet(
    train_id: str,
    current_speed_kmh: float,
    track_max_speed_kmh: float,
    next_signal_aspect: str,
    distance_to_signal_m: float,
    atp_emergency: bool = False,
) -> RailSightDMIPacket:
    """Converts RailCore Vital IXL state into an ETCS Cab Signaling packet compatible with RailSight DMI."""
    if atp_emergency or next_signal_aspect == "RED":
        target_v = 0.0
    elif next_signal_aspect == "YELLOW":
        target_v = min(45.0, track_max_speed_kmh)
    elif next_signal_aspect in ("SHUNT_PROCEED", "CALLING_ON"):
        target_v = 20.0
    else:
        target_v = track_max_speed_kmh

    return RailSightDMIPacket(
        train_id=train_id,
        current_speed_kmh=round(current_speed_kmh, 1),
        permitted_speed_kmh=round(track_max_speed_kmh, 1),
        target_speed_kmh=round(target_v, 1),
        distance_to_go_m=round(max(0.0, distance_to_signal_m), 1),
        movement_authority_aspect=next_signal_aspect,
        atp_intervention=atp_emergency,
    )