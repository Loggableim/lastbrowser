import { expect, it, vi } from 'vitest';
import { attachGuestSession, isPrivateBrowserSession } from '../src/main/browser-session.js';

it('attaches security and download handling to private webviews without touching utility contents', () => {
  const session = { storagePath: null };
  const attach = vi.fn();
  attachGuestSession({ getType: () => 'webview', session }, attach);
  attachGuestSession({ getType: () => 'backgroundPage', session }, attach);
  expect(attach).toHaveBeenCalledOnce();
  expect(attach).toHaveBeenCalledWith(session);
  expect(isPrivateBrowserSession(session)).toBe(true);
  expect(isPrivateBrowserSession({ storagePath: '/private/profile' })).toBe(false);
});
