export type ChatImage = { name: string; bytes: Uint8Array };

/** Select supported screenshot files without intercepting text on the clipboard. */
export function pastedPngImages(items: Iterable<Pick<DataTransferItem, 'kind' | 'type' | 'getAsFile'>>): File[] {
  const files: File[] = [];
  for (const item of items) {
    if (item.kind !== 'file' || item.type !== 'image/png') continue;
    const file = item.getAsFile();
    if (file && file.size > 0 && file.size <= 10 * 1024 * 1024) files.push(file);
  }
  return files;
}
