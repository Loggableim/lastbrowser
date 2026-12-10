import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { createMainWindowOptions, installBrowserChrome } from '../src/main/window-chrome.js';

describe('window chrome', () => {
  it('removes the native Electron application menu', () => {
    let applicationMenu: unknown = 'not-called';

    installBrowserChrome({
      setApplicationMenu(menu) {
        applicationMenu = menu;
      }
    }, 'win32');

    expect(applicationMenu).toBeNull();
  });

  it('keeps browser controls in the app chrome instead of the Windows menu bar', () => {
    const options = createMainWindowOptions('C:/Lastbrowser/resources/app.asar/dist/main', 'win32');

    expect(options.frame).toBe(false);
    expect(options.autoHideMenuBar).toBe(true);
    expect(options.title).toBe('Lastbrowser');
    expect(options.webPreferences?.nodeIntegration).toBe(false);
    expect(options.webPreferences?.contextIsolation).toBe(true);
    expect(options.webPreferences?.sandbox).toBe(true);
    expect(options.webPreferences?.preload).toBe(path.join('C:/Lastbrowser/resources/app.asar/dist/main', 'preload.cjs'));
  });
});

it('uses native macOS window controls with a hidden title bar', () => {
  const options = createMainWindowOptions('/Applications/Lastbrowser.app/Contents/Resources/app/dist/main', 'darwin');
  expect(options.frame).not.toBe(false);
  expect(options.titleBarStyle).toBe('hidden');
  expect(options.trafficLightPosition).toEqual({ x: 14, y: 13 });
  expect(options.webPreferences?.sandbox).toBe(true);
});

it('provides native macOS app and edit menus for standard system shortcuts', () => {
  const templates: unknown[] = [];
  let installed: unknown;
  const fakeMenu = { kind: 'menu' };
  installBrowserChrome({
    buildFromTemplate(template) { templates.push(...template); return fakeMenu as never; },
    setApplicationMenu(menu) { installed = menu; }
  }, 'darwin');
  expect(installed).toBe(fakeMenu);
  expect(templates).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: 'appMenu' }),
    expect.objectContaining({ role: 'editMenu' }),
    expect.objectContaining({ role: 'windowMenu' })
  ]));
});

it('provides localized browser menu actions and routes clicks to the supplied handler', () => {
  let template: any[] = [];
  const dispatch = vi.fn();
  installBrowserChrome({
    buildFromTemplate(items) { template = items; return {} as never; },
    setApplicationMenu() {}
  }, 'darwin', { locale: 'de-AT', onBrowserAction: dispatch });
  const file = template.find((item) => item.label === 'Ablage');
  const view = template.find((item) => item.label === 'Darstellung');
  expect(file?.submenu.map((item: any) => item.label)).toContain('Neuer Tab');
  expect(view?.submenu.map((item: any) => item.label)).toContain('Neu laden');
  file.submenu.find((item: any) => item.label === 'Neuer Tab').click();
  view.submenu.find((item: any) => item.label === 'Neu laden').click();
  expect(dispatch.mock.calls).toEqual([['new-tab'], ['reload']]);
});
