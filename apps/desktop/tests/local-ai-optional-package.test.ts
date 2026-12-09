import { describe, expect, it } from 'vitest';
import {
  applyLocalAiOptionalRootEnv,
  LOCAL_AI_OPTIONAL_PACKAGE_IDENTITY,
  resolveLocalAiOptionalPackageRoot
} from '../src/main/local-ai-optional-package.js';

describe('local-ai optional package bridge', () => {
  it('pins the Related-Set optional identity', () => {
    expect(LOCAL_AI_OPTIONAL_PACKAGE_IDENTITY).toBe('CIDAPPS.LastBrowserBeta.LocalAiEngines');
  });

  it('sets and clears LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT', () => {
    const withRoot = applyLocalAiOptionalRootEnv({ KEEP: '1' }, 'C:\\Packages\\LocalAi');
    expect(withRoot.LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT).toBe('C:\\Packages\\LocalAi');
    expect(withRoot.KEEP).toBe('1');

    const cleared = applyLocalAiOptionalRootEnv({
      KEEP: '1',
      LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT: 'stale'
    }, null);
    expect(cleared.LASTBROWSER_LOCAL_AI_OPTIONAL_ROOT).toBeUndefined();
    expect(cleared.KEEP).toBe('1');
  });

  it('skips package discovery off Windows', async () => {
    await expect(resolveLocalAiOptionalPackageRoot(LOCAL_AI_OPTIONAL_PACKAGE_IDENTITY, 'linux')).resolves.toBeNull();
  });
});
