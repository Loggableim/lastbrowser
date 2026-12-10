import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepareSidekickLauncher } from '../scripts/prepare-macos-sidekick.mjs';

describe('macOS Sidekick launcher', () => {
  it('creates an executable launcher that resolves Python relative to itself', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lastbrowser-launcher-'));
    try {
      mkdirSync(path.join(dir, 'bin'));
      prepareSidekickLauncher(dir);
      const launcher = path.join(dir, 'bin', 'sidekick');
      expect(readFileSync(launcher, 'utf8')).toContain('"$(dirname "$0")/python3" -m sidekick_cli.main "$@"');
      expect(statSync(launcher).mode & 0o111).toBe(0o111);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
