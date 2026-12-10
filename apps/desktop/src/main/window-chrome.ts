import path from 'node:path';
import type { BrowserWindowConstructorOptions, Menu as ElectronMenu, MenuItemConstructorOptions } from 'electron';
import type { BrowserShortcutAction } from './shortcuts.js';

export type ApplicationMenuApi = {
  setApplicationMenu(menu: ElectronMenu | null): void;
  buildFromTemplate?(template: MenuItemConstructorOptions[]): ElectronMenu;
};

export function installBrowserChrome(
  menuApi: ApplicationMenuApi,
  platform: NodeJS.Platform = process.platform,
  options: { locale?: string; onBrowserAction?: (action: BrowserShortcutAction) => void } = {}
): void {
  if (platform !== 'darwin') {
    menuApi.setApplicationMenu(null);
    return;
  }
  if (!menuApi.buildFromTemplate) throw new Error('Native macOS menu builder is unavailable.');
  const german = /^de(?:[-_]|$)/i.test(options.locale || '');
  const action = (en: string, de: string, shortcut: BrowserShortcutAction): MenuItemConstructorOptions => ({
    label: german ? de : en,
    click: () => options.onBrowserAction?.(shortcut)
  });
  menuApi.setApplicationMenu(menuApi.buildFromTemplate([
    { role: 'appMenu' },
    { label: german ? 'Ablage' : 'File', submenu: [
      action('New Tab', 'Neuer Tab', 'new-tab'),
      action('New Private Tab', 'Neuer privater Tab', 'new-incognito-tab'),
      action('Close Tab', 'Tab schließen', 'close-tab'),
      action('Reopen Closed Tab', 'Geschlossenen Tab wieder öffnen', 'reopen-tab'),
      { type: 'separator' },
      action('Print Page', 'Seite drucken', 'print-page')
    ] },
    { role: 'editMenu' },
    { label: german ? 'Darstellung' : 'View', submenu: [
      action('Reload', 'Neu laden', 'reload'),
      action('Reload Ignoring Cache', 'Ohne Cache neu laden', 'reload-hard'),
      { type: 'separator' },
      action('Zoom In', 'Vergrößern', 'zoom-in'),
      action('Zoom Out', 'Verkleinern', 'zoom-out'),
      action('Actual Size', 'Originalgröße', 'zoom-reset'),
      { type: 'separator' },
      action('Toggle Full Screen', 'Vollbild umschalten', 'toggle-fullscreen')
    ] },
    { role: 'windowMenu' }
  ]));
}

export function createMainWindowOptions(mainDir: string, platform: NodeJS.Platform = process.platform): BrowserWindowConstructorOptions {
  return {
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    title: 'Lastbrowser',
    frame: platform === 'darwin',
    ...(platform === 'darwin' ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 14, y: 13 } } : {}),
    autoHideMenuBar: true,
    backgroundColor: '#07111F',
    // The renderer build ships the app icon next to index.html; without this
    // the window falls back to the generic Electron icon.
    ...(platform === 'darwin' ? {} : { icon: path.join(mainDir, '..', 'renderer', 'Lastbrowser.ico') }),
    webPreferences: {
      // Electron's sandboxed preload loader expects CommonJS. The main process
      // is ESM, so build the bridge separately as preload.cjs.
      preload: path.join(mainDir, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: true
    }
  };
}
