import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

it('declares why trusted sites may request camera and microphone access on macOS', () => {
  const pkg = JSON.parse(readFileSync(path.resolve('package.json'), 'utf8'));
  expect(pkg.build.mac.extendInfo.NSCameraUsageDescription).toMatch(/camera/i);
  expect(pkg.build.mac.extendInfo.NSMicrophoneUsageDescription).toMatch(/microphone/i);
});

it('uses the Lastbrowser icon for the macOS app bundle', () => {
  const pkg = JSON.parse(readFileSync(path.resolve('package.json'), 'utf8'));
  expect(pkg.build.mac.icon).toBe('build/icon.icns');
  expect(readFileSync(path.resolve(pkg.build.mac.icon)).subarray(0, 4).toString()).toBe('icns');
});
