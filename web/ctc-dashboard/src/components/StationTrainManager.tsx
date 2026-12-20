import React, { useEffect, useState } from 'react';
import { PlusCircle, Trash2, Download, TrainFront, Building2, Rocket, Eye, CheckCircle2, Save, FolderOpen } from 'lucide-react';
import { aiApi, api, SavedScenarioMeta } from '../api/client';
import { useI18n } from '../i18n/I18nContext';
import { Direction, Network, SimulatorSnapshot } from '../types/railcore';

interface Props {
  network: Network;
  state: SimulatorSnapshot;
  onCorridorLoaded: (networkId: string, routeCount: number) => void;
  onNotify: (msg: string, ok?: boolean) => void;
}

interface CustomStationRow {
  id: string;
  code: string;
  name: string;
  km_position: number;
  passing_tracks: 2 | 3;
  platform_length_m: number;
  max_speed_main_kmh: number;
  max_speed_loop_kmh: number;
}

interface AutoSignalingPreview {
  network: Network;
  audit: {
    total_stations: number;
    total_tracks: number;
    total_points: number;
    total_signals: number;
    total_blocks: number;
    graph_is_connected: boolean;
    dc_tc_limit_warnings: string[];
    capacity_summary: {
      service_braking_distance_m: number;
      recommended_system: string;
      sighting_distance_m: number;
    };
  };
}

