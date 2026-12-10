import { describe, expect, it, vi } from 'vitest';
import {
  browserShortcutChannel,
  matchBrowserShortcut,
  registerBrowserShortcuts
} from '../src/main/shortcuts.js';

const matchWindowsShortcut = (input: Parameters<typeof matchBrowserShortcut>[0]) => matchBrowserShortcut(input, 'win32');

describe('shortcuts system', () => {
  it('exposes the correct IPC channel name', () => {
    expect(browserShortcutChannel).toBe('lastbrowser:browser:shortcut');
  });

  it('matches tab lifecycle shortcuts', () => {
    expect(matchWindowsShortcut({ type: 'keyDown', key: 't', control: true })).toEqual({ action: 'new-tab' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'T', meta: true })).toEqual({ action: 'new-tab' });

    expect(matchWindowsShortcut({ type: 'keyDown', key: 't', control: true, shift: true })).toEqual({ action: 'reopen-tab' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'T', meta: true, shift: true })).toEqual({ action: 'reopen-tab' });

    expect(matchWindowsShortcut({ type: 'keyDown', key: 'n', control: true, shift: true })).toEqual({ action: 'new-incognito-tab' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'N', meta: true, shift: true })).toEqual({ action: 'new-incognito-tab' });

    expect(matchWindowsShortcut({ type: 'keyDown', key: 'w', control: true })).toEqual({ action: 'close-tab' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'W', meta: true })).toEqual({ action: 'close-tab' });
  });

  it('matches address bar focus shortcuts', () => {
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'l', control: true })).toEqual({ action: 'focus-address' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'L', meta: true })).toEqual({ action: 'focus-address' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'd', alt: true })).toEqual({ action: 'focus-address' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'D', alt: true })).toEqual({ action: 'focus-address' });
  });

  it('matches reload shortcuts', () => {
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'r', control: true })).toEqual({ action: 'reload' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'F5' })).toEqual({ action: 'reload' });

    expect(matchWindowsShortcut({ type: 'keyDown', key: 'r', control: true, shift: true })).toEqual({ action: 'reload-hard' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'F5', control: true })).toEqual({ action: 'reload-hard' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'F5', shift: true })).toEqual({ action: 'reload-hard' });
  });

  it('matches tab navigation and switching shortcuts', () => {
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'Tab', control: true })).toEqual({ action: 'next-tab' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'PageDown', control: true })).toEqual({ action: 'next-tab' });

    expect(matchWindowsShortcut({ type: 'keyDown', key: 'Tab', control: true, shift: true })).toEqual({ action: 'prev-tab' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'PageUp', control: true })).toEqual({ action: 'prev-tab' });

    expect(matchWindowsShortcut({ type: 'keyDown', key: '1', control: true })).toEqual({
      action: 'jump-tab',
      payload: { index: 0 }
    });
    expect(matchWindowsShortcut({ type: 'keyDown', key: '5', meta: true })).toEqual({
      action: 'jump-tab',
      payload: { index: 4 }
    });
    expect(matchWindowsShortcut({ type: 'keyDown', key: '8', control: true })).toEqual({
      action: 'jump-tab',
      payload: { index: 7 }
    });
    expect(matchWindowsShortcut({ type: 'keyDown', key: '9', control: true })).toEqual({
      action: 'jump-last-tab'
    });
  });

  it('matches tools and panels shortcuts', () => {
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'f', control: true })).toEqual({ action: 'find-in-page' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'h', control: true })).toEqual({ action: 'open-history' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'j', control: true })).toEqual({ action: 'open-downloads' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: ',', control: true })).toEqual({ action: 'open-settings' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'x', control: true, shift: true })).toEqual({ action: 'open-extensions' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'X', meta: true, shift: true })).toEqual({ action: 'open-extensions' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'b', control: true })).toEqual({ action: 'toggle-sidebar' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'F12' })).toEqual({ action: 'toggle-devtools' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'i', control: true, shift: true })).toEqual({ action: 'toggle-devtools' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'F11' })).toEqual({ action: 'toggle-fullscreen' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'ArrowLeft', alt: true })).toEqual({ action: 'history-back' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'ArrowRight', alt: true })).toEqual({ action: 'history-forward' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'p', control: true })).toEqual({ action: 'print-page' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'P', meta: true })).toEqual({ action: 'print-page' });
  });

  it('matches zoom shortcuts', () => {
    expect(matchWindowsShortcut({ type: 'keyDown', key: '=', control: true })).toEqual({ action: 'zoom-in' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: '+', control: true })).toEqual({ action: 'zoom-in' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: '-', control: true })).toEqual({ action: 'zoom-out' });
    expect(matchWindowsShortcut({ type: 'keyDown', key: '0', control: true })).toEqual({ action: 'zoom-reset' });
  });

  it('ignores standard typing, navigation and non-shortcut keys', () => {
    expect(matchWindowsShortcut({ type: 'keyUp', key: 't', control: true })).toBeNull();
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'a' })).toBeNull();
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'c', control: true })).toBeNull(); // copy
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'v', control: true })).toBeNull(); // paste
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'x', control: true })).toBeNull(); // cut
    expect(matchWindowsShortcut({ type: 'keyDown', key: 'z', control: true })).toBeNull(); // undo
  });

  it('registers web-contents before-input-event and dispatches IPC message', () => {
    let webContentsCreatedListener: ((event: unknown, contents: unknown) => void) | null = null;
    const mockApp = {
      on: vi.fn((event: string, listener: (event: unknown, contents: unknown) => void) => {
        if (event === 'web-contents-created') {
          webContentsCreatedListener = listener;
        }
      })
    };

    const sendMock = vi.fn();
    const mockWindow = {
      isDestroyed: () => false,
      webContents: {
        send: sendMock
      }
    };

    registerBrowserShortcuts({
      app: mockApp,
      getWindowForContents: () => mockWindow
    });

    expect(mockApp.on).toHaveBeenCalledWith('web-contents-created', expect.any(Function));

    let inputListener: ((event: { preventDefault: () => void }, input: unknown) => void) | null = null;
    const mockContents = {
      on: vi.fn((event: string, listener: (event: { preventDefault: () => void }, input: unknown) => void) => {
        if (event === 'before-input-event') {
          inputListener = listener;
        }
      })
    };

    webContentsCreatedListener!(null, mockContents);
    expect(mockContents.on).toHaveBeenCalledWith('before-input-event', expect.any(Function));

    const preventDefault = vi.fn();
    inputListener!({ preventDefault }, { type: 'keyDown', key: 't', meta: true });

    expect(preventDefault).toHaveBeenCalled();
    expect(sendMock).toHaveBeenCalledWith('lastbrowser:browser:shortcut', { action: 'new-tab' });
  });
});

