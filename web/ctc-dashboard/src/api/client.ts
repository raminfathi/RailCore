import { CommandResult, ControlTable, Direction, MovementClass, Network, PointPosition, SimulatorSnapshot } from '../types/railcore';

const hasWindow = typeof window !== 'undefined';
const HOST = (hasWindow && window.location.hostname) || '127.0.0.1';
const HTTP_PROTO = hasWindow && window.location.protocol === 'https:' ? 'https:' : 'http:';
const WS_PROTO = hasWindow && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const WINDOW_HOST = (hasWindow && window.location.host) || `${HOST}:5173`;
const USE_RELATIVE_API = import.meta.env.VITE_USE_RELATIVE_API === 'true';

export const IXL_HTTP_BASE =
  import.meta.env.VITE_IXL_HTTP_BASE ||
  (USE_RELATIVE_API ? '/api/v1' : `${HTTP_PROTO}//${HOST}:8080/api/v1`);

export const IXL_WS_URL =
  import.meta.env.VITE_IXL_WS_URL ||
  (USE_RELATIVE_API ? `${WS_PROTO}//${WINDOW_HOST}/ws` : `${WS_PROTO}//${HOST}:8080/ws`);

export const AI_TMS_HTTP_BASE =
  import.meta.env.VITE_AI_TMS_HTTP_BASE ||
  (USE_RELATIVE_API ? '/api/v1' : `${HTTP_PROTO}//${HOST}:8000/api/v1`);

export type AuthRole = 'OBSERVER' | 'DISPATCHER' | 'TECHNICIAN';

export interface AuthPrincipal {
  username: string;
  role: AuthRole;
  authenticated: boolean;
}

export interface AuditEntry {
  seq: number;
  timestamp: string;
  sim_time_sec: number;
  actor: string;
  role: string;
  action: string;
  target: string;
  accepted: boolean;
  code: string;
  message: string;
  prev_hash: string;
  hash: string;
}

export interface AuditLogsResponse {
  entries: AuditEntry[];
  chain_valid: boolean;
  total_retained: number;
  broken_seq: number;
}

export interface SavedScenarioMeta {
  id: string;
  name: string;
  description: string;
  network_id: string;
  stations_count: number;
  trains_count: number;
  saved_by: string;
  saved_at: string;
}

export interface ETCSMovementAuthority {
  rbc_id: string;
  etcs_level: string;
  mode: string;
  supervision_status: string;
  train_id: string;
  sim_time_sec: number;
  current_track_id: string;
  next_signal_id: string;
  next_signal_aspect: string;
  end_of_authority_m: number;
  overlap_m: number;
  danger_point_m: number;
  release_speed_kmh: number;
  current_speed_kmh: number;
  permitted_speed_kmh: number;
  warning_speed_kmh: number;
  sbi_speed_kmh: number;
  ebi_speed_kmh: number;
  atp_intervention: boolean;
}

const AUTH_TOKEN_KEY = 'railcore_auth_token';
const AUTH_ROLE_KEY = 'railcore_auth_role';

export function getStoredRole(): AuthRole {
  if (typeof localStorage === 'undefined') return 'TECHNICIAN';
  const raw = localStorage.getItem(AUTH_ROLE_KEY);
  if (raw === 'OBSERVER' || raw === 'DISPATCHER' || raw === 'TECHNICIAN') return raw;
  return 'TECHNICIAN';
}

export function getAuthToken(): string | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAuthSession(role: AuthRole, token?: string | null): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(AUTH_ROLE_KEY, role);
  if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
  else if (token === null) localStorage.removeItem(AUTH_TOKEN_KEY);
}

export function buildAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  if (token) {
    return { Authorization: `Bearer ${token}` };
  }
  return { 'X-RailCore-Role': getStoredRole() };
}

export async function fetchJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...buildAuthHeaders(),
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const errBody = await res.json();
      detail = errBody?.detail || errBody?.error || errBody?.message || detail;
    } catch {
      // keep statusText if body is not JSON
    }
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }
  return (await res.json()) as T;
}

