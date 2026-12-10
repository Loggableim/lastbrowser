import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makePythonEntrypointsRelocatable, prepareSidekickLauncher } from './prepare-macos-sidekick.mjs';
import { replaceRuntimeTreeIfUnused } from './prepare-python-runtime.mjs';

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(desktopDir, '..', '..');
const runtimeDir = join(desktopDir, 'runtime');
const PYTHON_ARCHIVE_SHA256 = '0e261d16dc690890b864c7e4895dd353b2b90d53177822ad3c16c5949e1417c2';

/** Prepare into a separate directory, preserving the current tree on failure. */
export function prepareMacPythonRuntime({ archive, requirements, wheelhouse, target, expectedArchiveSha256, build = buildMacRuntime, inspect, inspectOpenFiles = inspectMacOpenFiles, wait = waitForTransientHandles }) {
  if (!existsSync(archive)) throw new Error(`Missing macOS Python archive: ${archive}`);
  const actualHash = createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (actualHash !== expectedArchiveSha256) throw new Error(`Python archive checksum mismatch: ${archive}`);
  if (!existsSync(requirements)) throw new Error(`Missing macOS requirements lock: ${requirements}`);
  if (!existsSync(wheelhouse) || !readdirSync(wheelhouse).some(name => name.endsWith('.whl'))) {
    throw new Error(`Offline macOS wheelhouse missing or empty: ${wheelhouse}`);
  }
  const parent = dirname(target);
  mkdirSync(parent, { recursive: true });
  const temporary = mkdtempSync(join(parent, '.prepare-macos-'));
  const stage = join(temporary, 'python');
  const backup = join(temporary, 'previous');
  let preserveTemporary = false;
  try {
    build(stage, { archive, requirements, wheelhouse, temporary });
    if (!existsSync(stage)) throw new Error('Prepared macOS Python runtime is missing');
    let openProcesses;
    for (let attempt = 0; attempt < 3; attempt++) {
      openProcesses = inspectOpenFiles(target);
      if (!Array.isArray(openProcesses) || openProcesses.some(pid => !Number.isInteger(pid) || pid <= 0)) {
        throw new Error('Refusing to replace Python runtime: open-file inspection returned invalid data');
      }
      if (!openProcesses.length) break;
      if (attempt < 2) wait();
    }
    if (openProcesses.length) throw new Error(`Python runtime is in use by process(es): ${openProcesses.join(', ')}`);
    const options = { remove: (dir) => {
      const hadPrevious = existsSync(dir);
      if (hadPrevious) renameSync(dir, backup);
      try {
        renameSync(stage, dir);
      } catch (error) {
        if (hadPrevious) {
          try { renameSync(backup, dir); }
          catch (restoreError) {
            preserveTemporary = true;
            throw new Error(`Could not restore the previous Python runtime; it remains at ${backup}`, { cause: restoreError });
          }
        }
        throw error;
      }
      return true;
    }};
    if (inspect) options.inspect = inspect;
    replaceRuntimeTreeIfUnused(target, options);
  } finally {
    if (!preserveTemporary) rmSync(temporary, { recursive: true, force: true });
  }
}

function waitForTransientHandles() {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
}

export function inspectMacOpenFiles(dir) {
  if (!existsSync(dir)) return [];
  const result = spawnSync('/usr/sbin/lsof', ['-F', 'p', '+D', dir], { encoding: 'utf8', timeout: 15000 });
  if (result.error || ![0, 1].includes(result.status) || result.stderr?.trim()) {
    throw new Error('Refusing to replace Python runtime: open-file inspection failed', { cause: result.error });
  }
  return parseLsofProcessFields(result.stdout);
}

