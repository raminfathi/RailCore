import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, RefreshCw, Lock } from 'lucide-react';
import { api, AuditLogsResponse } from '../api/client';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  onNotify: (msg: string, ok?: boolean) => void;
}

export const AuditLogPanel: React.FC<Props> = ({ onNotify }) => {
  const { t } = useI18n();
  const [data, setData] = useState<AuditLogsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAuditLogs(150);
      setData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load audit log', false);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadLogs();
    const timer = window.setInterval(loadLogs, 5000);
    return () => clearInterval(timer);
  }, [loadLogs]);

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-cyan-400" />
          <div>
            <h2 className="text-sm font-bold tracking-wider text-white">{t('auditTitle')}</h2>
            <p className="text-xs text-slate-400">{t('auditSubtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {data && (
            <span
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-bold ${
                data.chain_valid
                  ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
                  : 'border-red-500 bg-red-950/70 text-red-300'
              }`}
            >
              {data.chain_valid ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
              {data.chain_valid ? t('auditChainValid') : t('auditChainBroken')} ({data.total_retained})
            </span>
          )}
          <button
            onClick={loadLogs}
            disabled={loading}
            className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('auditRefresh')}
          </button>
        </div>
      </div>

      {!data || data.entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center text-xs text-slate-400">
          {t('auditEmpty')}
        </div>
      ) : (
        <div className="max-h-[68vh] overflow-auto rounded-lg border border-slate-800 bg-slate-950">
          <table className="w-full text-start font-mono text-[11px]">
            <thead className="sticky top-0 bg-slate-900 text-slate-400">
              <tr>
                <th className="px-2.5 py-2">{t('auditColSeq')}</th>
                <th className="px-2.5 py-2">{t('auditColTime')}</th>
                <th className="px-2.5 py-2">{t('auditColActor')}</th>
                <th className="px-2.5 py-2">{t('auditColRole')}</th>
                <th className="px-2.5 py-2">{t('auditColAction')}</th>
                <th className="px-2.5 py-2">{t('auditColTarget')}</th>
                <th className="px-2.5 py-2">{t('auditColResult')}</th>
                <th className="px-2.5 py-2">{t('auditColHash')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {data.entries.map((e) => (
                <tr key={e.seq} className={e.accepted ? 'hover:bg-slate-900/40' : 'bg-red-950/20 hover:bg-red-950/35'}>
                  <td className="px-2.5 py-1.5 text-slate-500">#{e.seq}</td>
                  <td dir="ltr" className="px-2.5 py-1.5 text-slate-300">T+{Math.round(e.sim_time_sec)}s</td>
                  <td dir="ltr" className="px-2.5 py-1.5 text-white">{e.actor}</td>
                  <td className="px-2.5 py-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        e.role === 'TECHNICIAN'
                          ? 'bg-amber-500/20 text-amber-300'
                          : e.role === 'DISPATCHER'
                            ? 'bg-cyan-500/20 text-cyan-300'
                            : 'bg-slate-700/60 text-slate-300'
                      }`}
                    >
                      {e.role}
                    </span>
                  </td>
                  <td dir="ltr" className="px-2.5 py-1.5 font-semibold text-indigo-300">{e.action}</td>
                  <td dir="ltr" className="px-2.5 py-1.5 text-slate-300">{e.target}</td>
                  <td dir="ltr" className="px-2.5 py-1.5">
                    <span className={e.accepted ? 'text-emerald-400' : 'text-red-400'}>
                      [{e.code}] {e.message}
                    </span>
                  </td>
                  <td dir="ltr" className="px-2.5 py-1.5 text-slate-500" title={e.hash}>
                    {e.hash.slice(0, 12)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
