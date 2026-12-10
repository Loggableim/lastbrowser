/** Offline Electron integration test for browser shortcut ownership. */
import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { registerBrowserShortcuts } from '../dist/main/shortcuts.js';
import { createMainWindowOptions, installBrowserChrome } from '../dist/main/window-chrome.js';

const profile = mkdtempSync(path.join(tmpdir(), 'lastbrowser-shortcut-smoke-'));
app.setPath('userData', profile);
const events = [];
let first;
let second;
function finish(code) {
  first?.destroy();
  second?.destroy();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* OS may retain transient handles. */ }
  app.exit(code);
}
async function main() {
try {
  await app.whenReady();
  registerBrowserShortcuts({
    app,
    getWindowForContents: (contents) => {
      const owner = BrowserWindow.fromWebContents(contents.hostWebContents ?? contents);
      return owner === first || owner === second ? owner : null;
    }
  });
  ipcMain.on('shortcut-observed', (event, action) => events.push({ id: event.sender.id, action }));
  const create = () => new BrowserWindow({
    ...createMainWindowOptions(path.resolve('dist/main')),
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, webviewTag: true }
  });
  first = create();
  second = create();
  if (process.platform === 'darwin' && (!second.isClosable() || !second.isMinimizable() || !second.isFullScreenable())) {
    throw new Error('Native window controls are unavailable');
  }
  const guestReady = new Promise((resolve) => second.webContents.once('did-attach-webview', (_event, guest) => {
    if (guest.isLoading()) guest.once('did-finish-load', () => resolve(guest));
    else resolve(guest);
  }));
  const page = 'data:text/html,' + encodeURIComponent(`<!doctype html><script>require('electron').ipcRenderer.on('lastbrowser:browser:shortcut', (_event, data) => require('electron').ipcRenderer.send('shortcut-observed', data.action))</script><input autofocus><webview src="data:text/html,guest"></webview>`);
  await Promise.all([first.loadURL(page), second.loadURL(page)]);
  const guest = await Promise.race([guestReady, new Promise((_, reject) => setTimeout(() => reject(new Error('Guest did not attach')), 5000))]);
  second.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'T', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
  second.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'T', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
  guest.sendInputEvent({ type: 'keyDown', keyCode: 'T', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
  guest.sendInputEvent({ type: 'keyUp', keyCode: 'T', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] });
  if (process.platform === 'darwin') {
    installBrowserChrome(Menu, 'darwin', { locale: 'de-AT', onBrowserAction: action => second.webContents.send('lastbrowser:browser:shortcut', { action }) });
    const item = Menu.getApplicationMenu()?.items.find(entry => entry.label === 'Ablage')?.submenu?.items.find(entry => entry.label === 'Neuer Tab');
    if (!item) throw new Error('Native browser menu item missing');
    item.click(item, second, {});
  }
  await new Promise(resolve => setTimeout(resolve, 300));
  const expected = process.platform === 'darwin' ? 3 : 2;
  const ok = events.length === expected && events.every(event => event.id === second.webContents.id && event.action === 'new-tab');
  console.log(`Shortcut ownership: ${ok ? 'PASS' : 'FAIL'} (${JSON.stringify(events)})`);
  finish(ok ? 0 : 1);
} catch (error) {
  console.error(error);
  finish(1);
}
}
void main();
