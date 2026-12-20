import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { CommandResult, ControlTable, SimulatorSnapshot } from '../types/railcore';
import { api } from '../api/client';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  controlTable: ControlTable;
  state: SimulatorSnapshot;
  onCommandFeedback: (res: CommandResult) => void;
}

export const ControlTableViewer: React.FC<Props> = ({ controlTable, state, onCommandFeedback }) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [stationFilter, setStationFilter] = useState('ALL');

  const activeSet = useMemo(
    () => new Set((state.interlocking.active_routes ?? []).map((r) => r.route_id)),
    [state.interlocking.active_routes],
  );

  const stations = useMemo(
    () => ['ALL', ...Array.from(new Set(controlTable.routes.map((r) => r.station_id)))],
    [controlTable],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return controlTable.routes.filter((r) => {
      if (stationFilter !== 'ALL' && r.station_id !== stationFilter) return false;
      if (!q) return true;
      return r.route_id.toLowerCase().includes(q) || r.movement_class.toLowerCase().includes(q);
    });
  }, [controlTable, query, stationFilter]);

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          {t('ctTitle')} ({filtered.length} / {controlTable.routes.length} {t('ctRoutes')})
        </h2>
        <div className="flex items-center gap-2">
          <div dir="ltr" className="flex gap-1">
            {stations.map((st) => (
              <button
                key={st}
                onClick={() => setStationFilter(st)}
                className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                  stationFilter === st ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('ctFilter')}
              className="rounded-md border border-slate-700 bg-slate-950 py-1 pl-7 pr-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div className="max-h-72 overflow-auto rounded-lg border border-slate-800">
        <table className="w-full text-start text-[11px]">
          <thead className="sticky top-0 bg-slate-950 text-slate-400">
            <tr>
              <th className="px-2.5 py-2">{t('colRouteId')}</th>
              <th className="px-2 py-2">{t('colClass')}</th>
              <th className="px-2 py-2">{t('colPoints')}</th>
              <th className="px-2 py-2">{t('colOverlap')}</th>
              <th className="px-2 py-2">{t('colFlank')}</th>
              <th className="px-2 py-2">{t('colStatus')}</th>
              <th className="px-2 py-2 text-end">{t('colAction')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 font-mono">
            {filtered.map((r) => {
              const isActive = activeSet.has(r.route_id);
              const blockedBy = (r.conflicting_routes ?? []).find((cid) => activeSet.has(cid));
              const pts = r.points_required ?? [];
              const ovlTracks = r.overlap?.tracks_clear ?? [];
              const flanks = r.flank_protection ?? [];
              return (
                <tr key={r.route_id} className={isActive ? 'bg-emerald-950/35' : 'hover:bg-slate-800/40'}>
                  <td dir="ltr" className="px-2.5 py-1.5 text-slate-200">{r.route_id}</td>
                  <td dir="ltr" className="px-2 py-1.5">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] ${r.movement_class === 'MAIN' ? 'bg-blue-500/20 text-blue-300' : r.movement_class === 'SHUNT' ? 'bg-purple-500/20 text-purple-300' : 'bg-amber-500/20 text-amber-300'}`}>
                      {r.movement_class}
                    </span>
                  </td>
                  <td dir="ltr" className="px-2 py-1.5 text-slate-300">{pts.map((p) => `${p.point_id}=${p.position[0]}`).join(', ') || '-'}</td>
                  <td dir="ltr" className="px-2 py-1.5 text-sky-300">{r.overlap?.required ? ovlTracks.join(', ') : '-'}</td>
                  <td dir="ltr" className="px-2 py-1.5 text-amber-300">{flanks.map((f) => `P${f.priority}:${f.element_id}=${f.required_state}`).join(', ') || '-'}</td>
                  <td className="px-2 py-1.5 font-sans">
                    {isActive ? (
                      <span className="font-bold text-emerald-400">{t('statusLocked')}</span>
                    ) : blockedBy ? (
                      <span className="text-red-400" title={`Blocked by ${blockedBy}`}>{t('statusConflict')}</span>
                    ) : (
                      <span className="text-slate-500">{t('statusReady')}</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-end font-sans">
                    {isActive ? (
                      <button onClick={async () => onCommandFeedback(await api.cancelRoute(r.route_id))} className="rounded bg-red-600/80 px-2 py-0.5 text-[10px] text-white hover:bg-red-500">
                        {t('btnCancel')}
                      </button>
                    ) : (
                      <button onClick={async () => onCommandFeedback(await api.callRoute(r.entry_signal, r.exit_signal, r.movement_class))} className="rounded bg-slate-700 px-2 py-0.5 text-[10px] text-slate-100 hover:bg-cyan-600">
                        {t('btnSet')}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};