import { describe, expect, it, vi } from 'vitest';
import { resolveGuestFaviconDataUrl } from '../src/renderer/guest-favicon.js';
import { isShellSafeFavicon, updateTabFavicon, createInitialTab } from '../src/renderer/tabs.js';

describe('guest favicon partition scoping', () => {
  it('treats only data/blob URLs as shell-safe', () => {
    expect(isShellSafeFavicon('data:image/png;base64,aa')).toBe(true);
    expect(isShellSafeFavicon('blob:https://example/uuid')).toBe(true);
    expect(isShellSafeFavicon('https://example.com/favicon.ico')).toBe(false);
    expect(isShellSafeFavicon('')).toBe(false);
  });

  it('drops remote favicons from tab state', () => {
    const tabs = [createInitialTab()];
    const next = updateTabFavicon(tabs, tabs[0].id, 'https://cdn.example/icon.png');
    expect(next[0].favicon).toBeUndefined();
  });

  it('returns existing data URLs without guest fetch', async () => {
    const view = { executeJavaScript: vi.fn() };
    const dataUrl = 'data:image/png;base64,abc';
    await expect(resolveGuestFaviconDataUrl(view, dataUrl)).resolves.toBe(dataUrl);
    expect(view.executeJavaScript).not.toHaveBeenCalled();
  });

  it('fetches remote favicons only through the guest webview', async () => {
    const dataUrl = 'data:image/png;base64,from-guest';
    const view = {
      executeJavaScript: vi.fn(async () => dataUrl)
    };
    await expect(resolveGuestFaviconDataUrl(view, 'https://site.example/favicon.ico')).resolves.toBe(dataUrl);
    expect(view.executeJavaScript).toHaveBeenCalledTimes(1);
    const code = String(view.executeJavaScript.mock.calls[0][0]);
    expect(code).toContain('fetch(');
    expect(code).toContain('https://site.example/favicon.ico');
  });
});
