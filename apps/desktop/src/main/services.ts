import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { app } from 'electron';
import { formatCdpUrl, isCdpEnabled, resolveCdpPort } from './cdp.js';
import { withAbortTimeout } from './bounded-request.js';
import { recoverHungSidekickPort, systemPortRecoveryDeps, type PortRecoveryOutcome } from './sidekick-port-recovery.js';
import { applyLocalAiOptionalRootEnv, resolveLocalAiOptionalPackageRoot } from './local-ai-optional-package.js';

export type ServiceLayout = {
  resourcesDir: string;
  runtimeDir: string;
  sidekickDir: string;
  webuiDir: string;
  webuiServer: string;
  /** Sidekick is served by the in-tree FastAPI application. */
  webuiMode: 'monorepo';
  pythonExe: string;
  bridgeToken: string;
};

export type ServiceStatus = {
  sidekick: 'starting' | 'ready' | 'stopped' | 'missing' | 'error';
  webuiHealth: 'unknown' | 'checking' | 'ready' | 'unreachable';
  webuiUrl: string;
  port: number | null;
  runtimeDir: string;
  lastError: string | null;
  /** Where the running Sidekick code came from. */
  source: 'bundled' | 'runtime';
  version: string | null;
  runtimeGeneration: string | null;
};

export type PortResolver = (preferredPort: number) => Promise<number>;
export type WebuiHealthChecker = (webuiUrl: string) => Promise<{ ok: boolean; error?: string }>;
export type HungPortRecoverer = (preferredPort: number) => Promise<PortRecoveryOutcome>;

function stopWebuiProcess(child: ChildProcess, requireTree = false): void {
  const windowsDir = process.env.SystemRoot || process.env.WINDIR;
  if (process.platform === 'win32' && windowsDir && child.pid && child.exitCode === null && child.signalCode === null) {
    // TerminateProcess only stops the Python supervisor. Stop its tree before
    // the portable launcher tries to remove the extracted runtime.
    const result = spawnSync(path.join(windowsDir, 'System32', 'taskkill.exe'),
      ['/F', '/T', '/PID', String(child.pid)], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
    if (result.status === 0) return;
  }
  if (requireTree && process.platform === 'win32') throw new Error('Windows did not confirm Sidekick process tree shutdown');
  child.kill();
}

async function closeSidekickWriter(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  let closed: () => void = () => {};
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const completion = new Promise<void>((resolve, reject) => {
    closed = resolve;
    child.once('close', closed);
    timeout = setTimeout(() => reject(new Error('A Sidekick process did not close')), 8000);
  });
  try {
    stopWebuiProcess(child, true);
    await completion;
  } finally {
    clearTimeout(timeout);
    child.removeListener('close', closed);
  }
}

/** Minimum gap between forced restarts of an unresponsive backend. */
const FORCED_RESTART_COOLDOWN_MS = 30_000;

/** The state directory injected into the Sidekick process for auth/settings. */
export function getSidecarStateDirectory(layout: ServiceLayout): string {
  return path.join(layout.runtimeDir, 'webui');
}

export type SidecarLaunch = {
  args: string[];
  cwd: string;
};

/**
 * Read the Sidekick version from the bundled in-tree monorepo. The checked-in
 * source writes `web/api/_version.py`; the integration manifest is a fallback
 * for older packaged copies.
 */
export function readSidekickVersion(sidekickDir: string): string | null {
  const versionFile = path.join(sidekickDir, 'web', 'api', '_version.py');
  try {
    const raw = readFileSync(versionFile, 'utf8');
    const match = raw.match(/__version__\s*=\s*['"]([^'"]+)['"]/);
    if (match) return match[1];
  } catch {
    // No version file — fall through.
  }
  const manifest = path.join(path.dirname(sidekickDir), 'sidekick-source.json');
  try {
    const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string };
    if (parsed.version) return parsed.version;
  } catch {
    // No manifest either.
  }
  return null;
}

/**
 * Build the sidecar launch command.
 *
 * monorepo: the live Sidekick layout — `python -m cli.supervised_web`
 *           which runs uvicorn and exits when Electron's pid is gone.
 * legacy:   the older split layout — `python <webui>/server.py`.
 */
export function buildSidecarLaunch(layout: ServiceLayout, webuiPort: number): SidecarLaunch {
  return {
    args: ['-m', 'cli.supervised_web', '--host', '127.0.0.1', '--port', String(webuiPort)],
    cwd: layout.sidekickDir
  };
}

