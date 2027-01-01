export type Direction = 'EASTBOUND' | 'WESTBOUND';
export type PointPosition = 'NORMAL' | 'REVERSE' | 'OUT_OF_CORRESPONDENCE';
export type SignalAspect = 'RED' | 'YELLOW' | 'DOUBLE_YELLOW' | 'GREEN' | 'CALLING_ON' | 'SHUNT_PROCEED';
export type RouteIndicator = 'NONE' | 'STRAIGHT' | 'DIVERGE';
export type GateState = 'OPEN' | 'CLOSED_LOCKED' | 'FAULT_OPEN';
export type MovementClass = 'MAIN' | 'WARNING' | 'CALLING_ON' | 'SHUNT';
export type TrackState = 'CLEAR' | 'OCCUPIED' | 'FAULT_OCCUPIED';

export interface TrackSection {
  id: string;
  role: string;
  length_m: number;
  max_speed_kmh: number;
  west_track?: string;
  east_track?: string;
}

export interface PointConfig {
  id: string;
  track_id: string;
  stem_side: 'WEST' | 'EAST';
  stem_track: string;
  normal_track: string;
  reverse_track: string;
  flank_escape_reverse?: boolean;
  max_speed_reverse_kmh: number;
}

export interface SignalConfig {
  id: string;
  type: 'HOME' | 'EXIT' | 'SHUNT' | 'AUTO_BLOCK' | 'BLOCK_BOUNDARY' | 'BUFFER';
  direction: Direction;
  approach_track: string;
  protected_track: string;
  block_id?: string;
  supports_calling_on?: boolean;
  supports_shunt?: boolean;
}

export interface LevelCrossingConfig {
  id: string;
  name: string;
  track_id: string;
}

export interface Station {
  id: string;
  name: string;
  km_position: number;
  tracks: TrackSection[];
  points: PointConfig[];
  signals: SignalConfig[];
  level_crossings?: LevelCrossingConfig[];
}

export interface InterstationBlock {
  id: string;
  west_station: string;
  east_station: string;
  single_track: boolean;
  track_sections: string[];
}

export interface Network {
  network_id: string;
  signaling_system: string;
  default_overlap_m: number;
  default_approach_timer_sec: number;
  stations: Station[];
  interstation_blocks: InterstationBlock[];
}

export interface ControlRoute {
  route_id: string;
  station_id: string;
  movement_class: MovementClass;
  entry_signal: string;
  exit_signal: string;
  direction: Direction;
  main_tracks: string[];
  points_required: { point_id: string; position: PointPosition; facing: boolean }[];
  overlap: {
    required: boolean;
    length_m: number;
    tracks_clear: string[];
    points_required: { point_id: string; position: PointPosition }[];
  };
  flank_protection: {
    element_type: 'POINT' | 'SIGNAL';
    element_id: string;
    required_state: string;
    priority: number;
  }[];
  level_crossings_closed?: string[];
  exit_block_id?: string;
  conflicting_routes: string[];
}

export interface ControlTable {
  network_id: string;
  routes: ControlRoute[];
}

export interface PointSnapshot {
  id: string;
  track_id: string;
  position: PointPosition;
  locked_by: string[];
  faulted: boolean;
}

export interface SignalSnapshot {
  id: string;
  type: string;
  direction: Direction;
  aspect: SignalAspect;
  indicator: RouteIndicator;
  locked_red_by: string[];
}

export interface BlockSnapshot {
  id: string;
  single_track: boolean;
  direction_lock: Direction | '';
  locked_by: string;
}

export interface LevelCrossingSnapshot {
  id: string;
  name: string;
  track_id: string;
  state: GateState;
  locked_by: string[];
  faulted: boolean;
}

export interface QueuedRoute {
  queue_id: string;
  entry_signal: string;
  exit_signal: string;
  movement_class: MovementClass;
  queued_at: string;
}

export interface ActiveRouteSnapshot {
  route_id: string;
  entry_signal: string;
  exit_signal: string;
  movement_class: MovementClass;
  status: 'LOCKED' | 'OCCUPIED' | 'APPROACH_RELEASING';
  train_entered: boolean;
  approach_timer_remaining: number;
  overlap_timer_remaining: number;
  main_tracks: string[];
  overlap_tracks?: string[];
}

export interface AuditEvent {
  timestamp: string;
  category: string;
  message: string;
}

export interface TimetableStop {
  station_id: string;
  platform_track_id: string;
  scheduled_arr_sec: number;
  scheduled_dep_sec: number;
  dwell_sec: number;
  non_stop?: boolean;
  actual_arr_sec?: number;
  actual_dep_sec?: number;
  arrived: boolean;
  completed: boolean;
}

export interface TrainRuntime {
  config: {
    id: string;
    name: string;
    train_type: 'PASSENGER' | 'FREIGHT';
    direction: Direction;
    length_m: number;
    max_speed_kmh: number;
    spawn_time_sec?: number;
    stops: TimetableStop[];
  };
  status: string;
  current_track_id: string;
  track_offset_m: number;
  speed_kmh: number;
  km_position: number;
  occupied_tracks: string[];
  delay_sec: number;
  spad_active: boolean;
  atp_emergency_brake: boolean;
  spad_count: number;
  next_signal_id: string;
  next_signal_aspect: SignalAspect | string;
  distance_to_sig_m: number;
  permitted_speed_kmh: number;
  target_speed_kmh: number;
}

export interface MareyPoint {
  time_sec: number;
  train_id: string;
  km_position: number;
  speed_kmh: number;
  track_id: string;
  delay_sec: number;
}

export interface SimulatorSnapshot {
  sim_time_sec: number;
  network_version?: number;
  speed_multiplier: number;
  paused: boolean;
  ars_enabled: boolean;
  collision_count: number;
  derailment_count: number;
  interlocking: {
    signaling_system: string;
    tracks: Record<string, TrackState>;
    points: Record<string, PointSnapshot>;
    signals: Record<string, SignalSnapshot>;
    blocks: Record<string, BlockSnapshot>;
    level_crossings: Record<string, LevelCrossingSnapshot>;
    active_routes: ActiveRouteSnapshot[];
    route_queue: QueuedRoute[];
    audit_log: AuditEvent[];
  };
  trains: TrainRuntime[];
  marey_history: MareyPoint[];
}

export interface CommandResult {
  accepted: boolean;
  code?: string;
  message: string;
  route_id?: string;
}