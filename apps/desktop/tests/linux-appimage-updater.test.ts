import type { DownloadExecutorTask } from 'electron-updater/out/AppUpdater.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinuxAppImageUpdater } from '../src/main/linux-appimage-updater.js';

const mocks = vi.hoisted(() => ({
  done: vi.fn(),
  clear: vi.fn(),
  task: vi.fn(),
  install: vi.fn(),
  readFile: vi.fn(),
  verify: vi.fn(),
  download: vi.fn(),
  fresh: false,
  artifact: '/cache/pending/Lastbrowser-0.1.56-x86_64.AppImage',
}));

vi.mock('node:fs/promises', () => ({ readFile: mocks.readFile }));
vi.mock('../src/main/linux-update-signature.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/linux-update-signature.js')>();
  return { ...actual, verifyLinuxUpdateSignature: mocks.verify };
});
vi.mock('electron-updater/out/DownloadedUpdateHelper.js', () => ({
  default: { DownloadedUpdateHelper: class {
    cacheDirForPendingUpdate = '/cache/pending';
    async validateDownloadedPath() { return mocks.fresh ? null : mocks.artifact; }
    clear = mocks.clear;
  } },
}));
vi.mock('electron-updater', () => ({
  default: { AppImageUpdater: class {
    protected app = { appUpdateConfigPath: '/Lastbrowser/resources/app-update.yml', baseCachePath: '/cache' };
    protected downloadedUpdateHelper: { validateDownloadedPath(): Promise<string | null>; cacheDirForPendingUpdate: string } | null = null;
    httpExecutor = { download: mocks.download };
    install(...args: unknown[]) { return mocks.install(...args); }
    async executeDownload(options: DownloadExecutorTask) {
      const cached = this.downloadedUpdateHelper
        ? await this.downloadedUpdateHelper.validateDownloadedPath()
        : mocks.fresh ? null : mocks.artifact;
      if (cached === null) {
        await options.task(mocks.artifact, {} as Parameters<DownloadExecutorTask['task']>[1], null, async () => {});
      }
      await mocks.done({ downloadedFile: mocks.artifact });
      return [mocks.artifact];
    }
  } },
}));

class TestUpdater extends LinuxAppImageUpdater {
  run() {
    return this.executeDownload({
      task: mocks.task,
      fileInfo: { url: new URL('https://github.com/example/releases/download/v0.1.56/Lastbrowser-0.1.56-x86_64.AppImage') },
      downloadUpdateOptions: { requestHeaders: {}, cancellationToken: null },
    } as unknown as DownloadExecutorTask);
  }
}

describe('Linux AppImage updater', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.fresh = false;
    mocks.readFile.mockResolvedValue('updaterCacheDirName: lastbrowser-updater\n');
    mocks.clear.mockResolvedValue(undefined);
    mocks.install.mockReturnValue(true);
    mocks.verify.mockResolvedValue(null);
    mocks.download.mockResolvedValue(undefined);
  });

  it('verifies a cached AppImage before exposing the completed download', async () => {
    await expect(new TestUpdater().run()).resolves.toEqual([mocks.artifact]);
    expect(mocks.verify).toHaveBeenCalledWith(mocks.artifact, { releaseDir: '/cache/pending' });
    expect(mocks.verify.mock.invocationCallOrder[0]).toBeLessThan(mocks.done.mock.invocationCallOrder[0]);
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('downloads signed manifests before verifying a fresh AppImage', async () => {
    mocks.fresh = true;
    await expect(new TestUpdater().run()).resolves.toEqual([mocks.artifact]);
    expect(mocks.download).toHaveBeenCalledTimes(2);
    expect(mocks.verify).toHaveBeenCalledWith(mocks.artifact, { releaseDir: '/cache/pending' });
  });

  it('clears rejected downloads and emits no completed update event', async () => {
    mocks.verify.mockResolvedValue('The downloaded update does not match the signed SHA256 checksum.');
    await expect(new TestUpdater().run()).rejects.toMatchObject({ code: 'ERR_UPDATER_INVALID_SIGNATURE' });
    expect(mocks.clear).toHaveBeenCalledOnce();
    expect(mocks.done).not.toHaveBeenCalled();
  });

  it('prevents quit install while verification is still running', async () => {
    let accept!: (value: null) => void;
    mocks.verify.mockReturnValue(new Promise(resolve => { accept = resolve; }));
    const updater = new TestUpdater();
    const pending = updater.run();
    await vi.waitFor(() => expect(mocks.verify).toHaveBeenCalledOnce());
    expect(updater.install()).toBe(false);
    accept(null);
    await pending;
    expect(updater.install()).toBe(true);
  });
});