from __future__ import annotations

from pydantic import BaseModel

from app.models.topology import (
    CorridorBlueprint,
    InterstationSegmentBlueprint,
    StationBlueprint,
)


class NationalStationNode(BaseModel):
    id: str
    name: str
    name_fa: str
    lat: float
    lon: float
    map_x: float  # Normalized SVG coordinates on Iran map (0..800)
    map_y: float  # Normalized SVG coordinates on Iran map (0..600)
    is_hub: bool = False


class NationalCorridorSummary(BaseModel):
    id: str
    name: str
    name_fa: str
    region: str
    signaling_tech: str
    max_speed_kmh: float
    single_track: bool
    length_km: float
    gradient_max_permille: float
    stations: list[NationalStationNode]
    color: str
    description: str


class NationalNetworkResponse(BaseModel):
    country: str = "Iran"
    operator: str = "RAI (Islamic Republic of Iran Railways)"
    corridors: list[NationalCorridorSummary]


NATIONAL_CORRIDORS: dict[str, tuple[NationalCorridorSummary, CorridorBlueprint]] = {
    "corridor-semnan-shahroud": (
        NationalCorridorSummary(
            id="corridor-semnan-shahroud",
            name="East Khorasan Line (Semnan – Damghan – Shahroud)",
            name_fa="محور شرق (سمنان – دامغان – شاهرود)",
            region="East / Khorasan",
            signaling_tech="Electronic SSI • 3-Aspect ABS",
            max_speed_kmh=140.0,
            single_track=True,
            length_km=175.0,
            gradient_max_permille=-6.0,
            color="#38bdf8",
            description="High-density Tehran–Mashhad mainline corridor with SSI interlocking and heavy passenger/freight mix (IUST Slide 92).",
            stations=[
                NationalStationNode(id="ST_SEM", name="Semnan", name_fa="سمنان", lat=35.57, lon=53.39, map_x=438, map_y=210, is_hub=True),
                NationalStationNode(id="ST_DAM", name="Damghan", name_fa="دامغان", lat=36.16, lon=54.34, map_x=488, map_y=188),
                NationalStationNode(id="ST_SHD", name="Shahroud", name_fa="شاهرود", lat=36.41, lon=54.97, map_x=536, map_y=174, is_hub=True),
            ],
        ),
        CorridorBlueprint(
            network_id="corridor-semnan-shahroud",
            line_type="MAINLINE",
            signaling_system="THREE_ASPECT",
            target_headway_sec=240.0,
            braking_rate_ms2=0.55,
            train_length_m=350.0,
            stations=[
                StationBlueprint(id="ST_SEM", code="SEM", name="Semnan Hub", km_position=0.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=140.0),
                StationBlueprint(id="ST_DAM", code="DAM", name="Damghan Passing Loop", km_position=10.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=140.0),
                StationBlueprint(id="ST_SHD", code="SHD", name="Shahroud Hub", km_position=20.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=140.0),
            ],
            segments=[
                InterstationSegmentBlueprint(id="BLK_SEM_DAM", west_station="ST_SEM", east_station="ST_DAM", length_m=8500.0, single_track=True, max_speed_kmh=140.0, gradient_permille=-4.0),
                InterstationSegmentBlueprint(id="BLK_DAM_SHD", west_station="ST_DAM", east_station="ST_SHD", length_m=7800.0, single_track=True, max_speed_kmh=140.0, gradient_permille=-6.0),
            ],
        ),
    ),
    "corridor-qom-ahvaz": (
        NationalCorridorSummary(
            id="corridor-qom-ahvaz",
            name="South Corridor (Qom – Arak – Andimeshk)",
            name_fa="محور جنوب (قم – اراک – اندیمشک)",
            region="South / Zagros",
            signaling_tech="Relay / CTC • 3-Aspect",
            max_speed_kmh=110.0,
            single_track=True,
            length_km=420.0,
            gradient_max_permille=-14.0,
            color="#f59e0b",
            description="Trans-Iranian Zagros corridor connecting Qom to Khuzestan ports with steep grades (IUST Slide 69).",
            stations=[
                NationalStationNode(id="ST_QOM", name="Qom", name_fa="قم", lat=34.64, lon=50.88, map_x=342, map_y=252, is_hub=True),
                NationalStationNode(id="ST_ARK", name="Arak", name_fa="اراک", lat=34.09, lon=49.69, map_x=296, map_y=276),
                NationalStationNode(id="ST_AND", name="Andimeshk", name_fa="اندیمشک", lat=32.45, lon=48.35, map_x=242, map_y=346, is_hub=True),
            ],
        ),
        CorridorBlueprint(
            network_id="corridor-qom-ahvaz",
            line_type="MAINLINE",
            signaling_system="THREE_ASPECT",
            target_headway_sec=300.0,
            braking_rate_ms2=0.45,
            train_length_m=400.0,
            stations=[
                StationBlueprint(id="ST_QOM", code="QOM", name="Qom Junction", km_position=0.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=110.0),
                StationBlueprint(id="ST_ARK", code="ARK", name="Arak Mountain Loop", km_position=10.0, passing_tracks=2, has_siding_trap=False, max_speed_main_kmh=100.0),
                StationBlueprint(id="ST_AND", code="AND", name="Andimeshk Yard", km_position=20.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=110.0),
            ],
            segments=[
                InterstationSegmentBlueprint(id="BLK_QOM_ARK", west_station="ST_QOM", east_station="ST_ARK", length_m=8200.0, single_track=True, max_speed_kmh=110.0, gradient_permille=-12.0),
                InterstationSegmentBlueprint(id="BLK_ARK_AND", west_station="ST_ARK", east_station="ST_AND", length_m=9000.0, single_track=True, max_speed_kmh=100.0, gradient_permille=-14.0),
            ],
        ),
    ),
    "corridor-bafgh-bandar": (
        NationalCorridorSummary(
            id="corridor-bafgh-bandar",
            name="South-East Mineral Line (Bafgh – Sirjan – Bandar Abbas)",
            name_fa="محور جنوب‌شرق (بافق – سیرجان – بندرعباس)",
            region="South-East / Persian Gulf",
            signaling_tech="Solid State Interlocking (SSI)",
            max_speed_kmh=120.0,
            single_track=True,
            length_km=620.0,
            gradient_max_permille=-10.0,
            color="#10b981",
            description="Strategic heavy iron-ore & container corridor equipped with Solid State Interlocking (IUST Slide 70).",
            stations=[
                NationalStationNode(id="ST_BAF", name="Bafgh", name_fa="بافق", lat=31.60, lon=55.40, map_x=520, map_y=364, is_hub=True),
                NationalStationNode(id="ST_SRJ", name="Sirjan", name_fa="سیرجان", lat=29.45, lon=55.68, map_x=526, map_y=436),
                NationalStationNode(id="ST_BND", name="Bandar Abbas", name_fa="بندرعباس", lat=27.18, lon=56.28, map_x=554, map_y=518, is_hub=True),
            ],
        ),
        CorridorBlueprint(
            network_id="corridor-bafgh-bandar",
            line_type="MAINLINE",
            signaling_system="THREE_ASPECT",
            target_headway_sec=260.0,
            braking_rate_ms2=0.45,
            train_length_m=450.0,
            stations=[
                StationBlueprint(id="ST_BAF", code="BAF", name="Bafgh SSI Hub", km_position=0.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=120.0),
                StationBlueprint(id="ST_SRJ", code="SRJ", name="Sirjan Freight Loop", km_position=12.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=120.0),
                StationBlueprint(id="ST_BND", code="BND", name="Bandar Abbas Port", km_position=24.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=100.0),
            ],
            segments=[
                InterstationSegmentBlueprint(id="BLK_BAF_SRJ", west_station="ST_BAF", east_station="ST_SRJ", length_m=9200.0, single_track=True, max_speed_kmh=120.0, gradient_permille=-8.0),
                InterstationSegmentBlueprint(id="BLK_SRJ_BND", west_station="ST_SRJ", east_station="ST_BND", length_m=8800.0, single_track=True, max_speed_kmh=110.0, gradient_permille=-10.0),
            ],
        ),
    ),
    "corridor-tehran-isfahan": (
        NationalCorridorSummary(
            id="corridor-tehran-isfahan",
            name="Central Express Line (Kashan – Badroud – Isfahan)",
            name_fa="محور مرکزی (کاشان – بادرود – اصفهان)",
            region="Central Iran",
            signaling_tech="4-Aspect High-Speed CTC",
            max_speed_kmh=160.0,
            single_track=True,
            length_km=245.0,
            gradient_max_permille=-4.0,
            color="#a78bfa",
            description="High-speed central passenger corridor featuring Badroud station (IUST Fig. 58, p.106) and 4-aspect signaling.",
            stations=[
                NationalStationNode(id="ST_KSH", name="Kashan", name_fa="کاشان", lat=33.98, lon=51.44, map_x=372, map_y=282, is_hub=True),
                NationalStationNode(id="ST_BAD", name="Badroud", name_fa="بادرود", lat=33.69, lon=52.01, map_x=394, map_y=298),
                NationalStationNode(id="ST_ISF", name="Isfahan", name_fa="اصفهان", lat=32.65, lon=51.67, map_x=384, map_y=338, is_hub=True),
            ],
        ),
        CorridorBlueprint(
            network_id="corridor-tehran-isfahan",
            line_type="MAINLINE",
            signaling_system="FOUR_ASPECT",
            target_headway_sec=180.0,
            braking_rate_ms2=0.6,
            train_length_m=320.0,
            stations=[
                StationBlueprint(id="ST_KSH", code="KSH", name="Kashan Station", km_position=0.0, passing_tracks=2, has_siding_trap=False, max_speed_main_kmh=160.0),
                StationBlueprint(id="ST_BAD", code="BAD", name="Badroud CTC Station", km_position=10.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=160.0),
                StationBlueprint(id="ST_ISF", code="ISF", name="Isfahan Terminal", km_position=20.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=160.0),
            ],
            segments=[
                InterstationSegmentBlueprint(id="BLK_KSH_BAD", west_station="ST_KSH", east_station="ST_BAD", length_m=8000.0, single_track=True, max_speed_kmh=160.0, gradient_permille=-3.0),
                InterstationSegmentBlueprint(id="BLK_BAD_ISF", west_station="ST_BAD", east_station="ST_ISF", length_m=7600.0, single_track=True, max_speed_kmh=160.0, gradient_permille=-4.0),
            ],
        ),
    ),
    "corridor-tehran-tabriz": (
        NationalCorridorSummary(
            id="corridor-tehran-tabriz",
            name="North-West Corridor (Qazvin – Zanjan – Tabriz)",
            name_fa="محور شمال‌غرب (قزوین – زنجان – تبریز)",
            region="North-West / Azerbaijan",
            signaling_tech="Electronic IXL • 3-Aspect",
            max_speed_kmh=140.0,
            single_track=True,
            length_km=480.0,
            gradient_max_permille=-11.0,
            color="#f472b6",
            description="International link from Tehran toward Tabriz and Europe border crossing.",
            stations=[
                NationalStationNode(id="ST_QAZ", name="Qazvin", name_fa="قزوین", lat=36.27, lon=50.00, map_x=312, map_y=184, is_hub=True),
                NationalStationNode(id="ST_ZAN", name="Zanjan", name_fa="زنجان", lat=36.67, lon=48.48, map_x=254, map_y=168),
                NationalStationNode(id="ST_TBZ", name="Tabriz", name_fa="تبریز", lat=38.08, lon=46.29, map_x=176, map_y=118, is_hub=True),
            ],
        ),
        CorridorBlueprint(
            network_id="corridor-tehran-tabriz",
            line_type="MAINLINE",
            signaling_system="THREE_ASPECT",
            target_headway_sec=240.0,
            braking_rate_ms2=0.55,
            train_length_m=340.0,
            stations=[
                StationBlueprint(id="ST_QAZ", code="QAZ", name="Qazvin Station", km_position=0.0, passing_tracks=2, has_siding_trap=False, max_speed_main_kmh=140.0),
                StationBlueprint(id="ST_ZAN", code="ZAN", name="Zanjan Passing Hub", km_position=10.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=140.0),
                StationBlueprint(id="ST_TBZ", code="TBZ", name="Tabriz Hub", km_position=20.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=140.0),
            ],
            segments=[
                InterstationSegmentBlueprint(id="BLK_QAZ_ZAN", west_station="ST_QAZ", east_station="ST_ZAN", length_m=8400.0, single_track=True, max_speed_kmh=140.0, gradient_permille=-9.0),
                InterstationSegmentBlueprint(id="BLK_ZAN_TBZ", west_station="ST_ZAN", east_station="ST_TBZ", length_m=8200.0, single_track=True, max_speed_kmh=130.0, gradient_permille=-11.0),
            ],
        ),
    ),
    "corridor-tehran-garmsar-double": (
        NationalCorridorSummary(
            id="corridor-tehran-garmsar-double",
            name="Tehran – Varamin – Garmsar Double-Track (ETCS L2)",
            name_fa="محور دوخطه تهران – ورامین – گرمسار (ETCS سطح ۲)",
            region="Tehran / Metro-East",
            signaling_tech="Double-Track • 4-Aspect ABS + ETCS Level 2 RBC",
            max_speed_kmh=160.0,
            single_track=False,
            length_km=114.0,
            gradient_max_permille=-5.0,
            color="#22d3ee",
            description="High-capacity electrified double-track eastern gateway of Tehran featuring independent opposing lines, 4-aspect ABS, and ETCS Level 2 RBC supervision.",
            stations=[
                NationalStationNode(id="ST_THR", name="Tehran", name_fa="تهران", lat=35.66, lon=51.39, map_x=355, map_y=215, is_hub=True),
                NationalStationNode(id="ST_VAR", name="Varamin", name_fa="ورامین", lat=35.32, lon=51.64, map_x=384, map_y=222),
                NationalStationNode(id="ST_GRM", name="Garmsar", name_fa="گرمسار", lat=35.22, lon=52.34, map_x=414, map_y=218, is_hub=True),
            ],
        ),
        CorridorBlueprint(
            network_id="corridor-tehran-garmsar-double",
            line_type="MAINLINE",
            signaling_system="FOUR_ASPECT",
            target_headway_sec=150.0,
            braking_rate_ms2=0.65,
            train_length_m=300.0,
            stations=[
                StationBlueprint(id="ST_THR", code="THR", name="Tehran Central Hub", km_position=0.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=160.0),
                StationBlueprint(id="ST_VAR", code="VAR", name="Varamin Double-Track", km_position=10.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=160.0),
                StationBlueprint(id="ST_GRM", code="GRM", name="Garmsar Junction", km_position=20.0, passing_tracks=3, has_siding_trap=True, max_speed_main_kmh=160.0),
            ],
            segments=[
                InterstationSegmentBlueprint(id="BLK_THR_VAR", west_station="ST_THR", east_station="ST_VAR", length_m=7500.0, single_track=False, max_speed_kmh=160.0, gradient_permille=-4.0),
                InterstationSegmentBlueprint(id="BLK_VAR_GRM", west_station="ST_VAR", east_station="ST_GRM", length_m=7800.0, single_track=False, max_speed_kmh=160.0, gradient_permille=-5.0),
            ],
        ),
    ),
}