it('uses native macOS history, navigation and fullscreen shortcuts without stealing Hide', () => {
  expect(matchBrowserShortcut({ type: 'keyDown', key: 'h', meta: true }, 'darwin')).toBeNull();
  expect(matchBrowserShortcut({ type: 'keyDown', key: 'y', meta: true }, 'darwin')).toEqual({ action: 'open-history' });
  expect(matchBrowserShortcut({ type: 'keyDown', key: '[', meta: true }, 'darwin')).toEqual({ action: 'history-back' });
  expect(matchBrowserShortcut({ type: 'keyDown', key: ']', meta: true }, 'darwin')).toEqual({ action: 'history-forward' });
  expect(matchBrowserShortcut({ type: 'keyDown', key: 'f', meta: true, control: true }, 'darwin')).toEqual({ action: 'toggle-fullscreen' });
});

it('keeps macOS control-key text editing while allowing control-tab navigation', () => {
  for (const key of ['a', 'b', 'e', 'f', 'h', 'k', 'n', 'p', 't', 'w']) {
    expect(matchBrowserShortcut({ type: 'keyDown', key, control: true }, 'darwin')).toBeNull();
  }
  expect(matchBrowserShortcut({ type: 'keyDown', key: 'f', meta: true }, 'darwin')).toEqual({ action: 'find-in-page' });
  expect(matchBrowserShortcut({ type: 'keyDown', key: 'Tab', control: true }, 'darwin')).toEqual({ action: 'next-tab' });
  expect(matchBrowserShortcut({ type: 'keyDown', key: 'Tab', control: true, shift: true }, 'darwin')).toEqual({ action: 'prev-tab' });
  expect(matchBrowserShortcut({ type: 'keyDown', key: 'f', control: true }, 'win32')).toEqual({ action: 'find-in-page' });
});

it('routes shortcuts to the originating browser window and ignores unrelated windows', () => {
  let created: (event: unknown, contents: any) => void = () => {};
  const handlers = new Map<string, (event: { preventDefault(): void }, input: any) => void>();
  const sendMain = vi.fn(), sendDetached = vi.fn();
  const main = { isDestroyed: () => false, webContents: { send: sendMain } };
  const detached = { isDestroyed: () => false, webContents: { send: sendDetached } };
  const app = { on: (_event: string, handler: typeof created) => { created = handler; } };
  registerBrowserShortcuts({
    app,
    getWindowForContents: (contents: any) => contents.id === 'guest' ? detached : contents.id === 'main' ? main : null,
  });
  for (const id of ['main', 'guest', 'auth']) {
    created(null, { id, on: (_event: string, handler: any) => handlers.set(id, handler) });
  }
  const prevented = vi.fn();
  handlers.get('guest')!({ preventDefault: prevented }, { type: 'keyDown', key: 't', meta: true });
  expect(sendDetached).toHaveBeenCalledWith(browserShortcutChannel, { action: 'new-tab' });
  expect(sendMain).not.toHaveBeenCalled();
  expect(prevented).toHaveBeenCalledTimes(1);
  handlers.get('auth')!({ preventDefault: prevented }, { type: 'keyDown', key: 't', meta: true });
  expect(prevented).toHaveBeenCalledTimes(1);
  expect(sendMain).not.toHaveBeenCalled();
});
