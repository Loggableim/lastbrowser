import { describe, expect, it } from 'vitest';
import { shouldSyncAddress } from '../src/renderer/address-navigation-sync.js';

describe('address bar navigation updates', () => {
  it('preserves typed input while its tab finishes loading', () => {
    expect(shouldSyncAddress(true, 'tab-1', 'tab-1')).toBe(false);
  });
  it('shows the new tab URL when switching tabs even while focused', () => {
    expect(shouldSyncAddress(true, 'tab-1', 'tab-2')).toBe(true);
  });
  it('updates the address when the input is not focused', () => {
    expect(shouldSyncAddress(false, 'tab-1', 'tab-1')).toBe(true);
  });
});
