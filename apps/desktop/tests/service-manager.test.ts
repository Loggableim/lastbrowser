import { EventEmitter } from 'node:events';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  SidecarServices,
  buildSidecarEnvironment,
  findAvailablePort,
  findDevelopmentResourcesDir,
  resolveServiceLayout
} from '../src/main/services.js';

describe('sidecar service layout', () => {
  it('creates a private dashboard token distinct from the integration bridge token', () => {
    const first = resolveServiceLayout('/resources');
    const second = resolveServiceLayout('/resources');
    expect(first.webuiSessionToken).toMatch(/^[a-f0-9]{64}$/);
    expect(first.webuiSessionToken).not.toBe(first.bridgeToken);
    expect(first.webuiSessionToken).not.toBe(second.webuiSessionToken);
    expect(buildSidecarEnvironment(first, 8787).SIDEKICK_DESKTOP_SESSION_TOKEN).toBeUndefined();
  });
  it('uses Lastbrowser public environment variables while preserving Hermes compatibility aliases', () => {
    const layout = resolveServiceLayout('C:/Apps/Lastbrowser/resources');
    const env = buildSidecarEnvironment(layout, 8787);

    expect(env.LASTBROWSER_HOME).toMatch(/Lastbrowser[\\/]runtime$/);
    expect(env.SIDEKICK_HOME).toBe(env.LASTBROWSER_HOME);
    expect(env.HERMES_HOME).toBe(env.LASTBROWSER_HOME);
    expect(env.LASTBROWSER_WEBUI_PORT).toBe('8787');
    expect(env.HERMES_WEBUI_PORT).toBe('8787');
    expect(env.LASTBROWSER_WEBUI_AGENT_DIR).toContain('services');
    expect(env.HERMES_WEBUI_AGENT_DIR).toBe(env.LASTBROWSER_WEBUI_AGENT_DIR);
    expect(env.PYTHONPATH).toContain('services');
  });

  it('keeps services inside the packaged resources directory', () => {
    const layout = resolveServiceLayout('D:/Lastbrowser/resources', undefined, {});

    expect(layout.sidekickDir).toBe(path.join('D:/Lastbrowser/resources', 'services', 'sidekick'));
    expect(layout.webuiDir).toBe(layout.sidekickDir);
    expect(layout.webuiServer).toBe(path.join(layout.sidekickDir, 'cli', 'web_server.py'));
    expect(layout.pythonExe).toBe(path.join('D:/Lastbrowser/resources', 'runtime', 'python', ...(process.platform === 'win32' ? ['python.exe'] : ['bin', 'python3'])));
  });

  it('ignores a legacy runtime Sidekick overlay and always uses the in-tree bundle', () => {
    const resourcesRoot = mkdtempResourceRoot();
    const legacyRuntimeRoot = path.join(resourcesRoot, 'user-data');
    const bundledEntry = path.join(resourcesRoot, 'services', 'sidekick', 'cli', 'web_server.py');
    const legacyEntry = path.join(legacyRuntimeRoot, 'runtime', 'sidekick', 'cli', 'web_server.py');
    mkdirSync(path.dirname(bundledEntry), { recursive: true });
    mkdirSync(path.dirname(legacyEntry), { recursive: true });
    writeFileSync(bundledEntry, '# bundled source\n');
    writeFileSync(legacyEntry, '# legacy downloaded overlay\n');

    try {
      const layout = resolveServiceLayout(resourcesRoot, legacyRuntimeRoot, {});
      expect(layout.sidekickDir).toBe(path.join(resourcesRoot, 'services', 'sidekick'));
      expect(layout.webuiServer).toBe(bundledEntry);
      expect(layout.sidekickDir).not.toContain(path.join('runtime', 'sidekick'));
    } finally {
      rmSync(resourcesRoot, { recursive: true, force: true });
    }
  });

  it('respects an explicit public Python override for development and portable installs', () => {
    const layout = resolveServiceLayout('D:/Lastbrowser/resources', undefined, {
      LASTBROWSER_WEBUI_PYTHON: 'D:/Portable/Python/python.exe'
    });

    expect(layout.pythonExe).toBe('D:/Portable/Python/python.exe');
  });

  it('uses the workspace desktop Python runtime during local Electron development', () => {
    const resourcesRoot = mkdtempResourceRoot();
    const pythonExe = path.join(resourcesRoot, 'apps', 'desktop', 'runtime', 'python', ...(process.platform === 'win32' ? ['python.exe'] : ['bin', 'python3']));
    mkdirSync(path.dirname(pythonExe), { recursive: true });
    writeFileSync(pythonExe, '');

    try {
      const layout = resolveServiceLayout(resourcesRoot, undefined, {});
      expect(layout.pythonExe).toBe(pythonExe);
    } finally {
      rmSync(resourcesRoot, { recursive: true, force: true });
    }
  });

  it('resolves the repo resource root from the built desktop main path', () => {
    const resourcesRoot = mkdtempResourceRoot();
    const serverPath = path.join(resourcesRoot, 'services', 'sidekick', 'cli', 'web_server.py');
    const builtMainPath = path.join(resourcesRoot, 'apps', 'desktop', 'dist', 'main');
    mkdirSync(path.dirname(serverPath), { recursive: true });
    mkdirSync(builtMainPath, { recursive: true });
    writeFileSync(serverPath, '');

    try {
      expect(findDevelopmentResourcesDir(builtMainPath, path.join(resourcesRoot, 'apps', 'desktop'))).toBe(resourcesRoot);
    } finally {
      rmSync(resourcesRoot, { recursive: true, force: true });
    }
  });

  it('refuses to launch a missing in-tree Sidekick entrypoint', async () => {
    const layout = resolveServiceLayout('D:/missing/Lastbrowser/resources', undefined, {});
    const service = new SidecarServices(layout, 8787, (() => {
      throw new Error('must not spawn when source is absent');
    }) as never);
    const status = await service.start();
    expect(status.sidekick).toBe('missing');
    expect(status.lastError).toContain('services');
  });

  it('uses the next available WebUI port when the preferred port is already occupied', async () => {
    const resourcesRoot = mkdtempResourceRoot();
    const sidekickEntry = path.join(resourcesRoot, 'services', 'sidekick', 'cli', 'web_server.py');
    mkdirSync(path.dirname(sidekickEntry), { recursive: true });
    writeFileSync(sidekickEntry, '');
    const layout = resolveServiceLayout(resourcesRoot);
    const spawned: Array<{ command: string; args: string[]; env?: NodeJS.ProcessEnv }> = [];
    const fakeProcess = new EventEmitter() as EventEmitter & { kill: () => void };
    fakeProcess.kill = () => undefined;

    const service = new SidecarServices(
      layout,
      8787,
      ((command, args, options) => {
        spawned.push({ command, args: args as string[], env: options?.env });
        queueMicrotask(() => fakeProcess.emit('spawn'));
        return fakeProcess as never;
      }) as never,
      async () => 8788
    );

    try {
      await service.start();

      expect(service.getStatus().webuiUrl).toBe('http://127.0.0.1:8788');
      expect(spawned[0].env?.LASTBROWSER_WEBUI_PORT).toBe('8788');
      expect(spawned[0].env?.HERMES_WEBUI_PORT).toBe('8788');
      expect(spawned[0].env?.SIDEKICK_DESKTOP_SESSION_TOKEN).toBe(layout.webuiSessionToken);
    } finally {
      service.stop();
      rmSync(resourcesRoot, { recursive: true, force: true });
    }
  });

  it('can probe past an occupied local port', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP address.');

    const available = await findAvailablePort(address.port, '127.0.0.1', 10);
    server.close();

    expect(available).toBeGreaterThanOrEqual(address.port + 1);
  });
});

function mkdtempResourceRoot(): string {
  return path.join(tmpdir(), `lastbrowser-resources-${Date.now()}-${Math.random().toString(16).slice(2)}`);
}

it('makes the selected bundled Python available to Sidekick child processes', () => {
  const layout = resolveServiceLayout('/resources', '/data', { LASTBROWSER_WEBUI_PYTHON: '/bundled/python/bin/python3' }, 'darwin');
  const env = buildSidecarEnvironment(layout, 8787);
  expect(env.PATH?.split(path.delimiter)[0]).toBe(path.dirname(layout.pythonExe));
});