export function resolveExistingRuntimeDirectory(directory: string): string {
  // MSIX redirects files but can leave directory realpath results virtual.
  // Use the existing store's physical parent only after proving it is the
  // very same directory. Never follow a store symlink into another Home.
  try {
    const physical = path.dirname(realpathSync.native(path.join(directory, 'state.db')));
    const source = statSync(directory, { bigint: true });
    const target = statSync(physical, { bigint: true });
    if (source.isDirectory() && target.isDirectory() && source.ino !== 0n
      && source.dev === target.dev && source.ino === target.ino) return physical;
  } catch { /* New profiles have no store yet. Keep their configured Home. */ }
  return directory;
}

export function sidecarPythonExecutableName(platform: NodeJS.Platform | string = process.platform): string {
  return platform === 'win32' ? 'python.exe' : 'python3';
}

export function resolveServiceLayout(
  resourcesDir: string,
  runtimeRoot = defaultRuntimeRoot(),
  env: Partial<Record<'LASTBROWSER_WEBUI_PYTHON' | 'HERMES_WEBUI_PYTHON', string>> = process.env,
  platform: NodeJS.Platform | string = process.platform,
  isPackaged = false
): ServiceLayout {
  const normalizedResources = path.normalize(resourcesDir);
  const runtimeDir = resolveExistingRuntimeDirectory(path.join(runtimeRoot, 'runtime'));
  const servicesDir = path.join(normalizedResources, 'services');
  const bundledSidekickDir = path.join(servicesDir, 'sidekick');
  const webuiDir = bundledSidekickDir;
  const pythonName = sidecarPythonExecutableName(platform);
  const resourcesPythonExe = path.join(normalizedResources, 'runtime', 'python', pythonName);
  const workspacePythonExe = path.join(normalizedResources, 'apps', 'desktop', 'runtime', 'python', pythonName);
  const bundledPythonExe = existsSync(resourcesPythonExe)
    ? resourcesPythonExe
    : existsSync(workspacePythonExe)
      ? workspacePythonExe
      : platform === 'win32'
        ? resourcesPythonExe
        : pythonName;
  if (platform === 'linux' && isPackaged && !existsSync(resourcesPythonExe)) {
    throw new Error(`Packaged Linux Sidekick runtime is missing: ${resourcesPythonExe}`);
  }
  const pythonExe = platform === 'linux' && isPackaged
    ? resourcesPythonExe
    : env.LASTBROWSER_WEBUI_PYTHON || env.HERMES_WEBUI_PYTHON || bundledPythonExe;

  const bundledEntry = path.join(bundledSidekickDir, 'cli', 'web_server.py');
  // `services/sidekick` is the tracked source of truth. Ignore any legacy
  // runtime/sidekick directory left by older builds; runtime code must never
  // be sourced from an external checkout or downloaded overlay.
  const sidekickDir = bundledSidekickDir;
  const sidekickEntry = bundledEntry;

  return {
    resourcesDir: normalizedResources,
    runtimeDir,
    sidekickDir,
    webuiDir,
    // The in-tree monorepo is launched as `uvicorn cli.web_server:app`.
    webuiServer: sidekickEntry,
    webuiMode: 'monorepo',
    pythonExe,
    bridgeToken: randomBytes(24).toString('hex')
  };
}

/** Official OpenCode CLI used for the no-key free chat route. */
export function resolveOpenCodeClientPath(layout: Pick<ServiceLayout, 'sidekickDir'>, platform: NodeJS.Platform | string = process.platform): string | undefined {
  const fileName = platform === 'win32' ? 'opencode.exe' : 'opencode';
  const candidates = [
    path.join(layout.sidekickDir, 'vendor', 'opencode', fileName),
    path.join(layout.sidekickDir, 'vendor', 'opencode', 'opencode')
  ];
  return candidates.find(candidate => existsSync(candidate));
}

