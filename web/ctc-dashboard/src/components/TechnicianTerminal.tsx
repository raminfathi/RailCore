import React, { useEffect, useState } from 'react';
import { Wrench, Zap, Clock, ShieldAlert, OctagonAlert } from 'lucide-react';
import { Network, SimulatorSnapshot } from '../types/railcore';
import { api } from '../api/client';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  network: Network;
  state: SimulatorSnapshot;
  onNotify: (msg: string, ok?: boolean) => void;
}

export const TechnicianTerminal: React.FC<Props> = ({ network, state, onNotify }) => {
  const { t } = useI18n();
  const allTracks = network.stations.flatMap((s) => s.tracks.map((tr) => tr.id));
  const allPoints = network.stations.flatMap((s) => s.points.map((p) => p.id));
  const allLXs = network.stations.flatMap((s) => (s.level_crossings ?? []).map((lx) => lx.id));

  const [selTrack, setSelTrack] = useState(allTracks[2] ?? '');
  const [selPoint, setSelPoint] = useState(allPoints[0] ?? '');
  const [selLX, setSelLX] = useState(allLXs[0] ?? '');
  const [selTrain, setSelTrain] = useState(state.trains[0]?.config.id ?? 'EXP-101');

  useEffect(() => {
    setSelTrack(allTracks[2] ?? allTracks[0] ?? '');
    setSelPoint(allPoints[0] ?? '');
    setSelLX(allLXs[0] ?? '');
    setSelTrain(state.trains[0]?.config.id ?? '');
  }, [network.network_id]);

  const isTrackFaulted = state.interlocking.tracks[selTrack] === 'FAULT_OCCUPIED';
  const isPointFaulted = state.interlocking.points[selPoint]?.faulted ?? false;
  const isLXFaulted = state.interlocking.level_crossings?.[selLX]?.faulted ?? false;

  const execFault = async (fn: () => Promise<unknown>, okMsg: string, okFlag: boolean) => {
    try {
      await fn();
      onNotify(okMsg, okFlag);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Maintenance action denied', false);
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      <div className="flex items-center gap-2">
        <Wrench className="h-4 w-4 text-amber-400" />
        <h2 className="text-xs font-bold tracking-wider text-slate-200">{t('techTitle')}</h2>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-orange-300">
            <Zap className="h-3.5 w-3.5" /> {t('faultTC')}
          </div>
          <select dir="ltr" value={selTrack} onChange={(e) => setSelTrack(e.target.value)} className="mb-1.5 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]">
            {allTracks.map((tid) => <option key={tid} value={tid}>{tid}</option>)}
          </select>
          <button
            onClick={() =>
              execFault(
                () => api.injectTrackFault(selTrack, !isTrackFaulted),
                `Track ${selTrack} fault ${!isTrackFaulted ? 'INJECTED' : 'CLEARED'}`,
                isTrackFaulted,
              )
            }
            className={`w-full rounded py-1 text-[11px] font-semibold ${isTrackFaulted ? 'bg-emerald-600 text-white' : 'bg-orange-600 text-white hover:bg-orange-500'}`}
          >
            {isTrackFaulted ? t('btnClearTC') : t('btnFaultTC')}
          </button>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-amber-300">
            <Wrench className="h-3.5 w-3.5" /> {t('faultPoint')}
          </div>
          <select dir="ltr" value={selPoint} onChange={(e) => setSelPoint(e.target.value)} className="mb-1.5 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]">
            {allPoints.map((pid) => <option key={pid} value={pid}>{pid}</option>)}
          </select>
          <button
            onClick={() =>
              execFault(
                () => api.injectPointFault(selPoint, !isPointFaulted),
                `Point ${selPoint} ${!isPointFaulted ? 'JAMMED' : 'RESTORED'}`,
                isPointFaulted,
              )
            }
            className={`w-full rounded py-1 text-[11px] font-semibold ${isPointFaulted ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white hover:bg-amber-500'}`}
          >
            {isPointFaulted ? t('btnRestorePoint') : t('btnJamPoint')}
          </button>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-rose-300">
            <OctagonAlert className="h-3.5 w-3.5" /> {t('faultLX')}
          </div>
          <select dir="ltr" value={selLX} onChange={(e) => setSelLX(e.target.value)} className="mb-1.5 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]">
            {allLXs.length === 0 ? <option value="">None</option> : allLXs.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
          <button
            disabled={!selLX}
            onClick={() =>
              execFault(
                () => api.injectLevelCrossingFault(selLX, !isLXFaulted),
                `Level Crossing ${selLX} ${!isLXFaulted ? 'FAULT_OPEN (Signal RED!)' : 'RESTORED'}`,
                isLXFaulted,
              )
            }
            className={`w-full rounded py-1 text-[11px] font-semibold disabled:opacity-40 ${isLXFaulted ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white hover:bg-rose-500'}`}
          >
            {isLXFaulted ? t('btnRestoreLX') : t('btnFaultLX')}
          </button>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-red-300">
            <ShieldAlert className="h-3.5 w-3.5" /> {t('faultTrain')}
          </div>
          <select dir="ltr" value={selTrain} onChange={(e) => setSelTrain(e.target.value)} className="mb-1.5 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]">
            {state.trains.map((tr) => <option key={tr.config.id} value={tr.config.id}>{tr.config.id}</option>)}
          </select>
          <div className="flex gap-1">
            <button onClick={() => execFault(() => api.injectDelay(selTrain, 120), `+120s delay -> ${selTrain}`, false)} className="flex flex-1 items-center justify-center gap-0.5 rounded bg-slate-700 py-1 text-[10px] text-white hover:bg-slate-600">
              <Clock className="h-3 w-3" /> {t('btnDelay2m')}
            </button>
            <button onClick={() => execFault(() => api.injectSPAD(selTrain), `SPAD armed on ${selTrain}!`, false)} className="flex-1 rounded bg-red-600 py-1 text-[10px] font-semibold text-white hover:bg-red-500">
              {t('btnSPAD')}
            </button>
          </div>
        </div>
      </div>

      <div dir="ltr" className="max-h-36 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[10.5px]">
        {(state.interlocking.audit_log ?? [])
          .slice()
          .reverse()
          .map((ev, i) => (
            <div key={i} className="flex gap-2 border-b border-slate-900 py-0.5">
              <span className="shrink-0 text-slate-500">{ev.timestamp.slice(11, 19)}</span>
              <span className={`shrink-0 font-bold ${ev.category.includes('REJECT') || ev.category.includes('FAULT') || ev.category.includes('VITAL') ? 'text-red-400' : ev.category === 'SRR' || ev.category === 'ROUTE_SET' ? 'text-emerald-400' : 'text-cyan-400'}`}>
                [{ev.category}]
              </span>
              <span className="text-slate-300">{ev.message}</span>
            </div>
          ))}
      </div>
    </section>
  );
};