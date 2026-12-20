import React, { useMemo, useState } from 'react';
import { XCircle, Crosshair, Layers } from 'lucide-react';
import {
  CommandResult,
  MovementClass,
  Network,
  SignalAspect,
  SimulatorSnapshot,
  TrackState,
} from '../types/railcore';
import { api } from '../api/client';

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

// Renders an authentic 3- or 4-lens glowing railway signal head + optional Diverge Route Indicator (Feather)
const SignalHeadSVG: React.FC<{
  sig: SigGeom;
  aspect: SignalAspect;
  indicator: string;
  isFourAspect: boolean;
  isSelected: boolean;
  isFlankLocked: boolean;
  onClick: () => void;
}> = ({ sig, aspect, indicator, isFourAspect, isSelected, isFlankLocked, onClick }) => {
  const isBoundary = sig.type === 'BLOCK_BOUNDARY' || sig.type === 'BUFFER';
  if (isBoundary) {
    return (
      <g onClick={onClick} className="cursor-pointer">
        <rect x={sig.x - 5} y={sig.y - 5} width={10} height={10} rx={2} fill={isSelected ? '#22d3ee' : '#334155'} stroke="#94a3b8" />
        <text x={sig.x} y={sig.direction === 'EASTBOUND' ? sig.y + 15 : sig.y - 9} textAnchor="middle" fill="#64748b" fontSize={7} fontFamily="monospace">
          {sig.id.replace('S_', '')}
        </text>
      </g>
    );
  }

  // Lens layout left-to-right (or flipped for Westbound)
  const dirSign = sig.direction === 'EASTBOUND' ? 1 : -1;
  const lenses: { dx: number; lit: boolean; color: string }[] = isFourAspect
    ? [
        { dx: -9 * dirSign, lit: aspect === 'RED' || aspect === 'CALLING_ON', color: '#ef4444' },
        { dx: -3 * dirSign, lit: aspect === 'YELLOW' || aspect === 'DOUBLE_YELLOW', color: '#facc15' },
        { dx: 3 * dirSign, lit: aspect === 'GREEN', color: '#22c55e' },
        { dx: 9 * dirSign, lit: aspect === 'DOUBLE_YELLOW', color: '#facc15' },
      ]
    : [
        { dx: -7 * dirSign, lit: aspect === 'RED' || aspect === 'CALLING_ON', color: '#ef4444' },
        { dx: 0, lit: aspect === 'YELLOW' || aspect === 'DOUBLE_YELLOW', color: '#facc15' },
        { dx: 7 * dirSign, lit: aspect === 'GREEN' || aspect === 'SHUNT_PROCEED', color: aspect === 'SHUNT_PROCEED' ? '#f8fafc' : '#22c55e' },
      ];

  const boxW = isFourAspect ? 28 : 22;

  return (
    <g onClick={onClick} className="cursor-pointer">
      {/* Selection ring */}
      {isSelected && (
        <rect x={sig.x - boxW / 2 - 3} y={sig.y - 8} width={boxW + 6} height={16} rx={7} fill="none" stroke="#22d3ee" strokeWidth={1.8} />
      )}
      {/* Signal Mast */}
      <line x1={sig.x - (boxW / 2) * dirSign} y1={sig.y} x2={sig.x - (boxW / 2 + 4) * dirSign} y2={sig.y} stroke="#64748b" strokeWidth={1.5} />
      {/* Dark Signal Hood */}
      <rect
        x={sig.x - boxW / 2}
        y={sig.y - 5.5}
        width={boxW}
        height={11}
        rx={5}
        fill="#020617"
        stroke={isFlankLocked ? '#f59e0b' : '#475569'}
        strokeWidth={isFlankLocked ? 1.5 : 1}
      />
      {/* Lenses with outer glow when lit */}
      {lenses.map((l, idx) => (
        <g key={idx}>
          {l.lit && <circle cx={sig.x + l.dx} cy={sig.y} r={5} fill={l.color} fillOpacity={0.35} filter="url(#sigGlow)" />}
          <circle cx={sig.x + l.dx} cy={sig.y} r={2.4} fill={l.lit ? l.color : '#1e293b'} />
        </g>
      ))}
      {/* Calling-On mini white dot */}
      {aspect === 'CALLING_ON' && <circle cx={sig.x + 7 * dirSign} cy={sig.y} r={1.8} fill="#ffffff" />}
      {/* Route Indicator Feather (Diagonal 3 white lamps when diverging into Loop Track!) */}
      {indicator === 'DIVERGE' && (
        <g>
          <line
            x1={sig.x + 2 * dirSign}
            y1={sig.y + (sig.direction === 'EASTBOUND' ? 7 : -7)}
            x2={sig.x + 11 * dirSign}
            y2={sig.y + (sig.direction === 'EASTBOUND' ? 14 : -14)}
            stroke="#f8fafc"
            strokeWidth={2}
            strokeDasharray="2 2"
          />
        </g>
      )}
      <text
        x={sig.x}
        y={sig.direction === 'EASTBOUND' ? sig.y + 16 : sig.y - 9}
        textAnchor="middle"
        fill={isSelected ? '#67e8f9' : sig.type === 'AUTO_BLOCK' ? '#38bdf8' : '#94a3b8'}
        fontSize={7}
        fontFamily="monospace"
      >
        {sig.id.replace('S_BLK_', '').replace('S_', '')}
      </text>
    </g>
  );
};

