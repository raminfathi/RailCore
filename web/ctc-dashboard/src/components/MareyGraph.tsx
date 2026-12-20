import React, { useMemo, useState } from 'react';
import { AIOptimizeResponse } from '../api/client';
import { Network, SimulatorSnapshot } from '../types/railcore';

interface Props {
  network: Network;
  state: SimulatorSnapshot;
  aiResult?: AIOptimizeResponse | null;
}

const TRAIN_COLORS: Record<string, string> = {
  'EXP-101': '#38bdf8',
  'REG-102': '#a78bfa',
  'FRT-201': '#fbbf24',
  'EXP-104': '#34d399',
};

export const MareyGraph: React.FC<Props> = ({ network, state, aiResult }) => {
  const [mode, setMode] = useState<'LIVE' | 'AI_COMPARE'>('LIVE');
  const width = 660;
  const height = 265;
  const padL = 74; // Clean breathing room so ST_A (0k) never clips
  const padR = 18;
  const padT = 16;
  const padB = 30;

  const showAI = mode === 'AI_COMPARE' && !!aiResult && aiResult.optimized_plans.length > 0;

  const maxKm = useMemo(() => {
    const kms = network.stations.map((s) => s.km_position);
    return Math.max(20, ...kms) + 2;
  }, [network]);

  const maxTime = useMemo(() => {
    if (showAI && aiResult) {
      const allT = [
        ...aiResult.baseline_plans.flatMap((p) => p.trajectory.map((pt) => pt.time_sec)),
        ...aiResult.optimized_plans.flatMap((p) => p.trajectory.map((pt) => pt.time_sec)),
      ];
      return Math.max(1200, Math.ceil((Math.max(...allT, 1200) + 120) / 300) * 300);
    }
    return Math.max(1200, Math.ceil((state.sim_time_sec + 180) / 300) * 300);
  }, [state.sim_time_sec, showAI, aiResult]);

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
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            {showAI
              ? 'Marey Before vs. After (Dashed Red = FIFO | Solid = AI CP-SAT)'
              : 'Marey Time-Distance Graph (Dashed = Scheduled | Solid = Actual)'}
          </h2>
        </div>

        <div className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
          <button
            onClick={() => setMode('LIVE')}
            className={`rounded px-2 py-0.5 font-mono ${
              !showAI ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400 hover:text-white'
            }`}
          >
            Live Sim
          </button>
          <button
            disabled={!aiResult}
            onClick={() => setMode('AI_COMPARE')}
            className={`rounded px-2 py-0.5 font-mono disabled:opacity-40 ${
              showAI ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white'
            }`}
          >
            AI Before/After
          </button>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded-lg border border-slate-800 bg-slate-950">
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

        {showAI && aiResult ? (
          <>
            {/* Before: Naive FIFO Baseline (Dashed Red/Rose) */}
            {aiResult.baseline_plans.map((bp) => (
              <polyline
                key={`fifo-${bp.train_id}`}
                points={bp.trajectory.map((p) => `${xScale(p.time_sec)},${yScale(p.km_position)}`).join(' ')}
                fill="none"
                stroke="#f87171"
                strokeOpacity={0.55}
                strokeWidth={1.8}
                strokeDasharray="6 4"
              />
            ))}
            {/* After: AI CP-SAT Optimized Trajectories (Solid Color-Coded) */}
            {aiResult.optimized_plans.map((op) => {
              const color = TRAIN_COLORS[op.train_id] ?? '#34d399';
              const last = op.trajectory[op.trajectory.length - 1];
              return (
                <g key={`opt-${op.train_id}`}>
                  <polyline
                    points={op.trajectory.map((p) => `${xScale(p.time_sec)},${yScale(p.km_position)}`).join(' ')}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.6}
                  />
                  {last && (
                    <text
                      x={xScale(last.time_sec) + 4}
                      y={yScale(last.km_position) + 3}
                      fill={color}
                      fontSize={8.5}
                      fontFamily="monospace"
                    >
                      {op.train_id}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        ) : (
          <>
            <line
              x1={xScale(state.sim_time_sec)}
              y1={padT}
              x2={xScale(state.sim_time_sec)}
              y2={height - padB}
              stroke="#f59e0b"
              strokeWidth={1.2}
              strokeDasharray="3 3"
            />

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
          </>
        )}
      </svg>
    </section>
  );
};