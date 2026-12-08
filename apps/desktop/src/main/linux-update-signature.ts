import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createReadStream, openSync, readFileSync, readSync, closeSync } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

/** Published Linux package identity primary fingerprint — see docs/linux-release-signing.md */
export const LASTBROWSER_LINUX_PACKAGE_PRIMARY_FINGERPRINT = '0546B4B0840C0A86D62B54A79DC2502686684B33';

export const LINUX_SHA256_SUMS_FILE = 'SHA256SUMS';
export const LINUX_SHA256_SIG_FILE = 'SHA256SUMS.asc';

const checkFailed = 'Linux could not verify the update against the signed SHA256SUMS manifest.';

export function normalizeFingerprint(value: string): string {
  return value.replace(/\s+/g, '').replace(/^0x/i, '').toUpperCase();
}

/** Parses `gpg --status-fd` output; returns signer and primary fingerprints for GOODSIG/VALIDSIG. */
export function parseValidSig(statusOutput: string): { signer: string; primary: string } | null {
  const lines = String(statusOutput ?? '').split(/\r?\n/);
  if (!lines.some(line => line.includes('[GNUPG:] GOODSIG '))) return null;
  const valid = lines.find(line => line.includes('[GNUPG:] VALIDSIG '));
  if (!valid) return null;
  const parts = valid.trim().split(/\s+/);
  const idx = parts.indexOf('VALIDSIG');
  const signer = normalizeFingerprint(parts[idx + 1] ?? '');
  const primary = normalizeFingerprint(parts[idx + 10] ?? parts[idx + 1] ?? '');
  return { signer, primary };
}

export function parseSha256SumsManifest(manifest: string, artifactBaseName: string): string | null {
  for (const line of manifest.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^([0-9a-fA-F]{64})\s{2}(.+)$/.exec(trimmed);
    if (match && match[2] === artifactBaseName) return match[1].toLowerCase();
  }
  return null;
}

export async function hashFileSha256(filePath: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function hashFileSha256Sync(filePath: string): string {
  const hash = createHash('sha256');
  const fd = openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let bytesRead = 0;
    do {
      bytesRead = readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead > 0) hash.update(buffer.subarray(0, bytesRead));
    } while (bytesRead > 0);
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

function verifyManifestAndDigest(
  artifactPath: string,
  releaseDir: string,
  deps: LinuxUpdateSignatureDeps,
): string | null {
  const sumsPath = path.join(releaseDir, LINUX_SHA256_SUMS_FILE);
  const sigPath = path.join(releaseDir, LINUX_SHA256_SIG_FILE);

  const spawnGpg = deps.spawnGpg ?? spawnSync;
  const verify = spawnGpg('gpg', ['--batch', '--status-fd', '1', '--verify', sigPath, sumsPath], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (verify.error || verify.status !== 0) return checkFailed;

  const sig = parseValidSig(String(verify.stdout ?? ''));
  const expectedPrimary = normalizeFingerprint(LASTBROWSER_LINUX_PACKAGE_PRIMARY_FINGERPRINT);
  if (!sig || sig.primary !== expectedPrimary) {
    return 'The SHA256SUMS signature is not from the expected Lastbrowser release key.';
  }

  const manifest = readFileSync(sumsPath, 'utf8');
  const artifactBaseName = path.basename(artifactPath);
  const expectedDigest = parseSha256SumsManifest(manifest, artifactBaseName);
  if (!expectedDigest) return `SHA256SUMS does not list ${artifactBaseName}.`;

  if (hashFileSha256Sync(artifactPath) !== expectedDigest) {
    return 'The downloaded update does not match the signed SHA256 checksum.';
  }

  return null;
}

export type LinuxUpdateSignatureDeps = {
  readFile?: typeof readFile;
  access?: typeof access;
  spawnGpg?: typeof spawnSync;
};

async function pathExists(filePath: string, deps: LinuxUpdateSignatureDeps): Promise<boolean> {
  try {
    await (deps.access ?? access)(filePath);
    return true;
  } catch {
    return false;
  }
}

function gpgMissing(deps: LinuxUpdateSignatureDeps): boolean {
  const spawnGpg = deps.spawnGpg ?? spawnSync;
  const probe = spawnGpg('gpg', ['--version'], { encoding: 'utf8' });
  return !!(probe.error || probe.status !== 0);
}

/**
 * Verifies SHA256SUMS.asc with GPG (pinned primary fingerprint) and checks the
 * artifact digest. Manifest files are read from `releaseDir` or the artifact directory.
 * Returns null on success or a user-facing error string on failure.
 */
export async function verifyLinuxUpdateSignature(
  artifactPath: string,
  options: { releaseDir?: string } & LinuxUpdateSignatureDeps = {}
): Promise<string | null> {
  if (!path.isAbsolute(artifactPath)) return checkFailed;

  const deps: LinuxUpdateSignatureDeps = options;
  if (gpgMissing(deps)) {
    return 'GPG is required to verify Linux updates. Install GnuPG and try again.';
  }

  const releaseDir = options.releaseDir ?? path.dirname(artifactPath);
  const sumsPath = path.join(releaseDir, LINUX_SHA256_SUMS_FILE);
  const sigPath = path.join(releaseDir, LINUX_SHA256_SIG_FILE);

  if (!(await pathExists(sumsPath, deps)) || !(await pathExists(sigPath, deps))) {
    return 'The signed SHA256SUMS manifest for this update is missing.';
  }

  return verifyManifestAndDigest(artifactPath, releaseDir, deps);
}

/** Synchronous install-time check; mirrors {@link verifyLinuxUpdateSignature}. */
export function verifyLinuxUpdateSignatureSync(
  artifactPath: string,
  options: { releaseDir?: string } & LinuxUpdateSignatureDeps = {},
): string | null {
  if (!path.isAbsolute(artifactPath)) return checkFailed;
  const deps: LinuxUpdateSignatureDeps = options;
  if (gpgMissing(deps)) {
    return 'GPG is required to verify Linux updates. Install GnuPG and try again.';
  }
  const releaseDir = options.releaseDir ?? path.dirname(artifactPath);
  const sumsPath = path.join(releaseDir, LINUX_SHA256_SUMS_FILE);
  const sigPath = path.join(releaseDir, LINUX_SHA256_SIG_FILE);
  try {
    readFileSync(sumsPath);
    readFileSync(sigPath);
  } catch {
    return 'The signed SHA256SUMS manifest for this update is missing.';
  }
  return verifyManifestAndDigest(artifactPath, releaseDir, deps);
}