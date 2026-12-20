import { AI_TMS_HTTP_BASE, fetchJSON } from './client';

export interface PolicyMethodSummary {
  method: string;
  total_delay_sec: number;
  weighted_delay: number;
  reduction_vs_fifo_pct: number;
  solve_time_ms: number;
  vital_safety_violations: number;
}

export type RLPolicyType = 'neural_mlp' | 'linear';

export interface SavedRLModelMeta {
  model_id: string;
  architecture: string;
  hidden_dim: number;
  parameter_count: number;
  training_episodes: number;
  mc_vs_fifo_gain_pct: number;
  saved_at: string;
}

export interface ThreeWayBenchmarkResponse {
  policy_architecture?: string;
  parameter_count?: number;
  saved_model_id?: string | null;
  training_episodes: number;
  training_time_ms: number;
  learned_weights: Record<string, number>;
  learning_curve: { episode: number; weighted_delay: number; moving_avg_delay: number }[];
  fifo: PolicyMethodSummary;
  cpsat: PolicyMethodSummary;
  safe_rl: PolicyMethodSummary;
  monte_carlo: {
    episodes: number;
    fifo_mean_weighted_delay: number;
    cpsat_mean_weighted_delay: number;
    rl_mean_weighted_delay: number;
    rl_vs_fifo_gain_pct: number;
    cpsat_vs_fifo_gain_pct: number;
    rl_mean_inference_ms: number;
    cpsat_mean_solve_ms: number;
  };
}

export interface EcoDrivingResponse {
  train_id: string;
  min_run_time_sec: number;
  target_green_wave_time_sec: number;
  coasting_start_km: number;
  recommended_cruise_kmh: number;
  baseline_energy_kwh: number;
  eco_energy_kwh: number;
  energy_saved_kwh: number;
  energy_saved_pct: number;
  co2_saved_kg: number;
  baseline_profile: { distance_km: number; speed_kmh: number; phase: string }[];
  eco_profile: { distance_km: number; speed_kmh: number; phase: string }[];
  advisory_message: string;
}

export type PointCondition = 'HEALTHY' | 'DRY_SLIDE_CHAIRS' | 'BLADE_OBSTRUCTION' | 'MOTOR_WINDING_WEAR';

export interface PointDiagnosticResponse {
  point_id: string;
  simulated_condition: PointCondition;
  predicted_condition: string;
  health_score: number;
  anomaly_z_score: number;
  remaining_useful_throws: number;
  throw_duration_sec: number;
  peak_current_amp: number;
  phase3_mean_amp: number;
  maintenance_action: string;
  waveform: { time_sec: number; healthy_ref_amp: number; measured_amp: number; phase: number }[];
}

export const aiLabApi = {
  runRLBenchmark: (
    episodes = 120,
    mcRuns = 15,
    policyType: RLPolicyType = 'neural_mlp',
    saveModel = true,
  ): Promise<ThreeWayBenchmarkResponse> =>
    fetchJSON<ThreeWayBenchmarkResponse>(
      `${AI_TMS_HTTP_BASE}/ai-lab/rl-benchmark?episodes=${episodes}&mc_runs=${mcRuns}&policy_type=${policyType}&save_model=${saveModel}`,
      { method: 'POST' },
    ),
  listSavedModels: (): Promise<SavedRLModelMeta[]> =>
    fetchJSON<SavedRLModelMeta[]>(`${AI_TMS_HTTP_BASE}/ai-lab/rl-models`),
  evaluateSavedModel: (modelId: string, mcRuns = 15): Promise<ThreeWayBenchmarkResponse> =>
    fetchJSON<ThreeWayBenchmarkResponse>(
      `${AI_TMS_HTTP_BASE}/ai-lab/rl-models/${encodeURIComponent(modelId)}/evaluate?mc_runs=${mcRuns}`,
      { method: 'POST' },
    ),
  runEcoDriving: (payload: {
    train_id: string;
    mass_tons: number;
    distance_m: number;
    max_speed_kmh: number;
    gradient_permille: number;
    slack_time_sec: number;
  }): Promise<EcoDrivingResponse> =>
    fetchJSON<EcoDrivingResponse>(`${AI_TMS_HTTP_BASE}/ai-lab/eco-driving`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getPointDiagnostics: (pointId: string, condition: PointCondition): Promise<PointDiagnosticResponse> =>
    fetchJSON<PointDiagnosticResponse>(
      `${AI_TMS_HTTP_BASE}/ai-lab/point-diagnostics?point_id=${encodeURIComponent(pointId)}&condition=${condition}`,
    ),
};