function run(command, args) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('PIP_') || key === 'PYTHONPATH' || key === 'PYTHONHOME') delete env[key];
  }
  Object.assign(env, {
    PIP_CONFIG_FILE: '/dev/null', PIP_DISABLE_PIP_VERSION_CHECK: '1',
    PIP_NO_INDEX: '1', PIP_NO_INPUT: '1', PYTHONNOUSERSITE: '1'
  });
  const result = spawnSync(command, args, { cwd: repoRoot, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Command failed: ${command} (status ${result.status})`);
}

function buildMacRuntime(stage, { archive, requirements, wheelhouse, temporary }) {
  run('tar', ['-xzf', archive, '-C', temporary]);
  const python = join(stage, 'bin', 'python3');
  if (!existsSync(python)) throw new Error('Python archive does not contain bin/python3');
  run(python, ['-c', 'import platform,sys; assert sys.platform == "darwin" and platform.machine() == "arm64" and sys.version_info[:2] == (3,12)']);
  run(python, ['-m', 'pip', 'install', '--no-index', '--no-compile', '--require-hashes', '--find-links', wheelhouse, '-r', requirements]);
  const source = join(temporary, 'sidekick-source');
  const builtWheels = join(temporary, 'sidekick-wheels');
  createSidekickBuildSource(join(repoRoot, 'services', 'sidekick'), source);
  mkdirSync(builtWheels);
  run(python, ['-m', 'pip', 'wheel', '--no-index', '--no-deps', '--no-build-isolation', '--wheel-dir', builtWheels, source]);
  run(python, ['-m', 'pip', 'install', '--no-index', '--no-compile', '--no-deps', '--find-links', builtWheels, 'sidekick']);
  run(python, ['-c', 'from importlib.metadata import distribution; assert distribution("sidekick").read_text("direct_url.json") is None']);
  run(python, ['-m', 'pip', 'check']);
  run(python, ['-c', 'import uvicorn,fastapi,openai,anthropic,mcp,multipart,aiohttp,telegram,cryptography,croniter,requests; import cli.main,web.api.workspace; print("[prepare:mac-python] Core imports verified")']);
  makePythonEntrypointsRelocatable(stage);
  prepareSidekickLauncher(stage);
  writeFileSync(join(stage, '.lastbrowser-runtime.json'), JSON.stringify({
    platform: 'darwin-arm64', pythonArchiveSha256: PYTHON_ARCHIVE_SHA256,
    requirementsSha256: createHash('sha256').update(readFileSync(requirements)).digest('hex')
  }, null, 2) + '\n');
}

function main() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('The macOS arm64 runtime must be prepared on Apple Silicon macOS.');
  }
  prepareMacPythonRuntime({
    archive: resolve(process.env.LASTBROWSER_MAC_PYTHON_ARCHIVE || join(runtimeDir, 'python-macos-arm64.tar.gz')),
    wheelhouse: resolve(process.env.LASTBROWSER_MAC_WHEELHOUSE || join(runtimeDir, 'wheelhouse-macos-arm64')),
    requirements: join(desktopDir, 'scripts', 'requirements-runtime-macos-arm64.txt'),
    target: join(runtimeDir, 'python'),
    expectedArchiveSha256: PYTHON_ARCHIVE_SHA256
  });
  console.log('[prepare:mac-python] Offline runtime is ready.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export function createSidekickBuildSource(source, destination) {
  const excluded = new Set(['build', 'dist', '__pycache__', '.pytest_cache', '.test-tmp', '.venv', 'venv', 'node_modules', '.git']);
  cpSync(source, destination, {
    recursive: true,
    filter: (entry) => {
      const name = basename(entry);
      if (entry !== source && (excluded.has(name) || name.endsWith('.egg-info') || name.endsWith('.pyc'))) return false;
      if (lstatSync(entry).isSymbolicLink()) throw new Error(`Refusing symlink in Sidekick source: ${entry}`);
      return true;
    }
  });
}

export function parseLsofProcessFields(output) {
  const processes = new Set();
  let hasProcess = false;
  for (const line of output.split(/\r?\n/).filter(Boolean)) {
    if (/^p[0-9]+$/.test(line)) {
      const pid = Number(line.slice(1));
      if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Open-file inspection returned invalid data');
      processes.add(pid); hasProcess = true;
    } else if (!hasProcess || !/^f[a-z0-9]+$/i.test(line)) {
      throw new Error('Open-file inspection returned invalid data');
    }
  }
  return [...processes];
}
