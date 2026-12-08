/**
 * Copy a pinned, hash-verified OpenCode client into the Sidekick tree before packaging.
 * The binary is not committed. Mutable installer paths (~/.opencode, /tmp) are refused
 * unless the bytes match a pinned digest. Unhashed sources are never staged or signed.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveOpenCodeExpectedDigest, verifyOpenCodeBinary } from './opencode-windows-integrity.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fileName = process.platform === 'win32' ? 'opencode.exe' : 'opencode';
const destDir = path.resolve(here, '../../../services/sidekick/vendor/opencode');
const dest = path.join(destDir, fileName);

const explicit = process.env.LASTBROWSER_OPENCODE_BIN;
const expectedDigest = resolveOpenCodeExpectedDigest(process.platform, process.env);

if (!explicit) {
  if (process.platform === 'win32' && existsSync(dest)) {
    throw new Error(
      'A stale staged OpenCode client exists; set LASTBROWSER_OPENCODE_BIN to a verified client before packaging.'
    );
  }
  console.log('[opencode] No LASTBROWSER_OPENCODE_BIN set. Free chat needs a configured provider.');
  process.exit(0);
}

if (!existsSync(explicit)) {
  throw new Error('The explicitly specified OpenCode client was not found.');
}

if (!expectedDigest) {
  throw new Error(
    'Refusing to stage an unhashed OpenCode binary. Set LASTBROWSER_OPENCODE_SHA256 to the verified digest, '
    + 'or add a pinned platform digest before packaging/signing.'
  );
}

await verifyOpenCodeBinary(explicit, expectedDigest);
mkdirSync(destDir, { recursive: true });
copyFileSync(explicit, dest);
await verifyOpenCodeBinary(dest, expectedDigest);
chmodSync(dest, 0o755);
console.log('[opencode] Staged the hash-verified official client for the package.');
