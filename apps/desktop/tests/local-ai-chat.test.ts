import { describe, expect, it, vi } from 'vitest';
import { prepareLocalAiForChat } from '../src/main/local-ai-chat.js';

describe('local AI chat startup', () => {
  it('restarts the tested Metal backend and acquires it for the scoped chat', async () => {
    const scope = { workspace: '/space', modelId: 'model', backend: 'metal', allowFallback: true, useAsDefault: true };
    let state: any = { scope, phase: 'idle', modelId: null, backend: 'cpu' };
    const release = vi.fn();
    const manager: any = {
      status: () => state,
      start: vi.fn(async (model: string, backend: string) => { state = { ...state, phase: 'ready', modelId: model, backend }; }),
      acquireChat: vi.fn(() => release),
    };
    const prepared = await prepareLocalAiForChat(manager, { workspace: '/space' }, 'darwin');
    expect(manager.start).toHaveBeenCalledWith('model', 'metal');
    expect(manager.acquireChat).toHaveBeenCalledOnce();
    expect(prepared.request).toMatchObject({ model: 'model', modelProvider: 'lastbrowser-local', localFallbackAllowed: true });
    expect(prepared.release).toBe(release);
  });

  it('does not use a different running model as fallback when switching fails', async () => {
    const manager: any = {
      status: () => ({ scope: { modelId: 'wanted', backend: 'metal', allowFallback: true, useAsDefault: false }, phase: 'ready', modelId: 'other', backend: 'cpu' }),
      start: vi.fn().mockRejectedValue(new Error('busy')),
      acquireChat: vi.fn(),
    };
    const prepared = await prepareLocalAiForChat(manager, { workspace: '/space', modelProvider: 'cloud' }, 'darwin');
    expect(manager.start).toHaveBeenCalledWith('wanted', 'metal');
    expect(manager.acquireChat).not.toHaveBeenCalled();
    expect(prepared.request.localFallbackAllowed).toBe(false);
    expect(prepared.release).toBeNull();
  });
});
