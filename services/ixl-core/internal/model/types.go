package model

import "time"

type Direction string

const (
	DirEastbound Direction = "EASTBOUND"
	DirWestbound Direction = "WESTBOUND"
)

type Side string

const (
	SideWest Side = "WEST"
	SideEast Side = "EAST"
)

type PointPosition string

const (
	PointNormal  PointPosition = "NORMAL"
	PointReverse PointPosition = "REVERSE"
	PointFault   PointPosition = "OUT_OF_CORRESPONDENCE"
)

type SignalType string

const (
	SignalHome           SignalType = "HOME"
	SignalExit           SignalType = "EXIT"
	SignalShunt          SignalType = "SHUNT"
	SignalAutomaticBlock SignalType = "AUTO_BLOCK"
	SignalBlockBoundary  SignalType = "BLOCK_BOUNDARY"
	SignalBuffer         SignalType = "BUFFER"
)

type SignalAspect string

const (
	AspectRed          SignalAspect = "RED"
	AspectYellow       SignalAspect = "YELLOW"
	AspectDoubleYellow SignalAspect = "DOUBLE_YELLOW"
	AspectGreen        SignalAspect = "GREEN"
	AspectCallingOn    SignalAspect = "CALLING_ON"
	AspectShuntProceed SignalAspect = "SHUNT_PROCEED"
)

type RouteIndicator string

const (
	IndicatorNone     RouteIndicator = "NONE"
	IndicatorStraight RouteIndicator = "STRAIGHT"
	IndicatorDiverge  RouteIndicator = "DIVERGE"
)

type GateState string

const (
	GateOpen         GateState = "OPEN"
	GateClosedLocked GateState = "CLOSED_LOCKED"
	GateFaultOpen    GateState = "FAULT_OPEN"
)

type MovementClass string

const (
	ClassMain      MovementClass = "MAIN"
	ClassWarning   MovementClass = "WARNING"
	ClassCallingOn MovementClass = "CALLING_ON"
	ClassShunt     MovementClass = "SHUNT"
)

type TrackState string

const (
	TrackClear         TrackState = "CLEAR"
	TrackOccupied      TrackState = "OCCUPIED"
	TrackFaultOccupied TrackState = "FAULT_OCCUPIED"
)

func (ts TrackState) IsOccupied() bool { return ts != TrackClear }

type LockType string

const (
	LockRoute    LockType = "ROUTE"
	LockOverlap  LockType = "OVERLAP"
	LockFlank    LockType = "FLANK"
	LockApproach LockType = "APPROACH"
)

type Network struct {
	NetworkID               string              `json:"network_id"`
	SignalingSystem         string              `json:"signaling_system"`
	DefaultOverlapM         float64             `json:"default_overlap_m"`
	DefaultApproachTimerSec float64             `json:"default_approach_timer_sec"`
	Stations                []Station           `json:"stations"`
	InterstationBlocks      []InterstationBlock `json:"interstation_blocks"`
}

type LevelCrossing struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	TrackID string `json:"track_id"`
}

type Station struct {
	ID             string          `json:"id"`
	Name           string          `json:"name"`
	KmPosition     float64         `json:"km_position"`
	Tracks         []TrackSection  `json:"tracks"`
	Points         []Point         `json:"points"`
	Signals        []Signal        `json:"signals"`
	LevelCrossings []LevelCrossing `json:"level_crossings,omitempty"`
}

type TrackSection struct {
	ID          string  `json:"id"`
	Role        string  `json:"role"`
	LengthM     float64 `json:"length_m"`
	MaxSpeedKmh float64 `json:"max_speed_kmh"`
	WestTrack   string  `json:"west_track,omitempty"`
	EastTrack   string  `json:"east_track,omitempty"`
}

type Point struct {
	ID                 string  `json:"id"`
	TrackID            string  `json:"track_id"`
	StemSide           Side    `json:"stem_side"`
	StemTrack          string  `json:"stem_track"`
	NormalTrack        string  `json:"normal_track"`
	ReverseTrack       string  `json:"reverse_track"`
	CoupledWith        string  `json:"coupled_with,omitempty"`
	FlankEscapeReverse bool    `json:"flank_escape_reverse,omitempty"`
	Trailable          bool    `json:"trailable"`
	ThrowTimeSec       float64 `json:"throw_time_sec"`
	MaxSpeedReverseKmh float64 `json:"max_speed_reverse_kmh"`
}

type Signal struct {
	ID                string     `json:"id"`
	Type              SignalType `json:"type"`
	Direction         Direction  `json:"direction"`
	ApproachTrack     string     `json:"approach_track"`
	ProtectedTrack    string     `json:"protected_track"`
	BlockID           string     `json:"block_id,omitempty"`
	SupportsCallingOn bool       `json:"supports_calling_on,omitempty"`
	SupportsShunt     bool       `json:"supports_shunt,omitempty"`
}

