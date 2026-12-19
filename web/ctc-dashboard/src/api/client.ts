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