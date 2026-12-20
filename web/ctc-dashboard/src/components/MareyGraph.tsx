import React, { useMemo, useState } from 'react';
import { AIOptimizeResponse } from '../api/client';
import { useI18n } from '../i18n/I18nContext';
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
  const { t } = useI18n();
  const [mode, setMode] = useState<'LIVE' | 'AI_COMPARE'>('LIVE');
  const [timeWindowMin, setTimeWindowMin] = useState<number>(0); // 0 = All, 10, 20
  const [focusStationId, setFocusStationId] = useState<string>('ALL');

  const width = 680, height = 275, padL = 74, padR = 18, padT = 16, padB = 30;
  const showAI = mode === 'AI_COMPARE' && !!aiResult && aiResult.optimized_plans.length > 0;

  // Dynamic Y-Axis Km Zoom (zoom tightly around a single station ±4 km!)
  const { minKm, maxKm } = useMemo(() => {
    const kms = network.stations.map((s) => s.km_position);
    const fullMin = Math.min(0, ...kms) - 1;
    const fullMax = Math.max(20, ...kms) + 2;
    if (focusStationId === 'ALL') return { minKm: fullMin, maxKm: fullMax };
    const st = network.stations.find((s) => s.id === focusStationId);
    if (!st) return { minKm: fullMin, maxKm: fullMax };
    return { minKm: st.km_position - 4.5, maxKm: st.km_position + 4.5 };
  }, [network, focusStationId]);

  // Dynamic X-Axis Time Window Zoom (10m / 20m rolling window around current sim cursor!)
  const { minTime, maxTime } = useMemo(() => {
    let fullMax = Math.max(1200, Math.ceil((state.sim_time_sec + 180) / 300) * 300);
    if (showAI && aiResult) {
      const allT = [
        ...aiResult.baseline_plans.flatMap((p) => p.trajectory.map((pt) => pt.time_sec)),
        ...aiResult.optimized_plans.flatMap((p) => p.trajectory.map((pt) => pt.time_sec)),
      ];
      fullMax = Math.max(1200, Math.ceil((Math.max(...allT, 1200) + 120) / 300) * 300);
    }
    if (timeWindowMin <= 0) return { minTime: 0, maxTime: fullMax };
    const winSec = timeWindowMin * 60;
    const endT = showAI ? winSec : Math.max(winSec, state.sim_time_sec + 90);
    return { minTime: Math.max(0, endT - winSec), maxTime: endT };
  }, [state.sim_time_sec, showAI, aiResult, timeWindowMin]);

  const xScale = (ts: number) => padL + ((ts - minTime) / Math.max(1, maxTime - minTime)) * (width - padL - padR);
  const yScale = (km: number) => padT + ((km - minKm) / Math.max(1, maxKm - minKm)) * (height - padT - padB);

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

  const tickStep = timeWindowMin === 10 ? 120 : 300;
  const timeTicks: number[] = [];
  for (let ts = Math.ceil(minTime / tickStep) * tickStep; ts <= maxTime; ts += tickStep) {
    timeTicks.push(ts);
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-bold tracking-wider text-slate-200">
          {showAI ? t('mareyAiTitle') : t('mareyLiveTitle')}
        </h2>

        <div className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
          <button onClick={() => setMode('LIVE')} className={`rounded px-2 py-0.5 ${!showAI ? 'bg-cyan-600 font-bold text-white' : 'text-slate-400 hover:text-white'}`}>
            {t('mareyLiveBtn')}
          </button>
          <button disabled={!aiResult} onClick={() => setMode('AI_COMPARE')} className={`rounded px-2 py-0.5 disabled:opacity-40 ${showAI ? 'bg-indigo-600 font-bold text-white' : 'text-slate-400 hover:text-white'}`}>
            {t('mareyAiBtn')}
          </button>
        </div>
      </div>

      {/* Time & Station Zoom Toolbar */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2 py-1 text-[10.5px]">
        <div className="flex items-center gap-1">
          <span className="text-slate-400">{t('mareyWindow')}</span>
          {[0, 10, 20].map((w) => (
            <button key={w} onClick={() => setTimeWindowMin(w)} className={`rounded px-1.5 py-0.5 font-mono ${timeWindowMin === w ? 'bg-cyan-600 font-bold text-white' : 'bg-slate-800 text-slate-300'}`}>
              {w === 0 ? t('mareyAll') : `${w}m`}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-slate-400">{t('mareyFocus')}</span>
          <button onClick={() => setFocusStationId('ALL')} className={`rounded px-1.5 py-0.5 ${focusStationId === 'ALL' ? 'bg-emerald-600 font-bold text-white' : 'bg-slate-800 text-slate-300'}`}>
            {t('mareyAll')}
          </button>
          {network.stations.map((st) => (
            <button key={st.id} dir="ltr" onClick={() => setFocusStationId(st.id)} className={`rounded px-1.5 py-0.5 font-mono ${focusStationId === st.id ? 'bg-emerald-600 font-bold text-white' : 'bg-slate-800 text-slate-300'}`}>
              {st.id}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded-lg border border-slate-800 bg-slate-950">
        <defs>
          <clipPath id="mareyPlotArea">
            <rect x={padL} y={padT} width={width - padL - padR} height={height - padT - padB} />
          </clipPath>
        </defs>

        {network.stations.map((st) => {
          const y = yScale(st.km_position);
          if (y < padT - 4 || y > height - padB + 4) return null;
          return (
            <g key={st.id}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1e293b" strokeWidth={1.5} />
              <text x={padL - 8} y={y + 3} textAnchor="end" fill="#94a3b8" fontSize={10} fontFamily="monospace">
                {st.id} ({st.km_position}k)
              </text>
            </g>
          );
        })}

        {timeTicks.map((ts) => {
          const x = xScale(ts);
          return (
            <g key={ts}>
              <line x1={x} y1={padT} x2={x} y2={height - padB} stroke="#0f172a" strokeWidth={1} />
              <text x={x} y={height - 10} textAnchor="middle" fill="#64748b" fontSize={9.5} fontFamily="monospace">{Math.floor(ts / 60)}m</text>
            </g>
          );
        })}

        <g clipPath="url(#mareyPlotArea)">
          {showAI && aiResult ? (
            <>
              {aiResult.baseline_plans.map((bp) => (
                <polyline key={`fifo-${bp.train_id}`} points={bp.trajectory.map((p) => `${xScale(p.time_sec)},${yScale(p.km_position)}`).join(' ')} fill="none" stroke="#f87171" strokeOpacity={0.55} strokeWidth={1.8} strokeDasharray="6 4" />
              ))}
              {aiResult.optimized_plans.map((op) => {
                const color = TRAIN_COLORS[op.train_id] ?? '#34d399';
                const last = op.trajectory[op.trajectory.length - 1];
                return (
                  <g key={`opt-${op.train_id}`}>
                    <polyline points={op.trajectory.map((p) => `${xScale(p.time_sec)},${yScale(p.km_position)}`).join(' ')} fill="none" stroke={color} strokeWidth={2.6} />
                    {last && <text x={xScale(last.time_sec) + 4} y={yScale(last.km_position) + 3} fill={color} fontSize={8.5} fontFamily="monospace">{op.train_id}</text>}
                  </g>
                );
              })}
            </>
          ) : (
            <>
              <line x1={xScale(state.sim_time_sec)} y1={padT} x2={xScale(state.sim_time_sec)} y2={height - padB} stroke="#f59e0b" strokeWidth={1.2} strokeDasharray="3 3" />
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
                return <polyline key={`sched-${tr.config.id}`} points={pts.join(' ')} fill="none" stroke={TRAIN_COLORS[tr.config.id] ?? '#f472b6'} strokeOpacity={0.35} strokeWidth={1.5} strokeDasharray="5 4" />;
              })}
              {Object.entries(tracesByTrain).map(([tid, arr]) => {
                if (arr.length < 2) return null;
                const color = TRAIN_COLORS[tid] ?? '#f472b6';
                const last = arr[arr.length - 1];
                return (
                  <g key={`act-${tid}`}>
                    <polyline points={arr.map((p) => `${xScale(p.t)},${yScale(p.km)}`).join(' ')} fill="none" stroke={color} strokeWidth={2.4} />
                    <circle cx={xScale(last.t)} cy={yScale(last.km)} r={3.5} fill={color} stroke="#ffffff" strokeWidth={1} />
                  </g>
                );
              })}
            </>
          )}
        </g>
      </svg>
    </section>
  );
};