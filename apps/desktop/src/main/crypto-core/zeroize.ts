/** Best-effort wipe of secret material held in Uint8Array / Buffer views. */
export function zeroize(...chunks: Array<Uint8Array | Buffer | null | undefined>): void {
  for (const chunk of chunks) {
    if (!chunk) continue;
    try {
      chunk.fill(0);
    } catch {
      /* ignore frozen or detached views */
    }
  }
}

/** Copy then wipe the source when requested. */
export function cloneSecret(source: Uint8Array, wipeSource = false): Uint8Array {
  const copy = new Uint8Array(source.byteLength);
  copy.set(source);
  if (wipeSource) zeroize(source);
  return copy;
}
