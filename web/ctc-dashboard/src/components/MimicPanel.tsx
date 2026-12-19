import React, { useMemo, useState } from 'react';
import { XCircle, Crosshair } from 'lucide-react';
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
  onCommandFeedback: (res: CommandResult) => void;
}

interface GeomSeg {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface SigGeom {
  id: string;
  x: number;
  y: number;
  direction: 'EASTBOUND' | 'WESTBOUND';
  type: string;
}

interface PtGeom {
  id: string;
  trackId: string;
  x: number;
  y: number;
  normalSeg: [number, number, number, number];
  reverseSeg: [number, number, number, number];
}

function aspectFill(aspect: SignalAspect): string {
  switch (aspect) {
    case 'GREEN':
      return '#22c55e';
    case 'YELLOW':
    case 'DOUBLE_YELLOW':
      return '#facc15';
    case 'SHUNT_PROCEED':
      return '#f8fafc';
    case 'CALLING_ON':
      return '#fb923c';
    default:
      return '#ef4444';
  }
}

export const MimicPanel: React.FC<Props> = ({ network, state, onCommandFeedback }) => {
  const [nxEntry, setNxEntry] = useState<string | null>(null);
  const [nxClass, setNxClass] = useState<MovementClass>('MAIN');

  // Auto-generate clean schematic coordinates from railcore-ml Network JSON
  const layout = useMemo(() => {
    const stationWidth = 420;
    const blockGap = 150;
    const marginX = 95;
    const yMain = 95;
    const yLoop = 165;
    const ySiding = 225;

    const segments: GeomSeg[] = [];
    const signals: SigGeom[] = [];
    const points: PtGeom[] = [];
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

      // External West block on station 0
      const extW = st.tracks.find((t) => t.id.includes('EXT_W') || t.id === 'TC_BLK_W');
      if (extW) addSeg(extW.id, sx - 80, yMain, sx, yMain);

      const tAppW = findTrack('APP_W');
      const tP101 = findTrack('P101');
      const tM1 = findTrack('M1');
      const tL2 = findTrack('L2');
      const tP103 = findTrack('P103');
      const tS3 = findTrack('S3');
      const tP102 = findTrack('P102');
      const tAppE = findTrack('APP_E');

      if (tAppW) addSeg(tAppW.id, sx, yMain, sx + 65, yMain);
      if (tP101) {
        addSeg(tP101.id, sx + 65, yMain, sx + 125, yMain);
        const p101 = findPoint('101');
        if (p101) {
          points.push({
            id: p101.id,
            trackId: tP101.id,
            x: sx + 88,
            y: yMain,
            normalSeg: [sx + 70, yMain, sx + 125, yMain],
            reverseSeg: [sx + 75, yMain, sx + 125, yLoop],
          });
        }
      }
      if (tM1) addSeg(tM1.id, sx + 125, yMain, sx + 295, yMain);

      if (hasP103 && tL2 && tP103 && tS3) {
        addSeg(tL2.id, sx + 125, yLoop, sx + 245, yLoop);
        addSeg(tP103.id, sx + 245, yLoop, sx + 295, yLoop);
        addSeg(tS3.id, sx + 295, ySiding, sx + 385, ySiding);
        const p103 = findPoint('103');
        if (p103) {
          points.push({
            id: p103.id,
            trackId: tP103.id,
            x: sx + 265,
            y: yLoop,
            normalSeg: [sx + 245, yLoop, sx + 295, yLoop],
            reverseSeg: [sx + 255, yLoop, sx + 295, ySiding],
          });
        }
      } else if (tL2) {
        addSeg(tL2.id, sx + 125, yLoop, sx + 295, yLoop);
      }

      if (tP102) {
        addSeg(tP102.id, sx + 295, yMain, sx + 355, yMain);
        const p102 = findPoint('102');
        if (p102) {
          points.push({
            id: p102.id,
            trackId: tP102.id,
            x: sx + 330,
            y: yMain,
            normalSeg: [sx + 295, yMain, sx + 350, yMain],
            reverseSeg: [sx + 295, yLoop, sx + 345, yMain],
          });
        }
      }
      if (tAppE) addSeg(tAppE.id, sx + 355, yMain, sx + 420, yMain);

      // Interstation East block or external East block
      const eastBlk = network.interstation_blocks.find((b) => b.west_station === st.id);
      if (eastBlk && eastBlk.track_sections[0]) {
        addSeg(eastBlk.track_sections[0], sx + 420, yMain, sx + stationWidth + blockGap, yMain);
        blockLabels.push({ id: eastBlk.id, x: sx + stationWidth + blockGap / 2, y: yMain - 24 });
      } else {
        const extE = st.tracks.find((t) => t.id.includes('EXT_E') || t.id === 'TC_BLK_E');
        if (extE) addSeg(extE.id, sx + 420, yMain, sx + 500, yMain);
      }

      // Place signals at exact station boundaries
      const placeSig = (suffix: string, x: number, y: number) => {
        const s = findSig(suffix);
        if (s) signals.push({ id: s.id, x, y, direction: s.direction, type: s.type });
      };
      placeSig('H_W', sx + 60, yMain + 18);
      placeSig('E1', sx + 288, yMain + 18);
      placeSig('E2', hasP103 ? sx + 238 : sx + 288, yLoop + 18);
      placeSig('BLK_E_EXIT', sx + 416, yMain + 18);
      placeSig('BUF_S3', sx + 385, ySiding + 16);

      placeSig('H_E', sx + 360, yMain - 18);
      placeSig('W1', sx + 132, yMain - 18);
      placeSig('W2', sx + 132, yLoop - 18);
      placeSig('SH_S3', sx + 302, ySiding - 16);
      placeSig('BLK_W_EXIT', sx + 4, yMain - 18);
    });

    const totalWidth = marginX * 2 + network.stations.length * stationWidth + (network.stations.length - 1) * blockGap;
    return { segments, signals, points, stationBoxes, blockLabels, trackCoordMap, totalWidth, height: 270 };
  }, [network]);

  // Compute locked route & overlap track sets for color highlighting
  const { routeLockedTracks, overlapLockedTracks } = useMemo(() => {
    const mainSet = new Set<string>();
    const ovlSet = new Set<string>();
    for (const r of state.interlocking.active_routes) {
      r.main_tracks.forEach((t) => mainSet.add(t));
      r.overlap_tracks?.forEach((t) => ovlSet.add(t));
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

  const handleSignalClick = async (sigId: string) => {
    if (!nxEntry) {
      setNxEntry(sigId);
      return;
    }
    if (nxEntry === sigId) {
      setNxEntry(null);
      return;
    }
    const res = await api.callRoute(nxEntry, sigId, nxClass);
    onCommandFeedback(res);
    setNxEntry(null);
  };

  const handlePointClick = async (ptId: string) => {
    const cur = state.interlocking.points[ptId]?.position ?? 'NORMAL';
    const nextPos = cur === 'NORMAL' ? 'REVERSE' : 'NORMAL';
    const res = await api.throwPoint(ptId, nextPos);
    onCommandFeedback(res);
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-xl">
      {/* Mimic Header + NX Mode Selector */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Interactive SVG Mimic Panel (NX Entry-Exit)
          </h2>
          <div className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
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
            <div className="flex items-center gap-1.5 rounded bg-cyan-500/20 border border-cyan-400/50 px-2 py-0.5 text-xs text-cyan-200">
              <Crosshair className="h-3.5 w-3.5" />
              NX Entry: <span className="font-mono font-bold">{nxEntry}</span> → Click Exit Signal
              <button onClick={() => setNxEntry(null)} className="ml-1 text-slate-300 hover:text-white">
                ✕
              </button>
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-4 rounded bg-slate-600" /> Free</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-4 rounded bg-emerald-400" /> Route Locked</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-4 rounded bg-sky-400" /> Overlap</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-4 rounded bg-red-500" /> Occupied</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2 w-4 rounded bg-orange-500" /> TC Fault</span>
        </div>
      </div>

      {/* SVG Canvas */}
      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950">
        <svg viewBox={`0 0 ${layout.totalWidth} ${layout.height}`} className="w-full min-w-[1050px] select-none">
          {/* Station boundary boxes */}
          {layout.stationBoxes.map((sb) => (
            <g key={sb.id}>
              <rect
                x={sb.x}
                y={18}
                width={sb.w}
                height={layout.height - 28}
                rx={8}
                fill="#0f172a"
                fillOpacity={0.55}
                stroke="#1e293b"
                strokeDasharray="4 4"
              />
              <text x={sb.x + sb.w / 2} y={36} textAnchor="middle" fill="#94a3b8" fontSize={12} fontWeight="bold">
                {sb.id} — {sb.name} (Km {sb.km})
              </text>
            </g>
          ))}

          {/* Interstation Single-Track Block Direction Badges */}
          {layout.blockLabels.map((bl) => {
            const blk = state.interlocking.blocks[bl.id];
            const dir = blk?.direction_lock;
            const badgeColor = dir ? '#f59e0b' : '#334155';
            const label =
              dir === 'EASTBOUND' ? `${bl.id} ➔ EAST` : dir === 'WESTBOUND' ? `WEST ⬅ ${bl.id}` : `${bl.id} (FREE)`;
            return (
              <g key={bl.id}>
                <rect x={bl.x - 56} y={bl.y - 12} width={112} height={20} rx={4} fill="#0f172a" stroke={badgeColor} />
                <text x={bl.x} y={bl.y + 2} textAnchor="middle" fill={dir ? '#fcd34d' : '#94a3b8'} fontSize={10} fontFamily="monospace">
                  {label}
                </text>
              </g>
            );
          })}

          {/* Track Circuit Segments */}
          {layout.segments.map((seg) => {
            const style = trackColor(seg.id);
            return (
              <g key={seg.id}>
                <line
                  x1={seg.x1}
                  y1={seg.y1}
                  x2={seg.x2}
                  y2={seg.y2}
                  stroke={style.stroke}
                  strokeWidth={style.width}
                  strokeLinecap="round"
                  strokeDasharray={style.dashed ? '8 5' : undefined}
                  className={style.dashed ? 'animate-fault' : undefined}
                />
                {/* Show subtle track ID for platform & siding tracks */}
                {(seg.id.endsWith('M1') || seg.id.endsWith('L2') || seg.id.endsWith('S3')) && (
                  <text
                    x={(seg.x1 + seg.x2) / 2}
                    y={seg.y1 - 8}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize={9}
                    fontFamily="monospace"
                  >
                    {seg.id}
                  </text>
                )}
              </g>
            );
          })}

          {/* Turnout Blades (Clickable for Manual Throw) */}
          {layout.points.map((pt) => {
            const snap = state.interlocking.points[pt.id];
            const pos = snap?.position ?? 'NORMAL';
            const locked = (snap?.locked_by?.length ?? 0) > 0;
            const faulted = snap?.faulted ?? false;
            const tStyle = trackColor(pt.trackId);

            return (
              <g key={pt.id} onClick={() => handlePointClick(pt.id)} className="cursor-pointer">
                {/* Inactive branch */}
                <line
                  x1={pt.reverseSeg[0]}
                  y1={pt.reverseSeg[1]}
                  x2={pt.reverseSeg[2]}
                  y2={pt.reverseSeg[3]}
                  stroke={pos === 'REVERSE' ? (faulted ? '#f97316' : tStyle.stroke) : '#1e293b'}
                  strokeWidth={pos === 'REVERSE' ? 5 : 2.5}
                />
                <line
                  x1={pt.normalSeg[0]}
                  y1={pt.normalSeg[1]}
                  x2={pt.normalSeg[2]}
                  y2={pt.normalSeg[3]}
                  stroke={pos === 'NORMAL' ? (faulted ? '#f97316' : tStyle.stroke) : '#1e293b'}
                  strokeWidth={pos === 'NORMAL' ? 5 : 2.5}
                />
                {/* Point Pill Label */}
                <rect
                  x={pt.x - 24}
                  y={pt.y + 24}
                  width={48}
                  height={16}
                  rx={3}
                  fill={faulted ? '#7c2d12' : locked ? '#064e3b' : '#1e293b'}
                  stroke={faulted ? '#f97316' : locked ? '#34d399' : '#475569'}
                />
                <text
                  x={pt.x}
                  y={pt.y + 35}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize={8.5}
                  fontFamily="monospace"
                >
                  {pt.id.replace('P_', '')}:{pos === 'NORMAL' ? 'N' : pos === 'REVERSE' ? 'R' : '!'}
                </text>
              </g>
            );
          })}

          {/* Signals (Clickable for NX Entry-Exit) */}
          {layout.signals.map((sig) => {
            const snap = state.interlocking.signals[sig.id];
            const aspect: SignalAspect = snap?.aspect ?? 'RED';
            const isSelected = nxEntry === sig.id;
            const isFlankLocked = (snap?.locked_red_by?.length ?? 0) > 0;
            const isBoundary = sig.type === 'BLOCK_BOUNDARY' || sig.type === 'BUFFER';

            return (
              <g key={sig.id} onClick={() => handleSignalClick(sig.id)} className="cursor-pointer">
                {isSelected && (
                  <circle cx={sig.x} cy={sig.y} r={11} fill="none" stroke="#22d3ee" strokeWidth={2} />
                )}
                {isBoundary ? (
                  <rect
                    x={sig.x - 5}
                    y={sig.y - 5}
                    width={10}
                    height={10}
                    rx={2}
                    fill={isSelected ? '#22d3ee' : '#334155'}
                    stroke="#94a3b8"
                  />
                ) : (
                  <>
                    <circle
                      cx={sig.x}
                      cy={sig.y}
                      r={6.5}
                      fill={aspectFill(aspect)}
                      stroke={isFlankLocked ? '#f59e0b' : '#0f172a'}
                      strokeWidth={isFlankLocked ? 2 : 1.5}
                    />
                    {aspect === 'CALLING_ON' && <circle cx={sig.x} cy={sig.y} r={2} fill="#ffffff" />}
                  </>
                )}
                <text
                  x={sig.x}
                  y={sig.direction === 'EASTBOUND' ? sig.y + 15 : sig.y - 10}
                  textAnchor="middle"
                  fill={isSelected ? '#67e8f9' : '#94a3b8'}
                  fontSize={7.5}
                  fontFamily="monospace"
                >
                  {sig.id.replace('S_', '')}
                </text>
              </g>
            );
          })}

          {/* Live Animated Train Pills */}
          {state.trains
            .filter((tr) => tr.status !== 'SCHEDULED' && tr.status !== 'COMPLETED')
            .map((tr) => {
              const seg = layout.trackCoordMap[tr.current_track_id];
              if (!seg) return null;
              const trackLen =
                network.stations.flatMap((s) => s.tracks).find((t) => t.id === tr.current_track_id)?.length_m ?? 500;
              const frac = Math.max(0.08, Math.min(0.92, tr.track_offset_m / Math.max(1, trackLen)));
              const tx =
                tr.config.direction === 'EASTBOUND'
                  ? seg.x1 + frac * (seg.x2 - seg.x1)
                  : seg.x2 - frac * (seg.x2 - seg.x1);
              const ty = seg.y1 + frac * (seg.y2 - seg.y1);
              const isATP = tr.atp_emergency_brake || tr.status === 'ATP_EMERGENCY_HALT';
              const pillFill = isATP ? '#dc2626' : tr.config.train_type === 'FREIGHT' ? '#d97706' : '#2563eb';

              return (
                <g key={tr.config.id} transform={`translate(${tx}, ${ty - 14})`}>
                  <rect
                    x={-34}
                    y={-10}
                    width={68}
                    height={18}
                    rx={9}
                    fill={pillFill}
                    stroke="#ffffff"
                    strokeWidth={1.2}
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

      {/* Active Routes Strip with Cancel & Approach Locking Countdown */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase text-slate-400">
          Active Locked Routes ({state.interlocking.active_routes.length}):
        </span>
        {state.interlocking.active_routes.length === 0 && (
          <span className="text-xs text-slate-500">None — click any Entry & Exit signal above to set a route</span>
        )}
        {state.interlocking.active_routes.map((rt) => (
          <div
            key={rt.route_id}
            className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-1 text-xs"
          >
            <span className="font-mono text-emerald-300">{rt.route_id}</span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">{rt.status}</span>
            {rt.approach_timer_remaining > 0 && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                Approach Lock: {Math.ceil(rt.approach_timer_remaining)}s
              </span>
            )}
            {rt.overlap_timer_remaining > 0 && (
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                Ovl: {Math.ceil(rt.overlap_timer_remaining)}s
              </span>
            )}
            <button
              onClick={async () => onCommandFeedback(await api.cancelRoute(rt.route_id))}
              className="text-red-400 hover:text-red-300"
              title="Cancel Route (triggers Approach Lock if occupied)"
            >
              <XCircle className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
};