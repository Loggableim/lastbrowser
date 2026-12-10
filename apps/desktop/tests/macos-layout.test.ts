import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { resolveServiceLayout } from '../src/main/services.js';

it('locates the bundled macOS Python runtime for Sidekick', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'lastbrowser-mac-'));
  const python = path.join(root, 'runtime', 'python', 'bin', 'python3');
  mkdirSync(path.dirname(python), { recursive: true });
  writeFileSync(python, '');
  try {
    expect(resolveServiceLayout(root, undefined, {}, 'darwin').pythonExe).toBe(python);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
