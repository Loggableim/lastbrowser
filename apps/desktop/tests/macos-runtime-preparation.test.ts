import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareMacPythonRuntime, createSidekickBuildSource, parseLsofProcessFields } from '../scripts/prepare-macos-python.mjs';

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'lastbrowser-runtime-test-'));
  const target = path.join(root, 'python');
  const archive = path.join(root, 'python.tar.gz');
  const requirements = path.join(root, 'requirements.txt');
  const wheelhouse = path.join(root, 'wheels');
  mkdirSync(target); mkdirSync(wheelhouse);
  writeFileSync(path.join(target, 'previous'), 'old runtime');
  writeFileSync(archive, 'verified archive');
  writeFileSync(requirements, 'package==1 --hash=sha256:example\n');
  writeFileSync(path.join(wheelhouse, 'package.whl'), 'wheel');
  return { root, target, archive, requirements, wheelhouse,
    expectedArchiveSha256: createHash('sha256').update('verified archive').digest('hex'), inspect: () => [], inspectOpenFiles: () => [], wait: () => {} };
}

describe('macOS Python runtime preparation', () => {
  it('rejects a mismatched archive before touching the installed runtime', () => {
    const f = fixture();
    try {
      let built = false;
      expect(() => prepareMacPythonRuntime({ ...f, expectedArchiveSha256: '0'.repeat(64), build: () => { built = true; } })).toThrow(/checksum/i);
      expect(built).toBe(false);
      expect(readFileSync(path.join(f.target, 'previous'), 'utf8')).toBe('old runtime');
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('keeps the previous runtime when preparation fails', () => {
    const f = fixture();
    try {
      expect(() => prepareMacPythonRuntime({ ...f, build: () => { throw new Error('installation failed'); } })).toThrow('installation failed');
      expect(readFileSync(path.join(f.target, 'previous'), 'utf8')).toBe('old runtime');
      expect(readdirSync(f.root).filter(name => name.startsWith('.prepare-macos-'))).toEqual([]);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('does not replace a runtime used by a running process', () => {
    const f = fixture();
    try {
      expect(() => prepareMacPythonRuntime({ ...f, inspect: () => [{ name: 'python', commandLine: `${f.target}/bin/python3` }], build: (stage: string) => { mkdirSync(stage); } })).toThrow(/in use/i);
      expect(existsSync(path.join(f.target, 'previous'))).toBe(true);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('protects a runtime opened by a process with an unrelated command name', () => {
    const f = fixture();
    try {
      expect(() => prepareMacPythonRuntime({ ...f, inspectOpenFiles: () => [123], build: (stage: string) => { mkdirSync(stage); } })).toThrow(/in use/i);
      expect(existsSync(path.join(f.target, 'previous'))).toBe(true);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('rechecks a temporary open-file handle before replacing the runtime', () => {
    const f = fixture();
    try {
      let checks = 0;
      prepareMacPythonRuntime({ ...f, inspectOpenFiles: () => ++checks === 1 ? [123] : [], build: (stage: string) => {
        mkdirSync(stage); writeFileSync(path.join(stage, 'ready'), 'ready');
      }});
      expect(checks).toBe(2);
      expect(readFileSync(path.join(f.target, 'ready'), 'utf8')).toBe('ready');
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });

  it('replaces the runtime only after the new tree is ready', () => {
    const f = fixture();
    try {
      prepareMacPythonRuntime({ ...f, build: (stage: string) => {
        expect(existsSync(path.join(f.target, 'previous'))).toBe(true);
        mkdirSync(stage); writeFileSync(path.join(stage, 'ready'), 'new runtime');
      }});
      expect(readFileSync(path.join(f.target, 'ready'), 'utf8')).toBe('new runtime');
      expect(existsSync(path.join(f.target, 'previous'))).toBe(false);
    } finally { rmSync(f.root, { recursive: true, force: true }); }
  });
});


describe('Sidekick source for an offline runtime', () => {
  it('copies the current in-tree source without stale build artifacts', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lastbrowser-source-test-'));
    try {
      const source = path.join(root, 'source'); const dest = path.join(root, 'copy');
      mkdirSync(path.join(source, 'cli'), { recursive: true });
      mkdirSync(path.join(source, 'build')); mkdirSync(path.join(source, 'sidekick.egg-info'));
      writeFileSync(path.join(source, 'cli', 'main.py'), 'current');
      writeFileSync(path.join(source, 'build', 'stale.py'), 'stale');
      writeFileSync(path.join(source, 'sidekick.egg-info', 'metadata'), 'stale');
      createSidekickBuildSource(source, dest);
      expect(readFileSync(path.join(dest, 'cli', 'main.py'), 'utf8')).toBe('current');
      expect(existsSync(path.join(dest, 'build'))).toBe(false);
      expect(existsSync(path.join(dest, 'sidekick.egg-info'))).toBe(false);
      expect(existsSync(path.join(source, 'build', 'stale.py'))).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('rejects source symlinks instead of pulling external files into a package', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lastbrowser-source-test-'));
    try {
      const source = path.join(root, 'source'); mkdirSync(source);
      symlinkSync(path.join(root, 'outside'), path.join(source, 'link'));
      expect(() => createSidekickBuildSource(source, path.join(root, 'copy'))).toThrow(/symlink/i);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});


it('reads lsof process records alongside ordinary file descriptor fields', () => {
  expect(parseLsofProcessFields('p123\nftxt\nf4\np456\nfcwd\n')).toEqual([123, 456]);
  expect(() => parseLsofProcessFields('unexpected\n')).toThrow(/invalid data/i);
});
