import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { makePythonEntrypointsRelocatable } from '../scripts/prepare-macos-sidekick.mjs';

it('keeps installed Python commands executable after moving the runtime', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'lastbrowser-entrypoints-'));
  try {
    const source = path.join(root, 'staging runtime');
    const bin = path.join(source, 'bin');
    mkdirSync(bin, { recursive: true });
    const python = path.join(bin, 'python3');
    writeFileSync(python, '#!/bin/sh\nprintf "<%s>\\n" "$@"\n');
    chmodSync(python, 0o755);
    const simple = path.join(bin, 'simple');
    writeFileSync(simple, `#!${python}\nprint('simple')\n`); chmodSync(simple, 0o755);
    const shell = path.join(bin, 'shell');
    writeFileSync(shell, `#!/bin/sh\n'''exec' "${python}" "$0" "$@"\n' '''\nprint('shell')\n`); chmodSync(shell, 0o755);
    const unrelated = path.join(bin, 'unrelated');
    writeFileSync(unrelated, '#!/bin/sh\necho unchanged\n');
    makePythonEntrypointsRelocatable(source);
    const moved = path.join(root, 'moved runtime');
    renameSync(source, moved);
    for (const command of ['simple', 'shell']) {
      const executable = path.join(moved, 'bin', command);
      expect(readFileSync(executable, 'utf8')).not.toContain(source);
      const result = spawnSync(executable, ['two words'], { encoding: 'utf8' });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`<${executable}>\n<two words>`);
    }
    expect(readFileSync(path.join(moved, 'bin', 'unrelated'), 'utf8')).toBe('#!/bin/sh\necho unchanged\n');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
