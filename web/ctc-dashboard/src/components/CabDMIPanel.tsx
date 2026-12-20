import React from 'react';
import { Gauge, ShieldAlert } from 'lucide-react';
import { SimulatorSnapshot } from '../types/railcore';

interface Props {
  state: SimulatorSnapshot;
  selectedTrainId: string;
  onSelectTrain: (id: string) => void;
}

export const CabDMIPanel: React.FC<Props> = ({ state, selectedTrainId, onSelectTrain }) => {
  const train =
    state.trains.find((t) => t.config.id === selectedTrainId) ??
    state.trains.find((t) => t.status !== 'SCHEDULED' && t.status !== 'COMPLETED') ??
    state.trains[0];

  if (!train) return null;

  const maxGauge = 140;
  const speedPct = Math.min(1, train.speed_kmh / maxGauge);
  const permPct = Math.min(1, (train.permitted_speed_kmh || 120) / maxGauge);
  const radius = 44;
  const circumference = Math.PI * radius; // Semi-circle arc

  const aspectColor =
    train.next_signal_aspect === 'GREEN'
      ? 'bg-emerald-500 text-slate-950'
      : train.next_signal_aspect === 'YELLOW' || train.next_signal_aspect === 'DOUBLE_YELLOW'
      ? 'bg-yellow-400 text-slate-950'
      : 'bg-red-600 text-white';

  return (
    <section className="rounded-xl border border-cyan-500/25 bg-slate-900/80 p-3 shadow-xl">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-200">
            ETCS Cab Signaling DMI (RailSight Bridge)
          </h2>
        </div>
        <select
          value={train.config.id}
          onChange={(e) => onSelectTrain(e.target.value)}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-cyan-300"
        >
          {state.trains.map((t) => (
            <option key={t.config.id} value={t.config.id}>
              {t.config.id} ({t.status})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-3">
        {/* Semi-circular ETCS Speedometer */}
        <div className="flex flex-col items-center">
          <svg viewBox="0 0 120 72" className="w-36">
            <path d="M 16 60 A 44 44 0 0 1 104 60" fill="none" stroke="#1e293b" strokeWidth={9} strokeLinecap="round" />
            <path
              d="M 16 60 A 44 44 0 0 1 104 60"
              fill="none"
              stroke="#334155"
              strokeWidth={9}
              strokeDasharray={`${permPct * circumference} ${circumference}`}
              strokeLinecap="round"
            />
            <path
              d="M 16 60 A 44 44 0 0 1 104 60"
              fill="none"
              stroke={train.atp_emergency_brake ? '#ef4444' : '#22d3ee'}
              strokeWidth={9}
              strokeDasharray={`${speedPct * circumference} ${circumference}`}
              strokeLinecap="round"
            />
            <text x="60" y="52" textAnchor="middle" fill="#ffffff" fontSize="18" fontWeight="bold" fontFamily="monospace">
              {Math.round(train.speed_kmh)}
            </text>
            <text x="60" y="65" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
              km/h • Vperm {Math.round(train.permitted_speed_kmh)}
            </text>
          </svg>
        </div>

        {/* Cab Aspect & Distance-To-Go */}
        <div className="space-y-1.5 font-mono text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Cab Aspect:</span>
            <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${aspectColor}`}>
              {train.next_signal_aspect || 'RED'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Next Signal:</span>
            <span className="text-slate-200">{train.next_signal_id || '-'}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Distance-to-Go:</span>
            <span className="text-cyan-300">{Math.round(train.distance_to_sig_m)} m</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Target Speed:</span>
            <span className="text-amber-300">{Math.round(train.target_speed_kmh)} km/h</span>
          </div>
        </div>

        {/* Train Telemetry & ATP Status */}
        <div className="space-y-1.5 font-mono text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Track:</span>
            <span className="text-slate-200">{train.current_track_id}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Position:</span>
            <span className="text-slate-200">Km {train.km_position.toFixed(2)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Delay:</span>
            <span className={train.delay_sec > 30 ? 'text-amber-400' : 'text-emerald-400'}>
              +{Math.round(train.delay_sec)}s
            </span>
          </div>
          {train.atp_emergency_brake ? (
            <div className="flex items-center gap-1 rounded bg-red-600/30 border border-red-500 px-2 py-1 text-[11px] font-bold text-red-200 animate-pulse">
              <ShieldAlert className="h-3.5 w-3.5" /> ATP EMERGENCY BRAKE
            </div>
          ) : (
            <div className="rounded bg-emerald-950/50 border border-emerald-500/30 px-2 py-0.5 text-center text-[10px] text-emerald-300">
              ATP SUPERVISION NORMAL
            </div>
          )}
        </div>
      </div>
    </section>
  );
};