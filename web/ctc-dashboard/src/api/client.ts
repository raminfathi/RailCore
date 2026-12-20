import { CommandResult, ControlTable, Direction, MovementClass, Network, PointPosition, SimulatorSnapshot } from '../types/railcore';

const HOST = window.location.hostname || '127.0.0.1';
export const IXL_HTTP_BASE = `http://${HOST}:8080/api/v1`;
export const IXL_WS_URL = `ws://${HOST}:8080/ws`;
export const AI_TMS_HTTP_BASE = `http://${HOST}:8000/api/v1`;

async function postJSON<T>(base: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

export const api = {
  getNetwork: async (): Promise<Network> => (await fetch(`${IXL_HTTP_BASE}/network`)).json(),
  getControlTable: async (): Promise<ControlTable> => (await fetch(`${IXL_HTTP_BASE}/control-table`)).json(),
  getState: async (): Promise<SimulatorSnapshot> => (await fetch(`${IXL_HTTP_BASE}/state`)).json(),
  controlTableCsvUrl: `${IXL_HTTP_BASE}/control-table/export.csv`,
  railmlXmlUrl: `${AI_TMS_HTTP_BASE}/export/railml`,

  callRoute: (entry_signal: string, exit_signal: string, movement_class: MovementClass = 'MAIN') =>
    postJSON<CommandResult>(IXL_HTTP_BASE, '/routes/call', { entry_signal, exit_signal, movement_class }),
  queueRoute: (entry_signal: string, exit_signal: string, movement_class: MovementClass = 'MAIN') =>
    postJSON<CommandResult>(IXL_HTTP_BASE, '/routes/queue', { entry_signal, exit_signal, movement_class }),
  cancelQueuedRoute: async (queueId: string) =>
    (await fetch(`${IXL_HTTP_BASE}/routes/queue/${encodeURIComponent(queueId)}`, { method: 'DELETE' })).json(),
  cancelRoute: (routeId: string) =>
    postJSON<CommandResult>(IXL_HTTP_BASE, `/routes/${encodeURIComponent(routeId)}/cancel`, {}),
  throwPoint: (pointId: string, position: PointPosition) =>
    postJSON<CommandResult>(IXL_HTTP_BASE, `/points/${encodeURIComponent(pointId)}/throw`, { position }),
  simControl: (payload: { action?: 'play' | 'pause' | 'reset' | 'step'; speed_multiplier?: number; ars_enabled?: boolean; step_sec?: number }) =>
    postJSON<SimulatorSnapshot>(IXL_HTTP_BASE, '/sim/control', payload),
  setSignalingMode: (signaling_system: 'THREE_ASPECT' | 'FOUR_ASPECT') =>
    postJSON(IXL_HTTP_BASE, '/sim/signaling-mode', { signaling_system }),
  injectTrackFault: (track_id: string, faulted: boolean) => postJSON(IXL_HTTP_BASE, '/faults/track', { track_id, faulted }),
  injectPointFault: (point_id: string, faulted: boolean) => postJSON(IXL_HTTP_BASE, '/faults/point', { point_id, faulted }),
  injectLevelCrossingFault: (level_crossing_id: string, faulted: boolean) =>
    postJSON(IXL_HTTP_BASE, '/faults/level-crossing', { level_crossing_id, faulted }),
  injectDelay: (train_id: string, delay_sec: number) => postJSON(IXL_HTTP_BASE, '/faults/delay', { train_id, delay_sec }),
  injectSPAD: (train_id: string) => postJSON(IXL_HTTP_BASE, '/faults/spad', { train_id }),

  // Phase 8: Hot-Reload Network & Live Train CRUD
  reloadNetwork: (network: Network) =>
    postJSON<{ network_id: string; routes_compiled: number; network_version: number }>(IXL_HTTP_BASE, '/network/reload', { network }),
  addTrain: (cfg: {
    id: string; name: string; train_type: 'PASSENGER' | 'FREIGHT'; direction: Direction;
    max_speed_kmh: number; length_m: number; spawn_time_sec: number;
  }) => postJSON(IXL_HTTP_BASE, '/trains', cfg),
  removeTrain: async (trainId: string) =>
    (await fetch(`${IXL_HTTP_BASE}/trains/${encodeURIComponent(trainId)}`, { method: 'DELETE' })).json(),
};

export interface NationalCorridor {
  id: string;
  name: string;
  name_fa: string;
  region: string;
  signaling_tech: string;
  max_speed_kmh: number;
  single_track: boolean;
  length_km: number;
  gradient_max_permille: number;
  color: string;
  description: string;
  stations: { id: string; name: string; name_fa: string; map_x: number; map_y: number; is_hub: boolean }[];
}

export interface AIOptimizeResponse {
  solver_status: string;
  solve_time_ms: number;
  detected_conflicts: {
    conflict_id: string; conflict_type: string; resource_id: string;
    train_a: string; train_b: string; severity: 'HIGH' | 'MEDIUM'; description: string;
  }[];
  risk_report: {
    knock_on_risk_score: number; risk_level: string; bottleneck_block: string;
    mixed_traffic_speed_ratio: number; summary: string;
  };
  baseline_total_delay_sec: number;
  optimized_total_delay_sec: number;
  baseline_weighted_delay: number;
  optimized_weighted_delay: number;
  delay_saved_sec: number;
  weighted_delay_reduction_pct: number;
  baseline_plans: {
    train_id: string; final_delay_sec: number; weighted_delay: number;
    trajectory: { time_sec: number; km_position: number; station_id: string }[];
  }[];
  optimized_plans: {
    train_id: string; final_delay_sec: number; weighted_delay: number;
    platform_by_station: Record<string, string>; hold_until_sec: number;
    trajectory: { time_sec: number; km_position: number; station_id: string }[];
  }[];
  recommendations: { train_id: string; action: string; reason: string }[];
  ixl_overrides: { train_id: string; platform_by_station: Record<string, string>; hold_until_sec: number }[];
}

export const aiApi = {
  getNationalNetwork: async (): Promise<{ country: string; operator: string; corridors: NationalCorridor[] }> =>
    (await fetch(`${AI_TMS_HTTP_BASE}/national/network`)).json(),
  generateNationalCorridor: async (corridorId: string): Promise<{ railcore_network: Network; audit: Record<string, unknown> }> =>
    (await fetch(`${AI_TMS_HTTP_BASE}/national/corridors/${encodeURIComponent(corridorId)}/generate`)).json(),
  generateCustomCorridor: (blueprint: unknown) =>
    postJSON<{ railcore_network: Network; audit: Record<string, unknown> }>(AI_TMS_HTTP_BASE, '/signaling/generate', blueprint),
  runDemoDisruption: async (): Promise<AIOptimizeResponse> =>
    (await fetch(`${AI_TMS_HTTP_BASE}/tms/demo-disruption`)).json(),
  optimizeLive: async (network: Network, state: SimulatorSnapshot): Promise<AIOptimizeResponse> => {
    const payload = {
      sim_time_sec: state.sim_time_sec,
      blocking_buffer_sec: 45,
      stations: network.stations.map((s) => ({
        id: s.id,
        code: s.id.replace('ST_', ''),
        km_position: s.km_position,
        platform_tracks: s.tracks.filter((t) => t.role.includes('PLATFORM')).map((t) => t.id),
      })),
      blocks: network.interstation_blocks.map((b) => {
        const subTracks = network.stations.flatMap((s) => s.tracks).filter((t) => b.track_sections.includes(t.id));
        const totalLen = subTracks.reduce((acc, t) => acc + t.length_m, 0) || 8000;
        return {
          id: b.id, west_station: b.west_station, east_station: b.east_station,
          length_m: totalLen, max_speed_kmh: subTracks[0]?.max_speed_kmh ?? 120, single_track: b.single_track,
        };
      }),
      trains: state.trains.map((tr) => ({
        id: tr.config.id, name: tr.config.name, train_type: tr.config.train_type, direction: tr.config.direction,
        max_speed_kmh: tr.config.max_speed_kmh, current_delay_sec: tr.delay_sec, status: tr.status, stops: tr.config.stops,
      })),
    };
    return postJSON<AIOptimizeResponse>(AI_TMS_HTTP_BASE, '/tms/optimize', payload);
  },
  applyOverridesToIXL: (overrides: AIOptimizeResponse['ixl_overrides']) =>
    postJSON<{ applied: number }>(IXL_HTTP_BASE, '/sim/dispatch-plan', { overrides }),
};