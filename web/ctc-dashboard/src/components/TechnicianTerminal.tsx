import React, { useState } from 'react';
import { Wrench, Zap, Clock, ShieldAlert } from 'lucide-react';
import { Network, SimulatorSnapshot } from '../types/railcore';
import { api } from '../api/client';

interface Props {
  network: Network;
  state: SimulatorSnapshot;
  onNotify: (msg: string, ok?: boolean) => void;
}

export const TechnicianTerminal: React.FC<Props> = ({ network, state, onNotify }) => {
  const allTracks = network.stations.flatMap((s) => s.tracks.map((t) => t.id));
  const allPoints = network.stations.flatMap((s) => s.points.map((p) => p.id));

  const [selTrack, setSelTrack] = useState(allTracks[2] ?? '');
  const [selPoint, setSelPoint] = useState(allPoints[0] ?? '');
  const [selTrain, setSelTrain] = useState(state.trains[0]?.config.id ?? 'EXP-101');

  const isTrackFaulted = state.interlocking.tracks[selTrack] === 'FAULT_OCCUPIED';
  const isPointFaulted = state.interlocking.points[selPoint]?.faulted ?? false;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      <div className="flex items-center gap-2">
        <Wrench className="h-4 w-4 text-amber-400" />
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Technician Terminal & Fault Injection
        </h2>
      </div>

      {/* Fault Injection Controls */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {/* Track Circuit Fault */}
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-orange-300">
            <Zap className="h-3.5 w-3.5" /> Track Circuit Fault
          </div>
          <select
            value={selTrack}
            onChange={(e) => setSelTrack(e.target.value)}
            className="mb-1.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-mono"
          >
            {allTracks.map((tid) => (
              <option key={tid} value={tid}>{tid}</option>
            ))}
          </select>
          <button
            onClick={async () => {
              await api.injectTrackFault(selTrack, !isTrackFaulted);
              onNotify(`Track ${selTrack} fault ${!isTrackFaulted ? 'INJECTED (Fail-Safe Occupied)' : 'CLEARED'}`, isTrackFaulted);
            }}
            className={`w-full rounded py-1 text-xs font-semibold ${
              isTrackFaulted ? 'bg-emerald-600 text-white' : 'bg-orange-600 text-white hover:bg-orange-500'
            }`}
          >
            {isTrackFaulted ? 'Clear TC Fault' : 'Inject TC Fault'}
          </button>
        </div>

        {/* Point Machine Fault */}
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-amber-300">
            <Wrench className="h-3.5 w-3.5" /> Point Machine Fault
          </div>
          <select
            value={selPoint}
            onChange={(e) => setSelPoint(e.target.value)}
            className="mb-1.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-mono"
          >
            {allPoints.map((pid) => (
              <option key={pid} value={pid}>{pid}</option>
            ))}
          </select>
          <button
            onClick={async () => {
              await api.injectPointFault(selPoint, !isPointFaulted);
              onNotify(`Point ${selPoint} ${!isPointFaulted ? 'OUT OF CORRESPONDENCE' : 'RESTORED'}`, isPointFaulted);
            }}
            className={`w-full rounded py-1 text-xs font-semibold ${
              isPointFaulted ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white hover:bg-amber-500'
            }`}
          >
            {isPointFaulted ? 'Restore Point' : 'Jam Point'}
          </button>
        </div>

        {/* Train Delay & SPAD/ATP */}
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-red-300">
            <ShieldAlert className="h-3.5 w-3.5" /> Train Delay / SPAD
          </div>
          <select
            value={selTrain}
            onChange={(e) => setSelTrain(e.target.value)}
            className="mb-1.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-mono"
          >
            {state.trains.map((tr) => (
              <option key={tr.config.id} value={tr.config.id}>{tr.config.id}</option>
            ))}
          </select>
          <div className="flex gap-1">
            <button
              onClick={async () => {
                await api.injectDelay(selTrain, 120);
                onNotify(`Injected +120s delay to ${selTrain}`, false);
              }}
              className="flex flex-1 items-center justify-center gap-1 rounded bg-slate-700 py-1 text-[11px] text-white hover:bg-slate-600"
            >
              <Clock className="h-3 w-3" /> +2m
            </button>
            <button
              onClick={async () => {
                await api.injectSPAD(selTrain);
                onNotify(`Armed SPAD on ${selTrain} (ATP will intervene at RED!)`, false);
              }}
              className="flex-1 rounded bg-red-600 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
            >
              SPAD
            </button>
          </div>
        </div>
      </div>

      {/* Vital Audit Log */}
      <div className="max-h-36 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[10.5px]">
        {state.interlocking.audit_log
          .slice()
          .reverse()
          .map((ev, i) => (
            <div key={i} className="flex gap-2 py-0.5 border-b border-slate-900">
              <span className="text-slate-500 shrink-0">{ev.timestamp.slice(11, 19)}</span>
              <span
                className={`shrink-0 font-bold ${
                  ev.category.includes('REJECT') || ev.category.includes('FAULT') || ev.category.includes('VITAL')
                    ? 'text-red-400'
                    : ev.category === 'SRR' || ev.category === 'ROUTE_SET'
                    ? 'text-emerald-400'
                    : 'text-cyan-400'
                }`}
              >
                [{ev.category}]
              </span>
              <span className="text-slate-300">{ev.message}</span>
            </div>
          ))}
      </div>
    </section>
  );
};