export function buildSidecarEnvironment(
  layout: ServiceLayout,
  webuiPort: number,
  options?: { localAiOptionalRoot?: string | null }
): NodeJS.ProcessEnv {
  const webuiPortValue = String(webuiPort);
  const webuiBaseUrl = `http://127.0.0.1:${webuiPortValue}`;
  const stateDirectory = getSidecarStateDirectory(layout);
  const env: NodeJS.ProcessEnv = applyLocalAiOptionalRootEnv({
    ...process.env,
    LASTBROWSER_HOME: layout.runtimeDir,
    LASTBROWSER_WEBUI_AGENT_DIR: layout.sidekickDir,
    LASTBROWSER_WEBUI_STATE_DIR: stateDirectory,
    LASTBROWSER_WEBUI_PORT: webuiPortValue,
    LASTBROWSER_WEBUI_URL: webuiBaseUrl,
    LASTBROWSER_WEBUI_PYTHON: layout.pythonExe,
    LASTBROWSER_BRIDGE_TOKEN: layout.bridgeToken,
    LASTBROWSER_INTEGRATED: '1',
    SIDEKICK_HOME: layout.runtimeDir,
    SIDEKICK_BASE_HOME: layout.runtimeDir,
    SIDEKICK_AGENT_DIR: layout.sidekickDir,
    SIDEKICK_BRIDGE_TOKEN: layout.bridgeToken,
    // The live monorepo resolves its agent dir via SIDEKICK_WEBUI_AGENT_DIR,
    // its state dir via SIDEKICK_WEBUI_STATE_DIR, and its port via
    // SIDEKICK_WEBUI_PORT. Without these the WebUI falls back to defaults and
    // writes state (settings, auth, sessions) to the wrong directory.
    SIDEKICK_WEBUI_AGENT_DIR: layout.sidekickDir,
    SIDEKICK_WEBUI_STATE_DIR: stateDirectory,
    SIDEKICK_WEBUI_PYTHON: layout.pythonExe,
    SIDEKICK_WEBUI_PORT: webuiPortValue,
    SIDEKICK_WEBUI_NO_BROWSER: '1',
    SIDEKICK_STATE_DIR: stateDirectory,
    LASTBROWSER_ELECTRON_PID: String(process.pid),
    HERMES_HOME: layout.runtimeDir,
    HERMES_WEBUI_AGENT_DIR: layout.sidekickDir,
    HERMES_WEBUI_STATE_DIR: stateDirectory,
    HERMES_WEBUI_PORT: webuiPortValue,
    HERMES_WEBUI_BROWSER_BASE_URL: webuiBaseUrl,
    HERMES_WEBUI_PYTHON: layout.pythonExe,
    HERMES_PYTHON: layout.pythonExe,
    HERMES_WEBUI_NO_BROWSER: '1',
    PYTHONPATH: process.env.PYTHONPATH
      ? `${layout.sidekickDir}${path.delimiter}${process.env.PYTHONPATH}`
      : layout.sidekickDir
  }, options?.localAiOptionalRoot);
  const openCodePlatform = layout.pythonExe.toLowerCase().endsWith('.exe') ? 'win32' : process.platform;
  const bundledOpenCode = resolveOpenCodeClientPath(layout, openCodePlatform);
  if (bundledOpenCode) {
    env.LASTBROWSER_OPENCODE_BIN = bundledOpenCode;
    const pinnedDigest = process.env.LASTBROWSER_OPENCODE_SHA256?.trim()
      || (openCodePlatform === 'win32'
        ? 'b4b4cbf6270d5bfaac54c08933a3a7c6068f9288bdc20cbe435f7621d7d0eda6'
        : '');
    if (pinnedDigest) env.LASTBROWSER_OPENCODE_SHA256 = pinnedDigest;
  }
  if (isCdpEnabled()) {
    const cdpPort = String(resolveCdpPort());
    const cdpUrl = formatCdpUrl(Number(cdpPort));
    env.BROWSER_CDP_URL = cdpUrl;
    env.LASTBROWSER_CDP_URL = cdpUrl;
    env.LASTBROWSER_CDP_PORT = cdpPort;
  }
  return env;
}

