import React, { useState } from 'react';
import { Brain, Sparkles, CheckCircle2, AlertTriangle, TrendingDown } from 'lucide-react';
import { aiApi, AIOptimizeResponse } from '../api/client';
import { Network, SimulatorSnapshot } from '../types/railcore';

interface Props {
  network: Network;
  state: SimulatorSnapshot;
  aiResult: AIOptimizeResponse | null;
  onResult: (res: AIOptimizeResponse) => void;
  onNotify: (msg: string, ok?: boolean) => void;
}

export const AIAdvisorPanel: React.FC<Props> = ({ network, state, aiResult, onResult, onNotify }) => {
  const [loading, setLoading] = useState(false);

  const runLive = async () => {
    setLoading(true);
    try {
      const res = await aiApi.optimizeLive(network, state);
      onResult(res);
      onNotify(`AI CP-SAT solved (${res.solver_status}) in ${res.solve_time_ms}ms`, true);
    } catch {
      onNotify('Cannot connect to Python AI-TMS on http://127.0.0.1:8000', false);
    } finally {
      setLoading(false);
    }
  };

  const runDisruptionDemo = async () => {
    setLoading(true);
    try {
      const res = await aiApi.runDemoDisruption();
      onResult(res);
      onNotify(`Disruption Benchmark: -${res.weighted_delay_reduction_pct}% weighted delay in ${res.solve_time_ms}ms!`, true);
    } catch {
      onNotify('Start Python AI-TMS first: uvicorn app.main:app --port 8000', false);
    } finally {
      setLoading(false);
    }
  };

  const applyToIXL = async () => {
    if (!aiResult) return;
    const res = await aiApi.applyOverridesToIXL(aiResult.ixl_overrides);
    onNotify(`Applied ${res.applied} AI CP-SAT overrides to Live CTC (vetted by Vital IXL!)`, true);
  };

  return (
    <section className="rounded-xl border border-indigo-500/30 bg-gradient-to-br from-slate-900/90 to-indigo-950/30 p-3 shadow-xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-indigo-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-200">
            AI TMS & OR-Tools CP-SAT Delay Minimizer
          </h2>
          {aiResult && (
            <span className="rounded bg-emerald-500/20 border border-emerald-500/40 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              {aiResult.solver_status} • {aiResult.solve_time_ms} ms
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            disabled={loading}
            onClick={runLive}
            className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Optimize Live Traffic
          </button>
          <button
            disabled={loading}
            onClick={runDisruptionDemo}
            className="flex items-center gap-1.5 rounded-md border border-indigo-400/40 bg-indigo-950/70 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-900 disabled:opacity-50"
          >
            Run Disruption Benchmark
          </button>
          {aiResult && aiResult.ixl_overrides.length > 0 && (
            <button
              onClick={applyToIXL}
              className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Apply AI Plan to Vital IXL
            </button>
          )}
        </div>
      </div>

      {!aiResult ? (
        <p className="text-xs text-slate-400">
          Click <strong className="text-indigo-300">Optimize Live Traffic</strong> or{' '}
          <strong className="text-indigo-300">Run Disruption Benchmark</strong> to detect single-track conflicts and
          compare <strong>Before (FIFO)</strong> vs. <strong>After (OR-Tools CP-SAT)</strong> on the Marey Graph.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {/* KPI Comparison Cards */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
              <div className="text-[10px] uppercase text-slate-400">Weighted Delay (FIFO → AI)</div>
              <div className="mt-1 font-mono text-sm font-bold text-white">
                <span className="text-red-400 line-through">{aiResult.baseline_weighted_delay}</span>
                {' → '}
                <span className="text-emerald-400">{aiResult.optimized_weighted_delay}</span>
              </div>
            </div>
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2.5">
              <div className="flex items-center gap-1 text-[10px] uppercase text-emerald-300">
                <TrendingDown className="h-3 w-3" /> Delay Reduction
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-400">
                -{aiResult.weighted_delay_reduction_pct}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
              <div className="text-[10px] uppercase text-slate-400">Knock-on Risk</div>
              <div className="mt-1 font-mono text-xs font-bold text-amber-300">
                {aiResult.risk_report.risk_level} ({aiResult.risk_report.knock_on_risk_score}/100)
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
              <div className="text-[10px] uppercase text-slate-400">Bottleneck Block</div>
              <div className="mt-1 font-mono text-xs font-bold text-cyan-300">
                {aiResult.risk_report.bottleneck_block} ({aiResult.risk_report.mixed_traffic_speed_ratio}x mix)
              </div>
            </div>
          </div>

          {/* Early Detected Conflicts */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              Predicted Conflicts ({aiResult.detected_conflicts.length})
            </div>
            <div className="max-h-28 space-y-1 overflow-auto font-mono text-[10.5px]">
              {aiResult.detected_conflicts.length === 0 ? (
                <div className="text-emerald-400">No single-track conflicts detected.</div>
              ) : (
                aiResult.detected_conflicts.map((c) => (
                  <div key={c.conflict_id} className="rounded bg-red-950/40 border border-red-500/20 px-2 py-1 text-red-200">
                    <strong>{c.conflict_id}:</strong> {c.description}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Actionable Dispatcher Recommendations */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
            <div className="mb-1.5 text-[11px] font-bold uppercase text-indigo-300">
              AI Dispatcher Recommendations
            </div>
            <div className="max-h-28 space-y-1 overflow-auto text-[11px]">
              {aiResult.recommendations.map((rec, i) => (
                <div key={i} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1">
                  <span className="font-mono font-bold text-cyan-300">{rec.train_id}:</span>{' '}
                  <span className="text-slate-200">{rec.action}</span>
                  <div className="text-[10px] text-emerald-400">{rec.reason}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};