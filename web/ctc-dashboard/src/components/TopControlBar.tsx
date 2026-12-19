import React from 'react';
import { Play, Pause, RotateCcw, ShieldCheck, AlertTriangle, Cpu, Radio } from 'lucide-react';
import { SimulatorSnapshot } from '../types/railcore';
import { api } from '../api/client';

interface Props {
  state: SimulatorSnapshot | null;
  wsConnected: boolean;
  networkId: string;
}

function formatSimTime(sec: number): string {
  const s = Math.floor(sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const TopControlBar: React.FC<Props> = ({ state, wsConnected, networkId }) => {
  const speeds = [1, 5, 10, 20];
  const isSafe = (state?.collision_count ?? 0) === 0 && (state?.derailment_count ?? 0) === 0;

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 py-2.5 shadow-lg">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 font-bold">
          RC
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-bold tracking-wide text-white">RAILCORE CTC / VITAL IXL</h1>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-mono text-cyan-300">
              {networkId || 'loading...'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <Radio className={`h-3 w-3 ${wsConnected ? 'text-emerald-400' : 'text-red-400'}`} />
              {wsConnected ? 'WS Live (5 Hz)' : 'Disconnected'}
            </span>
            <span>•</span>
            <span>Vital Core: Go</span>
          </div>
        </div>
      </div>

      {/* Simulation Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1 font-mono text-sm text-amber-300">
          T+{formatSimTime(state?.sim_time_sec ?? 0)}
        </div>

        <button
          onClick={() => api.simControl({ action: state?.paused ? 'play' : 'pause' })}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            state?.paused
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
              : 'bg-amber-600 hover:bg-amber-500 text-white'
          }`}
        >
          {state?.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          {state?.paused ? 'Resume' : 'Pause'}
        </button>

        <button
          onClick={() => api.simControl({ action: 'reset' })}
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </button>

        <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5">
          {speeds.map((sp) => (
            <button
              key={sp}
              onClick={() => api.simControl({ speed_multiplier: sp })}
              className={`rounded px-2 py-1 text-xs font-mono transition ${
                state?.speed_multiplier === sp
                  ? 'bg-cyan-600 text-white font-bold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {sp}x
            </button>
          ))}
        </div>

        <button
          onClick={() => api.simControl({ ars_enabled: !state?.ars_enabled })}
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition ${
            state?.ars_enabled
              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
              : 'border-slate-700 bg-slate-800 text-slate-400'
          }`}
          title="Automatic Route Setting (vetted by Vital IXL)"
        >
          <Cpu className="h-3.5 w-3.5" />
          ARS: {state?.ars_enabled ? 'ON' : 'MANUAL'}
        </button>

        {/* Vital Safety Invariant Badge */}
        <div
          className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-bold ${
            isSafe
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500 bg-red-600/20 text-red-300 animate-pulse'
          }`}
        >
          {isSafe ? <ShieldCheck className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          {isSafe
            ? 'VITAL SAFE (0 Collisions)'
            : `ALARM: C=${state?.collision_count} D=${state?.derailment_count}`}
        </div>
      </div>
    </header>
  );
};