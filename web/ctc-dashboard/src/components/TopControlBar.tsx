import React from 'react';
import { Play, Pause, RotateCcw, ShieldCheck, AlertTriangle, Cpu, Radio, Languages, UserCheck } from 'lucide-react';
import { SimulatorSnapshot } from '../types/railcore';
import { api, AuthRole } from '../api/client';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  state: SimulatorSnapshot | null;
  wsConnected: boolean;
  networkId: string;
  role: AuthRole;
  onRoleChange: (role: AuthRole) => void;
  onNotify: (msg: string, ok?: boolean) => void;
}

function formatSimTime(sec: number): string {
  const s = Math.floor(sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const TopControlBar: React.FC<Props> = ({ state, wsConnected, networkId, role, onRoleChange, onNotify }) => {
  const { lang, toggleLang, t } = useI18n();
  const speeds = [1, 5, 10, 20];
  const isSafe = (state?.collision_count ?? 0) === 0 && (state?.derailment_count ?? 0) === 0;

  const runSim = async (payload: Parameters<typeof api.simControl>[0]) => {
    try {
      await api.simControl(payload);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Simulator command rejected', false);
    }
  };

  const roleStyle =
    role === 'TECHNICIAN'
      ? 'border-amber-500/50 bg-amber-950/50 text-amber-200'
      : role === 'DISPATCHER'
        ? 'border-cyan-500/50 bg-cyan-950/50 text-cyan-200'
        : 'border-slate-600 bg-slate-800 text-slate-300';

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 py-2.5 shadow-lg">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 font-bold text-emerald-400">
          RC
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-sm font-bold tracking-wide text-white">{t('brandTitle')}</h1>
            <span dir="ltr" className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
              {networkId || 'loading...'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <Radio className={`h-3 w-3 ${wsConnected ? 'text-emerald-400' : 'text-red-400'}`} />
              {wsConnected ? t('wsLive') : t('wsOffline')}
            </span>
            <span>•</span>
            <span>{t('vitalCore')}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* RBAC Role Switcher (Signed Session Token) */}
        <label className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold ${roleStyle}`}>
          <UserCheck className="h-3.5 w-3.5 shrink-0" />
          <select
            value={role}
            onChange={(e) => onRoleChange(e.target.value as AuthRole)}
            className="bg-transparent text-xs font-bold focus:outline-none cursor-pointer"
            aria-label={t('roleLabel')}
          >
            <option value="OBSERVER" className="bg-slate-900 text-slate-200">{t('roleObserver')}</option>
            <option value="DISPATCHER" className="bg-slate-900 text-cyan-200">{t('roleDispatcher')}</option>
            <option value="TECHNICIAN" className="bg-slate-900 text-amber-200">{t('roleTechnician')}</option>
          </select>
        </label>

        {/* Instant EN / فارسی Toggle */}
        <button
          onClick={toggleLang}
          className="flex items-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-950/60 px-2.5 py-1.5 text-xs font-bold text-indigo-200 hover:bg-indigo-900"
          title="Switch Language / تغییر زبان"
        >
          <Languages className="h-3.5 w-3.5 text-indigo-400" />
          {lang === 'en' ? 'فارسی' : 'EN'}
        </button>

        <div dir="ltr" className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1 font-mono text-sm text-amber-300">
          T+{formatSimTime(state?.sim_time_sec ?? 0)}
        </div>

        <button
          onClick={() => runSim({ action: state?.paused ? 'play' : 'pause' })}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            state?.paused ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'bg-amber-600 text-white hover:bg-amber-500'
          }`}
        >
          {state?.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          {state?.paused ? t('resume') : t('pause')}
        </button>

        <button
          onClick={() => runSim({ action: 'reset' })}
          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t('reset')}
        </button>

        <div dir="ltr" className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5">
          {speeds.map((sp) => (
            <button
              key={sp}
              onClick={() => runSim({ speed_multiplier: sp })}
              className={`rounded px-2 py-1 font-mono text-xs transition ${
                state?.speed_multiplier === sp ? 'bg-cyan-600 font-bold text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {sp}x
            </button>
          ))}
        </div>

        <button
          onClick={() => runSim({ ars_enabled: !state?.ars_enabled })}
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition ${
            state?.ars_enabled ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300' : 'border-slate-700 bg-slate-800 text-slate-400'
          }`}
        >
          <Cpu className="h-3.5 w-3.5" />
          {state?.ars_enabled ? t('arsOn') : t('arsManual')}
        </button>

        <div
          className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-bold ${
            isSafe ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'animate-pulse border-red-500 bg-red-600/20 text-red-300'
          }`}
        >
          {isSafe ? <ShieldCheck className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          {isSafe ? t('vitalSafe') : `ALARM: C=${state?.collision_count} D=${state?.derailment_count}`}
        </div>
      </div>
    </header>
  );
};