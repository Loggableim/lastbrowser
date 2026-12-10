import { chmodSync, closeSync, openSync, readFileSync, readdirSync, readSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// pip's generated entry point embeds the build machine's absolute Python path.
export function prepareSidekickLauncher(runtimeDir) {
  const launcher = path.join(runtimeDir, 'bin', 'sidekick');
  writeFileSync(launcher, '#!/bin/sh\nexec "$(dirname "$0")/python3" -m sidekick_cli.main "$@"\n');
  chmodSync(launcher, 0o755);
}

/** Rewrite pip-generated Python entry points before moving the staged runtime. */
export function makePythonEntrypointsRelocatable(runtimeDir) {
  const bin = path.join(runtimeDir, 'bin');
  const python = path.join(bin, 'python3');
  const portableHeader = `#!/bin/sh\n'''exec' "$(dirname "$0")/python3" "$0" "$@"\n' '''\n`;
  for (const entry of readdirSync(bin, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(bin, entry.name);
    const descriptor = openSync(file, 'r');
    const prefix = Buffer.alloc(512);
    let count;
    try { count = readSync(descriptor, prefix, 0, prefix.length, 0); }
    finally { closeSync(descriptor); }
    if (prefix.subarray(0, 2).toString() !== '#!') continue;
    const content = readFileSync(file, 'utf8');
    const lines = content.split('\n');
    let headerLines = 0;
    if (lines[0] === `#!${python}`) headerLines = 1;
    else if (lines[0] === '#!/bin/sh' && lines[1]?.startsWith("'''exec'") && lines[1].includes(python) && lines[2] === "' '''") headerLines = 3;
    if (headerLines) writeFileSync(file, portableHeader + lines.slice(headerLines).join('\n'));
  }
}
