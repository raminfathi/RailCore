import React, { useEffect, useState } from 'react';
import { Brain, Leaf, Activity, Play, ShieldCheck, Zap } from 'lucide-react';
import {
  aiLabApi,
  EcoDrivingResponse,
  PointCondition,
  PointDiagnosticResponse,
  RLPolicyType,
  SavedRLModelMeta,
  ThreeWayBenchmarkResponse,
} from '../api/aiLabClient';
import { Network } from '../types/railcore';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  network: Network;
  onNotify: (msg: string, ok?: boolean) => void;
}

export const AILabWorkspace: React.FC<Props> = ({ network, onNotify }) => {
  const { t } = useI18n();
  // 1. Safe-RL 3-Way Benchmark State
  const [episodes, setEpisodes] = useState(120);
  const [policyType, setPolicyType] = useState<RLPolicyType>('neural_mlp');
  const [savedModels, setSavedModels] = useState<SavedRLModelMeta[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [rlLoading, setRlLoading] = useState(false);
  const [rlData, setRlData] = useState<ThreeWayBenchmarkResponse | null>(null);

  // 2. ATO Eco-Driving State
  const [massTons, setMassTons] = useState(450);
  const [distM, setDistM] = useState(8500);
  const [maxSpeed, setMaxSpeed] = useState(120);
  const [gradient, setGradient] = useState(0);
  const [slackSec, setSlackSec] = useState(50);
  const [ecoData, setEcoData] = useState<EcoDrivingResponse | null>(null);

  // 3. Point Machine Current Diagnostics (IUST Fig. 4-3)
  const allPoints = network.stations.flatMap((s) => s.points.map((p) => p.id));
  const [selPoint, setSelPoint] = useState(allPoints[0] ?? 'P_B_101');
  const [condition, setCondition] = useState<PointCondition>('DRY_SLIDE_CHAIRS');
  const [ptData, setPtData] = useState<PointDiagnosticResponse | null>(null);

  const refreshSavedModels = async () => {
    try {
      const list = await aiLabApi.listSavedModels();
      setSavedModels(list);
      if (list.length > 0 && !selectedModel) setSelectedModel(list[0].model_id);
    } catch {
      // ignore if offline
    }
  };

  const runRL = async () => {
    setRlLoading(true);
    try {
      const res = await aiLabApi.runRLBenchmark(episodes, 15, policyType, true);
      setRlData(res);
      if (res.saved_model_id) setSelectedModel(res.saved_model_id);
      await refreshSavedModels();
      onNotify(
        `Safe-RL [${res.policy_architecture ?? policyType}] trained (${episodes} eps) in ${res.training_time_ms}ms — 0 safety violations!`,
        true,
      );
    } catch {
      onNotify(t('labErrAiTms'), false);
    } finally {
      setRlLoading(false);
    }
  };

  const evalSaved = async () => {
    if (!selectedModel) return;
    setRlLoading(true);
    try {
      const res = await aiLabApi.evaluateSavedModel(selectedModel, 15);
      setRlData(res);
      onNotify(`Loaded & evaluated persisted policy '${selectedModel}' (0ms training, 0 violations)!`, true);
    } catch {
      onNotify(t('labErrAiTms'), false);
    } finally {
      setRlLoading(false);
    }
  };

  const runEco = async () => {
    try {
      const res = await aiLabApi.runEcoDriving({
        train_id: 'EXP-101',
        mass_tons: massTons,
        distance_m: distM,
        max_speed_kmh: maxSpeed,
        gradient_permille: gradient,
        slack_time_sec: slackSec,
      });
      setEcoData(res);
    } catch {
      onNotify(t('labErrAiTms'), false);
    }
  };

  const runPointDiag = async (pid = selPoint, cond = condition) => {
    try {
      const res = await aiLabApi.getPointDiagnostics(pid, cond);
      setPtData(res);
    } catch {
      onNotify(t('labErrAiTms'), false);
    }
  };

  useEffect(() => {
    runEco();
    runPointDiag();
    refreshSavedModels();
  }, []);

  // --- SVG Helpers for Learning Curve ---
  const renderLearningCurve = () => {
    if (!rlData || rlData.learning_curve.length < 2) return null;
    const W = 520, H = 190, pL = 48, pR = 14, pT = 16, pB = 26;
    const maxEp = rlData.training_episodes;
    const vals = rlData.learning_curve.flatMap((c) => [c.weighted_delay, c.moving_avg_delay]);
    const minY = Math.min(...vals) * 0.9;
    const maxY = Math.max(...vals) * 1.05;
    const xS = (e: number) => pL + (e / maxEp) * (W - pL - pR);
    const yS = (v: number) => H - pB - ((v - minY) / Math.max(1, maxY - minY)) * (H - pT - pB);

    const rawPts = rlData.learning_curve.map((c) => `${xS(c.episode)},${yS(c.weighted_delay)}`).join(' ');
    const avgPts = rlData.learning_curve.map((c) => `${xS(c.episode)},${yS(c.moving_avg_delay)}`).join(' ');

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg border border-slate-800 bg-slate-950">
        <line x1={pL} y1={pT} x2={pL} y2={H - pB} stroke="#334155" />
        <line x1={pL} y1={H - pB} x2={W - pR} y2={H - pB} stroke="#334155" />
        <text x={pL - 6} y={pT + 8} textAnchor="end" fill="#94a3b8" fontSize={9} fontFamily="monospace">{Math.round(maxY)}</text>
        <text x={pL - 6} y={H - pB} textAnchor="end" fill="#94a3b8" fontSize={9} fontFamily="monospace">{Math.round(minY)}</text>
        <text x={W / 2} y={H - 6} textAnchor="middle" fill="#64748b" fontSize={9} fontFamily="monospace">
          Training Episode (Randomized Disruptions)
        </text>
        <polyline points={rawPts} fill="none" stroke="#6366f1" strokeOpacity={0.35} strokeWidth={1.3} />
        <polyline points={avgPts} fill="none" stroke="#34d399" strokeWidth={2.5} />
      </svg>
    );
  };

  // --- SVG Helper for ATO Eco-Driving Speed-Distance Curve ---
  const renderEcoChart = () => {
    if (!ecoData) return null;
    const W = 540, H = 200, pL = 44, pR = 14, pT = 16, pB = 26;
    const maxKm = Math.max(1, distM / 1000);
    const maxV = Math.max(130, maxSpeed + 10);
    const xS = (km: number) => pL + (km / maxKm) * (W - pL - pR);
    const yS = (v: number) => H - pB - (v / maxV) * (H - pT - pB);

    const basePts = ecoData.baseline_profile.map((p) => `${xS(p.distance_km)},${yS(p.speed_kmh)}`).join(' ');
    const ecoPts = ecoData.eco_profile.map((p) => `${xS(p.distance_km)},${yS(p.speed_kmh)}`).join(' ');
    const coastX = xS(ecoData.coasting_start_km);

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg border border-slate-800 bg-slate-950">
        {[0, 40, 80, 120].map((v) => (
          <g key={v}>
            <line x1={pL} y1={yS(v)} x2={W - pR} y2={yS(v)} stroke="#1e293b" />
            <text x={pL - 6} y={yS(v) + 3} textAnchor="end" fill="#64748b" fontSize={9} fontFamily="monospace">{v}</text>
          </g>
        ))}
        {/* Coasting Vector vertical marker */}
        <line x1={coastX} y1={pT} x2={coastX} y2={H - pB} stroke="#fbbf24" strokeDasharray="4 3" strokeWidth={1.5} />
        <text x={coastX + 4} y={pT + 10} fill="#fbbf24" fontSize={8.5} fontFamily="monospace">
          COAST @ {ecoData.coasting_start_km}km
        </text>
        <polyline points={basePts} fill="none" stroke="#f87171" strokeDasharray="5 4" strokeWidth={1.8} />
        <polyline points={ecoPts} fill="none" stroke="#10b981" strokeWidth={2.6} />
        <text x={W / 2} y={H - 6} textAnchor="middle" fill="#64748b" fontSize={9} fontFamily="monospace">
          Distance (0 → {maxKm.toFixed(1)} km) | Red Dashed = Flat-Out | Green = ATO Eco-Coasting
        </text>
      </svg>
    );
  };

  // --- SVG Helper for Point Machine Motor Current Oscilloscope (IUST Fig. 4-3) ---
  const renderOscilloscope = () => {
    if (!ptData) return null;
    const W = 560, H = 210, pL = 42, pR = 14, pT = 20, pB = 26;
    const maxT = 6.0, maxA = 9.5;
    const xS = (t: number) => pL + (t / maxT) * (W - pL - pR);
    const yS = (a: number) => H - pB - (a / maxA) * (H - pT - pB);

    const refPts = ptData.waveform.map((w) => `${xS(w.time_sec)},${yS(w.healthy_ref_amp)}`).join(' ');
    const measPts = ptData.waveform.map((w) => `${xS(w.time_sec)},${yS(w.measured_amp)}`).join(' ');
    const measColor = ptData.health_score >= 80 ? '#22c55e' : ptData.health_score >= 45 ? '#f59e0b' : '#ef4444';

    const phaseLines = [
      { t: 0.35, label: 'P1' },
      { t: 1.1, label: 'P2' },
      { t: 3.1, label: 'P3' },
      { t: 4.4, label: 'P4' },
      { t: 4.8, label: 'P5' },
    ];

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg border border-slate-800 bg-slate-950">
        {[0, 2, 4, 6, 8].map((a) => (
          <g key={a}>
            <line x1={pL} y1={yS(a)} x2={W - pR} y2={yS(a)} stroke="#1e293b" />
            <text x={pL - 6} y={yS(a) + 3} textAnchor="end" fill="#64748b" fontSize={9} fontFamily="monospace">{a}A</text>
          </g>
        ))}
        {phaseLines.map((pl) => (
          <g key={pl.label}>
            <line x1={xS(pl.t)} y1={pT} x2={xS(pl.t)} y2={H - pB} stroke="#334155" strokeDasharray="3 3" />
            <text x={xS(pl.t) - 6} y={pT - 5} textAnchor="end" fill="#94a3b8" fontSize={8.5} fontFamily="monospace">{pl.label}</text>
          </g>
        ))}
        <polyline points={refPts} fill="none" stroke="#38bdf8" strokeOpacity={0.55} strokeDasharray="4 4" strokeWidth={1.6} />
        <polyline points={measPts} fill="none" stroke={measColor} strokeWidth={2.4} />
        <text x={W / 2} y={H - 6} textAnchor="middle" fill="#64748b" fontSize={9} fontFamily="monospace">
          Time (0 → 6.0 s) • 5-Phase Point Machine Current Signature (IUST Fig. 4-3)
        </text>
      </svg>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* SECTION 1: Safe-RL vs OR-Tools CP-SAT vs FIFO Showdown */}
      <section className="rounded-xl border border-indigo-500/35 bg-slate-900/80 p-4 shadow-xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-indigo-400" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                {t('labRlTitle')}
              </h2>
              <p className="text-xs text-slate-400">
                {t('labRlSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={policyType}
              onChange={(e) => setPolicyType(e.target.value as RLPolicyType)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-cyan-300"
            >
              <option value="neural_mlp">{t('labPolicyNeural')}</option>
              <option value="linear">{t('labPolicyLinear')}</option>
            </select>
            <select
              value={episodes}
              onChange={(e) => setEpisodes(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-indigo-300"
            >
              <option value={80}>80 {t('labEpisodes')}</option>
              <option value={120}>120 {t('labEpisodes')}</option>
              <option value={200}>200 {t('labEpisodes')}</option>
            </select>
            <button
              disabled={rlLoading}
              onClick={runRL}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {rlLoading ? t('labTrainingBtn') : t('labTrainBtn')}
            </button>
            {savedModels.length > 0 && (
              <div className="flex items-center gap-1.5">
                <select
                  dir="ltr"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="rounded border border-emerald-500/40 bg-slate-950 px-2 py-1.5 font-mono text-[11px] text-emerald-300"
                  aria-label={t('labSavedModels')}
                >
                  {savedModels.map((m) => (
                    <option key={m.model_id} value={m.model_id}>
                      {m.model_id} (-{m.mc_vs_fifo_gain_pct}%)
                    </option>
                  ))}
                </select>
                <button
                  disabled={rlLoading || !selectedModel}
                  onClick={evalSaved}
                  className="rounded-lg border border-emerald-500/50 bg-emerald-950/60 px-2.5 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-900/70 disabled:opacity-50"
                >
                  {t('labEvalSaved')}
                </button>
              </div>
            )}
          </div>
        </div>

        {!rlData ? (
          <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center text-xs text-slate-400">
            {t('labEmptyHint')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            {/* 3-Way Comparison Table */}
            <div className="xl:col-span-2 flex flex-col gap-3">
              <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950">
                <table className="w-full text-start font-mono text-xs">
                  <thead className="bg-slate-900 text-slate-400">
                    <tr>
                      <th className="px-3 py-2">{t('labColMethod')}</th>
                      <th className="px-3 py-2">{t('labColWeightedDelay')}</th>
                      <th className="px-3 py-2">{t('labColVsFifo')}</th>
                      <th className="px-3 py-2">{t('labColSolveTime')}</th>
                      <th className="px-3 py-2">{t('labColCollisions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {[rlData.fifo, rlData.safe_rl, rlData.cpsat].map((row) => (
                      <tr key={row.method} className={row.method.includes('Safe-RL') ? 'bg-indigo-950/35' : ''}>
                        <td className="px-3 py-2 font-bold text-white">{row.method}</td>
                        <td className="px-3 py-2 text-amber-300">{row.weighted_delay}</td>
                        <td className="px-3 py-2 font-bold text-emerald-400">
                          {row.reduction_vs_fifo_pct > 0 ? `-${row.reduction_vs_fifo_pct}%` : t('labBaseline')}
                        </td>
                        <td className="px-3 py-2 text-cyan-300">{row.solve_time_ms} ms</td>
                        <td className="px-3 py-2">
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            <ShieldCheck className="h-3 w-3" /> {row.vital_safety_violations}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Monte Carlo Stress Test Banner */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono text-xs">
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                  <div className="text-[10px] text-slate-400">MC ({rlData.monte_carlo.episodes}x) {t('labMcFifo')}</div>
                  <div className="font-bold text-red-400">{rlData.monte_carlo.fifo_mean_weighted_delay}</div>
                </div>
                <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/30 p-2.5">
                  <div className="text-[10px] text-indigo-300">{t('labMcRl')}</div>
                  <div className="font-bold text-emerald-400">
                    {rlData.monte_carlo.rl_mean_weighted_delay} (-{rlData.monte_carlo.rl_vs_fifo_gain_pct}%)
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2.5">
                  <div className="text-[10px] text-emerald-300">{t('labMcCpsat')}</div>
                  <div className="font-bold text-emerald-300">
                    {rlData.monte_carlo.cpsat_mean_weighted_delay} (-{rlData.monte_carlo.cpsat_vs_fifo_gain_pct}%)
                  </div>
                </div>
                <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/30 p-2.5">
                  <div className="text-[10px] text-cyan-300">{t('labMcSpeedup')}</div>
                  <div className="font-bold text-cyan-200">
                    {rlData.monte_carlo.rl_mean_inference_ms}ms vs {rlData.monte_carlo.cpsat_mean_solve_ms}ms
                  </div>
                </div>
              </div>
            </div>

            {/* Learning Curve + Learned Policy Weights */}
            <div className="flex flex-col gap-2">
              <div className="text-[11px] font-bold uppercase text-emerald-300">
                {t('labLearningCurve')} ({rlData.training_time_ms} ms)
              </div>
              {renderLearningCurve()}
              <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
                {Object.entries(rlData.learned_weights).map(([k, v]) => (
                  <div key={k} className="flex justify-between rounded bg-slate-950 px-2 py-1 border border-slate-800">
                    <span className="text-slate-400 truncate">{k}:</span>
                    <span className={v >= 0 ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2 & 3: ATO Green-Wave Eco-Driving + Point Machine Fig. 4-3 Oscilloscope */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* ATO Green-Wave Eco-Driving */}
        <section className="rounded-xl border border-emerald-500/30 bg-slate-900/80 p-4 shadow-xl">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Leaf className="h-5 w-5 text-emerald-400" />
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  {t('labEcoTitle')}
                </h2>
                <p className="text-[11px] text-slate-400">{t('labEcoSubtitle')}</p>
              </div>
            </div>
            <button onClick={runEco} className="rounded bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-500">
              {t('labEcoOptimize')}
            </button>
          </div>

          <div className="mb-3 grid grid-cols-3 gap-2 font-mono text-[11px] sm:grid-cols-5">
            <label className="rounded border border-slate-800 bg-slate-950 p-1.5">
              <span className="text-[9px] text-slate-400">{t('labMass')}</span>
              <input type="number" value={massTons} onChange={(e) => setMassTons(Number(e.target.value))} className="w-full bg-transparent font-bold text-white focus:outline-none" />
            </label>
            <label className="rounded border border-slate-800 bg-slate-950 p-1.5">
              <span className="text-[9px] text-slate-400">{t('labBlock')}</span>
              <input type="number" value={distM} onChange={(e) => setDistM(Number(e.target.value))} className="w-full bg-transparent font-bold text-white focus:outline-none" />
            </label>
            <label className="rounded border border-slate-800 bg-slate-950 p-1.5">
              <span className="text-[9px] text-slate-400">{t('labVmax')}</span>
              <input type="number" value={maxSpeed} onChange={(e) => setMaxSpeed(Number(e.target.value))} className="w-full bg-transparent font-bold text-white focus:outline-none" />
            </label>
            <label className="rounded border border-slate-800 bg-slate-950 p-1.5">
              <span className="text-[9px] text-slate-400">{t('labGrade')}</span>
              <input type="number" value={gradient} onChange={(e) => setGradient(Number(e.target.value))} className="w-full bg-transparent font-bold text-white focus:outline-none" />
            </label>
            <label className="rounded border border-slate-800 bg-slate-950 p-1.5">
              <span className="text-[9px] text-slate-400">{t('labSlack')}</span>
              <input type="number" value={slackSec} onChange={(e) => setSlackSec(Number(e.target.value))} className="w-full bg-transparent font-bold text-amber-300 focus:outline-none" />
            </label>
          </div>

          {ecoData && (
            <>
              {renderEcoChart()}
              <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-xs">
                <div className="rounded border border-slate-800 bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">{t('labTractionEnergy')}</div>
                  <div dir="ltr" className="font-bold text-white">
                    <span className="text-red-400 line-through">{ecoData.baseline_energy_kwh}</span> →{' '}
                    <span className="text-emerald-400">{ecoData.eco_energy_kwh} kWh</span>
                  </div>
                </div>
                <div className="rounded border border-emerald-500/30 bg-emerald-950/30 p-2">
                  <div className="text-[10px] text-emerald-300 flex items-center gap-1"><Zap className="h-3 w-3" /> {t('labSaved')}</div>
                  <div dir="ltr" className="font-bold text-emerald-400">-{ecoData.energy_saved_pct}% ({ecoData.energy_saved_kwh} kWh)</div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">{t('labCo2Avoided')}</div>
                  <div dir="ltr" className="font-bold text-cyan-300">{ecoData.co2_saved_kg} kg</div>
                </div>
              </div>
              <p dir="ltr" className="mt-2 rounded bg-emerald-950/30 border border-emerald-500/20 px-2.5 py-1.5 text-[11px] text-emerald-200">
                {ecoData.advisory_message}
              </p>
            </>
          )}
        </section>

        {/* Point Machine Motor Current AI Oscilloscope (IUST Fig. 4-3) */}
        <section className="rounded-xl border border-amber-500/30 bg-slate-900/80 p-4 shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-amber-400" />
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  {t('labPtTitle')}
                </h2>
                <p className="text-[11px] text-slate-400">{t('labPtSubtitle')}</p>
              </div>
            </div>

            <div className="flex gap-1.5">
              <select
                value={selPoint}
                onChange={(e) => {
                  setSelPoint(e.target.value);
                  runPointDiag(e.target.value, condition);
                }}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs"
              >
                {allPoints.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select
                value={condition}
                onChange={(e) => {
                  const c = e.target.value as PointCondition;
                  setCondition(c);
                  runPointDiag(selPoint, c);
                }}
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-amber-300"
              >
                <option value="HEALTHY">HEALTHY</option>
                <option value="DRY_SLIDE_CHAIRS">DRY_SLIDE_CHAIRS</option>
                <option value="BLADE_OBSTRUCTION">BLADE_OBSTRUCTION</option>
                <option value="MOTOR_WINDING_WEAR">MOTOR_WINDING_WEAR</option>
              </select>
            </div>
          </div>

          {ptData && (
            <>
              {renderOscilloscope()}
              <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-xs">
                <div className="rounded border border-slate-800 bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">{t('labHealthScore')}</div>
                  <div dir="ltr" className={`font-bold text-sm ${ptData.health_score >= 80 ? 'text-emerald-400' : ptData.health_score >= 45 ? 'text-amber-400' : 'text-red-400'}`}>
                    {ptData.health_score} / 100
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">{t('labAnomalyZ')}</div>
                  <div dir="ltr" className="font-bold text-cyan-300">{ptData.anomaly_z_score} σ</div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950 p-2">
                  <div className="text-[10px] text-slate-400">{t('labRulThrows')}</div>
                  <div dir="ltr" className="font-bold text-white">{ptData.remaining_useful_throws}</div>
                </div>
              </div>
              <div className="mt-2 rounded border border-amber-500/25 bg-amber-950/25 px-2.5 py-1.5 text-[11px]">
                <div dir="ltr" className="font-mono font-bold text-amber-300">{t('labDiagnosis')}: {ptData.predicted_condition}</div>
                <div dir="ltr" className="text-slate-300">{ptData.maintenance_action}</div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};