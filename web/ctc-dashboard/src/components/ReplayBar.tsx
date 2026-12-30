import React, { useEffect, useState } from 'react';
import { History, Play, Pause, SkipBack, SkipForward, Download, Radio } from 'lucide-react';
import { IXL_HTTP_BASE, fetchJSON } from '../api/client';
import { useI18n } from '../i18n/I18nContext';
import { SimulatorSnapshot } from '../types/railcore';

interface FrameSummary {
  index: number;
  sim_time_sec: number;
  active_routes: number;
  fault_count: number;
  spad_count: number;
}

interface RecorderStatus {
  frame_count: number;
  min_time_sec: number;
  max_time_sec: number;
  summaries: FrameSummary[];
}

interface Props {
  active: boolean;
  onFrameLoaded: (frame: SimulatorSnapshot | null) => void;
  onClose: () => void;
}

export const ReplayBar: React.FC<Props> = ({ active, onFrameLoaded, onClose }) => {
  const { t } = useI18n();
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  const loadFrame = async (targetIdx: number) => {
    try {
      const frame = await fetchJSON<SimulatorSnapshot>(`${IXL_HTTP_BASE}/recorder/frame/${targetIdx}`);
      setIdx(targetIdx);
      onFrameLoaded(frame);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!active) {
      setPlaying(false);
      onFrameLoaded(null);
      return;
    }
    fetchJSON<RecorderStatus>(`${IXL_HTTP_BASE}/recorder/status`)
      .then((st) => {
        setStatus(st);
        const startIdx = Math.max(0, st.frame_count - 1);
        loadFrame(startIdx);
      })
      .catch(() => {});
  }, [active]);

  useEffect(() => {
    if (!active || !playing || !status || status.frame_count <= 1) return;
    const timer = window.setInterval(() => {
      setIdx((cur) => {
        const next = cur + 1;
        if (next >= status.frame_count) {
          setPlaying(false);
          return cur;
        }
        loadFrame(next);
        return next;
      });
    }, 350);
    return () => clearInterval(timer);
  }, [active, playing, status]);

  if (!active || !status) return null;

  const curSummary = status.summaries[idx];
  const mins = Math.floor((curSummary?.sim_time_sec ?? 0) / 60);
  const secs = Math.floor((curSummary?.sim_time_sec ?? 0) % 60);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/40 bg-amber-950/50 px-4 py-2 text-xs">
      <div className="flex items-center gap-2 font-mono text-amber-200">
        <History className="h-4 w-4 text-amber-400" />
        <strong>{t('replayMode')}</strong>
        <span className="rounded bg-slate-950 px-2 py-0.5 text-amber-300">
          {t('replayFrame')} {idx + 1}/{status.frame_count} • T+{String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
        </span>
        {curSummary && curSummary.fault_count > 0 && (
          <span className="rounded bg-red-600/30 border border-red-500 px-1.5 py-0.5 text-[10px] text-red-200">
            {t('replayFaults')}: {curSummary.fault_count}
          </span>
        )}
      </div>

      {/* Interactive Timeline Scrubber with Fault Markers */}
      <div className="flex flex-1 items-center gap-2 min-w-[240px]">
        <button onClick={() => loadFrame(Math.max(0, idx - 1))} className="rounded bg-slate-800 p-1 hover:bg-slate-700">
          <SkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setPlaying((p) => !p)}
          className="rounded bg-amber-600 px-2.5 py-1 font-bold text-white hover:bg-amber-500 flex items-center gap-1"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {playing ? t('replayPause') : t('replayPlay')}
        </button>
        <button onClick={() => loadFrame(Math.min(status.frame_count - 1, idx + 1))} className="rounded bg-slate-800 p-1 hover:bg-slate-700">
          <SkipForward className="h-3.5 w-3.5" />
        </button>

        <div dir="ltr" className="relative flex-1">
          <input
            type="range"
            min={0}
            max={Math.max(0, status.frame_count - 1)}
            value={idx}
            onChange={(e) => {
              setPlaying(false);
              loadFrame(Number(e.target.value));
            }}
            className="w-full accent-amber-400 cursor-pointer"
          />
          {/* Accurate timeline-positioned red incident markers where Faults or SPAD occurred */}
          <div className="pointer-events-none relative h-2 w-full">
            {status.summaries.map((s) =>
              s.fault_count > 0 || s.spad_count > 0 ? (
                <span
                  key={s.index}
                  style={{ left: `${(s.index / Math.max(1, status.frame_count - 1)) * 100}%` }}
                  className="absolute top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-red-500"
                  title={`Incident @ T+${Math.round(s.sim_time_sec)}s`}
                />
              ) : null,
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <a
          href={`${IXL_HTTP_BASE}/recorder/export.jsonl`}
          className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-cyan-300 hover:bg-slate-700"
        >
          <Download className="h-3.5 w-3.5" /> {t('replayExport')}
        </a>
        <button
          onClick={onClose}
          className="flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 font-bold text-white hover:bg-emerald-500"
        >
          <Radio className="h-3.5 w-3.5" /> {t('replayReturnLive')}
        </button>
      </div>
    </div>
  );
};