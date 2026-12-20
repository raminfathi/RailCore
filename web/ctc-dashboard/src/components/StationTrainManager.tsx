import React, { useState } from 'react';
import { PlusCircle, Trash2, Download, TrainFront, Building2, Rocket } from 'lucide-react';
import { aiApi, api } from '../api/client';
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
  max_speed_main_kmh: number;
}

export const StationTrainManager: React.FC<Props> = ({ network, state, onCorridorLoaded, onNotify }) => {
  // --- Live Train Form State ---
  const [trId, setTrId] = useState('EXP-305');
  const [trName, setTrName] = useState('Express 305');
  const [trType, setTrType] = useState<'PASSENGER' | 'FREIGHT'>('PASSENGER');
  const [trDir, setTrDir] = useState<Direction>('EASTBOUND');
  const [trSpeed, setTrSpeed] = useState(120);
  const [trLen, setTrLen] = useState(300);

  // --- Custom Corridor / Station Builder State ---
  const [corridorId, setCorridorId] = useState('custom-corridor-01');
  const [sigMode, setSigMode] = useState<'THREE_ASPECT' | 'FOUR_ASPECT'>('THREE_ASPECT');
  const [stations, setStations] = useState<CustomStationRow[]>([
    { id: 'ST_1', code: 'S1', name: 'West Terminal', km_position: 0, passing_tracks: 2, max_speed_main_kmh: 120 },
    { id: 'ST_2', code: 'S2', name: 'Central Passing Loop', km_position: 10, passing_tracks: 3, max_speed_main_kmh: 120 },
    { id: 'ST_3', code: 'S3', name: 'East Junction', km_position: 20, passing_tracks: 3, max_speed_main_kmh: 120 },
  ]);
  const [building, setBuilding] = useState(false);

  const handleAddTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = (await api.addTrain({
      id: trId.trim(),
      name: trName.trim() || trId.trim(),
      train_type: trType,
      direction: trDir,
      max_speed_kmh: Number(trSpeed),
      length_m: Number(trLen),
      spawn_time_sec: Math.round(state.sim_time_sec + 5),
    })) as { error?: string };

    if (res.error) {
      onNotify(`Add Train failed: ${res.error}`, false);
    } else {
      onNotify(`Spawned train ${trId} into live corridor!`, true);
      setTrId(`EXP-${Math.floor(400 + Math.random() * 500)}`);
    }
  };

  const addStationRow = () => {
    const n = stations.length + 1;
    const lastKm = stations[stations.length - 1]?.km_position ?? 0;
    setStations([
      ...stations,
      { id: `ST_${n}`, code: `S${n}`, name: `Station ${n}`, km_position: lastKm + 10, passing_tracks: 3, max_speed_main_kmh: 120 },
    ]);
  };

  const compileAndLoadCustom = async () => {
    if (stations.length < 2) {
      onNotify('Add at least 2 stations to compile a corridor', false);
      return;
    }
    setBuilding(true);
    try {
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
      const bp = {
        network_id: corridorId.trim() || 'custom-corridor',
        line_type: 'MAINLINE',
        signaling_system: sigMode,
        target_headway_sec: 240,
        braking_rate_ms2: 0.55,
        train_length_m: 350,
        default_approach_timer_sec: 60,
        stations: stations.map((s) => ({
          ...s,
          has_siding_trap: s.passing_tracks === 3,
          platform_length_m: 650,
          point_zone_length_m: 200,
          max_speed_loop_kmh: 40,
        })),
        segments,
      };
      const gen = await aiApi.generateCustomCorridor(bp);
      const reload = await api.reloadNetwork(gen.railcore_network);
      onCorridorLoaded(reload.network_id, reload.routes_compiled);
    } catch {
      onNotify('Custom corridor build failed. Ensure Python (8000) & Go (8080) are running.', false);
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Left: Live Fleet & Timetable Manager */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrainFront className="h-4 w-4 text-cyan-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Live Train & Timetable Manager ({state.trains.length} Trains)
            </h2>
          </div>
          <div className="flex gap-1.5">
            <a href={api.controlTableCsvUrl} className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-emerald-300 hover:bg-slate-700">
              <Download className="h-3 w-3" /> Control Table CSV
            </a>
            <a href={api.railmlXmlUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-cyan-300 hover:bg-slate-700">
              <Download className="h-3 w-3" /> railML 3.2 XML
            </a>
          </div>
        </div>

        {/* Add Train Form */}
        <form onSubmit={handleAddTrain} className="mb-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 sm:grid-cols-3">
          <input value={trId} onChange={(e) => setTrId(e.target.value)} placeholder="Train ID" className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs" required />
          <input value={trName} onChange={(e) => setTrName(e.target.value)} placeholder="Name" className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs" />
          <select value={trType} onChange={(e) => setTrType(e.target.value as 'PASSENGER' | 'FREIGHT')} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs">
            <option value="PASSENGER">PASSENGER</option>
            <option value="FREIGHT">FREIGHT</option>
          </select>
          <select value={trDir} onChange={(e) => setTrDir(e.target.value as Direction)} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs">
            <option value="EASTBOUND">EASTBOUND (➔)</option>
            <option value="WESTBOUND">WESTBOUND (⬅)</option>
          </select>
          <input type="number" value={trSpeed} onChange={(e) => setTrSpeed(Number(e.target.value))} min={40} max={200} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs" title="Max Speed km/h" />
          <button type="submit" className="flex items-center justify-center gap-1 rounded bg-emerald-600 px-2 py-1 text-xs font-bold text-white hover:bg-emerald-500">
            <PlusCircle className="h-3.5 w-3.5" /> Spawn Train
          </button>
        </form>

        {/* Active Fleet Table */}
        <div className="max-h-72 overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="sticky top-0 bg-slate-950 text-slate-400">
              <tr>
                <th className="px-2 py-1.5">Train</th>
                <th className="px-2 py-1.5">Dir</th>
                <th className="px-2 py-1.5">Track</th>
                <th className="px-2 py-1.5">Speed</th>
                <th className="px-2 py-1.5">Delay</th>
                <th className="px-2 py-1.5">Status</th>
                <th className="px-2 py-1.5 text-right">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {state.trains.map((tr) => (
                <tr key={tr.config.id} className="hover:bg-slate-800/40">
                  <td className="px-2 py-1.5 font-bold text-cyan-300">{tr.config.id}</td>
                  <td className="px-2 py-1.5 text-slate-300">{tr.config.direction === 'EASTBOUND' ? 'EAST ➔' : '⬅ WEST'}</td>
                  <td className="px-2 py-1.5 text-slate-300">{tr.current_track_id}</td>
                  <td className="px-2 py-1.5 text-white">{Math.round(tr.speed_kmh)} km/h</td>
                  <td className="px-2 py-1.5 text-amber-300">+{Math.round(tr.delay_sec)}s</td>
                  <td className="px-2 py-1.5 text-emerald-300">{tr.status}</td>
                  <td className="px-2 py-1.5 text-right">
                    <button
                      onClick={async () => {
                        await api.removeTrain(tr.config.id);
                        onNotify(`Removed train ${tr.config.id}`, true);
                      }}
                      className="text-red-400 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Right: Live Station & Corridor Builder (Auto-Signaling + Hot-Reload!) */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-amber-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Station & Corridor Designer (Hot-Reload Vital IXL)
            </h2>
          </div>
          <span className="font-mono text-[11px] text-slate-400">Current: {network.stations.length} Stations</span>
        </div>

        <div className="mb-3 flex flex-wrap gap-2">
          <input
            value={corridorId}
            onChange={(e) => setCorridorId(e.target.value)}
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
            placeholder="Corridor ID"
          />
          <select
            value={sigMode}
            onChange={(e) => setSigMode(e.target.value as 'THREE_ASPECT' | 'FOUR_ASPECT')}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-emerald-300"
          >
            <option value="THREE_ASPECT">THREE_ASPECT</option>
            <option value="FOUR_ASPECT">FOUR_ASPECT (YY)</option>
          </select>
          <button onClick={addStationRow} className="flex items-center gap-1 rounded bg-slate-700 px-3 py-1.5 text-xs text-white hover:bg-slate-600">
            <PlusCircle className="h-3.5 w-3.5" /> Add Station
          </button>
        </div>

        <div className="mb-3 max-h-56 space-y-1.5 overflow-auto">
          {stations.map((st, idx) => (
            <div key={idx} className="grid grid-cols-12 items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 p-2 text-xs">
              <input
                value={st.code}
                onChange={(e) => {
                  const next = [...stations];
                  next[idx].code = e.target.value.toUpperCase();
                  next[idx].id = `ST_${next[idx].code}`;
                  setStations(next);
                }}
                className="col-span-2 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono"
                title="Station Code"
              />
              <input
                value={st.name}
                onChange={(e) => {
                  const next = [...stations];
                  next[idx].name = e.target.value;
                  setStations(next);
                }}
                className="col-span-4 rounded border border-slate-700 bg-slate-900 px-1.5 py-1"
              />
              <input
                type="number"
                value={st.km_position}
                onChange={(e) => {
                  const next = [...stations];
                  next[idx].km_position = Number(e.target.value);
                  setStations(next);
                }}
                className="col-span-2 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono"
                title="Km"
              />
              <select
                value={st.passing_tracks}
                onChange={(e) => {
                  const next = [...stations];
                  next[idx].passing_tracks = Number(e.target.value) as 2 | 3;
                  setStations(next);
                }}
                className="col-span-3 rounded border border-slate-700 bg-slate-900 px-1 py-1 font-mono text-[11px]"
              >
                <option value={2}>2-Track</option>
                <option value={3}>3-Track+Siding</option>
              </select>
              <button
                onClick={() => setStations(stations.filter((_, i) => i !== idx))}
                disabled={stations.length <= 2}
                className="col-span-1 text-red-400 hover:text-red-300 disabled:opacity-30"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <button
          disabled={building}
          onClick={compileAndLoadCustom}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-600 py-2.5 text-xs font-bold text-white hover:bg-amber-500 disabled:opacity-50"
        >
          <Rocket className="h-4 w-4" />
          {building ? 'Running NetworkX Auto-Signaling & Go Compiler...' : 'Compile Auto-Signaling & Hot-Load into Vital IXL'}
        </button>
      </section>
    </div>
  );
};