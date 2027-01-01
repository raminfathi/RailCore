import React, { useMemo, useState } from 'react';
import { XCircle, Crosshair, Layers, ZoomIn, ZoomOut } from 'lucide-react';
import {
  CommandResult,
  MovementClass,
  Network,
  SignalAspect,
  SimulatorSnapshot,
  TrackState,
} from '../types/railcore';
import { api } from '../api/client';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  network: Network;
  state: SimulatorSnapshot;
  selectedTrainId: string;
  onSelectTrain: (id: string) => void;
  onCommandFeedback: (res: CommandResult) => void;
}

interface GeomSeg { id: string; x1: number; y1: number; x2: number; y2: number; }
interface SigGeom { id: string; x: number; y: number; direction: 'EASTBOUND' | 'WESTBOUND'; type: string; }
interface PtGeom {
  id: string; trackId: string; x: number; y: number;
  normalSeg: [number, number, number, number];
  reverseSeg: [number, number, number, number];
}
interface LXGeom { id: string; x: number; y: number; }

const SignalHeadSVG: React.FC<{
  sig: SigGeom; aspect: SignalAspect; indicator: string; isFourAspect: boolean;
  isSelected: boolean; isFlankLocked: boolean; onClick: () => void;
}> = ({ sig, aspect, indicator, isFourAspect, isSelected, isFlankLocked, onClick }) => {
  const isBoundary = sig.type === 'BLOCK_BOUNDARY' || sig.type === 'BUFFER';
  if (isBoundary) {
    return (
      <g onClick={onClick} className="cursor-pointer">
        <rect x={sig.x - 6} y={sig.y - 6} width={12} height={12} rx={2.5} fill={isSelected ? '#22d3ee' : '#334155'} stroke="#cbd5e1" strokeWidth={1.2} />
        <text
          x={sig.x}
          y={sig.direction === 'EASTBOUND' ? sig.y + 19 : sig.y - 11}
          textAnchor="middle"
          fill="#cbd5e1"
          stroke="#020617"
          strokeWidth={3}
          paintOrder="stroke"
          fontSize={9.5}
          fontWeight="600"
          fontFamily="monospace"
        >
          {sig.id.replace('S_', '')}
        </text>
      </g>
    );
  }

  const dirSign = sig.direction === 'EASTBOUND' ? 1 : -1;
  const lenses = isFourAspect
    ? [
        { dx: -10.5 * dirSign, lit: aspect === 'RED' || aspect === 'CALLING_ON', color: '#ef4444' },
        { dx: -3.5 * dirSign, lit: aspect === 'YELLOW' || aspect === 'DOUBLE_YELLOW', color: '#facc15' },
        { dx: 3.5 * dirSign, lit: aspect === 'GREEN', color: '#22c55e' },
        { dx: 10.5 * dirSign, lit: aspect === 'DOUBLE_YELLOW', color: '#facc15' },
      ]
    : [
        { dx: -8 * dirSign, lit: aspect === 'RED' || aspect === 'CALLING_ON', color: '#ef4444' },
        { dx: 0, lit: aspect === 'YELLOW' || aspect === 'DOUBLE_YELLOW', color: '#facc15' },
        { dx: 8 * dirSign, lit: aspect === 'GREEN' || aspect === 'SHUNT_PROCEED', color: aspect === 'SHUNT_PROCEED' ? '#f8fafc' : '#22c55e' },
      ];
  const boxW = isFourAspect ? 32 : 26;

  return (
    <g onClick={onClick} className="cursor-pointer">
      {isSelected && <rect x={sig.x - boxW / 2 - 3} y={sig.y - 9.5} width={boxW + 6} height={19} rx={8} fill="none" stroke="#22d3ee" strokeWidth={2} />}
      <line x1={sig.x - (boxW / 2) * dirSign} y1={sig.y} x2={sig.x - (boxW / 2 + 5) * dirSign} y2={sig.y} stroke="#94a3b8" strokeWidth={1.8} />
      <rect x={sig.x - boxW / 2} y={sig.y - 6.5} width={boxW} height={13} rx={6} fill="#020617" stroke={isFlankLocked ? '#f59e0b' : '#64748b'} strokeWidth={isFlankLocked ? 1.8 : 1.2} />
      {lenses.map((l, idx) => (
        <g key={idx}>
          {l.lit && <circle cx={sig.x + l.dx} cy={sig.y} r={5.5} fill={l.color} fillOpacity={0.38} filter="url(#sigGlow)" />}
          <circle cx={sig.x + l.dx} cy={sig.y} r={2.9} fill={l.lit ? l.color : '#1e293b'} />
        </g>
      ))}
      {aspect === 'CALLING_ON' && <circle cx={sig.x + 8 * dirSign} cy={sig.y} r={2} fill="#ffffff" />}
      {indicator === 'DIVERGE' && (
        <line
          x1={sig.x + 2 * dirSign} y1={sig.y + (sig.direction === 'EASTBOUND' ? 8 : -8)}
          x2={sig.x + 12 * dirSign} y2={sig.y + (sig.direction === 'EASTBOUND' ? 16 : -16)}
          stroke="#f8fafc" strokeWidth={2.2} strokeDasharray="2 2"
        />
      )}
      <text
        x={sig.x}
        y={sig.direction === 'EASTBOUND' ? sig.y + 20 : sig.y - 11}
        textAnchor="middle"
        fill={isSelected ? '#67e8f9' : sig.type === 'AUTO_BLOCK' ? '#7dd3fc' : '#e2e8f0'}
        stroke="#020617"
        strokeWidth={3.2}
        paintOrder="stroke"
        fontSize={10}
        fontWeight="600"
        fontFamily="monospace"
      >
        {sig.id.replace('S_BLK_', '').replace('S_', '')}
      </text>
    </g>
  );
};