async function postJSON<T>(base: string, path: string, body: unknown): Promise<T> {
  return fetchJSON<T>(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// CommandResult endpoints intentionally return structured rejections on 401/403/409
async function postCommand(path: string, body: unknown): Promise<CommandResult> {
  const res = await fetch(`${IXL_HTTP_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...buildAuthHeaders() },
    body: JSON.stringify(body),
  });
  if (res.ok || res.status === 401 || res.status === 403 || res.status === 409) {
    return (await res.json()) as CommandResult;
  }
  throw new Error(`HTTP ${res.status}: ${res.statusText}`);
}

export const api = {
  getNetwork: (): Promise<Network> => fetchJSON<Network>(`${IXL_HTTP_BASE}/network`),
  getControlTable: (): Promise<ControlTable> => fetchJSON<ControlTable>(`${IXL_HTTP_BASE}/control-table`),
  getState: (): Promise<SimulatorSnapshot> => fetchJSON<SimulatorSnapshot>(`${IXL_HTTP_BASE}/state`),
  controlTableCsvUrl: `${IXL_HTTP_BASE}/control-table/export.csv`,
  railmlXmlUrl: `${AI_TMS_HTTP_BASE}/export/railml`,

  // v2.1 RBAC & Audit & Scenarios
  login: async (username: string, password: string) => {
    const res = await postJSON<{ token: string; principal: AuthPrincipal; enforce: boolean }>(IXL_HTTP_BASE, '/auth/login', {
      username,
      password,
    });
    setAuthSession(res.principal.role, res.token);
    return res;
  },
  switchRoleSession: async (role: AuthRole, username?: string) => {
    try {
      const res = await postJSON<{ token: string; principal: AuthPrincipal; enforce: boolean }>(IXL_HTTP_BASE, '/auth/session', {
        role,
        username,
      });
      setAuthSession(res.principal.role, res.token);
      return res;
    } catch {
      setAuthSession(role, null);
      return { token: '', principal: { username: role.toLowerCase(), role, authenticated: false }, enforce: false };
    }
  },
  getMe: () => fetchJSON<{ principal: AuthPrincipal; enforce: boolean }>(`${IXL_HTTP_BASE}/auth/me`),
  getAuditLogs: (limit = 100) => fetchJSON<AuditLogsResponse>(`${IXL_HTTP_BASE}/audit/logs?limit=${limit}`),
  listScenarios: () => fetchJSON<{ scenarios: SavedScenarioMeta[] }>(`${IXL_HTTP_BASE}/scenarios`),
  saveScenario: (id: string, name: string, description = '') =>
    postJSON<SavedScenarioMeta>(IXL_HTTP_BASE, '/scenarios', { id, name, description }),
  loadScenario: (id: string) =>
    postJSON<{ id: string; network_id: string; routes_compiled: number; network_version: number }>(
      IXL_HTTP_BASE,
      `/scenarios/${encodeURIComponent(id)}/load`,
      {},
    ),
  deleteScenario: (id: string) =>
    fetchJSON<{ deleted: string }>(`${IXL_HTTP_BASE}/scenarios/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getETCSMovementAuthorities: () =>
    fetchJSON<{ etcs_level: string; sim_time_sec: number; movement_authorities: ETCSMovementAuthority[] }>(
      `${IXL_HTTP_BASE}/etcs/rbc/ma`,
    ),
  getETCSTrainMA: (trainId: string) =>
    fetchJSON<ETCSMovementAuthority>(`${IXL_HTTP_BASE}/etcs/rbc/ma/${encodeURIComponent(trainId)}`),
  getHILMap: () => fetchJSON<Record<string, unknown>>(`${IXL_HTTP_BASE}/hil/io-map`),

  callRoute: (entry_signal: string, exit_signal: string, movement_class: MovementClass = 'MAIN') =>
    postCommand('/routes/call', { entry_signal, exit_signal, movement_class }),
  queueRoute: (entry_signal: string, exit_signal: string, movement_class: MovementClass = 'MAIN') =>
    postCommand('/routes/queue', { entry_signal, exit_signal, movement_class }),
  cancelQueuedRoute: (queueId: string) =>
    fetchJSON(`${IXL_HTTP_BASE}/routes/queue/${encodeURIComponent(queueId)}`, { method: 'DELETE' }),
  cancelRoute: (routeId: string) =>
    postCommand(`/routes/${encodeURIComponent(routeId)}/cancel`, {}),
  throwPoint: (pointId: string, position: PointPosition) =>
    postCommand(`/points/${encodeURIComponent(pointId)}/throw`, { position }),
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
  removeTrain: (trainId: string) =>
    fetchJSON(`${IXL_HTTP_BASE}/trains/${encodeURIComponent(trainId)}`, { method: 'DELETE' }),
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
  getNationalNetwork: (): Promise<{ country: string; operator: string; corridors: NationalCorridor[] }> =>
    fetchJSON(`${AI_TMS_HTTP_BASE}/national/network`),
  generateNationalCorridor: (corridorId: string): Promise<{ railcore_network: Network; audit: Record<string, unknown> }> =>
    fetchJSON(`${AI_TMS_HTTP_BASE}/national/corridors/${encodeURIComponent(corridorId)}/generate`),
  generateCustomCorridor: (blueprint: unknown) =>
    postJSON<{ railcore_network: Network; audit: Record<string, unknown> }>(AI_TMS_HTTP_BASE, '/signaling/generate', blueprint),
  runDemoDisruption: (): Promise<AIOptimizeResponse> =>
    fetchJSON(`${AI_TMS_HTTP_BASE}/tms/demo-disruption`),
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