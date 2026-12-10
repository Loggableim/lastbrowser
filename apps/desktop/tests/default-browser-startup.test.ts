import { expect, it, vi } from 'vitest';
import { registerStartupWebProtocols } from '../src/main/default-browser-startup.js';

it('leaves the macOS default browser untouched during startup', () => {
  const app = { isDefaultProtocolClient: vi.fn(() => false), setAsDefaultProtocolClient: vi.fn(() => true) };
  registerStartupWebProtocols(app, 'darwin');
  expect(app.setAsDefaultProtocolClient).not.toHaveBeenCalled();
});

it('retains the existing Windows startup behavior', () => {
  const app = { isDefaultProtocolClient: vi.fn(() => false), setAsDefaultProtocolClient: vi.fn(() => true) };
  registerStartupWebProtocols(app, 'win32');
  expect(app.setAsDefaultProtocolClient.mock.calls).toEqual([['http'], ['https']]);
});
