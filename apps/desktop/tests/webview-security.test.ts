import { describe, expect, it } from 'vitest';
import {
  hardenWebViewAttachment,
  isAllowedShellWebViewPartition,
  setMainOwnedShellPartitions
} from '../src/main/webview-security.js';
import { syncWebviewTabPartitions } from '../src/main/webview-tab-partition-registry.js';
import { computeAgentExecutionPartition } from '../src/main/agent-execution-partition.js';

describe('WebView attachment security', () => {
  it('overrides renderer-supplied dangerous preferences and strips guest preload values', () => {
    setMainOwnedShellPartitions(['persist:space_home_default']);
    const webPreferences: Record<string, unknown> = {
      nodeIntegration: true,
      nodeIntegrationInSubFrames: true,
      contextIsolation: false,
      sandbox: false,
      webSecurity: false,
      allowRunningInsecureContent: true,
      webviewTag: true,
      preload: 'https://attacker.example/preload.js',
      additionalArguments: ['--enable-exploit'],
      partition: 'persist:space_home_default'
    };
    const params: Record<string, unknown> = {
      src: 'https://example.com/',
      partition: 'persist:space_home_default',
      plugins: 'true',
      preload: 'https://attacker.example/other-preload.js',
      preloadURL: 'file:///attacker.js'
    };

    expect(hardenWebViewAttachment(webPreferences, params)).toBe(true);

    expect(webPreferences).toMatchObject({
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      partition: 'persist:space_home_default'
    });
    expect(webPreferences).not.toHaveProperty('preload');
    expect(webPreferences).not.toHaveProperty('additionalArguments');
    expect(params).not.toHaveProperty('preload');
    expect(params).not.toHaveProperty('preloadURL');
    expect(params).toMatchObject({
      src: 'https://example.com/',
      partition: 'persist:space_home_default',
      plugins: 'true'
    });
  });

  it('preserves a controlled detached-transfer src override for Main-owned partitions', () => {
    setMainOwnedShellPartitions(['persist:space_audit_default']);
    const webPreferences: Record<string, unknown> = { plugins: true, partition: 'persist:space_audit_default' };
    const params: Record<string, unknown> = {
      src: 'about:blank',
      partition: 'persist:space_audit_default'
    };

    expect(hardenWebViewAttachment(webPreferences, params)).toBe(true);
    expect(params).toEqual({ src: 'about:blank', partition: 'persist:space_audit_default' });
    expect(webPreferences).toMatchObject({ plugins: true, sandbox: true, webSecurity: true });
  });

  it('binds tab partitions from Main and ignores renderer overrides', () => {
    const ownerId = 4242;
    setMainOwnedShellPartitions(['persist:space_home_default', 'persist:space_audit_default']);
    syncWebviewTabPartitions(ownerId, [{
      tabId: 'tab-a',
      profileId: 'default',
      spacePath: 'home'
    }]);
    const webPreferences: Record<string, unknown> = { partition: 'persist:space_audit_default' };
    const params: Record<string, unknown> = {
      partition: 'persist:space_audit_default',
      src: 'https://example.com',
      tabid: 'tab-a'
    };
    expect(hardenWebViewAttachment(webPreferences, params, { ownerWebContentsId: ownerId })).toBe(true);
    expect(webPreferences.partition).toBe('persist:space_home_default');
    expect(params.partition).toBe('persist:space_home_default');
  });

  it('rejects cross-Space and reserved agent partitions even when format-valid', () => {
    setMainOwnedShellPartitions(['persist:space_home_default', 'persist:space_audit_default']);
    expect(isAllowedShellWebViewPartition('persist:space_home_default')).toBe(true);
    expect(isAllowedShellWebViewPartition('persist:space_other_default')).toBe(false);
    expect(isAllowedShellWebViewPartition('persist:foreign')).toBe(false);
    expect(isAllowedShellWebViewPartition(computeAgentExecutionPartition({
      spaceId: 'space-a', backendProfileId: 'backend-a', browserProfileId: 'default'
    }))).toBe(false);

    const webPreferences: Record<string, unknown> = { partition: 'persist:space_other_default' };
    const params: Record<string, unknown> = { partition: 'persist:space_other_default', src: 'https://example.com' };
    expect(hardenWebViewAttachment(webPreferences, params)).toBe(false);
    expect(webPreferences).not.toHaveProperty('partition');
    expect(params).not.toHaveProperty('partition');
  });
});