export const StationTrainManager: React.FC<Props> = ({ network, state, onCorridorLoaded, onNotify }) => {
  const { lang, t } = useI18n();
  const fa = lang === 'fa';

  const [savedScenarios, setSavedScenarios] = useState<SavedScenarioMeta[]>([]);
  const [saveName, setSaveName] = useState('');
  const [savingScenario, setSavingScenario] = useState(false);

  const refreshScenarios = async () => {
    try {
      const res = await api.listScenarios();
      setSavedScenarios(res.scenarios ?? []);
    } catch {
      // ignore if offline
    }
  };

  useEffect(() => {
    refreshScenarios();
  }, []);

  const handleSaveCurrentScenario = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawName = saveName.trim() || network.network_id;
    const safeId = rawName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || `scenario-${Date.now()}`;
    setSavingScenario(true);
    try {
      const meta = await api.saveScenario(safeId, rawName, `${network.stations.length} stations, ${state.trains.length} trains`);
      onNotify(`${t('saveScenarioBtn')}: ${meta.name} (${meta.id})`, true);
      setSaveName('');
      await refreshScenarios();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save scenario failed', false);
    } finally {
      setSavingScenario(false);
    }
  };

  const handleLoadSaved = async (id: string) => {
    try {
      const res = await api.loadScenario(id);
      onCorridorLoaded(res.network_id, res.routes_compiled);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Load scenario failed', false);
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await api.deleteScenario(id);
      await refreshScenarios();
      onNotify(`Deleted scenario '${id}'`, true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete scenario failed', false);
    }
  };

  const [trId, setTrId] = useState('EXP-305');
  const [trName, setTrName] = useState('Express 305');
  const [trType, setTrType] = useState<'PASSENGER' | 'FREIGHT'>('PASSENGER');
  const [trDir, setTrDir] = useState<Direction>('EASTBOUND');
  const [trSpeed, setTrSpeed] = useState(120);
  const [trLen, setTrLen] = useState(300);

  const [corridorId, setCorridorId] = useState('custom-corridor-01');
  const [sigMode, setSigMode] = useState<'AUTO' | 'THREE_ASPECT' | 'FOUR_ASPECT'>('AUTO');
  const [targetHeadway, setTargetHeadway] = useState(180);
  const [stations, setStations] = useState<CustomStationRow[]>([
    { id: 'ST_1', code: 'S1', name: 'West Terminal', km_position: 0, passing_tracks: 2, platform_length_m: 650, max_speed_main_kmh: 120, max_speed_loop_kmh: 40 },
    { id: 'ST_2', code: 'S2', name: 'Central Passing Loop', km_position: 10, passing_tracks: 3, platform_length_m: 700, max_speed_main_kmh: 140, max_speed_loop_kmh: 40 },
    { id: 'ST_3', code: 'S3', name: 'East Junction', km_position: 20, passing_tracks: 3, platform_length_m: 650, max_speed_main_kmh: 120, max_speed_loop_kmh: 40 },
  ]);
  const [preview, setPreview] = useState<AutoSignalingPreview | null>(null);
  const [building, setBuilding] = useState(false);

  const handleAddTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.addTrain({
        id: trId.trim(),
        name: trName.trim() || trId.trim(),
        train_type: trType,
        direction: trDir,
        max_speed_kmh: Number(trSpeed),
        length_m: Number(trLen),
        spawn_time_sec: Math.round(state.sim_time_sec + 5),
      });
      onNotify(`Spawned train ${trId} into live corridor!`, true);
      setTrId(`EXP-${Math.floor(400 + Math.random() * 500)}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Add Train failed', false);
    }
  };

  const addStationRow = () => {
    const n = stations.length + 1;
    const lastKm = stations[stations.length - 1]?.km_position ?? 0;
    setStations([
      ...stations,
      { id: `ST_${n}`, code: `S${n}`, name: `Station ${n}`, km_position: lastKm + 10, passing_tracks: 3, platform_length_m: 650, max_speed_main_kmh: 120, max_speed_loop_kmh: 40 },
    ]);
  };

  const buildBlueprint = () => {
    const segments = stations.slice(0, -1).map((st, idx) => {
      const nxt = stations[idx + 1];
      return {
        id: `BLK_${st.code}_${nxt.code}`,
        west_station: st.id,
        east_station: nxt.id,
        length_m: Math.max(3000, Math.abs(nxt.km_position - st.km_position) * 850),
        single_track: true,
        max_speed_kmh: Math.min(st.max_speed_main_kmh, nxt.max_speed_main_kmh),
      };
    });
    return {
      network_id: corridorId.trim() || 'custom-corridor',
      line_type: 'MAINLINE',
      signaling_system: sigMode,
      target_headway_sec: targetHeadway,
      braking_rate_ms2: 0.55,
      train_length_m: 350,
      default_approach_timer_sec: 60,
      stations: stations.map((s) => ({
        ...s,
        has_siding_trap: s.passing_tracks === 3,
        point_zone_length_m: 200,
      })),
      segments,
    };
  };

  const runPreview = async () => {
    if (stations.length < 2) return onNotify('Add at least 2 stations', false);
    setBuilding(true);
    try {
      const gen = (await aiApi.generateCustomCorridor(buildBlueprint())) as unknown as {
        railcore_network: Network;
        audit: AutoSignalingPreview['audit'];
      };
      setPreview({ network: gen.railcore_network, audit: gen.audit });
      onNotify(
        `Auto-Signaling generated ${gen.audit.total_signals} signals & ${gen.audit.total_tracks} tracks (SBD=${gen.audit.capacity_summary.service_braking_distance_m}m)!`,
        true,
      );
    } catch {
      onNotify('Auto-Signaling preview failed. Ensure Python (8000) is running.', false);
    } finally {
      setBuilding(false);
    }
  };

  const compileAndLoadCustom = async () => {
    if (stations.length < 2) return onNotify('Add at least 2 stations', false);
    setBuilding(true);
    try {
      let netToLoad = preview?.network;
      if (!netToLoad) {
        const gen = await aiApi.generateCustomCorridor(buildBlueprint());
        netToLoad = gen.railcore_network;
      }
      const reload = await api.reloadNetwork(netToLoad);
      onCorridorLoaded(reload.network_id, reload.routes_compiled);
    } catch {
      onNotify('Compile & Hot-Load failed. Ensure Python (8000) & Go (8080) are running.', false);
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Left (5 cols): Live Train & Timetable Manager */}
      <section className="xl:col-span-5 rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrainFront className="h-4 w-4 text-cyan-400" />
            <h2 className="text-xs font-bold tracking-wider text-white">
              {fa ? `مدیریت زنده قطارها و برنامه حرکت (${state.trains.length} قطار)` : `Live Train & Timetable Manager (${state.trains.length} Trains)`}
            </h2>
          </div>
          <div className="flex gap-1.5">
            <a href={api.controlTableCsvUrl} className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-emerald-300 hover:bg-slate-700">
              <Download className="h-3 w-3" /> {fa ? 'جدول کنترل CSV' : 'Control Table CSV'}
            </a>
            <a href={api.railmlXmlUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-cyan-300 hover:bg-slate-700">
              <Download className="h-3 w-3" /> railML 3.2
            </a>
          </div>
        </div>

        <form onSubmit={handleAddTrain} className="mb-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 sm:grid-cols-3">
          <input dir="ltr" value={trId} onChange={(e) => setTrId(e.target.value)} placeholder="ID" className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs" required />
          <input value={trName} onChange={(e) => setTrName(e.target.value)} placeholder={fa ? 'نام قطار' : 'Name'} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs" />
          <select value={trType} onChange={(e) => setTrType(e.target.value as 'PASSENGER' | 'FREIGHT')} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs">
            <option value="PASSENGER">{fa ? 'مسافری' : 'PASSENGER'}</option>
            <option value="FREIGHT">{fa ? 'باری' : 'FREIGHT'}</option>
          </select>
          <select value={trDir} onChange={(e) => setTrDir(e.target.value as Direction)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs">
            <option value="EASTBOUND">{fa ? 'شرق‌رو (➔)' : 'EASTBOUND (➔)'}</option>
            <option value="WESTBOUND">{fa ? 'غرب‌رو (⬅)' : 'WESTBOUND (⬅)'}</option>
          </select>
          <input dir="ltr" type="number" value={trSpeed} onChange={(e) => setTrSpeed(Number(e.target.value))} min={40} max={200} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs" title="Max Speed km/h" />
          <button type="submit" className="flex items-center justify-center gap-1 rounded bg-emerald-600 px-2 py-1 text-xs font-bold text-white hover:bg-emerald-500">
            <PlusCircle className="h-3.5 w-3.5" /> {fa ? 'افزودن قطار' : 'Spawn Train'}
          </button>
        </form>

        <div className="max-h-80 overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-start font-mono text-[11px]">
            <thead className="sticky top-0 bg-slate-950 font-sans text-slate-400">
              <tr>
                <th className="px-2 py-1.5">{fa ? 'قطار' : 'Train'}</th>
                <th className="px-2 py-1.5">{fa ? 'جهت' : 'Dir'}</th>
                <th className="px-2 py-1.5">{fa ? 'مدار خط' : 'Track'}</th>
                <th className="px-2 py-1.5">{fa ? 'سرعت' : 'Speed'}</th>
                <th className="px-2 py-1.5">{fa ? 'وضعیت' : 'Status'}</th>
                <th className="px-2 py-1.5 text-end">{fa ? 'حذف' : 'Del'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {state.trains.map((tr) => (
                <tr key={tr.config.id} className="hover:bg-slate-800/40">
                  <td dir="ltr" className="px-2 py-1.5 font-bold text-cyan-300">{tr.config.id}</td>
                  <td dir="ltr" className="px-2 py-1.5 text-slate-300">{tr.config.direction === 'EASTBOUND' ? '➔' : '⬅'}</td>
                  <td dir="ltr" className="px-2 py-1.5 text-slate-300">{tr.current_track_id}</td>
                  <td dir="ltr" className="px-2 py-1.5 text-white">{Math.round(tr.speed_kmh)}</td>
                  <td dir="ltr" className="px-2 py-1.5 text-emerald-300">{tr.status}</td>
                  <td className="px-2 py-1.5 text-end">
                    <button onClick={async () => { await api.removeTrain(tr.config.id); onNotify(`Removed ${tr.config.id}`, true); }} className="text-red-400 hover:text-red-300">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Right (7 cols): Full Station Structure & Auto-Signaling CAD Designer */}
      <section className="xl:col-span-7 rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-amber-400" />
            <h2 className="text-xs font-bold tracking-wider text-white">
              {fa ? 'طراح ساختار ایستگاه‌ها + موتور چیدمان خودکار سیگنال و جدول کنترل' : 'Station Structure Designer + Auto-Signaling & Control Table Compiler'}
            </h2>
          </div>
          <span className="font-mono text-[11px] text-slate-400">{fa ? `فعال: ${network.stations.length} ایستگاه` : `Live: ${network.stations.length} Stations`}</span>
        </div>

        {/* Corridor Global Parameters */}
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <input dir="ltr" value={corridorId} onChange={(e) => { setCorridorId(e.target.value); setPreview(null); }} className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-white" placeholder="Corridor ID" />
          <select value={sigMode} onChange={(e) => { setSigMode(e.target.value as 'AUTO' | 'THREE_ASPECT' | 'FOUR_ASPECT'); setPreview(null); }} className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-emerald-300">
            <option value="AUTO">{fa ? 'سیگنالینگ: خودکار (بر اساس هدوی)' : 'Signaling: AUTO'}</option>
            <option value="THREE_ASPECT">{fa ? '۳ نمایی (Three-Aspect)' : 'THREE_ASPECT'}</option>
            <option value="FOUR_ASPECT">{fa ? '۴ نمایی (Four-Aspect YY)' : 'FOUR_ASPECT'}</option>
          </select>
          <label className="flex items-center justify-between rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]">
            <span className="text-slate-400">{fa ? 'هدوی هدف(s):' : 'Headway(s):'}</span>
            <input dir="ltr" type="number" value={targetHeadway} onChange={(e) => { setTargetHeadway(Number(e.target.value)); setPreview(null); }} className="w-14 bg-transparent text-end font-mono font-bold text-amber-300 focus:outline-none" />
          </label>
          <button onClick={() => { addStationRow(); setPreview(null); }} className="flex items-center justify-center gap-1 rounded bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600">
            <PlusCircle className="h-3.5 w-3.5" /> {fa ? 'افزودن ایستگاه' : 'Add Station'}
          </button>
        </div>

        {/* Detailed Per-Station Engineering Table */}
        <div className="mb-3 max-h-56 space-y-1.5 overflow-auto">
          <div className="grid grid-cols-12 gap-1.5 px-2 text-[10px] font-semibold text-slate-400">
            <span className="col-span-1">{fa ? 'کد' : 'Code'}</span>
            <span className="col-span-3">{fa ? 'نام ایستگاه' : 'Station Name'}</span>
            <span className="col-span-1">{fa ? 'کیلومتر' : 'Km'}</span>
            <span className="col-span-3">{fa ? 'ساختار خطوط' : 'Track Layout'}</span>
            <span className="col-span-2">{fa ? 'طول سکو (m)' : 'Platform (m)'}</span>
            <span className="col-span-1">{fa ? 'سرعت' : 'Vmax'}</span>
            <span className="col-span-1 text-end">{fa ? 'حذف' : 'Del'}</span>
          </div>
          {stations.map((st, idx) => (
            <div key={idx} className="grid grid-cols-12 items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-xs">
              <input dir="ltr" value={st.code} onChange={(e) => { const n = [...stations]; n[idx].code = e.target.value.toUpperCase(); n[idx].id = `ST_${n[idx].code}`; setStations(n); setPreview(null); }} className="col-span-1 rounded border border-slate-700 bg-slate-900 px-1 py-1 font-mono text-[11px]" />
              <input value={st.name} onChange={(e) => { const n = [...stations]; n[idx].name = e.target.value; setStations(n); setPreview(null); }} className="col-span-3 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px]" />
              <input dir="ltr" type="number" value={st.km_position} onChange={(e) => { const n = [...stations]; n[idx].km_position = Number(e.target.value); setStations(n); setPreview(null); }} className="col-span-1 rounded border border-slate-700 bg-slate-900 px-1 py-1 font-mono text-[11px]" />
              <select value={st.passing_tracks} onChange={(e) => { const n = [...stations]; n[idx].passing_tracks = Number(e.target.value) as 2 | 3; setStations(n); setPreview(null); }} className="col-span-3 rounded border border-slate-700 bg-slate-900 px-1 py-1 text-[11px]">
                <option value={2}>{fa ? '۲ خطه (اصلی + قبول)' : '2-Track (Main + Loop)'}</option>
                <option value={3}>{fa ? '۳ خطه (+ مانور و سوزن فرار)' : '3-Track (+ Siding/Flank)'}</option>
              </select>
              <input dir="ltr" type="number" value={st.platform_length_m} onChange={(e) => { const n = [...stations]; n[idx].platform_length_m = Number(e.target.value); setStations(n); setPreview(null); }} className="col-span-2 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px]" />
              <input dir="ltr" type="number" value={st.max_speed_main_kmh} onChange={(e) => { const n = [...stations]; n[idx].max_speed_main_kmh = Number(e.target.value); setStations(n); setPreview(null); }} className="col-span-1 rounded border border-slate-700 bg-slate-900 px-1 py-1 font-mono text-[11px]" />
              <button onClick={() => { setStations(stations.filter((_, i) => i !== idx)); setPreview(null); }} disabled={stations.length <= 2} className="col-span-1 flex justify-end text-red-400 hover:text-red-300 disabled:opacity-30">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Action Buttons: Preview Auto-Signaling vs Compile & Hot-Load */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button disabled={building} onClick={runPreview} className="flex items-center justify-center gap-2 rounded-lg border border-cyan-500/50 bg-cyan-950/60 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-900/60 disabled:opacity-50">
            <Eye className="h-4 w-4" />
            {fa ? 'پیش‌نمایش چیدمان خودکار علائم و گزارش UIC' : 'Preview Auto-Signaling & UIC Report'}
          </button>
          <button disabled={building} onClick={compileAndLoadCustom} className="flex items-center justify-center gap-2 rounded-lg bg-amber-600 py-2 text-xs font-bold text-white hover:bg-amber-500 disabled:opacity-50">
            <Rocket className="h-4 w-4" />
            {fa ? 'تولید جدول کنترل و بارگذاری در CTC زنده' : 'Compile Control Table & Hot-Load CTC'}
          </button>
        </div>

        {/* Instant Auto-Signaling Engineering Audit Preview */}
        {preview && (
          <div className="mt-3 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3 text-xs">
            <div className="mb-2 flex items-center justify-between font-bold text-emerald-300">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                {fa ? 'گزارش مهندسی چیدمان خودکار سیگنال‌ها (NetworkX)' : 'Auto-Signaling Engineering Audit (NetworkX)'}
              </span>
              <span dir="ltr" className="font-mono text-[11px] text-cyan-300">
                {preview.network.signaling_system} • SBD: {preview.audit.capacity_summary.service_braking_distance_m}m
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] sm:grid-cols-4">
              <div className="rounded bg-slate-950 p-1.5">{fa ? 'مدارهای خط:' : 'Tracks:'} <strong className="text-white">{preview.audit.total_tracks}</strong></div>
              <div className="rounded bg-slate-950 p-1.5">{fa ? 'سوزن‌ها:' : 'Points:'} <strong className="text-white">{preview.audit.total_points}</strong></div>
              <div className="rounded bg-slate-950 p-1.5">{fa ? 'سیگنال‌ها (شامل ABS):' : 'Signals (+ABS):'} <strong className="text-emerald-400">{preview.audit.total_signals}</strong></div>
              <div className="rounded bg-slate-950 p-1.5">{fa ? 'ارتقا به محورشمار:' : 'Axle Counters:'} <strong className="text-amber-300">{preview.audit.dc_tc_limit_warnings.length}</strong></div>
            </div>
          </div>
        )}
      </section>

      {/* Bottom (12 cols): Persistent Saved Scenarios Store */}
      <section className="xl:col-span-12 rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-emerald-400" />
            <div>
              <h2 className="text-xs font-bold tracking-wider text-white">{t('savedScenariosTitle')}</h2>
              <p className="text-[11px] text-slate-400">{t('savedScenariosHint')}</p>
            </div>
          </div>
          <form onSubmit={handleSaveCurrentScenario} className="flex items-center gap-2">
            <input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder={network.network_id}
              className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingScenario}
              className="flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {t('saveScenarioBtn')}
            </button>
          </form>
        </div>

        {savedScenarios.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/60 p-4 text-center text-xs text-slate-400">
            {t('noSavedScenarios')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {savedScenarios.map((sc) => (
              <div key={sc.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-bold text-white">{sc.name}</div>
                  <div dir="ltr" className="truncate font-mono text-[10px] text-slate-400">
                    {sc.id} • {sc.stations_count} st • {sc.trains_count} tr • {sc.saved_by}
                  </div>
                </div>
                <div className="ms-2 flex shrink-0 items-center gap-1.5">
                  <button
                    onClick={() => handleLoadSaved(sc.id)}
                    className="rounded bg-cyan-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-cyan-500"
                  >
                    {t('loadScenarioBtn')}
                  </button>
                  <button
                    onClick={() => handleDeleteSaved(sc.id)}
                    className="rounded bg-slate-800 p-1 text-red-400 hover:bg-red-950 hover:text-red-300"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};