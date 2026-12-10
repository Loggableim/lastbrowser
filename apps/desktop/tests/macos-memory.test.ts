import { expect, it } from 'vitest';
import { macAvailableMemory, macGraphicsDevices } from '../src/main/local-ai-hardware.js';

it('caps the inactive-memory estimate at the total file-backed pages', () => {
  const vm = `Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 100.\nPages inactive: 300.\nPages speculative: 20.\nFile-backed pages: 200.\n`;
  expect(macAvailableMemory(vm)).toBe((100 + 200 + 20) * 16384);
  expect(macAvailableMemory('incomplete')).toBeNull();
});

it('reads GPU names without inventing dedicated VRAM on Apple Silicon', () => {
  const report = JSON.stringify({ SPDisplaysDataType: [
    { sppci_model: 'Apple M1', sppci_cores: '8', spdisplays_ndrvs: [{ serial_number: 'private' }] },
    { sppci_model: 'Apple M1' },
    { _name: 'Discrete GPU' },
    { sppci_model: 123 },
  ] });
  expect(macGraphicsDevices(report)).toEqual([
    { name: 'Apple M1', driver: '', vramBytes: null, source: 'macOS System Profiler' },
    { name: 'Discrete GPU', driver: '', vramBytes: null, source: 'macOS System Profiler' }
  ]);
  expect(macGraphicsDevices('invalid JSON')).toEqual([]);
  expect(macGraphicsDevices('{"SPDisplaysDataType":{}}')).toEqual([]);
});
