import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, rmSync, mkdtempSync, lstatSync, readdirSync, readlinkSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replaceRuntimeTreeIfUnused } from './prepare-python-runtime.mjs';
import { inspectMacOpenFiles } from './prepare-macos-python.mjs';

const root = fileURLToPath(new URL('../vendor/local-ai/', import.meta.url));
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function sameTree(a, b) {
  const left = lstatSync(a), right = lstatSync(b);
  if ((left.mode & 0o111) !== (right.mode & 0o111)) return false;
  if (left.isSymbolicLink()) return right.isSymbolicLink() && readlinkSync(a) === readlinkSync(b);
  if (left.isFile()) return right.isFile() && hash(a) === hash(b);
  if (!left.isDirectory() || !right.isDirectory()) return false;
  const names = readdirSync(a).sort(), other = readdirSync(b).sort();
  return names.length === other.length && names.every((name, i) => name === other[i] && sameTree(path.join(a, name), path.join(b, name)));
}

export function prepareMacLocalAi({ archive, sha256, target, inspect, inspectOpenFiles = inspectMacOpenFiles }) {
  if (hash(archive) !== sha256) throw new Error('macOS local AI runtime archive checksum mismatch');
  const parent = path.dirname(target);
  mkdirSync(parent, { recursive: true });
  const temporary = mkdtempSync(path.join(parent, '.local-ai-stage-'));
  const stage = path.join(temporary, 'runtime');
  try {
    mkdirSync(stage);
    execFileSync('tar', ['-xzf', archive, '--strip-components', '1', '-C', stage]);
    if (existsSync(target) && sameTree(stage, target)) return 'unchanged';
    if (!existsSync(target)) { renameSync(stage, target); return 'installed'; }
    const open = inspectOpenFiles(target);
    if (!Array.isArray(open) || open.some(pid => !Number.isInteger(pid) || pid <= 0)) throw new Error('Open-file inspection returned invalid data');
    if (open.length) throw new Error(`Local AI runtime is in use by process(es): ${open.join(', ')}`);
    const options = { remove: () => {
      const backup = path.join(parent, `.local-ai-previous-${randomBytes(12).toString('hex')}`);
      renameSync(target, backup);
      try { renameSync(stage, target); }
      catch (error) {
        try { renameSync(backup, target); }
        catch (restoreError) { throw new Error(`Previous local AI runtime remains at ${backup}`, { cause: restoreError }); }
        throw error;
      }
      console.log(`[local-ai] Previous runtime preserved at ${backup}`);
      return true;
    }};
    if (inspect) options.inspect = inspect;
    replaceRuntimeTreeIfUnused(target, options);
    return 'installed';
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}

function main() {
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    const result = prepareMacLocalAi({ archive: path.join(root, 'llama-b11377-bin-macos-arm64.tar.gz'), sha256: 'f06daae194a06948c6c534960d8d211219c46168b84b7951ab7d651d25d71c69', target: path.join(root, 'mac-arm64') });
    console.log(`[local-ai] macOS runtime ${result}.`);
    return;
  }
  if (process.platform !== 'win32') return;
const lock = JSON.parse(readFileSync(path.join(root, 'runtime-lock.json'), 'utf8'));
for (const asset of lock.assets) {
  const archive = path.join(root, asset.archive);
  if (hash(archive) !== asset.sha256) throw new Error(`Runtime archive checksum mismatch: ${asset.archive}`);
  const destination = path.join(root, asset.backend);
  if (!existsSync(destination)) {
    if (process.platform !== 'win32') throw new Error('Prepare the Windows runtime on Windows. No network downloads are performed.');
    const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath ${quote(archive)} -DestinationPath ${quote(destination)}`], { windowsHide: true });
  }
  for (const file of asset.files) {
    const target = path.resolve(destination, file.path);
    if (!target.startsWith(destination + path.sep) || hash(target) !== file.sha256) throw new Error(`Runtime file checksum mismatch: ${file.path}`);
  }
}
console.log(`[local-ai] Verified offline runtime ${lock.version}: CPU and Vulkan.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
