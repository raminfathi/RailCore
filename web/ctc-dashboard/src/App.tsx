import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutDashboard, Globe, TrainFront, Maximize2, Activity, Table2, Brain, History, ShieldCheck } from 'lucide-react';
import { AIOptimizeResponse, api, AuthRole, getStoredRole, IXL_WS_URL } from './api/client';
import { CommandResult, ControlTable, Network, SimulatorSnapshot } from './types/railcore';
import { useI18n } from './i18n/I18nContext';
import { TopControlBar } from './components/TopControlBar';
import { MimicPanel } from './components/MimicPanel';
import { MareyGraph } from './components/MareyGraph';
import { ControlTableViewer } from './components/ControlTableViewer';
import { TechnicianTerminal } from './components/TechnicianTerminal';
import { AIAdvisorPanel } from './components/AIAdvisorPanel';
import { CabDMIPanel } from './components/CabDMIPanel';
import { NationalIranMap } from './components/NationalIranMap';
import { StationTrainManager } from './components/StationTrainManager';
import { AILabWorkspace } from './components/AILabWorkspace';
import { ReplayBar } from './components/ReplayBar';
import { AuditLogPanel } from './components/AuditLogPanel';

type WorkspaceTab = 'OVERVIEW' | 'NATIONAL_MAP' | 'AI_LAB' | 'MANAGER' | 'MIMIC_FULL' | 'MAREY_FULL' | 'TABLE_FULL' | 'AUDIT_LOG';

