import { expect, it } from 'vitest';

it.skipIf(process.platform !== 'darwin')('starts a real macOS shell through the bundled PTY helper', async () => {
  const { spawn } = await import('node-pty');
  const output = await new Promise<{ data: string; code: number }>((resolve, reject) => {
    const child = spawn('/bin/zsh', ['-c', 'printf LASTBROWSER_PTY_OK'], {
      name: 'xterm-256color', cols: 80, rows: 24, cwd: '/tmp', env: process.env as Record<string, string>
    });
    let data = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('PTY timed out')); }, 5000);
    child.onData(chunk => { data += chunk; });
    child.onExit(({ exitCode }) => { clearTimeout(timer); resolve({ data, code: exitCode }); });
  });
  expect(output.code).toBe(0);
  expect(output.data).toContain('LASTBROWSER_PTY_OK');
});
