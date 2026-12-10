import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareSidekickLauncher } from './prepare-macos-sidekick.mjs';

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error('The macOS beta must be packaged on Apple Silicon macOS.');
}
const python = fileURLToPath(new URL('../runtime/python/bin/python3', import.meta.url));
if (!existsSync(python)) throw new Error('Missing macOS Python runtime; see docs/macos-beta.md.');
execFileSync(python, ['-c', 'import uvicorn, fastapi, openai, anthropic, mcp, multipart, aiohttp, telegram'], {
  cwd: path.dirname(python), stdio: 'inherit'
});

prepareSidekickLauncher(path.dirname(path.dirname(python)));
