import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prepareMacLocalAi } from '../scripts/prepare-local-ai.mjs';

describe('macOS local AI preparation', () => {
  it('reuses verified files and preserves the old tree when it is in use', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lastbrowser-ai-'));
    try {
      const source = path.join(root, 'source'); mkdirSync(source);
      writeFileSync(path.join(source, 'server'), 'original', { mode: 0o755 });
      symlinkSync('server', path.join(source, 'alias'));
      const archive = path.join(root, 'runtime.tar.gz');
      execFileSync('tar', ['-czf', archive, '-C', root, 'source']);
      const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
      const target = path.join(root, 'target');
      const options = { archive, sha256, target, inspect: () => [], inspectOpenFiles: () => [] };
      expect(prepareMacLocalAi(options)).toBe('installed');
      expect(prepareMacLocalAi({ ...options, inspectOpenFiles: () => { throw new Error('unchanged runtime should not be replaced'); } })).toBe('unchanged');
      writeFileSync(path.join(target, 'server'), 'corrupted');
      expect(() => prepareMacLocalAi({ ...options, inspectOpenFiles: () => [123] })).toThrow(/in use/i);
      expect(readFileSync(path.join(target, 'server'), 'utf8')).toBe('corrupted');
      expect(() => prepareMacLocalAi({ ...options, sha256: 'wrong' })).toThrow(/checksum/i);
      expect(readFileSync(path.join(target, 'server'), 'utf8')).toBe('corrupted');
      expect(prepareMacLocalAi(options)).toBe('installed');
      expect(readFileSync(path.join(target, 'server'), 'utf8')).toBe('original');
      const backup = readdirSync(root).find(name => name.startsWith('.local-ai-previous-'));
      expect(backup).toBeDefined();
      expect(readFileSync(path.join(root, backup!, 'server'), 'utf8')).toBe('corrupted');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
