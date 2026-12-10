import { describe, expect, it } from 'vitest';
import { pastedPngImages } from '../src/renderer/chat-image-paste.js';

describe('chat image paste', () => {
  it('accepts PNG clipboard files without consuming text', () => {
    const png = { type: 'image/png', size: 1024 } as File;
    const items = [
      { kind: 'string', type: 'text/plain', getAsFile: () => null },
      { kind: 'file', type: 'image/png', getAsFile: () => png },
      { kind: 'file', type: 'image/jpeg', getAsFile: () => null },
    ];
    expect(pastedPngImages(items)).toEqual([png]);
  });

  it('rejects empty or oversized screenshots', () => {
    const items = [0, 10 * 1024 * 1024 + 1].map(size => ({
      kind: 'file', type: 'image/png', getAsFile: () => ({ size, type: 'image/png' } as File),
    }));
    expect(pastedPngImages(items)).toEqual([]);
  });
});
