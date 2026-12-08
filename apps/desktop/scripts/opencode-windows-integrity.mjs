import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

// Extracted from the official Windows x64 baseline v2.4.2 archive whose
// release SHA-256 was independently verified. Update only with provenance.
export const windowsOpenCodeSha256 = 'b4b4cbf6270d5bfaac54c08933a3a7c6068f9288bdc20cbe435f7621d7d0eda6';

/** Platform → pinned official OpenCode binary digest. Linux ships only when pinned. */
export const openCodeBinaryDigests = Object.freeze({
  win32: windowsOpenCodeSha256,
  // Linux packaging must supply LASTBROWSER_OPENCODE_SHA256 (or extend this map
  // with a verified release digest) before staging a client into the package.
});

export function resolveOpenCodeExpectedDigest(platform = process.platform, env = process.env) {
  const override = typeof env.LASTBROWSER_OPENCODE_SHA256 === 'string'
    ? env.LASTBROWSER_OPENCODE_SHA256.trim().toLowerCase()
    : '';
  if (override) {
    if (!/^[a-f0-9]{64}$/.test(override)) {
      throw new Error('LASTBROWSER_OPENCODE_SHA256 must be a 64-character lowercase hex digest.');
    }
    return override;
  }
  return openCodeBinaryDigests[platform] ?? null;
}

export async function verifyOpenCodeBinary(file, expected = windowsOpenCodeSha256) {
  if (!expected || !/^[a-f0-9]{64}$/.test(String(expected).toLowerCase())) {
    throw new Error('OpenCode binary staging requires a pinned SHA-256 digest.');
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== String(expected).toLowerCase()) {
    throw new Error('OpenCode binary SHA-256 does not match the verified release digest.');
  }
}

export async function verifyOptionalOpenCodeBinary(file, expected = windowsOpenCodeSha256) {
  try {
    await verifyOpenCodeBinary(file, expected);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}
