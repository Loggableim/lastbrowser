export type LocalModel = {
  id: string; name: string; repository: string; revision: string; filename: string;
  bytes: number; sha256: string; url: string; license: string; evaluation: 'candidate' | 'verified';
  contextTokens: number; estimatedRamBytes: number;
  agentEvaluation?: 'limited' | 'failed' | 'unverified';
};
export type HardwareReport = {
  platform: string; arch: string; cpu: string; cores: number; ramBytes: number;
  availableRamBytes: number; freeDiskBytes: number | null;
  gpus: Array<{ name: string; driver: string; vramBytes: number | null; source: string }>;
  warnings: string[];
};
export type LocalAiBackend = 'cpu' | 'vulkan' | 'metal';
export type LocalAiScope = {
  workspace: string; modelId: string | null; allowFallback: boolean; useAsDefault: boolean;
  /** Absent in settings written by older versions. */
  backend?: LocalAiBackend;
};

export function resolveScopedLocalAiBackend(
  scope: { modelId?: unknown; backend?: unknown } | null | undefined,
  modelId: string,
  platform: string
): LocalAiBackend {
  if (scope?.modelId !== modelId) return 'cpu';
  if (scope.backend === 'metal' && platform === 'darwin') return 'metal';
  if (scope.backend === 'vulkan' && platform === 'win32') return 'vulkan';
  return 'cpu';
}

export function suggestLocalAiBackend(hardware: HardwareReport | null): LocalAiBackend {
  return hardware?.platform === 'darwin' && hardware.arch === 'arm64' ? 'metal' : 'cpu';
}

export function localAiRuntimeMatches(
  state: Pick<LocalAiState, 'phase' | 'modelId' | 'backend'>,
  modelId: string,
  backend: LocalAiBackend
): boolean {
  return state.phase === 'ready' && state.modelId === modelId && state.backend === backend;
}
export type LocalAiState = {
  hardware: HardwareReport | null; catalog: LocalModel[]; installed: string[];
  runtimeAvailable: boolean; phase: 'idle' | 'downloading' | 'verifying' | 'loading' | 'ready' | 'error';
  activeChats: number;
  recommendations?: Record<string, { usable: boolean; reason: string }>;
  recommendedModel?: string | null;
  modelId: string | null; completedBytes: number; totalBytes: number; error: string;
  endpoint: string | null; backend: LocalAiBackend;
  measuredTokensPerSecond: number | null; toolTestPassed: boolean;
  scope: LocalAiScope | null;
};
