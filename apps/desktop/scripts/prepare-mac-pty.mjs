import { chmodSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

if (process.platform === 'darwin') {
  const require = createRequire(import.meta.url);
  const root = path.dirname(require.resolve('node-pty/package.json'));
  const helpers = [
    path.join(root, 'prebuilds', `darwin-${process.arch}`, 'spawn-helper'),
    path.join(root, 'build', 'Release', 'spawn-helper')
  ].filter(existsSync);
  if (!helpers.length) throw new Error('node-pty macOS spawn-helper is missing.');
  for (const helper of helpers) chmodSync(helper, statSync(helper).mode | 0o111);
}
