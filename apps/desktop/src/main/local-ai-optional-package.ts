import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Partner Center identity for the Local-AI Related Set optional package. */
export const LOCAL_AI_OPTIONAL_PACKAGE_IDENTITY = 'CIDAPPS.LastBrowserBeta.LocalAiEngines';

const ENGINE_MARKER = path.join('apps', 'desktop', 'runtime', 'local-ai');

/**
 * Resolve the InstallLocation of the Related-Set Local-AI optional package.
 * Returns null when the optional package is not installed or not discoverable.
 */
export async function resolveLocalAiOptionalPackageRoot(
  identityName = LOCAL_AI_OPTIONAL_PACKAGE_IDENTITY,
  platform = process.platform
): Promise<string | null> {
  if (platform !== 'win32' || !identityName) return null;

  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$name = ${JSON.stringify(identityName)}`,
    '$pkg = Get-AppxPackage -Name $name -ErrorAction SilentlyContinue | Select-Object -First 1',
    'if (-not $pkg -or [string]::IsNullOrWhiteSpace($pkg.InstallLocation)) { exit 2 }',
    'Write-Output $pkg.InstallLocation'
  ].join('; ');

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 15_000, encoding: 'utf8' }
    );
    const location = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).at(-1);
    if (!location || !path.isAbsolute(location)) return null;
    if (!existsSync(path.join(location, ENGINE_MARKER))) return null;
    return location;
  } catch {
    return null;
  }
}

/** Apply the optional-package root to the Sidekick process environment. */
export function applyLocalAiOptionalRootEnv(
  env: NodeJS.ProcessEnv,
  optionalRoot: string | null | undefined
): NodeJS.ProcessEnv {
  if (!optionalRoot) {
    const next = { ...env };
    delete next.LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT;
    return next;
  }
  return {
    ...env,
    LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT: optionalRoot
  };
}
