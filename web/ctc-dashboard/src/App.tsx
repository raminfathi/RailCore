import React, { useEffect, useState } from 'react';
import { AIOptimizeResponse, api, IXL_WS_URL } from './api/client';
import { CommandResult, ControlTable, Network, SimulatorSnapshot } from './types/railcore';
import { TopControlBar } from './components/TopControlBar';
import { MimicPanel } from './components/MimicPanel';
import { MareyGraph } from './components/MareyGraph';
import { ControlTableViewer } from './components/ControlTableViewer';
import { TechnicianTerminal } from './components/TechnicianTerminal';
import { AIAdvisorPanel } from './components/AIAdvisorPanel';
import { CabDMIPanel } from './components/CabDMIPanel';

export default function App() {
  const [network, setNetwork] = useState<Network | null>(null);
  const [controlTable, setControlTable] = useState<ControlTable | null>(null);
  const [simState, setSimState] = useState<SimulatorSnapshot | null>(null);
  const [aiResult, setAiResult] = useState<AIOptimizeResponse | null>(null);
  const [selectedTrainId, setSelectedTrainId] = useState<string>('EXP-101');
  const [wsConnected, setWsConnected] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  const showToast = (msg: string, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 4500);
  };

  const handleCommandFeedback = (res: CommandResult) => {
    const label = res.accepted ? `ACCEPTED: ${res.message}` : `VITAL REJECTED [${res.code}]: ${res.message}`;
    showToast(label, res.accepted);
  };

  useEffect(() => {
    const loadStatic = async () => {
      try {
        const [net, ct, st] = await Promise.all([api.getNetwork(), api.getControlTable(), api.getState()]);
        setNetwork(net);
        setControlTable(ct);
        setSimState(st);
      } catch {
        showToast('Cannot connect to Go IXL Server on port 8080', false);
      }
    };
    loadStatic();
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let alive = true;

    const connect = () => {
      ws = new WebSocket(IXL_WS_URL);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (evt) => {
        try {
          setSimState(JSON.parse(evt.data) as SimulatorSnapshot);
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (alive) retryTimer = window.setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      alive = false;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopControlBar state={simState} wsConnected={wsConnected} networkId={network?.network_id ?? ''} />

      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 max-w-md rounded-lg border px-4 py-2.5 text-xs font-mono shadow-2xl ${
            toast.ok ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-200' : 'border-red-500/60 bg-red-950/95 text-red-200'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {!network || !controlTable || !simState ? (
        <div className="flex h-[70vh] flex-col items-center justify-center gap-3 text-slate-400">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
          <p className="text-sm font-mono">Connecting to RailCore Vital IXL Server (port 8080)...</p>
        </div>
      ) : (
        <main className="mx-auto flex max-w-[1640px] flex-col gap-3 p-3">
          <MimicPanel
            network={network}
            state={simState}
            selectedTrainId={selectedTrainId}
            onSelectTrain={setSelectedTrainId}
            onCommandFeedback={handleCommandFeedback}
          />

          <AIAdvisorPanel network={network} state={simState} aiResult={aiResult} onResult={setAiResult} onNotify={showToast} />

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <MareyGraph network={network} state={simState} aiResult={aiResult} />
            <div className="flex flex-col gap-3">
              <CabDMIPanel state={simState} selectedTrainId={selectedTrainId} onSelectTrain={setSelectedTrainId} />
              <TechnicianTerminal network={network} state={simState} onNotify={showToast} />
            </div>
          </div>

          <ControlTableViewer controlTable={controlTable} state={simState} onCommandFeedback={handleCommandFeedback} />
        </main>
      )}
    </div>
  );
}