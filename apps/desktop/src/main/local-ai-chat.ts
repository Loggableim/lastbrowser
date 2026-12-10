import { localAiRuntimeMatches, resolveScopedLocalAiBackend } from './local-ai-contract.js';
import type { LocalAiManager } from './local-ai.js';

type ChatRequest = {
  workspace?: string;
  model?: string;
  modelProvider?: string | null;
  useSpaceDefault?: boolean;
  [key: string]: unknown;
};

/** Prepare and reserve only the model and backend chosen for this chat. */
export async function prepareLocalAiForChat(
  manager: Pick<LocalAiManager, 'status' | 'start' | 'acquireChat'> | null,
  input: ChatRequest,
  platform: string = process.platform
): Promise<{ request: ChatRequest; release: (() => void) | null }> {
  let request = { ...input };
  const scope = manager?.status(String(request.workspace || '')).scope;
  if (scope?.useAsDefault && scope.modelId && request.useSpaceDefault !== false) {
    request = { ...request, model: scope.modelId, modelProvider: 'lastbrowser-local' };
  }
  const localRequested = request.modelProvider === 'lastbrowser-local';
  const id = localRequested ? String(request.model || '') : scope?.modelId || '';
  const backend = resolveScopedLocalAiBackend(scope, id, platform);
  if (localRequested || scope?.allowFallback) {
    try {
      if (id && manager && !localAiRuntimeMatches(manager.status(), id, backend)) await manager.start(id, backend);
    } catch (error) {
      if (localRequested) throw error;
    }
    if (localRequested && (!id || !manager || !localAiRuntimeMatches(manager.status(), id, backend))) {
      throw new Error(manager?.status().error || 'Local AI unavailable.');
    }
  }
  let release: (() => void) | null = null;
  if ((localRequested || scope?.allowFallback) && id && manager && localAiRuntimeMatches(manager.status(), id, backend)) {
    try { release = manager.acquireChat(); }
    catch (error) { if (localRequested) throw error; }
  }
  return { request: { ...request, localFallbackAllowed: Boolean(release && scope?.allowFallback) }, release };
}