export const MimicPanel: React.FC<Props> = ({
  network,
  state,
  selectedTrainId,
  onSelectTrain,
  onCommandFeedback,
}) => {
  const [nxEntry, setNxEntry] = useState<string | null>(null);
  const [nxClass, setNxClass] = useState<MovementClass>('MAIN');
  const [nxMode, setNxMode] = useState<'CALL' | 'QUEUE'>('CALL');

  const isFourAspect = state.interlocking.signaling_system === 'FOUR_ASPECT';

  const layout = useMemo(() => {
    const stationWidth = 410;
    const blockGap = 250; // Spacious 3-section ABS block between stations
    const marginX = 90;
    const yMain = 100;
    const yLoop = 172;
    const ySiding = 232;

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
      const findTrack = (suffix: string) => st.tracks.find((t) => t.id.endsWith(suffix));
      const findPoint = (suffix: string) => st.points.find((p) => p.id.endsWith(suffix));
      const findSig = (suffix: string) => st.signals.find((s) => s.id.endsWith(suffix));

      const extW = st.tracks.find((t) => t.id.includes('EXT_W') || t.id === 'TC_BLK_W');
      if (extW) addSeg(extW.id, sx - 75, yMain, sx, yMain);

      const tAppW = findTrack('APP_W');
      const tP101 = findTrack('P101');
      const tM1 = findTrack('M1');
      const tL2 = findTrack('L2');
      const tP103 = findTrack('P103');
      const tS3 = findTrack('S3');
      const tP102 = findTrack('P102');
      const tAppE = findTrack('APP_E');

      if (tAppW) addSeg(tAppW.id, sx, yMain, sx + 60, yMain);
      if (tP101) {
        addSeg(tP101.id, sx + 60, yMain, sx + 120, yMain);
        const p101 = findPoint('101');
        if (p101) {
          points.push({
            id: p101.id, trackId: tP101.id, x: sx + 88, y: yMain,
            normalSeg: [sx + 65, yMain, sx + 120, yMain],
            reverseSeg: [sx + 72, yMain, sx + 120, yLoop],
          });
        }
      }
      if (tM1) addSeg(tM1.id, sx + 120, yMain, sx + 290, yMain);

      if (hasP103 && tL2 && tP103 && tS3) {
        addSeg(tL2.id, sx + 120, yLoop, sx + 240, yLoop);
        addSeg(tP103.id, sx + 240, yLoop, sx + 290, yLoop);
        addSeg(tS3.id, sx + 290, ySiding, sx + 375, ySiding);
        const p103 = findPoint('103');
        if (p103) {
          points.push({
            id: p103.id, trackId: tP103.id, x: sx + 260, y: yLoop,
            normalSeg: [sx + 240, yLoop, sx + 290, yLoop],
            reverseSeg: [sx + 250, yLoop, sx + 290, ySiding],
          });
        }
      } else if (tL2) {
        addSeg(tL2.id, sx + 120, yLoop, sx + 290, yLoop);
      }

      if (tP102) {
        addSeg(tP102.id, sx + 290, yMain, sx + 350, yMain);
        const p102 = findPoint('102');
        if (p102) {
          points.push({
            id: p102.id, trackId: tP102.id, x: sx + 325, y: yMain,
            normalSeg: [sx + 290, yMain, sx + 345, yMain],
            reverseSeg: [sx + 290, yLoop, sx + 340, yMain],
          });
        }
      }
      if (tAppE) addSeg(tAppE.id, sx + 350, yMain, sx + stationWidth, yMain);

      // Interlocked Level Crossings
      (st.level_crossings ?? []).forEach((lx) => {
        const seg = trackCoordMap[lx.track_id];
        if (seg) crossings.push({ id: lx.id, x: seg.x1 + 14, y: seg.y1 });
      });

      // Interstation 3-section ABS Block + Automatic Signals!
      const eastBlk = network.interstation_blocks.find((b) => b.west_station === st.id);
      if (eastBlk && eastBlk.track_sections.length > 0) {
        const n = eastBlk.track_sections.length;
        const step = blockGap / n;
        const bx0 = sx + stationWidth;
        eastBlk.track_sections.forEach((btid, bIdx) => {
          addSeg(btid, bx0 + bIdx * step + 2, yMain, bx0 + (bIdx + 1) * step - 2, yMain);
        });
        blockLabels.push({ id: eastBlk.id, x: bx0 + blockGap / 2, y: yMain - 54 });

        // Place ABS signals between sub-blocks!
        st.signals
          .filter((s) => s.type === 'AUTO_BLOCK' && s.block_id === eastBlk.id)
          .forEach((absSig) => {
            const appIdx = eastBlk.track_sections.indexOf(absSig.approach_track);
            const protIdx = eastBlk.track_sections.indexOf(absSig.protected_track);
            if (appIdx >= 0 && protIdx >= 0) {
              const boundaryX = bx0 + Math.max(appIdx, protIdx) * step;
              signals.push({
                id: absSig.id,
                x: boundaryX,
                y: absSig.direction === 'EASTBOUND' ? yMain + 22 : yMain - 22,
                direction: absSig.direction,
                type: absSig.type,
              });
            }
          });
      } else {
        const extE = st.tracks.find((t) => t.id.includes('EXT_E') || t.id === 'TC_BLK_E');
        if (extE) addSeg(extE.id, sx + stationWidth, yMain, sx + stationWidth + 75, yMain);
      }

      const placeSig = (suffix: string, x: number, y: number) => {
        const s = findSig(suffix);
        if (s) signals.push({ id: s.id, x, y, direction: s.direction, type: s.type });
      };
      placeSig('H_W', sx + 54, yMain + 22);
      placeSig('E1', sx + 275, yMain + 22);
      placeSig('E2', hasP103 ? sx + 226 : sx + 275, yLoop + 22);
      placeSig('BLK_E_EXIT', sx + stationWidth - 4, yMain + 22);
      placeSig('BUF_S3', sx + 375, ySiding + 16);

      placeSig('H_E', sx + 356, yMain - 22);
      placeSig('W1', sx + 135, yMain - 22);
      placeSig('W2', sx + 135, yLoop - 22);
      placeSig('SH_S3', sx + 305, ySiding - 18);
      placeSig('BLK_W_EXIT', sx + 4, yMain - 22);
    });

    const totalWidth = marginX * 2 + network.stations.length * stationWidth + (network.stations.length - 1) * blockGap;
    return { segments, signals, points, crossings, stationBoxes, blockLabels, trackCoordMap, totalWidth, height: 280 };
  }, [network]);

  const { routeLockedTracks, overlapLockedTracks } = useMemo(() => {
    const mainSet = new Set<string>();
    const ovlSet = new Set<string>();
    for (const r of state.interlocking.active_routes ?? []) {
      (r.main_tracks ?? []).forEach((t) => mainSet.add(t));
      (r.overlap_tracks ?? []).forEach((t) => ovlSet.add(t));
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
    if (sigType === 'AUTO_BLOCK') return; // ABS operates automatically
    if (!nxEntry) {
      setNxEntry(sigId);
      return;
    }
    if (nxEntry === sigId) {
      setNxEntry(null);
      return;
    }
    const res =
      nxMode === 'QUEUE'
        ? await api.queueRoute(nxEntry, sigId, nxClass)
        : await api.callRoute(nxEntry, sigId, nxClass);
    onCommandFeedback(res);
    setNxEntry(null);
  };

  const handlePointClick = async (ptId: string) => {
    const cur = state.interlocking.points[ptId]?.position ?? 'NORMAL';
    const res = await api.throwPoint(ptId, cur === 'NORMAL' ? 'REVERSE' : 'NORMAL');
    onCommandFeedback(res);
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Interactive SVG Mimic Panel (Multi-Aspect + ABS + LX)
          </h2>

          {/* 3-Aspect / 4-Aspect Live Switcher */}
          <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
            {(['THREE_ASPECT', 'FOUR_ASPECT'] as const).map((sys) => (
              <button
                key={sys}
                onClick={() => api.setSignalingMode(sys)}
                className={`rounded px-2 py-0.5 font-mono transition ${
                  state.interlocking.signaling_system === sys
                    ? 'bg-emerald-600 text-white font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {sys === 'THREE_ASPECT' ? '3-Aspect' : '4-Aspect (YY)'}
              </button>
            ))}
          </div>

          {/* NX Call vs Queue Mode */}
          <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
            {(['CALL', 'QUEUE'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setNxMode(m)}
                className={`rounded px-2 py-0.5 font-mono transition ${
                  nxMode === m ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                NX:{m}
              </button>
            ))}
          </div>

          {/* Movement Class */}
          <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
            {(['MAIN', 'CALLING_ON', 'SHUNT'] as MovementClass[]).map((cls) => (
              <button
                key={cls}
                onClick={() => setNxClass(cls)}
                className={`rounded px-2 py-0.5 font-mono transition ${
                  nxClass === cls ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {cls}
              </button>
            ))}
          </div>

          {nxEntry && (
            <div className="flex items-center gap-1 rounded bg-cyan-500/20 border border-cyan-400/50 px-2 py-0.5 text-xs text-cyan-200">
              <Crosshair className="h-3.5 w-3.5" />
              <span className="font-mono font-bold">{nxEntry}</span> → Click Exit
              <button onClick={() => setNxEntry(null)} className="ml-1 hover:text-white">✕</button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-full bg-emerald-400" /> Green</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-full bg-yellow-400" /> Y / YY</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-full bg-red-500" /> Red</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded bg-sky-400" /> Overlap</span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950">
        <svg viewBox={`0 0 ${layout.totalWidth} ${layout.height}`} className="w-full min-w-[1180px] select-none">
          <defs>
            <filter id="sigGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {layout.stationBoxes.map((sb) => (
            <g key={sb.id}>
              <rect x={sb.x} y={16} width={sb.w} height={layout.height - 26} rx={8} fill="#0f172a" fillOpacity={0.55} stroke="#1e293b" strokeDasharray="4 4" />
              <text x={sb.x + sb.w / 2} y={34} textAnchor="middle" fill="#94a3b8" fontSize={11.5} fontWeight="bold">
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
                <rect x={bl.x - 74} y={bl.y - 11} width={148} height={20} rx={4} fill="#0f172a" stroke={dir ? '#f59e0b' : '#334155'} />
                <text x={bl.x} y={bl.y + 3} textAnchor="middle" fill={dir ? '#fcd34d' : '#94a3b8'} fontSize={9.5} fontFamily="monospace">
                  {label}
                </text>
              </g>
            );
          })}

          {/* Track Circuits & ABS Sub-Blocks */}
          {layout.segments.map((seg) => {
            const style = trackColor(seg.id);
            return (
              <g key={seg.id}>
                <line
                  x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2}
                  stroke={style.stroke} strokeWidth={style.width} strokeLinecap="round"
                  strokeDasharray={style.dashed ? '8 5' : undefined}
                  className={style.dashed ? 'animate-fault' : undefined}
                />
                {(seg.id.endsWith('M1') || seg.id.endsWith('L2') || seg.id.endsWith('S3')) && (
                  <text x={(seg.x1 + seg.x2) / 2} y={seg.y1 - 8} textAnchor="middle" fill="#64748b" fontSize={9} fontFamily="monospace">
                    {seg.id}
                  </text>
                )}
              </g>
            );
          })}

          {/* Animated Interlocked Level Crossings */}
          {layout.crossings.map((lx) => {
            const snap = state.interlocking.level_crossings?.[lx.id];
            const st = snap?.state ?? 'OPEN';
            const isClosed = st === 'CLOSED_LOCKED';
            const isFault = st === 'FAULT_OPEN';
            return (
              <g key={lx.id}>
                <rect x={lx.x - 6} y={lx.y - 26} width={12} height={52} fill="#1e293b" fillOpacity={0.7} />
                <line x1={lx.x} y1={lx.y - 26} x2={lx.x} y2={lx.y + 26} stroke="#475569" strokeDasharray="3 3" />
                {/* Barriers */}
                <line
                  x1={lx.x - 8} y1={lx.y - 16}
                  x2={isClosed ? lx.x + 8 : lx.x - 16}
                  y2={isClosed ? lx.y - 16 : lx.y - 28}
                  stroke={isFault ? '#f97316' : isClosed ? '#ef4444' : '#22c55e'}
                  strokeWidth={2.5}
                  className={isFault ? 'animate-fault' : undefined}
                />
                <text x={lx.x} y={lx.y - 31} textAnchor="middle" fill={isFault ? '#fb923c' : isClosed ? '#f87171' : '#94a3b8'} fontSize={7.5} fontFamily="monospace">
                  {lx.id}:{isFault ? 'FAULT' : isClosed ? 'LOCKED' : 'OPEN'}
                </text>
              </g>
            );
          })}

          {/* Turnout Blades */}
          {layout.points.map((pt) => {
            const snap = state.interlocking.points[pt.id];
            const pos = snap?.position ?? 'NORMAL';
            const locked = (snap?.locked_by?.length ?? 0) > 0;
            const faulted = snap?.faulted ?? false;
            const tStyle = trackColor(pt.trackId);
            return (
              <g key={pt.id} onClick={() => handlePointClick(pt.id)} className="cursor-pointer">
                <line x1={pt.reverseSeg[0]} y1={pt.reverseSeg[1]} x2={pt.reverseSeg[2]} y2={pt.reverseSeg[3]}
                  stroke={pos === 'REVERSE' ? (faulted ? '#f97316' : tStyle.stroke) : '#1e293b'} strokeWidth={pos === 'REVERSE' ? 5 : 2.5} />
                <line x1={pt.normalSeg[0]} y1={pt.normalSeg[1]} x2={pt.normalSeg[2]} y2={pt.normalSeg[3]}
                  stroke={pos === 'NORMAL' ? (faulted ? '#f97316' : tStyle.stroke) : '#1e293b'} strokeWidth={pos === 'NORMAL' ? 5 : 2.5} />
                <rect x={pt.x - 24} y={pt.y + 34} width={48} height={15} rx={3}
                  fill={faulted ? '#7c2d12' : locked ? '#064e3b' : '#1e293b'} stroke={faulted ? '#f97316' : locked ? '#34d399' : '#475569'} />
                <text x={pt.x} y={pt.y + 44} textAnchor="middle" fill="#e2e8f0" fontSize={8} fontFamily="monospace">
                  {pt.id.replace('P_', '')}:{pos === 'NORMAL' ? 'N' : pos === 'REVERSE' ? 'R' : '!'}
                </text>
              </g>
            );
          })}

          {/* Glowing Multi-Lens Railway Signal Heads */}
          {layout.signals.map((sig) => {
            const snap = state.interlocking.signals[sig.id];
            return (
              <SignalHeadSVG
                key={sig.id}
                sig={sig}
                aspect={(snap?.aspect as SignalAspect) ?? 'RED'}
                indicator={snap?.indicator ?? 'NONE'}
                isFourAspect={isFourAspect}
                isSelected={nxEntry === sig.id}
                isFlankLocked={(snap?.locked_red_by?.length ?? 0) > 0}
                onClick={() => handleSignalClick(sig.id, sig.type)}
              />
            );
          })}

          {/* Clickable Live Train Pills (selects Train for ETCS Cab DMI!) */}
          {(state.trains ?? [])
            .filter((tr) => tr.status !== 'SCHEDULED' && tr.status !== 'COMPLETED')
            .map((tr) => {
              const seg = layout.trackCoordMap[tr.current_track_id];
              if (!seg) return null;
              const trackLen = network.stations.flatMap((s) => s.tracks).find((t) => t.id === tr.current_track_id)?.length_m ?? 500;
              const frac = Math.max(0.08, Math.min(0.92, tr.track_offset_m / Math.max(1, trackLen)));
              const tx = tr.config.direction === 'EASTBOUND' ? seg.x1 + frac * (seg.x2 - seg.x1) : seg.x2 - frac * (seg.x2 - seg.x1);
              const ty = seg.y1 + frac * (seg.y2 - seg.y1);
              const isATP = tr.atp_emergency_brake || tr.status === 'ATP_EMERGENCY_HALT';
              const isSelected = selectedTrainId === tr.config.id;
              const pillFill = isATP ? '#dc2626' : tr.config.train_type === 'FREIGHT' ? '#d97706' : '#2563eb';
              return (
                <g key={tr.config.id} transform={`translate(${tx}, ${ty - 14})`} onClick={() => onSelectTrain(tr.config.id)} className="cursor-pointer">
                  <rect
                    x={-36} y={-10} width={72} height={18} rx={9}
                    fill={pillFill}
                    stroke={isSelected ? '#22d3ee' : '#ffffff'}
                    strokeWidth={isSelected ? 2.2 : 1.1}
                    className={isATP ? 'animate-pulse' : undefined}
                  />
                  <text x={0} y={2} textAnchor="middle" fill="#ffffff" fontSize={8.5} fontWeight="bold" fontFamily="monospace">
                    {tr.config.id} {Math.round(tr.speed_kmh)}
                  </text>
                </g>
              );
            })}
        </svg>
      </div>

      {/* Active Routes + Route Queue Strip */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase text-slate-400">
          Locked ({(state.interlocking.active_routes ?? []).length}):
        </span>
        {(state.interlocking.active_routes ?? []).map((rt) => (
          <div key={rt.route_id} className="flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-950/40 px-2 py-0.5 text-xs">
            <span className="font-mono text-emerald-300">{rt.route_id}</span>
            {rt.approach_timer_remaining > 0 && (
              <span className="rounded bg-amber-500/20 px-1 font-mono text-[10px] text-amber-300">
                AppLock:{Math.ceil(rt.approach_timer_remaining)}s
              </span>
            )}
            {rt.overlap_timer_remaining > 0 && (
              <span className="rounded bg-sky-500/20 px-1 font-mono text-[10px] text-sky-300">
                Ovl:{Math.ceil(rt.overlap_timer_remaining)}s
              </span>
            )}
            <button onClick={async () => onCommandFeedback(await api.cancelRoute(rt.route_id))} className="text-red-400 hover:text-red-300">
              <XCircle className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}

        {(state.interlocking.route_queue ?? []).length > 0 && (
          <>
            <span className="ml-2 flex items-center gap-1 text-[11px] font-semibold uppercase text-cyan-400">
              <Layers className="h-3.5 w-3.5" /> Queued ({state.interlocking.route_queue.length}):
            </span>
            {state.interlocking.route_queue.map((q) => (
              <div key={q.queue_id} className="flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-950/40 px-2 py-0.5 text-xs font-mono text-cyan-200">
                {q.entry_signal}→{q.exit_signal}
                <button onClick={() => api.cancelQueuedRoute(q.queue_id)} className="text-slate-400 hover:text-white">✕</button>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
};