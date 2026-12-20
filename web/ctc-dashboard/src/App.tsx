import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutDashboard, Globe, TrainFront, Maximize2, Activity, Table2 } from 'lucide-react';
import { AIOptimizeResponse, api, IXL_WS_URL } from './api/client';
import { CommandResult, ControlTable, Network, SimulatorSnapshot } from './types/railcore';
import { TopControlBar } from './components/TopControlBar';
import { MimicPanel } from './components/MimicPanel';
import { MareyGraph } from './components/MareyGraph';
import { ControlTableViewer } from './components/ControlTableViewer';
import { TechnicianTerminal } from './components/TechnicianTerminal';
import { AIAdvisorPanel } from './components/AIAdvisorPanel';
import { CabDMIPanel } from './components/CabDMIPanel';
import { NationalIranMap } from './components/NationalIranMap';
import { StationTrainManager } from './components/StationTrainManager';

type WorkspaceTab = 'OVERVIEW' | 'NATIONAL_MAP' | 'MANAGER' | 'MIMIC_FULL' | 'MAREY_FULL' | 'TABLE_FULL';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('OVERVIEW');
  const [network, setNetwork] = useState<Network | null>(null);
  const [controlTable, setControlTable] = useState<ControlTable | null>(null);
  const [simState, setSimState] = useState<SimulatorSnapshot | null>(null);
  const [aiResult, setAiResult] = useState<AIOptimizeResponse | null>(null);
  const [selectedTrainId, setSelectedTrainId] = useState<string>('EXP-101');
  const [wsConnected, setWsConnected] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const lastNetVersion = useRef<number>(-1);

  const showToast = useCallback((msg: string, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 4500);
  }, []);

  const loadStaticTopology = useCallback(async () => {
    try {
      const [net, ct, st] = await Promise.all([api.getNetwork(), api.getControlTable(), api.getState()]);
      setNetwork(net);
      setControlTable(ct);
      setSimState(st);
      lastNetVersion.current = st.network_version ?? 0;
    } catch {
      showToast('Cannot connect to Go IXL Server on port 8080', false);
    }
  }, [showToast]);

  useEffect(() => {
    loadStaticTopology();
  }, [loadStaticTopology]);

  // Auto-reconnecting live WebSocket stream + instant sync on network hot-reload!
  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let alive = true;

    const connect = () => {
      ws = new WebSocket(IXL_WS_URL);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (evt) => {
        try {
          const snap = JSON.parse(evt.data) as SimulatorSnapshot;
          setSimState(snap);
          if (snap.network_version !== undefined && lastNetVersion.current !== -1 && snap.network_version !== lastNetVersion.current) {
            lastNetVersion.current = snap.network_version;
            loadStaticTopology();
          }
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
  }, [loadStaticTopology]);

  const handleCommandFeedback = (res: CommandResult) => {
    const label = res.accepted ? `ACCEPTED: ${res.message}` : `VITAL REJECTED [${res.code}]: ${res.message}`;
    showToast(label, res.accepted);
  };

  const handleCorridorLoaded = async (networkId: string, routeCount: number) => {
    setAiResult(null);
    await loadStaticTopology();
    showToast(`Hot-Loaded '${networkId}' (${routeCount} Vital routes compiled!)`, true);
    setActiveTab('OVERVIEW');
  };

  const tabs: { id: WorkspaceTab; label: string; icon: React.ReactNode }[] = [
    { id: 'OVERVIEW', label: 'OCC Overview', icon: <LayoutDashboard className="h-3.5 w-3.5" /> },
    { id: 'NATIONAL_MAP', label: 'Iran National Map', icon: <Globe className="h-3.5 w-3.5" /> },
    { id: 'MANAGER', label: 'Stations & Fleet', icon: <TrainFront className="h-3.5 w-3.5" /> },
    { id: 'MIMIC_FULL', label: 'Mimic Fullscreen', icon: <Maximize2 className="h-3.5 w-3.5" /> },
    { id: 'MAREY_FULL', label: 'Marey & Timetable', icon: <Activity className="h-3.5 w-3.5" /> },
    { id: 'TABLE_FULL', label: 'Control Table', icon: <Table2 className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopControlBar state={simState} wsConnected={wsConnected} networkId={network?.network_id ?? ''} />

      {/* Multi-Screen Workspace Navigation Bar */}
      <nav className="flex flex-wrap items-center gap-1.5 border-b border-slate-800 bg-slate-900/70 px-4 py-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === t.id
                ? 'bg-cyan-600 text-white shadow'
                : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>

      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 max-w-md rounded-lg border px-4 py-2.5 font-mono text-xs shadow-2xl ${
            toast.ok ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-200' : 'border-red-500/60 bg-red-950/95 text-red-200'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {!network || !controlTable || !simState ? (
        <div className="flex h-[70vh] flex-col items-center justify-center gap-3 text-slate-400">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
          <p className="font-mono text-sm">Connecting to RailCore Vital IXL Server (port 8080)...</p>
        </div>
      ) : (
        <main className="mx-auto flex max-w-[1720px] flex-col gap-3 p-3">
          {activeTab === 'NATIONAL_MAP' && (
            <NationalIranMap
              activeNetworkId={network.network_id}
              onCorridorLoaded={handleCorridorLoaded}
              onNotify={showToast}
            />
          )}

          {activeTab === 'MANAGER' && (
            <StationTrainManager
              network={network}
              state={simState}
              onCorridorLoaded={handleCorridorLoaded}
              onNotify={showToast}
            />
          )}

          {activeTab === 'MIMIC_FULL' && (
            <div className="flex flex-col gap-3">
              <MimicPanel
                network={network}
                state={simState}
                selectedTrainId={selectedTrainId}
                onSelectTrain={setSelectedTrainId}
                onCommandFeedback={handleCommandFeedback}
              />
              <CabDMIPanel state={simState} selectedTrainId={selectedTrainId} onSelectTrain={setSelectedTrainId} />
            </div>
          )}

          {activeTab === 'MAREY_FULL' && (
            <div className="flex flex-col gap-3">
              <MareyGraph network={network} state={simState} aiResult={aiResult} />
              <AIAdvisorPanel network={network} state={simState} aiResult={aiResult} onResult={setAiResult} onNotify={showToast} />
            </div>
          )}

          {activeTab === 'TABLE_FULL' && (
            <ControlTableViewer controlTable={controlTable} state={simState} onCommandFeedback={handleCommandFeedback} />
          )}

          {activeTab === 'OVERVIEW' && (
            <>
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
            </>
          )}
        </main>
      )}
    </div>
  );
}