export const MimicPanel: React.FC<Props> = ({
  network, state, selectedTrainId, onSelectTrain, onCommandFeedback,
}) => {
  const { t } = useI18n();
  const [nxEntry, setNxEntry] = useState<string | null>(null);
  const [nxClass, setNxClass] = useState<MovementClass>('MAIN');
  const [nxMode, setNxMode] = useState<'CALL' | 'QUEUE'>('CALL');
  const [focusStationId, setFocusStationId] = useState<string>('ALL');
  const [zoomPct, setZoomPct] = useState<number>(100);

  const isFourAspect = state.interlocking.signaling_system === 'FOUR_ASPECT';

  const layout = useMemo(() => {
    const stationWidth = 450;
    const blockGap = 280;
    const marginX = 95;
    const yMain = 114, yLoop = 198, ySiding = 268;

    const segments: GeomSeg[] = [];
    const signals: SigGeom[] = [];
    const points: PtGeom[] = [];
    const crossings: LXGeom[] = [];
    const stationBoxes: { id: string; name: string; km: number; x: number; w: number }[] = [];
    const blockLabels: { id: string; x: number; y: number }[] = [];
    const trackCoordMap: Record<string, { x1: number; y1: number; x2: number; y2: number }> = {};

    const addSeg = (id: string, x1: number, y1: number, x2: number, y2: number) => {
      segments.push({ id, x1, y1, x2, y2 });
      trackCoordMap[id] = { x1, y1, x2, y2 };
    };

    network.stations.forEach((st, idx) => {
      const sx = marginX + idx * (stationWidth + blockGap);
      stationBoxes.push({ id: st.id, name: st.name, km: st.km_position, x: sx, w: stationWidth });

      const hasP103 = st.points.some((p) => p.id.endsWith('103'));
      const findTrack = (suffix: string) => st.tracks.find((tr) => tr.id.endsWith(suffix));
      const findPoint = (suffix: string) => st.points.find((p) => p.id.endsWith(suffix));
      const findSig = (suffix: string) => st.signals.find((s) => s.id.endsWith(suffix));

      const extW = st.tracks.find((tr) => tr.id.includes('EXT_W') || tr.id === 'TC_BLK_W');
      if (extW) addSeg(extW.id, sx - 75, yMain, sx, yMain);

      const tAppW = findTrack('APP_W'), tP101 = findTrack('P101'), tM1 = findTrack('M1'), tL2 = findTrack('L2');
      const tP103 = findTrack('P103'), tS3 = findTrack('S3'), tP102 = findTrack('P102'), tAppE = findTrack('APP_E');

      if (tAppW) addSeg(tAppW.id, sx, yMain, sx + 66, yMain);
      if (tP101) {
        addSeg(tP101.id, sx + 66, yMain, sx + 132, yMain);
        const p101 = findPoint('101');
        if (p101) points.push({ id: p101.id, trackId: tP101.id, x: sx + 96, y: yMain, normalSeg: [sx + 72, yMain, sx + 132, yMain], reverseSeg: [sx + 80, yMain, sx + 132, yLoop] });
      }
      if (tM1) addSeg(tM1.id, sx + 132, yMain, sx + 318, yMain);
      if (hasP103 && tL2 && tP103 && tS3) {
        addSeg(tL2.id, sx + 132, yLoop, sx + 264, yLoop);
        addSeg(tP103.id, sx + 264, yLoop, sx + 318, yLoop);
        addSeg(tS3.id, sx + 318, ySiding, sx + 412, ySiding);
        const p103 = findPoint('103');
        if (p103) points.push({ id: p103.id, trackId: tP103.id, x: sx + 286, y: yLoop, normalSeg: [sx + 264, yLoop, sx + 318, yLoop], reverseSeg: [sx + 275, yLoop, sx + 318, ySiding] });
      } else if (tL2) {
        addSeg(tL2.id, sx + 132, yLoop, sx + 318, yLoop);
      }
      if (tP102) {
        addSeg(tP102.id, sx + 318, yMain, sx + 384, yMain);
        const p102 = findPoint('102');
        if (p102) points.push({ id: p102.id, trackId: tP102.id, x: sx + 356, y: yMain, normalSeg: [sx + 318, yMain, sx + 378, yMain], reverseSeg: [sx + 318, yLoop, sx + 372, yMain] });
      }
      if (tAppE) addSeg(tAppE.id, sx + 384, yMain, sx + stationWidth, yMain);

      (st.level_crossings ?? []).forEach((lx) => {
        const seg = trackCoordMap[lx.track_id];
        if (seg) crossings.push({ id: lx.id, x: seg.x1 + 14, y: seg.y1 });
      });

      const eastBlk = network.interstation_blocks.find((b) => b.west_station === st.id);
      if (eastBlk && eastBlk.track_sections.length > 0) {
        const n = eastBlk.track_sections.length;
        const step = blockGap / n;
        const bx0 = sx + stationWidth;
        eastBlk.track_sections.forEach((btid, bIdx) => addSeg(btid, bx0 + bIdx * step + 2, yMain, bx0 + (bIdx + 1) * step - 2, yMain));
        blockLabels.push({ id: eastBlk.id, x: bx0 + blockGap / 2, y: yMain - 66 });
        st.signals
          .filter((s) => s.type === 'AUTO_BLOCK' && s.block_id === eastBlk.id)
          .forEach((absSig) => {
            const appIdx = eastBlk.track_sections.indexOf(absSig.approach_track);
            const protIdx = eastBlk.track_sections.indexOf(absSig.protected_track);
            if (appIdx >= 0 && protIdx >= 0) {
              const bx = bx0 + Math.max(appIdx, protIdx) * step;
              signals.push({ id: absSig.id, x: bx, y: absSig.direction === 'EASTBOUND' ? yMain + 24 : yMain - 24, direction: absSig.direction, type: absSig.type });
            }
          });
      } else {
        const extE = st.tracks.find((tr) => tr.id.includes('EXT_E') || tr.id === 'TC_BLK_E');
        if (extE) addSeg(extE.id, sx + stationWidth, yMain, sx + stationWidth + 80, yMain);
      }

      const placeSig = (suffix: string, x: number, y: number) => {
        const s = findSig(suffix);
        if (s) signals.push({ id: s.id, x, y, direction: s.direction, type: s.type });
      };
      placeSig('H_W', sx + 58, yMain + 24);
      placeSig('E1', sx + 302, yMain + 24);
      placeSig('E2', hasP103 ? sx + 248 : sx + 302, yLoop + 24);
      placeSig('BLK_E_EXIT', sx + stationWidth - 6, yMain + 24);
      placeSig('BUF_S3', sx + 412, ySiding + 18);
      placeSig('H_E', sx + 392, yMain - 24);
      placeSig('W1', sx + 148, yMain - 24);
      placeSig('W2', sx + 148, yLoop - 24);
      placeSig('SH_S3', sx + 336, ySiding - 20);
      placeSig('BLK_W_EXIT', sx + 6, yMain - 24);
    });

    const totalWidth = marginX * 2 + network.stations.length * stationWidth + (network.stations.length - 1) * blockGap;
    return { segments, signals, points, crossings, stationBoxes, blockLabels, trackCoordMap, totalWidth, height: 325 };
  }, [network]);

  // Dynamic Station-Focus SVG ViewBox (zooms tightly onto any chosen station!)
  const activeViewBox = useMemo(() => {
    if (focusStationId === 'ALL') {
      return `0 0 ${layout.totalWidth} ${layout.height}`;
    }
    const sb = layout.stationBoxes.find((b) => b.id === focusStationId);
    if (!sb) return `0 0 ${layout.totalWidth} ${layout.height}`;
    const vx = Math.max(0, sb.x - 65);
    const vw = sb.w + 130;
    return `${vx} 0 ${vw} ${layout.height}`;
  }, [focusStationId, layout]);

  const { routeLockedTracks, overlapLockedTracks } = useMemo(() => {
    const mainSet = new Set<string>();
    const ovlSet = new Set<string>();
    for (const r of state.interlocking.active_routes ?? []) {
      (r.main_tracks ?? []).forEach((tid) => mainSet.add(tid));
      (r.overlap_tracks ?? []).forEach((tid) => ovlSet.add(tid));
    }
    return { routeLockedTracks: mainSet, overlapLockedTracks: ovlSet };
  }, [state.interlocking.active_routes]);

  const trackColor = (tid: string): { stroke: string; dashed?: boolean; width: number } => {
    const ts: TrackState = state.interlocking.tracks[tid] ?? 'CLEAR';
    if (ts === 'FAULT_OCCUPIED') return { stroke: '#f97316', dashed: true, width: 6 };
    if (ts === 'OCCUPIED') return { stroke: '#ef4444', width: 6 };
    if (routeLockedTracks.has(tid)) return { stroke: '#34d399', width: 5 };
    if (overlapLockedTracks.has(tid)) return { stroke: '#38bdf8', width: 5 };
    return { stroke: '#475569', width: 4 };
  };

  const handleSignalClick = async (sigId: string, sigType: string) => {
    if (sigType === 'AUTO_BLOCK') return;
    if (!nxEntry) { setNxEntry(sigId); return; }
    if (nxEntry === sigId) { setNxEntry(null); return; }
    const res = nxMode === 'QUEUE' ? await api.queueRoute(nxEntry, sigId, nxClass) : await api.callRoute(nxEntry, sigId, nxClass);
    onCommandFeedback(res);
    setNxEntry(null);
  };

  const handlePointClick = async (ptId: string) => {
    const cur = state.interlocking.points[ptId]?.position ?? 'NORMAL';
    onCommandFeedback(await api.throwPoint(ptId, cur === 'NORMAL' ? 'REVERSE' : 'NORMAL'));
  };

  const clsLabels: Record<MovementClass, string> = {
    MAIN: t('clsMain'),
    WARNING: 'WARNING',
    CALLING_ON: t('clsCallingOn'),
    SHUNT: t('clsShunt'),
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      {/* Row 1: Title & Signaling Controls */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xs font-bold tracking-wider text-slate-200">{t('mimicTitle')}</h2>

          <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
            {(['THREE_ASPECT', 'FOUR_ASPECT'] as const).map((sys) => (
              <button
                key={sys}
                onClick={() => api.setSignalingMode(sys)}
                className={`rounded px-2 py-0.5 transition ${state.interlocking.signaling_system === sys ? 'bg-emerald-600 font-bold text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {sys === 'THREE_ASPECT' ? t('aspect3') : t('aspect4')}
              </button>
            ))}
          </div>

          <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
            {(['CALL', 'QUEUE'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setNxMode(m)}
                className={`rounded px-2 py-0.5 transition ${nxMode === m ? 'bg-cyan-600 font-bold text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {m === 'CALL' ? t('nxCall') : t('nxQueue')}
              </button>
            ))}
          </div>

          <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
            {(['MAIN', 'CALLING_ON', 'SHUNT'] as MovementClass[]).map((cls) => (
              <button
                key={cls}
                onClick={() => setNxClass(cls)}
                className={`rounded px-2 py-0.5 transition ${nxClass === cls ? 'bg-indigo-600 font-semibold text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {clsLabels[cls]}
              </button>
            ))}
          </div>

          {nxEntry && (
            <div className="flex items-center gap-1 rounded border border-cyan-400/50 bg-cyan-500/20 px-2 py-0.5 text-xs text-cyan-200">
              <Crosshair className="h-3.5 w-3.5" />
              <span dir="ltr" className="font-mono font-bold">{nxEntry}</span> → {t('clickExit')}
              <button onClick={() => setNxEntry(null)} className="ms-1 hover:text-white">✕</button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-full bg-emerald-400" /> {t('legendGreen')}</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-full bg-yellow-400" /> {t('legendYellow')}</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-full bg-red-500" /> {t('legendRed')}</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded bg-sky-400" /> {t('legendOverlap')}</span>
        </div>
      </div>

      {/* Row 2: Station Focus Zoom Bar (Zoom tightly into ANY station!) */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-400">{t('zoomFocus')}</span>
          <button
            onClick={() => { setFocusStationId('ALL'); setZoomPct(100); }}
            className={`rounded px-2 py-0.5 transition ${focusStationId === 'ALL' ? 'bg-cyan-600 font-bold text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
          >
            {t('zoomAll')}
          </button>
          {network.stations.map((st) => (
            <button
              key={st.id}
              onClick={() => { setFocusStationId(st.id); setZoomPct(100); }}
              dir="ltr"
              className={`rounded px-2 py-0.5 font-mono transition ${focusStationId === st.id ? 'bg-emerald-600 font-bold text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              🔍 {st.id}
            </button>
          ))}
        </div>

        <div dir="ltr" className="flex items-center gap-1 font-mono">
          <button onClick={() => setZoomPct((z) => Math.max(100, z - 40))} className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-slate-700" title="Zoom Out">
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center text-cyan-300">{zoomPct}%</span>
          <button onClick={() => setZoomPct((z) => Math.min(260, z + 40))} className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-slate-700" title="Zoom In">
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* SVG Canvas (Always LTR for authentic engineering schematic!) */}
      <div dir="ltr" className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950">
        <svg
          viewBox={activeViewBox}
          style={{ width: `${zoomPct}%`, minWidth: focusStationId === 'ALL' ? '1100px' : '700px' }}
          className="select-none transition-all duration-200"
        >
          <defs>
            <filter id="sigGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>

          {layout.stationBoxes.map((sb) => (
            <g key={sb.id}>
              <rect x={sb.x} y={14} width={sb.w} height={layout.height - 24} rx={8} fill="#0f172a" fillOpacity={0.55} stroke={focusStationId === sb.id ? '#10b981' : '#1e293b'} strokeDasharray="4 4" />
              <text
                x={sb.x + sb.w / 2} y={35} textAnchor="middle" fill="#e2e8f0" fontSize={13.5} fontWeight="bold"
                onClick={() => setFocusStationId((cur) => (cur === sb.id ? 'ALL' : sb.id))}
                className="cursor-pointer hover:fill-cyan-300"
              >
                {sb.id} — {sb.name} (Km {sb.km})
              </text>
            </g>
          ))}

          {layout.blockLabels.map((bl) => {
            const blk = state.interlocking.blocks[bl.id];
            const dir = blk?.direction_lock;
            const label = dir === 'EASTBOUND' ? `${bl.id} ➔ EAST (ABS)` : dir === 'WESTBOUND' ? `WEST ⬅ ${bl.id} (ABS)` : `${bl.id} (FREE • ABS)`;
            return (
              <g key={bl.id}>
                <rect x={bl.x - 92} y={bl.y - 13} width={184} height={24} rx={5} fill="#0f172a" stroke={dir ? '#f59e0b' : '#475569'} strokeWidth={1.3} />
                <text x={bl.x} y={bl.y + 3} textAnchor="middle" fill={dir ? '#fcd34d' : '#cbd5e1'} fontSize={11} fontWeight="bold" fontFamily="monospace">{label}</text>
              </g>
            );
          })}

          {layout.segments.map((seg) => {
            const style = trackColor(seg.id);
            return (
              <g key={seg.id}>
                <line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={style.stroke} strokeWidth={style.width} strokeLinecap="round" strokeDasharray={style.dashed ? '8 5' : undefined} className={style.dashed ? 'animate-fault' : undefined} />
                {(seg.id.endsWith('M1') || seg.id.endsWith('L2') || seg.id.endsWith('S3')) && (
                  <text
                    x={(seg.x1 + seg.x2) / 2}
                    y={seg.y1 - 10}
                    textAnchor="middle"
                    fill="#cbd5e1"
                    stroke="#020617"
                    strokeWidth={3}
                    paintOrder="stroke"
                    fontSize={11}
                    fontWeight="600"
                    fontFamily="monospace"
                  >
                    {seg.id}
                  </text>
                )}
              </g>
            );
          })}

          {layout.crossings.map((lx) => {
            const snap = state.interlocking.level_crossings?.[lx.id];
            const st = snap?.state ?? 'OPEN';
            const isClosed = st === 'CLOSED_LOCKED';
            const isFault = st === 'FAULT_OPEN';
            return (
              <g key={lx.id}>
                <rect x={lx.x - 6} y={lx.y - 28} width={12} height={56} fill="#1e293b" fillOpacity={0.75} />
                <line x1={lx.x} y1={lx.y - 28} x2={lx.x} y2={lx.y + 28} stroke="#475569" strokeDasharray="3 3" />
                <line x1={lx.x - 8} y1={lx.y - 16} x2={isClosed ? lx.x + 8 : lx.x - 16} y2={isClosed ? lx.y - 16 : lx.y - 28} stroke={isFault ? '#f97316' : isClosed ? '#ef4444' : '#22c55e'} strokeWidth={2.8} className={isFault ? 'animate-fault' : undefined} />
                <text
                  x={lx.x}
                  y={lx.y - 34}
                  textAnchor="middle"
                  fill={isFault ? '#fb923c' : isClosed ? '#f87171' : '#cbd5e1'}
                  stroke="#020617"
                  strokeWidth={3}
                  paintOrder="stroke"
                  fontSize={9.5}
                  fontWeight="600"
                  fontFamily="monospace"
                >
                  {lx.id}:{isFault ? 'FAULT' : isClosed ? 'LOCKED' : 'OPEN'}
                </text>
              </g>
            );
          })}

          {layout.points.map((pt) => {
            const snap = state.interlocking.points[pt.id];
            const pos = snap?.position ?? 'NORMAL';
            const locked = (snap?.locked_by?.length ?? 0) > 0;
            const faulted = snap?.faulted ?? false;
            const tStyle = trackColor(pt.trackId);
            return (
              <g key={pt.id} onClick={() => handlePointClick(pt.id)} className="cursor-pointer">
                <line x1={pt.reverseSeg[0]} y1={pt.reverseSeg[1]} x2={pt.reverseSeg[2]} y2={pt.reverseSeg[3]} stroke={pos === 'REVERSE' ? (faulted ? '#f97316' : tStyle.stroke) : '#1e293b'} strokeWidth={pos === 'REVERSE' ? 5 : 2.5} />
                <line x1={pt.normalSeg[0]} y1={pt.normalSeg[1]} x2={pt.normalSeg[2]} y2={pt.normalSeg[3]} stroke={pos === 'NORMAL' ? (faulted ? '#f97316' : tStyle.stroke) : '#1e293b'} strokeWidth={pos === 'NORMAL' ? 5 : 2.5} />
                <rect x={pt.x - 31} y={pt.y + 44} width={62} height={19} rx={4} fill={faulted ? '#7c2d12' : locked ? '#064e3b' : '#1e293b'} stroke={faulted ? '#f97316' : locked ? '#34d399' : '#64748b'} strokeWidth={1.2} />
                <text x={pt.x} y={pt.y + 57} textAnchor="middle" fill="#f8fafc" fontSize={10} fontWeight="bold" fontFamily="monospace">{pt.id.replace('P_', '')}:{pos === 'NORMAL' ? 'N' : pos === 'REVERSE' ? 'R' : '!'}</text>
              </g>
            );
          })}

          {layout.signals.map((sig) => {
            const snap = state.interlocking.signals[sig.id];
            return (
              <SignalHeadSVG
                key={sig.id} sig={sig} aspect={(snap?.aspect as SignalAspect) ?? 'RED'} indicator={snap?.indicator ?? 'NONE'}
                isFourAspect={isFourAspect} isSelected={nxEntry === sig.id} isFlankLocked={(snap?.locked_red_by?.length ?? 0) > 0}
                onClick={() => handleSignalClick(sig.id, sig.type)}
              />
            );
          })}

          {(state.trains ?? [])
            .filter((tr) => tr.status !== 'SCHEDULED' && tr.status !== 'COMPLETED')
            .map((tr) => {
              const seg = layout.trackCoordMap[tr.current_track_id];
              if (!seg) return null;
              const trackLen = network.stations.flatMap((s) => s.tracks).find((x) => x.id === tr.current_track_id)?.length_m ?? 500;
              const frac = Math.max(0.08, Math.min(0.92, tr.track_offset_m / Math.max(1, trackLen)));
              const tx = tr.config.direction === 'EASTBOUND' ? seg.x1 + frac * (seg.x2 - seg.x1) : seg.x2 - frac * (seg.x2 - seg.x1);
              const ty = seg.y1 + frac * (seg.y2 - seg.y1);
              const isATP = tr.atp_emergency_brake || tr.status === 'ATP_EMERGENCY_HALT';
              const isSelected = selectedTrainId === tr.config.id;
              const pillFill = isATP ? '#dc2626' : tr.config.train_type === 'FREIGHT' ? '#d97706' : '#2563eb';
              return (
                <g key={tr.config.id} transform={`translate(${tx}, ${ty - 16})`} onClick={() => onSelectTrain(tr.config.id)} className="cursor-pointer">
                  <rect x={-44} y={-11} width={88} height={21} rx={10} fill={pillFill} stroke={isSelected ? '#22d3ee' : '#ffffff'} strokeWidth={isSelected ? 2.4 : 1.2} className={isATP ? 'animate-pulse' : undefined} />
                  <text x={0} y={3} textAnchor="middle" fill="#ffffff" fontSize={10.5} fontWeight="bold" fontFamily="monospace">{tr.config.id} {Math.round(tr.speed_kmh)}</text>
                </g>
              );
            })}
        </svg>
      </div>

      {/* Active Locked & Queued Routes Strip */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold text-slate-400">
          {t('lockedRoutes')} ({(state.interlocking.active_routes ?? []).length}):
        </span>
        {(state.interlocking.active_routes ?? []).map((rt) => (
          <div dir="ltr" key={rt.route_id} className="flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-950/40 px-2 py-0.5 text-xs">
            <span className="font-mono text-emerald-300">{rt.route_id}</span>
            {rt.approach_timer_remaining > 0 && <span className="rounded bg-amber-500/20 px-1 font-mono text-[10px] text-amber-300">App:{Math.ceil(rt.approach_timer_remaining)}s</span>}
            {rt.overlap_timer_remaining > 0 && <span className="rounded bg-sky-500/20 px-1 font-mono text-[10px] text-sky-300">Ovl:{Math.ceil(rt.overlap_timer_remaining)}s</span>}
            <button onClick={async () => onCommandFeedback(await api.cancelRoute(rt.route_id))} className="text-red-400 hover:text-red-300">
              <XCircle className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {(state.interlocking.route_queue ?? []).length > 0 && (
          <>
            <span className="ms-2 flex items-center gap-1 text-[11px] font-semibold text-cyan-400">
              <Layers className="h-3.5 w-3.5" /> {t('queuedRoutes')} ({state.interlocking.route_queue.length}):
            </span>
            {state.interlocking.route_queue.map((q) => (
              <div dir="ltr" key={q.queue_id} className="flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-950/40 px-2 py-0.5 font-mono text-xs text-cyan-200">
                {q.entry_signal}→{q.exit_signal}
                <button onClick={() => api.cancelQueuedRoute(q.queue_id)} className="text-slate-400 hover:text-white">✕</button>
              </div>
            ))}
          </>
        )}
        {(state.trains ?? []).some((tr) => tr.status === 'SCHEDULED' && (tr.config.spawn_time_sec ?? 0) <= state.sim_time_sec) && (
          <div className="ms-auto flex flex-wrap items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-950/40 px-2.5 py-0.5 text-[11px] text-amber-200">
            <span className="font-semibold">{t('portalQueue')}:</span>
            {(state.trains ?? [])
              .filter((tr) => tr.status === 'SCHEDULED' && (tr.config.spawn_time_sec ?? 0) <= state.sim_time_sec)
              .map((tr) => (
                <span dir="ltr" key={tr.config.id} className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  {tr.config.id} ({tr.config.direction === 'EASTBOUND' ? '➔' : '⬅'})
                </span>
              ))}
          </div>
        )}
      </div>
    </section>
  );
};