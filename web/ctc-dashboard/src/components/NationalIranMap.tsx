import React, { useEffect, useState } from 'react';
import { Globe, PlayCircle, Gauge, Mountain, Radio } from 'lucide-react';
import { aiApi, api, NationalCorridor } from '../api/client';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  activeNetworkId: string;
  onCorridorLoaded: (networkId: string, routeCount: number) => void;
  onNotify: (msg: string, ok?: boolean) => void;
}

export const NationalIranMap: React.FC<Props> = ({ activeNetworkId, onCorridorLoaded, onNotify }) => {
  const { t, lang } = useI18n();
  const [corridors, setCorridors] = useState<NationalCorridor[]>([]);
  const [selected, setSelected] = useState<NationalCorridor | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    aiApi
      .getNationalNetwork()
      .then((res) => {
        setCorridors(res.corridors);
        setSelected(res.corridors.find((c) => c.id === activeNetworkId) ?? res.corridors[0] ?? null);
      })
      .catch(() => onNotify(t('natErrLoad'), false));
  }, [activeNetworkId]);

  const loadIntoLiveCTC = async (corridor: NationalCorridor) => {
    setLoadingId(corridor.id);
    try {
      const gen = await aiApi.generateNationalCorridor(corridor.id);
      const reload = await api.reloadNetwork(gen.railcore_network);
      onCorridorLoaded(reload.network_id, reload.routes_compiled);
    } catch {
      onNotify(t('natErrHotLoad'), false);
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-2xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-cyan-400" />
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              {t('natTitle')}
            </h2>
            <p className="text-xs text-slate-400">
              {t('natSubtitle')}
            </p>
          </div>
        </div>
        <span className="rounded-md border border-emerald-500/40 bg-emerald-950/50 px-3 py-1 font-mono text-xs text-emerald-300">
          {t('natActiveCorridor')}: {activeNetworkId}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {/* Stylized Interactive SVG Map of Iran's Railway Network */}
        <div className="xl:col-span-2 rounded-xl border border-slate-800 bg-slate-950 p-2">
          <svg viewBox="0 0 800 580" className="w-full max-h-[540px] select-none">
            <defs>
              <radialGradient id="iranBg" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#1e293b" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#0f172a" stopOpacity="0.95" />
              </radialGradient>
            </defs>

            {/* Caspian Sea & Persian Gulf labels */}
            <text x="360" y="135" textAnchor="middle" fill="#1e3a5f" fontSize={13} fontWeight="bold" letterSpacing={3}>
              CASPIAN SEA
            </text>
            <text x="360" y="520" textAnchor="middle" fill="#1e3a5f" fontSize={13} fontWeight="bold" letterSpacing={3}>
              PERSIAN GULF
            </text>

            {/* Stylized Iran National Geographic Outline */}
            <polygon
              points="135,95 210,80 265,145 355,180 455,165 550,140 675,165 695,295 675,495 570,538 455,515 350,455 245,388 195,290 148,185"
              fill="url(#iranBg)"
              stroke="#334155"
              strokeWidth={2}
            />

            {/* National Backbone Connecting Lines (Dashed Spine) */}
            <g stroke="#334155" strokeWidth={1.8} strokeDasharray="5 5" fill="none">
              <polyline points="355,215 438,210" />
              <polyline points="536,174 645,188" />
              <polyline points="355,215 312,184" />
              <polyline points="355,215 342,252 372,282" />
              <polyline points="384,338 520,364" />
            </g>

            {/* Tehran National OCC Hub & Mashhad Anchor */}
            <g>
              <circle cx={355} cy={215} r={8} fill="#0f172a" stroke="#22d3ee" strokeWidth={2.5} />
              <circle cx={355} cy={215} r={3} fill="#22d3ee" />
              <text x={355} y={202} textAnchor="middle" fill="#67e8f9" fontSize={11} fontWeight="bold">
                TEHRAN OCC
              </text>
              <circle cx={645} cy={188} r={4.5} fill="#475569" />
              <text x={645} y={178} textAnchor="middle" fill="#64748b" fontSize={10}>Mashhad</text>
            </g>

            {/* 5 Clickable Real RAI Corridors */}
            {corridors.map((cor) => {
              const isSel = selected?.id === cor.id;
              const isLive = activeNetworkId === cor.id;
              const pts = cor.stations.map((s) => `${s.map_x},${s.map_y}`).join(' ');
              return (
                <g key={cor.id} onClick={() => setSelected(cor)} className="cursor-pointer">
                  {/* Outer halo if selected or currently live */}
                  {(isSel || isLive) && (
                    <polyline points={pts} fill="none" stroke={cor.color} strokeOpacity={0.35} strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" />
                  )}
                  <polyline
                    points={pts}
                    fill="none"
                    stroke={cor.color}
                    strokeWidth={isSel ? 5 : 3.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {cor.stations.map((st) => {
                    const isTehranNode = st.id === 'ST_THR';
                    const isBelow = st.id === 'ST_VAR' || st.id === 'ST_GRM';
                    return (
                      <g key={st.id}>
                        <circle cx={st.map_x} cy={st.map_y} r={st.is_hub ? 5.5 : 4} fill="#020617" stroke={cor.color} strokeWidth={2} />
                        {!isTehranNode && (
                          <text
                            x={isBelow ? st.map_x : st.map_x + 8}
                            y={isBelow ? st.map_y + 14 : st.map_y + 4}
                            textAnchor={isBelow ? 'middle' : 'start'}
                            fill={isSel ? '#ffffff' : '#cbd5e1'}
                            fontSize={10}
                            fontFamily="monospace"
                          >
                            {st.name}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Corridor Details & Instant Hot-Load Sidebar */}
        <div className="flex flex-col gap-3">
          {selected && (
            <div className="rounded-xl border border-cyan-500/30 bg-slate-950/90 p-4">
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="rounded px-2 py-0.5 text-[10px] font-bold uppercase text-slate-950" style={{ backgroundColor: selected.color }}>
                    {selected.region}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                      selected.single_track ? 'bg-slate-800 text-slate-300' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    }`}
                  >
                    {selected.single_track ? t('corridorSingleTrack') : t('corridorDoubleTrack')}
                  </span>
                </div>
                {activeNetworkId === selected.id && (
                  <span className="flex items-center gap-1 text-[11px] font-mono text-emerald-400">
                    <Radio className="h-3 w-3 animate-pulse" /> {t('natLiveInCtc')}
                  </span>
                )}
              </div>
              <h3 className="mt-2 text-sm font-bold text-white">{lang === 'fa' ? selected.name_fa : selected.name}</h3>
              <p dir={lang === 'fa' ? 'ltr' : 'rtl'} className="text-xs text-cyan-300">
                {lang === 'fa' ? selected.name : selected.name_fa}
              </p>
              <p dir="ltr" className="mt-2 text-xs text-slate-400">{selected.description}</p>

              <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="rounded border border-slate-800 bg-slate-900 p-2">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1"><Gauge className="h-3 w-3" /> {t('natMaxSpeed')}</div>
                  <div dir="ltr" className="font-bold text-white">{selected.max_speed_kmh} km/h</div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900 p-2">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1"><Mountain className="h-3 w-3" /> {t('natMaxGrade')}</div>
                  <div dir="ltr" className="font-bold text-amber-300">{selected.gradient_max_permille}‰</div>
                </div>
                <div className="col-span-2 rounded border border-slate-800 bg-slate-900 p-2">
                  <div className="text-[10px] text-slate-400">{t('natSignalingTech')}</div>
                  <div dir="ltr" className="font-bold text-emerald-300">{selected.signaling_tech}</div>
                </div>
              </div>

              <button
                disabled={loadingId === selected.id}
                onClick={() => loadIntoLiveCTC(selected)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 py-2.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                <PlayCircle className="h-4 w-4" />
                {loadingId === selected.id ? t('natCompiling') : t('natHotLoadBtn')}
              </button>
            </div>
          )}

          {/* Quick Corridor Directory */}
          <div className="flex-1 space-y-1.5 overflow-auto rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="text-[11px] font-bold uppercase text-slate-400">{t('natAllCorridors')} ({corridors.length})</div>
            {corridors.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelected(c)}
                className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-start text-xs transition ${
                  selected?.id === c.id ? 'border-cyan-500 bg-slate-800/80 text-white' : 'border-slate-800 bg-slate-900/50 text-slate-300 hover:bg-slate-800/40'
                }`}
              >
                <span className="flex items-center gap-2">
                  <i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                  <span className="font-medium">{lang === 'fa' ? c.name_fa : c.name}</span>
                </span>
                <span dir="ltr" className="font-mono text-[10px] text-slate-400">{c.max_speed_kmh} km/h</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};