export default function App() {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('OVERVIEW');
  const [operatorRole, setOperatorRole] = useState<AuthRole>(() => getStoredRole());
  const [network, setNetwork] = useState<Network | null>(null);
  const [controlTable, setControlTable] = useState<ControlTable | null>(null);
  const [simState, setSimState] = useState<SimulatorSnapshot | null>(null);
  const [replayMode, setReplayMode] = useState(false);
  const [replayFrame, setReplayFrame] = useState<SimulatorSnapshot | null>(null);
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
      showToast(t('toastIxlError'), false);
    }
  }, [showToast, t]);

  useEffect(() => {
    loadStaticTopology();
  }, [loadStaticTopology]);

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

  const displayedState: SimulatorSnapshot | null =
    replayMode && replayFrame && simState
      ? { ...replayFrame, marey_history: simState.marey_history }
      : simState;

  const handleCommandFeedback = (res: CommandResult) => {
    const label = res.accepted
      ? `${t('toastAccepted')}: ${res.message}`
      : `${t('toastRejected')} [${res.code}]: ${res.message}`;
    showToast(label, res.accepted);
  };

  const handleCorridorLoaded = async (networkId: string, routeCount: number) => {
    setAiResult(null);
    setReplayMode(false);
    setReplayFrame(null);
    await loadStaticTopology();
    showToast(`${t('toastHotLoaded')} '${networkId}' (${routeCount} ${t('ctRoutes')})`, true);
    setActiveTab('OVERVIEW');
  };

  const handleRoleChange = async (newRole: AuthRole) => {
    const res = await api.switchRoleSession(newRole);
    setOperatorRole(res.principal.role);
    showToast(`${t('roleLabel')}: ${res.principal.role}`, true);
  };

  const tabs: { id: WorkspaceTab; label: string; icon: React.ReactNode }[] = [
    { id: 'OVERVIEW', label: t('tabOverview'), icon: <LayoutDashboard className="h-3.5 w-3.5" /> },
    { id: 'NATIONAL_MAP', label: t('tabNational'), icon: <Globe className="h-3.5 w-3.5" /> },
    { id: 'AI_LAB', label: t('tabAiLab'), icon: <Brain className="h-3.5 w-3.5" /> },
    { id: 'MANAGER', label: t('tabManager'), icon: <TrainFront className="h-3.5 w-3.5" /> },
    { id: 'MIMIC_FULL', label: t('tabMimicFull'), icon: <Maximize2 className="h-3.5 w-3.5" /> },
    { id: 'MAREY_FULL', label: t('tabMareyFull'), icon: <Activity className="h-3.5 w-3.5" /> },
    { id: 'TABLE_FULL', label: t('tabTableFull'), icon: <Table2 className="h-3.5 w-3.5" /> },
    { id: 'AUDIT_LOG', label: t('tabAuditLog'), icon: <ShieldCheck className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopControlBar
        state={displayedState}
        wsConnected={wsConnected}
        networkId={network?.network_id ?? ''}
        role={operatorRole}
        onRoleChange={handleRoleChange}
        onNotify={showToast}
      />

      <nav className="flex flex-wrap items-center gap-1.5 border-b border-slate-800 bg-slate-900/70 px-4 py-1.5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === tab.id
                ? tab.id === 'AI_LAB'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'bg-cyan-600 text-white shadow'
                : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}

        <button
          onClick={() => setReplayMode((v) => !v)}
          className={`ms-auto flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-bold transition ${
            replayMode
              ? 'border-amber-400 bg-amber-600 text-white'
              : 'border-amber-500/40 bg-amber-950/40 text-amber-300 hover:bg-amber-900/50'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          {replayMode ? t('exitReplay') : t('blackBoxReplay')}
        </button>
      </nav>

      <ReplayBar
        active={replayMode}
        onFrameLoaded={setReplayFrame}
        onClose={() => {
          setReplayMode(false);
          setReplayFrame(null);
        }}
      />

      {toast && (
        <div
          dir="ltr"
          className={`fixed bottom-4 right-4 z-50 max-w-md rounded-lg border px-4 py-2.5 font-mono text-xs shadow-2xl ${
            toast.ok ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-200' : 'border-red-500/60 bg-red-950/95 text-red-200'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {!network || !controlTable || !displayedState ? (
        <div className="flex h-[70vh] flex-col items-center justify-center gap-3 text-slate-400">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
          <p className="text-sm">{t('connecting')}</p>
        </div>
      ) : (
        <main className="mx-auto flex max-w-[1720px] flex-col gap-3 p-3">
          {activeTab === 'NATIONAL_MAP' && (
            <NationalIranMap activeNetworkId={network.network_id} onCorridorLoaded={handleCorridorLoaded} onNotify={showToast} />
          )}
          {activeTab === 'AI_LAB' && <AILabWorkspace network={network} onNotify={showToast} />}
          {activeTab === 'MANAGER' && (
            <StationTrainManager network={network} state={displayedState} onCorridorLoaded={handleCorridorLoaded} onNotify={showToast} />
          )}
          {activeTab === 'MIMIC_FULL' && (
            <div className="flex flex-col gap-3">
              <MimicPanel network={network} state={displayedState} selectedTrainId={selectedTrainId} onSelectTrain={setSelectedTrainId} onCommandFeedback={handleCommandFeedback} />
              <CabDMIPanel state={displayedState} selectedTrainId={selectedTrainId} onSelectTrain={setSelectedTrainId} />
            </div>
          )}
          {activeTab === 'MAREY_FULL' && (
            <div className="flex flex-col gap-3">
              <MareyGraph network={network} state={displayedState} aiResult={aiResult} />
              <AIAdvisorPanel network={network} state={displayedState} aiResult={aiResult} onResult={setAiResult} onNotify={showToast} />
            </div>
          )}
          {activeTab === 'TABLE_FULL' && (
            <ControlTableViewer controlTable={controlTable} state={displayedState} onCommandFeedback={handleCommandFeedback} />
          )}
          {activeTab === 'AUDIT_LOG' && <AuditLogPanel onNotify={showToast} />}
          {activeTab === 'OVERVIEW' && (
            <>
              <MimicPanel network={network} state={displayedState} selectedTrainId={selectedTrainId} onSelectTrain={setSelectedTrainId} onCommandFeedback={handleCommandFeedback} />
              <AIAdvisorPanel network={network} state={displayedState} aiResult={aiResult} onResult={setAiResult} onNotify={showToast} />
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <MareyGraph network={network} state={displayedState} aiResult={aiResult} />
                <div className="flex flex-col gap-3">
                  <CabDMIPanel state={displayedState} selectedTrainId={selectedTrainId} onSelectTrain={setSelectedTrainId} />
                  <TechnicianTerminal network={network} state={displayedState} onNotify={showToast} />
                </div>
              </div>
              <ControlTableViewer controlTable={controlTable} state={displayedState} onCommandFeedback={handleCommandFeedback} />
            </>
          )}
        </main>
      )}
    </div>
  );
}