type InterstationBlock struct {
	ID            string   `json:"id"`
	WestStation   string   `json:"west_station"`
	EastStation   string   `json:"east_station"`
	SingleTrack   bool     `json:"single_track"`
	TrackSections []string `json:"track_sections"`
}

type ControlTable struct {
	NetworkID string  `json:"network_id"`
	Routes    []Route `json:"routes"`
}

type Route struct {
	ID                   string           `json:"route_id"`
	StationID            string           `json:"station_id"`
	MovementClass        MovementClass    `json:"movement_class"`
	EntrySignal          string           `json:"entry_signal"`
	ExitSignal           string           `json:"exit_signal"`
	Direction            Direction        `json:"direction"`
	MainTracks           []string         `json:"main_tracks"`
	DestAllowOccupied    bool             `json:"dest_allow_occupied"`
	PointsRequired       []PointReq       `json:"points_required"`
	Overlap              OverlapSpec      `json:"overlap"`
	FlankProtection      []FlankElement   `json:"flank_protection"`
	LevelCrossingsClosed []string         `json:"level_crossings_closed,omitempty"`
	ApproachLocking      ApproachLockSpec `json:"approach_locking"`
	ExitBlockID          string           `json:"exit_block_id,omitempty"`
	ConflictingRoutes    []string         `json:"conflicting_routes"`
	SRRGroups            []SRRGroup       `json:"srr_groups"`
}

type PointReq struct {
	PointID  string        `json:"point_id"`
	Position PointPosition `json:"position"`
	Facing   bool          `json:"facing"`
}

type OverlapSpec struct {
	Required       bool       `json:"required"`
	LengthM        float64    `json:"length_m"`
	TracksClear    []string   `json:"tracks_clear"`
	PointsRequired []PointReq `json:"points_required"`
}

type FlankElement struct {
	ElementType   string `json:"element_type"`
	ElementID     string `json:"element_id"`
	RequiredState string `json:"required_state"`
	Priority      int    `json:"priority"`
	ProtectedBy   string `json:"protected_by"`
}

type ApproachLockSpec struct {
	ApproachTrack   string  `json:"approach_track"`
	ReleaseTimerSec float64 `json:"release_timer_sec"`
}

type SRRGroup struct {
	Seq          int      `json:"seq"`
	TrackID      string   `json:"track_id"`
	UnlockPoints []string `json:"unlock_points"`
}

type RejectCode string

const (
	RejectNone                RejectCode = ""
	RejectRouteNotFound       RejectCode = "REJECTED_ROUTE_NOT_FOUND"
	RejectRouteAlreadyActive  RejectCode = "REJECTED_ROUTE_ALREADY_ACTIVE"
	RejectConflictingRoute    RejectCode = "REJECTED_CONFLICTING_ROUTE_LOCKED"
	RejectTrackOccupied       RejectCode = "REJECTED_TRACK_OCCUPIED_OR_FAULT"
	RejectOverlapOccupied     RejectCode = "REJECTED_OVERLAP_OCCUPIED_OR_FAULT"
	RejectPointLocked         RejectCode = "REJECTED_POINT_LOCKED"
	RejectPointTrackOccupied  RejectCode = "REJECTED_POINT_TRACK_OCCUPIED"
	RejectPointFault          RejectCode = "REJECTED_POINT_OUT_OF_CORRESPONDENCE"
	RejectFlankConflict       RejectCode = "REJECTED_FLANK_PROTECTION_UNAVAILABLE"
	RejectLevelCrossingFault  RejectCode = "REJECTED_LEVEL_CROSSING_FAULT"
	RejectOpposingBlockLocked RejectCode = "REJECTED_OPPOSING_SINGLE_TRACK_BLOCK"
	RejectBlockOccupied       RejectCode = "REJECTED_BLOCK_OCCUPIED"
	RejectTrainAlreadyInRoute RejectCode = "REJECTED_TRAIN_ALREADY_IN_ROUTE"
	RejectPointNotFound       RejectCode = "REJECTED_POINT_NOT_FOUND"
	RejectBlockNotFound       RejectCode = "REJECTED_BLOCK_NOT_FOUND"
)

type CommandResult struct {
	Accepted bool       `json:"accepted"`
	Code     RejectCode `json:"code,omitempty"`
	Message  string     `json:"message"`
	RouteID  string     `json:"route_id,omitempty"`
}

type QueuedRoute struct {
	QueueID       string        `json:"queue_id"`
	EntrySignal   string        `json:"entry_signal"`
	ExitSignal    string        `json:"exit_signal"`
	MovementClass MovementClass `json:"movement_class"`
	QueuedAt      time.Time     `json:"queued_at"`
}

type AuditEvent struct {
	Timestamp time.Time `json:"timestamp"`
	Category  string    `json:"category"`
	Message   string    `json:"message"`
}
