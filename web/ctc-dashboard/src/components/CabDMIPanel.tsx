import React, { useEffect, useState } from 'react';
import { Gauge, ShieldAlert, Radio } from 'lucide-react';
import { SimulatorSnapshot } from '../types/railcore';
import { api, ETCSMovementAuthority } from '../api/client';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  state: SimulatorSnapshot;
  selectedTrainId: string;
  onSelectTrain: (id: string) => void;
}

export const CabDMIPanel: React.FC<Props> = ({ state, selectedTrainId, onSelectTrain }) => {
  const { t } = useI18n();
  const [rbcMA, setRbcMA] = useState<ETCSMovementAuthority | null>(null);
  const train =
    state.trains.find((tr) => tr.config.id === selectedTrainId) ??
    state.trains.find((tr) => tr.status !== 'SCHEDULED' && tr.status !== 'COMPLETED') ??
    state.trains[0];

  const activeTrainId = train?.config.id ?? '';
  const tickBucket = Math.floor(state.sim_time_sec);

  useEffect(() => {
    if (!activeTrainId) return;
    let cancelled = false;
    api
      .getETCSTrainMA(activeTrainId)
      .then((ma) => {
        if (!cancelled) setRbcMA(ma);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTrainId, tickBucket]);

  if (!train) return null;

  const maxGauge = Math.max(140, train.config.max_speed_kmh || 140, train.permitted_speed_kmh || 140);
  const speedPct = Math.min(1, train.speed_kmh / maxGauge);
  const permPct = Math.min(1, (train.permitted_speed_kmh || 120) / maxGauge);
  const circumference = Math.PI * 44;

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
          <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-200">{t('cabTitle')}</h2>
        </div>
        <select
          dir="ltr"
          value={train.config.id}
          onChange={(e) => onSelectTrain(e.target.value)}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-xs text-cyan-300"
        >
          {state.trains.map((tr) => (
            <option key={tr.config.id} value={tr.config.id}>
              {tr.config.id} ({tr.status})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-3">
        <div className="flex flex-col items-center">
          <svg viewBox="0 0 120 72" className="w-36">
            <path d="M 16 60 A 44 44 0 0 1 104 60" fill="none" stroke="#1e293b" strokeWidth={9} strokeLinecap="round" />
            <path d="M 16 60 A 44 44 0 0 1 104 60" fill="none" stroke="#334155" strokeWidth={9} strokeDasharray={`${permPct * circumference} ${circumference}`} strokeLinecap="round" />
            <path d="M 16 60 A 44 44 0 0 1 104 60" fill="none" stroke={train.atp_emergency_brake ? '#ef4444' : '#22d3ee'} strokeWidth={9} strokeDasharray={`${speedPct * circumference} ${circumference}`} strokeLinecap="round" />
            <text x="60" y="52" textAnchor="middle" fill="#ffffff" fontSize="18" fontWeight="bold" fontFamily="monospace">{Math.round(train.speed_kmh)}</text>
            <text x="60" y="65" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">km/h • Vperm {Math.round(train.permitted_speed_kmh)}</text>
          </svg>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between"><span className="text-slate-400">{t('cabAspect')}:</span><span dir="ltr" className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${aspectColor}`}>{train.next_signal_aspect || 'RED'}</span></div>
          <div className="flex items-center justify-between"><span className="text-slate-400">{t('cabNextSig')}:</span><span dir="ltr" className="font-mono text-slate-200">{train.next_signal_id || '-'}</span></div>
          <div className="flex items-center justify-between"><span className="text-slate-400">{t('cabDist')}:</span><span dir="ltr" className="font-mono text-cyan-300">{Math.round(train.distance_to_sig_m)} m</span></div>
          <div className="flex items-center justify-between"><span className="text-slate-400">{t('cabTargetV')}:</span><span dir="ltr" className="font-mono text-amber-300">{Math.round(train.target_speed_kmh)} km/h</span></div>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between"><span className="text-slate-400">{t('cabTrack')}:</span><span dir="ltr" className="font-mono text-slate-200">{train.current_track_id}</span></div>
          <div className="flex items-center justify-between"><span className="text-slate-400">{t('cabPos')}:</span><span dir="ltr" className="font-mono text-slate-200">Km {train.km_position.toFixed(2)}</span></div>
          <div className="flex items-center justify-between"><span className="text-slate-400">{t('cabDelay')}:</span><span dir="ltr" className={`font-mono ${train.delay_sec > 30 ? 'text-amber-400' : 'text-emerald-400'}`}>+{Math.round(train.delay_sec)}s</span></div>
          {train.atp_emergency_brake ? (
            <div className="flex items-center gap-1 rounded border border-red-500 bg-red-600/30 px-2 py-1 text-[11px] font-bold text-red-200 animate-pulse">
              <ShieldAlert className="h-3.5 w-3.5" /> {t('atpEmergency')}
            </div>
          ) : (
            <div className="rounded border border-emerald-500/30 bg-emerald-950/50 px-2 py-0.5 text-center text-[10px] text-emerald-300">
              {t('atpNormal')}
            </div>
          )}
        </div>
      </div>

      {/* v3.0 ETCS Level 2 RBC Movement Authority & Dynamic Braking Supervision Strip */}
      {rbcMA && rbcMA.train_id === train.config.id && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/25 bg-slate-950/90 px-2.5 py-1.5 font-mono text-[10.5px]">
          <span className="flex items-center gap-1 font-bold text-cyan-300">
            <Radio className="h-3 w-3 text-emerald-400" />
            {t('etcsL2Badge')} • {rbcMA.mode}/{rbcMA.supervision_status}
          </span>
          <span dir="ltr" className="text-slate-300">
            {t('etcsEoA')}: <strong className="text-white">{Math.round(rbcMA.end_of_authority_m)}m</strong>
          </span>
          <span dir="ltr" className="text-slate-300">
            {t('etcsDangerPt')}: <strong className="text-amber-300">{Math.round(rbcMA.danger_point_m)}m</strong>
          </span>
          <span dir="ltr" className="text-slate-300">
            {t('etcsCurves')}: <strong className="text-cyan-300">{Math.round(rbcMA.sbi_speed_kmh)}</strong> /{' '}
            <strong className="text-red-400">{Math.round(rbcMA.ebi_speed_kmh)} km/h</strong>
          </span>
        </div>
      )}
    </section>
  );
};