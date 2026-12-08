import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LASTBROWSER_LINUX_PACKAGE_PRIMARY_FINGERPRINT,
  LINUX_SHA256_SIG_FILE,
  LINUX_SHA256_SUMS_FILE,
  normalizeFingerprint,
  parseSha256SumsManifest,
  parseValidSig,
  verifyLinuxUpdateSignature,
  verifyLinuxUpdateSignatureSync,
} from '../src/main/linux-update-signature.js';

const primary = normalizeFingerprint(LASTBROWSER_LINUX_PACKAGE_PRIMARY_FINGERPRINT);

function mockGpg(stdout = gpgStdout()) {
  return vi.fn((_cmd: string, args: string[]) => {
    if (args.includes('--version')) return { error: null, status: 0, stdout: 'gpg (GnuPG) 2.4.8', stderr: '' };
    return { error: null, status: 0, stdout, stderr: '' };
  });
}

function gpgStdout(signer = '676481D83532BBC76F3E82F83FE43AD08D08AEE7') {
  return `[GNUPG:] GOODSIG ${signer} LastBrowser Linux Package Signing <linux-packages@lastbrowser>\n` +
    `[GNUPG:] VALIDSIG ${signer} 2026-10-14 0 0 4 0 1 10 01 ${primary}\n`;
}

function sha256Of(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}

describe('linux update signature verification', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function fixture(artifactName = 'Lastbrowser-0.1.56-x86_64.AppImage') {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lb-linux-update-'));
    dirs.push(dir);
    const artifactPath = path.join(dir, artifactName);
    writeFileSync(artifactPath, 'mock-appimage-bytes');
    const digest = sha256Of('mock-appimage-bytes');
    writeFileSync(path.join(dir, LINUX_SHA256_SUMS_FILE), `${digest}  ${artifactName}\n`, 'utf8');
    writeFileSync(path.join(dir, LINUX_SHA256_SIG_FILE), '-----BEGIN PGP SIGNATURE-----\n', 'utf8');
    return { dir, artifactPath, digest };
  }

  it('parses VALIDSIG status and sha256sum manifest lines', () => {
    expect(parseValidSig(gpgStdout())?.primary).toBe(primary);
    expect(parseSha256SumsManifest('deadbeef'.repeat(8) + '  a.AppImage\n', 'a.AppImage')).toHaveLength(64);
  });

  it('accepts a matching signed manifest and artifact digest', async () => {
    const { artifactPath } = fixture();
    const spawnGpg = mockGpg();
    await expect(verifyLinuxUpdateSignature(artifactPath, { spawnGpg })).resolves.toBeNull();
    expect(spawnGpg).toHaveBeenCalled();
  });

  it('rejects missing gpg, manifest files, bad signatures, wrong keys, and digest mismatches', async () => {
    const spawnGpg = vi.fn(() => ({ error: new Error('ENOENT'), status: 1, stdout: '', stderr: '' }));
    await expect(verifyLinuxUpdateSignature('/tmp/x.AppImage', { spawnGpg })).resolves.toMatch(/GPG is required/);

    const { artifactPath, dir } = fixture();
    await expect(verifyLinuxUpdateSignature(artifactPath, {
      spawnGpg: vi.fn((_, args) => args.includes('--version')
        ? { error: null, status: 0, stdout: 'gpg', stderr: '' }
        : { error: null, status: 2, stdout: '', stderr: 'bad sig' }),
    })).resolves.toMatch(/could not verify/i);

    await expect(verifyLinuxUpdateSignature(artifactPath, {
      spawnGpg: mockGpg(gpgStdout().replace(primary, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),
    })).resolves.toMatch(/expected Lastbrowser release key/i);

    writeFileSync(artifactPath, 'tampered');
    await expect(verifyLinuxUpdateSignature(artifactPath, { spawnGpg: mockGpg() })).resolves.toMatch(/does not match the signed SHA256/i);

    rmSync(path.join(dir, LINUX_SHA256_SUMS_FILE));
    await expect(verifyLinuxUpdateSignature(artifactPath, { spawnGpg: mockGpg() })).resolves.toMatch(/manifest for this update is missing/i);
  });

  it('mirrors async checks in the synchronous install-time helper', () => {
    const { artifactPath } = fixture();
    expect(verifyLinuxUpdateSignatureSync(artifactPath, { spawnGpg: mockGpg() })).toBeNull();
    expect(verifyLinuxUpdateSignatureSync(artifactPath, {
      spawnGpg: mockGpg(gpgStdout().replace(primary, 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB')),
    })).toMatch(/expected Lastbrowser release key/i);
  });
});