export async function isPortAvailable(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

export async function findAvailablePort(preferredPort: number, host = '127.0.0.1', attempts = 50): Promise<number> {
  for (let offset = 0; offset < attempts; offset += 1) {
    const port = preferredPort + offset;
    if (await isPortAvailable(port, host)) return port;
  }
  throw new Error(`No free local WebUI port found from ${preferredPort} to ${preferredPort + attempts - 1}.`);
}

export async function checkWebuiHealth(
  webuiUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 3000
): Promise<{ ok: boolean; error?: string }> {
  try {
    const result = await withAbortTimeout(async (signal) => {
      // /health is public and does no provider, credential, or catalog work, so
      // it answers while the onboarding status route may still be waiting on
      // an OAuth refresh or model catalog lock.
      const response = await fetchImpl(new URL('/health', webuiUrl), { signal });
      // 401/403 still prove the server is up and routing — the newer FastAPI
      // WebUI protects this endpoint with auth, so treating those as failure
      // would leave the sidecar permanently "unreachable".
      if (response.status === 401 || response.status === 403) {
        await response.arrayBuffer();
        return { ok: true as const };
      }
      if (!response.ok) return { ok: false as const, error: `HTTP ${response.status}` };
      await response.arrayBuffer();
      return { ok: true as const };
    }, timeoutMs);
    return result;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export type DoctorCheck = {
  type: 'ok' | 'warn' | 'fail' | 'info';
  text: string;
  detail?: string;
};

export type DoctorCategory = {
  name: string;
  checks: DoctorCheck[];
  status: 'ok' | 'warn' | 'fail';
};

export type DoctorReport = {
  timestamp: number;
  exitCode: number;
  rawOutput: string;
  categories: DoctorCategory[];
  issues: string[];
  summary: {
    passed: number;
    warnings: number;
    failures: number;
  };
};

function extractCheckTextAndDetail(content: string): { text: string; detail?: string } {
  const trimmed = content.trim();
  if (!trimmed.endsWith(')')) {
    return { text: trimmed };
  }

  // Find the matching opening parenthesis for the closing paren at the end
  let depth = 0;
  let splitIdx = -1;
  for (let i = trimmed.length - 1; i >= 0; i--) {
    if (trimmed[i] === ')') depth++;
    else if (trimmed[i] === '(') {
      depth--;
      if (depth === 0) {
        splitIdx = i;
        break;
      }
    }
  }

  if (splitIdx > 0) {
    const mainText = trimmed.slice(0, splitIdx).trim();
    const detailText = trimmed.slice(splitIdx + 1, -1).trim();
    if (mainText && detailText) {
      return { text: mainText, detail: detailText };
    }
  }

  return { text: trimmed };
}

export function parseDoctorOutput(raw: string, exitCode: number): DoctorReport {
  const clean = raw
    .replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, '')
    .replace(/\u001b\].*?\u0007/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = clean.split('\n');
  const categories: DoctorCategory[] = [];
  let currentCategory: DoctorCategory | null = null;
  const issues: string[] = [];
  let inIssues = false;
  let passed = 0;
  let warnings = 0;
  let failures = 0;

  for (let line of lines) {
    line = line.trimEnd();
    if (!line) continue;

    // Check if issues section started
    if (/issue\(s\)\s+to\s+address:/i.test(line)) {
      inIssues = true;
      continue;
    }

    if (inIssues) {
      const issueMatch = line.match(/^\s*\d+\.\s*(.+)$/);
      if (issueMatch) {
        issues.push(issueMatch[1].trim());
        continue;
      }
      if (line.startsWith('Tip:') || line.startsWith('───')) {
        continue;
      }
    }

    // Category line starts with ◆
    if (line.includes('◆')) {
      const catName = line.replace(/^.*?◆\s*/, '').trim();
      if (catName) {
        currentCategory = {
          name: catName,
          checks: [],
          status: 'ok'
        };
        categories.push(currentCategory);
        continue;
      }
    }

    // Check lines start with ✓, ✔, ⚠, ✗, ✘, → or similar
    const checkMatch = line.match(/([✓✔⚠✗✘→])\s+(.+)$/);
    if (checkMatch) {
      const symbol = checkMatch[1];
      const fullText = checkMatch[2].trim();

      let type: DoctorCheck['type'] = 'info';
      if (symbol === '✓' || symbol === '✔') {
        type = 'ok';
        passed++;
      } else if (symbol === '⚠') {
        type = 'warn';
        warnings++;
      } else if (symbol === '✗' || symbol === '✘') {
        type = 'fail';
        failures++;
      } else {
        type = 'info';
      }

      const { text, detail } = extractCheckTextAndDetail(fullText);
      const check: DoctorCheck = { type, text };
      if (detail) {
        check.detail = detail;
      }

      if (!currentCategory) {
        currentCategory = {
          name: 'General',
          checks: [],
          status: 'ok'
        };
        categories.push(currentCategory);
      }

      currentCategory.checks.push(check);

      if (type === 'fail') {
        currentCategory.status = 'fail';
      } else if (type === 'warn' && currentCategory.status === 'ok') {
        currentCategory.status = 'warn';
      }
    }
  }

  return {
    timestamp: Date.now(),
    exitCode,
    rawOutput: raw,
    categories,
    issues,
    summary: {
      passed,
      warnings,
      failures
    }
  };
}

export type GatewayStatus = {
  running: boolean;
  pid: number | null;
  lastError: string | null;
  startedAt: number | null;
};

export class SidecarServices {
  private webuiProcess: ChildProcess | null = null;
  private gatewayProcess: ChildProcess | null = null;
  private startPromise: Promise<ServiceStatus> | null = null;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private healthCheckGeneration: string | null = null;
  private status: ServiceStatus;
  private gatewayStatus: GatewayStatus = {
    running: false,
    pid: null,
    lastError: null,
    startedAt: null
  };
  private isStopping = false;
  private migrationStop: Promise<void> | undefined;
  private announcedRuntimeGeneration: string | null = null;
  private runtimeReadyListener: ((generation: string) => void) | null = null;
  private lastForcedRestartAt = 0;
  private localAiOptionalRoot: string | null = null;

  onRuntimeReady(listener: (generation: string) => void): void {
    this.runtimeReadyListener = listener;
  }

  constructor(
    private readonly layout: ServiceLayout,
    private readonly preferredWebuiPort = 8787,
    private readonly spawnImpl = spawn,
    private readonly portResolver: PortResolver = findAvailablePort,
    private readonly healthChecker: WebuiHealthChecker = checkWebuiHealth,
    private readonly recoverPort: HungPortRecoverer = (port) => recoverHungSidekickPort(port, systemPortRecoveryDeps(process.platform, {
      isPortAvailable,
      checkHealth: (url) => checkWebuiHealth(url),
      log: (message) => console.warn(message)
    }))
  ) {
    this.status = {
      sidekick: 'stopped',
      webuiHealth: 'unknown',
      webuiUrl: '',
      port: null,
      lastError: null,
      runtimeDir: this.layout.runtimeDir,
      source: this.layout.sidekickDir.includes(`${path.sep}runtime${path.sep}`) ? 'runtime' : 'bundled',
      version: readSidekickVersion(this.layout.sidekickDir),
      runtimeGeneration: null
    };
  }

  getLayout(): ServiceLayout {
    return this.layout;
  }

  getStatus(): ServiceStatus {
    return { ...this.status };
  }

  private async refreshLocalAiOptionalRoot(): Promise<void> {
    this.localAiOptionalRoot = await resolveLocalAiOptionalPackageRoot();
  }

  private sidecarEnvironment(webuiPort: number): NodeJS.ProcessEnv {
    return buildSidecarEnvironment(this.layout, webuiPort, {
      localAiOptionalRoot: this.localAiOptionalRoot
    });
  }

  getGatewayStatus(): GatewayStatus {
    return { ...this.gatewayStatus };
  }

  startGateway(): Promise<GatewayStatus> {
    if (this.gatewayProcess || this.migrationStop) {
      return Promise.resolve(this.getGatewayStatus());
    }

    const port = this.status.port || this.preferredWebuiPort;
    const env: NodeJS.ProcessEnv = {
      ...this.sidecarEnvironment(port),
      SIDEKICK_NONINTERACTIVE: '1',
      PYTHONUNBUFFERED: '1'
    };

    try {
      this.gatewayProcess = this.spawnImpl(
        this.layout.pythonExe,
        ['-m', 'sidekick_cli.main', 'gateway', 'run'],
        {
          cwd: this.layout.sidekickDir,
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );

      this.gatewayProcess.stdout?.on('data', (chunk: Buffer) => {
        console.log(`[gateway] ${chunk.toString().trimEnd()}`);
      });
      this.gatewayProcess.stderr?.on('data', (chunk: Buffer) => {
        console.error(`[gateway] ${chunk.toString().trimEnd()}`);
      });

      this.gatewayProcess.once('spawn', () => {
        this.gatewayStatus = {
          running: true,
          pid: this.gatewayProcess?.pid ?? null,
          lastError: null,
          startedAt: Date.now()
        };
      });

      this.gatewayProcess.once('error', (err: Error) => {
        this.gatewayStatus = {
          running: false,
          pid: null,
          lastError: err.message,
          startedAt: null
        };
        this.gatewayProcess = null;
      });

      this.gatewayProcess.once('exit', (code, signal) => {
        this.gatewayStatus = {
          running: false,
          pid: null,
          lastError: code !== 0 && code !== null ? `Gateway exited (code=${code}, signal=${signal})` : null,
          startedAt: null
        };
        this.gatewayProcess = null;
      });

      this.gatewayStatus = {
        running: true,
        pid: this.gatewayProcess.pid ?? null,
        lastError: null,
        startedAt: Date.now()
      };
      return Promise.resolve(this.getGatewayStatus());
    } catch (error) {
      this.gatewayStatus = {
        running: false,
        pid: null,
        lastError: error instanceof Error ? error.message : String(error),
        startedAt: null
      };
      this.gatewayProcess = null;
      return Promise.resolve(this.getGatewayStatus());
    }
  }

  stopGateway(): Promise<GatewayStatus> {
    if (this.gatewayProcess) {
      try {
        this.gatewayProcess.kill();
      } catch {}
      this.gatewayProcess = null;
    }
    this.gatewayStatus = {
      running: false,
      pid: null,
      lastError: null,
      startedAt: null
    };
    return Promise.resolve(this.getGatewayStatus());
  }

  async restartGateway(): Promise<GatewayStatus> {
    await this.stopGateway();
    return await this.startGateway();
  }

  runDoctor(options?: { fix?: boolean }): Promise<DoctorReport> {
    return new Promise((resolve) => {
      const port = this.status.port || this.preferredWebuiPort;
      const env: NodeJS.ProcessEnv = {
        ...this.sidecarEnvironment(port),
        SIDEKICK_NONINTERACTIVE: '1',
        PYTHONUNBUFFERED: '1'
      };

      const args = ['-m', 'sidekick_cli.main', 'doctor'];
      if (options?.fix) {
        args.push('--fix');
      }

      let stdout = '';
      let stderr = '';
      const stdoutDecoder = new StringDecoder('utf8');
      const stderrDecoder = new StringDecoder('utf8');
      let settled = false;

      try {
        const proc = this.spawnImpl(this.layout.pythonExe, args, {
          cwd: this.layout.sidekickDir,
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        });

        proc.stdout?.on('data', (chunk: Buffer) => {
          stdout += stdoutDecoder.write(chunk);
        });

        proc.stderr?.on('data', (chunk: Buffer) => {
          stderr += stderrDecoder.write(chunk);
        });

        proc.once('error', (err: Error) => {
          if (settled) return;
          settled = true;
          const report = parseDoctorOutput(
            `Error executing doctor: ${err.message}\n${stderr}${stderrDecoder.end()}`,
            1
          );
          resolve(report);
        });

        // Wait for close rather than exit: child-process output streams may
        // still have buffered data after exit has fired.
        proc.once('close', (code) => {
          if (settled) return;
          settled = true;
          stdout += stdoutDecoder.end();
          stderr += stderrDecoder.end();
          const combined = stdout + (stderr ? `\n${stderr}` : '');
          const report = parseDoctorOutput(combined, code ?? 0);
          resolve(report);
        });
      } catch (err) {
        const report = parseDoctorOutput(
          `Failed to spawn doctor process: ${err instanceof Error ? err.message : String(err)}`,
          1
        );
        resolve(report);
      }
    });
  }

  start(): Promise<ServiceStatus> {
    if (this.webuiProcess || this.migrationStop) return Promise.resolve(this.getStatus());
    if (this.startPromise) return this.startPromise;

    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async startInternal(): Promise<ServiceStatus> {
    this.isStopping = false;
    this.status = { ...this.status, sidekick: 'starting' };

    if (!existsSync(this.layout.webuiServer)) {
      this.status = {
        ...this.status,
        sidekick: 'missing',
        webuiHealth: 'unreachable',
        lastError: `Bundled Sidekick entrypoint is missing: ${this.layout.webuiServer}`
      };
      return this.getStatus();
    }

    // A backend from an earlier session may still hold the preferred port while
    // no longer answering HTTP. Kill that Sidekick process (only when its command
    // line proves it is ours) so this start reuses the port instead of drifting
    // to the next free one and leaving the hung process behind.
    try {
      await this.recoverPort(this.preferredWebuiPort);
    } catch {
      // Recovery is best-effort; port selection below still works.
    }

    let webuiPort: number;
    try {
      webuiPort = await this.portResolver(this.preferredWebuiPort);
    } catch (error) {
      this.status = {
        ...this.status,
        sidekick: 'error',
        webuiHealth: 'unreachable',
        runtimeGeneration: null,
        lastError: error instanceof Error ? error.message : String(error)
      };
      return this.getStatus();
    }

    if (this.migrationStop) return this.getStatus();
    await this.refreshLocalAiOptionalRoot();
    const webuiUrl = `http://127.0.0.1:${webuiPort}`;
    const env = this.sidecarEnvironment(webuiPort);
    this.status = { ...this.status, webuiUrl, port: webuiPort, webuiHealth: 'checking', lastError: null, runtimeGeneration: randomUUID() };
    env.LASTBROWSER_RUNTIME_GENERATION = this.status.runtimeGeneration || '';

    try {
      const launch = buildSidecarLaunch(this.layout, webuiPort);
      // Capture stderr: a crash during an OAuth flow is otherwise invisible
      // (stdio: 'ignore' swallows the traceback), which makes sidecar failures
      // impossible to diagnose from the app.
      this.webuiProcess = this.spawnImpl(
        this.layout.pythonExe,
        launch.args,
        {
          cwd: launch.cwd,
          env,
          windowsHide: true,
          // Let the supervisor reap Uvicorn after Electron's Windows job closes.
          detached: process.platform === 'win32',
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );
      this.webuiProcess.stdout?.on('data', (chunk: Buffer) => {
        console.log(`[sidekick] ${chunk.toString().trimEnd()}`);
      });
      this.webuiProcess.stderr?.on('data', (chunk: Buffer) => {
        console.error(`[sidekick] ${chunk.toString().trimEnd()}`);
      });
    } catch (error) {
      this.status = {
        ...this.status,
        sidekick: 'error',
        webuiHealth: 'unreachable',
        lastError: error instanceof Error ? error.message : String(error)
      };
      this.webuiProcess = null;
      return this.getStatus();
    }

    // Events from a child that was already replaced (for example by a forced
    // restart) must not clear the state of the current child.
    const child = this.webuiProcess;
    const isCurrentChild = () => this.webuiProcess === child;
    child.once('spawn', () => {
      if (!isCurrentChild()) return;
      this.status = { ...this.status, sidekick: 'ready', webuiHealth: 'checking', lastError: null };
      this.startHealthLoop();
    });
    child.once('error', (error) => {
      if (!isCurrentChild()) return;
      this.stopHealthLoop();
      this.status = {
        ...this.status,
        sidekick: 'error',
        webuiHealth: 'unreachable',
        runtimeGeneration: null,
        lastError: error.message
      };
      this.webuiProcess = null;
    });
    child.once('exit', (code, signal) => {
      if (!isCurrentChild()) return;
      this.stopHealthLoop();
      this.webuiProcess = null;
      const wasRunning = this.status.sidekick === 'ready' && !this.isStopping;
      this.status = {
        ...this.status,
        sidekick: 'stopped',
        webuiHealth: 'unreachable',
        runtimeGeneration: null,
        lastError: `Sidekick service stopped (code=${code}, signal=${signal}).`
      };
      // Auto-restart if the process crashed (not a clean stop)
      const signaled = signal === 'SIGTERM' || signal === 'SIGKILL';
      if (wasRunning && !this.isStopping && ((code !== 0 && code !== null) || signaled)) {
        console.warn(`[lastbrowser] WebUI process stopped (code=${code}, signal=${signal}), restarting in 2s...`);
        setTimeout(() => {
          if (!this.webuiProcess && !this.isStopping) {
            void this.start();
          }
        }, 2000);
      }
    });
    return this.getStatus();
  }

  private startHealthLoop(): void {
    this.stopHealthLoop();
    void this.refreshHealth();
    this.healthTimer = setInterval(() => {
      void this.refreshHealth();
    }, 1500);
    this.healthTimer.unref?.();
  }

  private stopHealthLoop(): void {
    if (!this.healthTimer) return;
    clearInterval(this.healthTimer);
    this.healthTimer = null;
  }

  private async refreshHealth(): Promise<void> {
    const { webuiUrl, runtimeGeneration } = this.status;
    if (!webuiUrl || !runtimeGeneration || this.status.sidekick !== 'ready'
      || this.healthCheckGeneration === runtimeGeneration) return;

    this.healthCheckGeneration = runtimeGeneration;
    let result: { ok: boolean; error?: string };
    try {
      result = await this.healthChecker(webuiUrl);
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      if (this.healthCheckGeneration === runtimeGeneration) this.healthCheckGeneration = null;
    }
    if (this.status.runtimeGeneration !== runtimeGeneration || this.status.sidekick !== 'ready') return;
    if (result.ok) {
      this.status = { ...this.status, webuiHealth: 'ready', lastError: null };
      if (runtimeGeneration !== this.announcedRuntimeGeneration) {
        this.announcedRuntimeGeneration = runtimeGeneration;
        this.runtimeReadyListener?.(runtimeGeneration);
      }
      return;
    }

    this.status = {
      ...this.status,
      webuiHealth: this.status.webuiHealth === 'ready' ? 'ready' : 'checking',
      lastError: result.error || 'Waiting for Sidekick WebUI.'
    };
  }

  /**
   * Restart the backend when it owns our port but no longer answers /health.
   * Guarded by a cooldown so a failing probe cannot restart-loop.
   */
  async restartIfUnresponsive(): Promise<boolean> {
    const { webuiUrl, runtimeGeneration } = this.status;
    if (!webuiUrl || !runtimeGeneration || this.isStopping || this.startPromise) return false;
    if (Date.now() - this.lastForcedRestartAt < FORCED_RESTART_COOLDOWN_MS) return false;
    const health = await this.healthChecker(webuiUrl);
    if (health.ok || this.isStopping || this.status.runtimeGeneration !== runtimeGeneration) return false;
    this.lastForcedRestartAt = Date.now();
    console.warn(`[lastbrowser] Sidekick backend at ${webuiUrl} is not responding (${health.error || 'no response'}); restarting it.`);
    this.stop();
    await this.start();
    return true;
  }

  /** Freeze launches and confirm that both owned writers are offline before copying the profile. */
  stopForProfileMigration(): Promise<void> {
    this.migrationStop ??= this.stopMigrationWriters();
    return this.migrationStop;
  }

  private async stopMigrationWriters(): Promise<void> {
    this.isStopping = true;
    this.stopHealthLoop();
    await this.startPromise;
    const writers = [this.gatewayProcess, this.webuiProcess];
    const stopped = await Promise.allSettled(writers.map(child => child && closeSidekickWriter(child)));
    const failure = stopped.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    this.gatewayProcess = this.webuiProcess = null;
    this.gatewayStatus = { running: false, pid: null, lastError: null, startedAt: null };
    this.status = { ...this.status, sidekick: 'stopped', webuiHealth: 'unreachable', runtimeGeneration: null };
  }

  stop(): void {
    this.isStopping = true;
    this.startPromise = null;
    this.stopHealthLoop();
    if (this.gatewayProcess) {
      try {
        this.gatewayProcess.kill();
      } catch {}
      this.gatewayProcess = null;
      this.gatewayStatus = {
        running: false,
        pid: null,
        lastError: null,
        startedAt: null
      };
    }
    if (!this.webuiProcess) {
      this.status = { ...this.status, sidekick: 'stopped', runtimeGeneration: null };
      return;
    }
    try {
      stopWebuiProcess(this.webuiProcess);
    } catch {}
    this.webuiProcess = null;
    this.status = { ...this.status, sidekick: 'stopped', runtimeGeneration: null };
  }
}

export function appResourcesDir(): string {
  if (app.isPackaged) return process.resourcesPath;
  return findDevelopmentResourcesDir(app.getAppPath(), process.cwd());
}

export function findDevelopmentResourcesDir(appPath: string, cwd = process.cwd()): string {
  const candidates = [
    path.resolve(appPath, '..', '..'),
    path.resolve(appPath, '..', '..', '..', '..'),
    path.resolve(cwd, '..', '..'),
    path.resolve(cwd)
  ];

  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'services', 'sidekick', 'cli', 'web_server.py'))) {
      return candidate;
    }
  }

  return candidates[0];
}

function defaultRuntimeRoot(): string {
  try {
    return app.getPath('userData');
  } catch {
    return path.join(process.env.APPDATA || process.cwd(), 'Lastbrowser');
  }
}
