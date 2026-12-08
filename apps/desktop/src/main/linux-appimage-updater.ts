import electronUpdater from 'electron-updater';
import type { DownloadExecutorTask } from 'electron-updater/out/AppUpdater.js';
import updateHelpers from 'electron-updater/out/DownloadedUpdateHelper.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  LINUX_SHA256_SIG_FILE,
  LINUX_SHA256_SUMS_FILE,
  verifyLinuxUpdateSignature,
} from './linux-update-signature.js';

const { load } = createRequire(import.meta.url)('js-yaml') as { load: (source: string) => unknown };

function manifestUrlsForArtifact(artifactUrl: URL): { sums: URL; sig: URL } {
  const directory = artifactUrl.pathname.replace(/\/[^/]+$/, '');
  return {
    sums: new URL(`${directory}/${LINUX_SHA256_SUMS_FILE}`, artifactUrl.origin),
    sig: new URL(`${directory}/${LINUX_SHA256_SIG_FILE}`, artifactUrl.origin),
  };
}

class SignedDownloadedUpdateHelper extends updateHelpers.DownloadedUpdateHelper {
  constructor(cachePath: string) {
    super(cachePath);
  }

  async validateDownloadedPath(...args: Parameters<InstanceType<typeof updateHelpers.DownloadedUpdateHelper>['validateDownloadedPath']>): Promise<string | null> {
    const artifact = await super.validateDownloadedPath(...args);
    if (artifact === null) return null;
    const releaseDir = path.dirname(artifact);
    const rejected = await verifyLinuxUpdateSignature(artifact, { releaseDir });
    if (rejected === null) return artifact;
    await this.clear().catch(() => undefined);
    throw Object.assign(new Error(rejected), { code: 'ERR_UPDATER_INVALID_SIGNATURE' });
  }
}

export class LinuxAppImageUpdater extends electronUpdater.AppImageUpdater {
  private checkingDownload = false;

  protected async executeDownload(taskOptions: DownloadExecutorTask): Promise<string[]> {
    this.checkingDownload = true;
    try {
      if (!this.downloadedUpdateHelper) await this.initializeSignedCache();
      const fileInfo = taskOptions.fileInfo;
      const manifestUrls = manifestUrlsForArtifact(fileInfo.url);
      const headers = taskOptions.downloadUpdateOptions.requestHeaders;
      const cancellationToken = taskOptions.downloadUpdateOptions.cancellationToken;
      const originalTask = taskOptions.task;

      return await super.executeDownload({
        ...taskOptions,
        task: async (destinationFile, downloadOptions, packageFile, removeTempDirIfAny) => {
          const downloadedUpdateHelper = this.downloadedUpdateHelper;
          if (!downloadedUpdateHelper) {
            throw new Error('The Linux update cache is not initialized.');
          }
          const cacheDir = downloadedUpdateHelper.cacheDirForPendingUpdate;
          const sumsPath = path.join(cacheDir, LINUX_SHA256_SUMS_FILE);
          const sigPath = path.join(cacheDir, LINUX_SHA256_SIG_FILE);

          const httpExecutor = (this as unknown as { httpExecutor: { download(url: URL, destination: string, options: object): Promise<unknown> } }).httpExecutor;
          await httpExecutor.download(manifestUrls.sums, sumsPath, {
            headers,
            cancellationToken,
          });
          await httpExecutor.download(manifestUrls.sig, sigPath, {
            headers,
            cancellationToken,
          });

          await originalTask(destinationFile, downloadOptions, packageFile, removeTempDirIfAny);

          const rejected = await verifyLinuxUpdateSignature(destinationFile, { releaseDir: cacheDir });
          if (rejected !== null) {
            await removeTempDirIfAny();
            throw Object.assign(new Error(rejected), { code: 'ERR_UPDATER_INVALID_SIGNATURE' });
          }
        },
      });
    } finally {
      this.checkingDownload = false;
    }
  }

  install(isSilent?: boolean, isForceRunAfter?: boolean): boolean {
    if (this.checkingDownload) return false;
    return super.install(isSilent, isForceRunAfter);
  }

  private async initializeSignedCache(): Promise<void> {
    const config = load(await readFile(this.app.appUpdateConfigPath, 'utf8'));
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error('The Linux update configuration could not be verified.');
    }
    const updaterCacheDirName = (config as Record<string, unknown>).updaterCacheDirName;
    if (typeof updaterCacheDirName !== 'string' || !/^[a-z0-9][a-z0-9_.-]*$/i.test(updaterCacheDirName)) {
      throw new Error('The Linux update cache configuration is invalid.');
    }
    this.downloadedUpdateHelper = new SignedDownloadedUpdateHelper(path.join(this.app.baseCachePath, updaterCacheDirName));
  }
}