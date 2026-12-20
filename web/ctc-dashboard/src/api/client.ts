import { CommandResult, ControlTable, MovementClass, Network, PointPosition, SimulatorSnapshot } from '../types/railcore';

const HOST = window.location.hostname || '127.0.0.1';
export const IXL_HTTP_BASE = `http://${HOST}:8080/api/v1`;
export const IXL_WS_URL = `ws://${HOST}:8080/ws`;

async function postJSON<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${IXL_HTTP_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

export const api = {
  getNetwork: async (): Promise<Network> => {
    const res = await fetch(`${IXL_HTTP_BASE}/network`);
    return res.json();
  },
  getControlTable: async (): Promise<ControlTable> => {
    const res = await fetch(`${IXL_HTTP_BASE}/control-table`);
    return res.json();
  },
  getState: async (): Promise<SimulatorSnapshot> => {
    const res = await fetch(`${IXL_HTTP_BASE}/state`);
    return res.json();
  },
  callRoute: (entry_signal: string, exit_signal: string, movement_class: MovementClass = 'MAIN') =>
    postJSON<CommandResult>('/routes/call', { entry_signal, exit_signal, movement_class }),
  cancelRoute: (routeId: string) =>
    postJSON<CommandResult>(`/routes/${encodeURIComponent(routeId)}/cancel`, {}),
  throwPoint: (pointId: string, position: PointPosition) =>
    postJSON<CommandResult>(`/points/${encodeURIComponent(pointId)}/throw`, { position }),
  simControl: (payload: {
    action?: 'play' | 'pause' | 'reset' | 'step';
    speed_multiplier?: number;
    ars_enabled?: boolean;
    step_sec?: number;
  }) => postJSON<SimulatorSnapshot>('/sim/control', payload),
  injectTrackFault: (track_id: string, faulted: boolean) =>
    postJSON('/faults/track', { track_id, faulted }),
  injectPointFault: (point_id: string, faulted: boolean) =>
    postJSON('/faults/point', { point_id, faulted }),
  injectDelay: (train_id: string, delay_sec: number) =>
    postJSON('/faults/delay', { train_id, delay_sec }),
  injectSPAD: (train_id: string) =>
    postJSON('/faults/spad', { train_id }),
};

export const AI_TMS_HTTP_BASE = `http://${HOST}:8000/api/v1`;

export interface AIOptimizeResponse {
  solver_status: string;
  solve_time_ms: number;
  detected_conflicts: {
    conflict_id: string;
    conflict_type: string;
    resource_id: string;
    train_a: string;
    train_b: string;
    severity: 'HIGH' | 'MEDIUM';
    description: string;
  }[];
  risk_report: {
    knock_on_risk_score: number;
    risk_level: string;
    bottleneck_block: string;
    mixed_traffic_speed_ratio: number;
    summary: string;
  };
  baseline_total_delay_sec: number;
  optimized_total_delay_sec: number;
  baseline_weighted_delay: number;
  optimized_weighted_delay: number;
  delay_saved_sec: number;
  weighted_delay_reduction_pct: number;
  baseline_plans: {
    train_id: string;
    final_delay_sec: number;
    weighted_delay: number;
    trajectory: { time_sec: number; km_position: number; station_id: string }[];
  }[];
  optimized_plans: {
    train_id: string;
    final_delay_sec: number;
    weighted_delay: number;
    platform_by_station: Record<string, string>;
    hold_until_sec: number;
    trajectory: { time_sec: number; km_position: number; station_id: string }[];
  }[];
  recommendations: {
    train_id: string;
    action: string;
    reason: string;
  }[];
  ixl_overrides: {
    train_id: string;
    platform_by_station: Record<string, string>;
    hold_until_sec: number;
  }[];
}

export const aiApi = {
  runDemoDisruption: async (): Promise<AIOptimizeResponse> => {
    const res = await fetch(`${AI_TMS_HTTP_BASE}/tms/demo-disruption`);
    return res.json();
  },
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
        const blkTrack = network.stations
          .flatMap((s) => s.tracks)
          .find((t) => t.id === b.track_sections[0]);
        return {
          id: b.id,
          west_station: b.west_station,
          east_station: b.east_station,
          length_m: blkTrack?.length_m ?? 8000,
          max_speed_kmh: blkTrack?.max_speed_kmh ?? 120,
          single_track: b.single_track,
        };
      }),
      trains: state.trains.map((tr) => ({
        id: tr.config.id,
        name: tr.config.name,
        train_type: tr.config.train_type,
        direction: tr.config.direction,
        max_speed_kmh: tr.config.max_speed_kmh,
        current_delay_sec: tr.delay_sec,
        status: tr.status,
        stops: tr.config.stops,
      })),
    };
    const res = await fetch(`${AI_TMS_HTTP_BASE}/tms/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.json();
  },
  applyOverridesToIXL: (overrides: AIOptimizeResponse['ixl_overrides']) =>
    postJSON<{ applied: number }>('/sim/dispatch-plan', { overrides }),
};