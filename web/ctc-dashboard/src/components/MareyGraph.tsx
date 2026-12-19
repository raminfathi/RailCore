import React, { useMemo } from 'react';
import { Network, SimulatorSnapshot } from '../types/railcore';

interface Props {
  network: Network;
  state: SimulatorSnapshot;
}

const TRAIN_COLORS: Record<string, string> = {
  'EXP-101': '#38bdf8',
  'REG-102': '#a78bfa',
  'FRT-201': '#fbbf24',
  'EXP-104': '#34d399',
};

export const MareyGraph: React.FC<Props> = ({ network, state }) => {
  const width = 640;
  const height = 260;
  const padL = 56;
  const padR = 18;
  const padT = 16;
  const padB = 30;

  const maxKm = useMemo(() => {
    const kms = network.stations.map((s) => s.km_position);
    return Math.max(20, ...kms) + 2;
  }, [network]);

  const maxTime = useMemo(() => {
    return Math.max(1200, Math.ceil((state.sim_time_sec + 180) / 300) * 300);
  }, [state.sim_time_sec]);

  const xScale = (t: number) => padL + (t / maxTime) * (width - padL - padR);
  const yScale = (km: number) => padT + ((km + 1) / (maxKm + 1)) * (height - padT - padB);

const tracesByTrain = useMemo(() => {
    const map: Record<string, { t: number; km: number }[]> = {};
    for (const pt of state.marey_history ?? []) {
      if (!map[pt.train_id]) map[pt.train_id] = [];
      map[pt.train_id].push({ t: pt.time_sec, km: pt.km_position });
    }
    return map;
  }, [state.marey_history]);

  const stationKmMap = useMemo(() => {
    const m: Record<string, number> = {};
    network.stations.forEach((s) => (m[s.id] = s.km_position));
    return m;
  }, [network]);

  const timeTicks = [];
  for (let t = 0; t <= maxTime; t += 300) timeTicks.push(t);

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Marey Time-Distance Graph (Dashed = Scheduled | Solid = Actual)
        </h2>
        <div className="flex flex-wrap gap-2 text-[11px] font-mono">
          {state.trains.map((tr) => (
            <span key={tr.config.id} className="flex items-center gap-1">
              <i
                className="inline-block h-2 w-3 rounded"
                style={{ backgroundColor: TRAIN_COLORS[tr.config.id] ?? '#f472b6' }}
              />
              {tr.config.id}
              {tr.delay_sec > 1 && <span className="text-amber-400">+{Math.round(tr.delay_sec)}s</span>}
            </span>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded-lg border border-slate-800 bg-slate-950">
        {/* Horizontal Station Lines */}
        {network.stations.map((st) => {
          const y = yScale(st.km_position);
          return (
            <g key={st.id}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1e293b" strokeWidth={1.5} />
              <text x={padL - 8} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize={10} fontFamily="monospace">
                {st.id} ({st.km_position}k)
              </text>
            </g>
          );
        })}

        {/* Vertical Time Grid */}
        {timeTicks.map((t) => {
          const x = xScale(t);
          return (
            <g key={t}>
              <line x1={x} y1={padT} x2={x} y2={height - padB} stroke="#0f172a" strokeWidth={1} />
              <text x={x} y={height - 10} textAnchor="middle" fill="#64748b" fontSize={9.5} fontFamily="monospace">
                {Math.floor(t / 60)}m
              </text>
            </g>
          );
        })}

        {/* Current Simulation Time Cursor */}
        <line
          x1={xScale(state.sim_time_sec)}
          y1={padT}
          x2={xScale(state.sim_time_sec)}
          y2={height - padB}
          stroke="#f59e0b"
          strokeWidth={1.2}
          strokeDasharray="3 3"
        />

        {/* Scheduled Timetable Lines (Dashed) */}
        {(state.trains ?? []).map((tr) => {
          const pts: string[] = [];
           (tr.config.stops ?? []).forEach((st) => {
            const km = stationKmMap[st.station_id];
            if (km !== undefined) {
              pts.push(`${xScale(st.scheduled_arr_sec)},${yScale(km)}`);
              pts.push(`${xScale(st.scheduled_dep_sec)},${yScale(km)}`);
            }
          });
          if (pts.length < 2) return null;
          return (
            <polyline
              key={`sched-${tr.config.id}`}
              points={pts.join(' ')}
              fill="none"
              stroke={TRAIN_COLORS[tr.config.id] ?? '#f472b6'}
              strokeOpacity={0.35}
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
          );
        })}

        {/* Actual Live Trajectories (Solid) */}
        {Object.entries(tracesByTrain).map(([tid, arr]) => {
          if (arr.length < 2) return null;
          const color = TRAIN_COLORS[tid] ?? '#f472b6';
          const d = arr.map((p) => `${xScale(p.t)},${yScale(p.km)}`).join(' ');
          const last = arr[arr.length - 1];
          return (
            <g key={`act-${tid}`}>
              <polyline points={d} fill="none" stroke={color} strokeWidth={2.4} />
              <circle cx={xScale(last.t)} cy={yScale(last.km)} r={3.5} fill={color} stroke="#ffffff" strokeWidth={1} />
            </g>
          );
        })}
      </svg>
    </section>
  );
};