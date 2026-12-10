import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { statfs } from 'node:fs/promises';
import type { HardwareReport, LocalModel } from './local-ai-contract.js';
const execute = promisify(execFile);
/** Estimate: vm_stat does not split inactive pages by backing. */
export function macAvailableMemory(output: string): number | null {
  const pageSize = Number(output.match(/page size of (\d+) bytes/)?.[1]);
  const pages = (label: string) => {
    const value = output.match(new RegExp(`^${label}:\\s*(\\d+)\\.`, 'm'))?.[1];
    return value === undefined ? null : Number(value);
  };
  const free = pages('Pages free');
  const inactive = pages('Pages inactive');
  const speculative = pages('Pages speculative');
  const fileBacked = pages('File-backed pages');
  if (!pageSize || free === null || inactive === null || speculative === null || fileBacked === null) return null;
  return (free + speculative + Math.min(inactive, fileBacked)) * pageSize;
}

/** Read GPU model names only; Apple Silicon shares system memory. */
export function macGraphicsDevices(output: string): HardwareReport['gpus'] {
  try {
    const data: unknown = JSON.parse(output);
    if (!data || typeof data !== 'object') return [];
    const entries = (data as { SPDisplaysDataType?: unknown }).SPDisplaysDataType;
    if (!Array.isArray(entries)) return [];
    const names = new Set<string>();
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const value = typeof entry.sppci_model === 'string' ? entry.sppci_model : entry._name;
      if (typeof value !== 'string') continue;
      const name = value.trim().slice(0, 200);
      if (name) names.add(name);
    }
    return [...names].map(name => ({ name, driver: '', vramBytes: null, source: 'macOS System Profiler' }));
  } catch {
    return [];
  }
}

export async function scanLocalHardware(storagePath: string): Promise<HardwareReport> {
  const report: HardwareReport = {
    platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model || 'Unbekannt',
    cores: os.availableParallelism(), ramBytes: os.totalmem(), availableRamBytes: os.freemem(),
    freeDiskBytes: null, gpus: [], warnings: []
  };
  const probes = await Promise.allSettled([
    statfs(storagePath),
    process.platform === 'win32' ? execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion | ConvertTo-Json -Compress'], { timeout: 8000, windowsHide: true }) : Promise.resolve(null),
    process.platform !== 'darwin' ? execute('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], { timeout: 3000, windowsHide: true }) : Promise.resolve(null),
    process.platform === 'darwin' ? execute('/usr/bin/vm_stat', [], { timeout: 3000 }) : Promise.resolve(null),
    process.platform === 'darwin' ? execute('/usr/sbin/system_profiler', ['SPDisplaysDataType', '-json'], { timeout: 10000, maxBuffer: 2 * 1024 * 1024 }) : Promise.resolve(null)
  ]);
  if (probes[0].status === 'fulfilled') report.freeDiskBytes = Number(probes[0].value.bavail) * Number(probes[0].value.bsize);
  else report.warnings.push('Freier Festplattenspeicher konnte nicht ermittelt werden.');
  if (probes[1].status === 'fulfilled' && probes[1].value) {
    try {
      const values = JSON.parse(probes[1].value.stdout || '[]');
      report.gpus = (Array.isArray(values) ? values : [values]).filter(Boolean).map((value) => ({ name: String(value.Name), driver: String(value.DriverVersion || ''), vramBytes: null, source: 'Windows CIM' }));
    } catch { report.warnings.push('GPU-Daten konnten nicht ausgewertet werden.'); }
  }
  if (probes[2].status === 'fulfilled' && probes[2].value) {
    const nvidia = probes[2].value.stdout.trim().split(/\r?\n/).map((line) => {
      const [name, memory, driver] = line.split(',').map((part) => part.trim());
      return { name, driver, vramBytes: Number.isFinite(Number(memory)) ? Number(memory) * 1024 ** 2 : null, source: 'nvidia-smi' };
    }).filter((gpu) => gpu.name);
    report.gpus = [...report.gpus.filter((gpu) => !/nvidia/i.test(gpu.name)), ...nvidia];
  }
  if (probes[3].status === 'fulfilled' && probes[3].value) {
    const available = macAvailableMemory(probes[3].value.stdout);
    if (available !== null) {
      report.availableRamBytes = Math.min(report.ramBytes, available);
      report.warnings.push('Verfügbarer RAM enthält eine Schätzung wiederverwendbarer Dateicaches.');
    }
  }
  if (probes[4].status === 'fulfilled' && probes[4].value) {
    report.gpus = macGraphicsDevices(probes[4].value.stdout);
  }
  if (!report.gpus.length) report.warnings.push('GPU-Details konnten nicht ermittelt werden.');
  return report;
}
export function assessModel(model: LocalModel, hardware: HardwareReport): { usable: boolean; reason: string } {
  if (!((hardware.platform === 'win32' && hardware.arch === 'x64') || (hardware.platform === 'darwin' && hardware.arch === 'arm64'))) return { usable: false, reason: 'Für diese Plattform ist keine gebündelte Runtime verfügbar.' };
  if (hardware.freeDiskBytes === null) return { usable: false, reason: 'Freien Speicher vor dem Download erneut prüfen.' };
  if (hardware.freeDiskBytes < model.bytes + 512 * 1024 ** 2) return { usable: false, reason: 'Nicht genügend freier Festplattenspeicher.' };
  if (hardware.availableRamBytes < model.estimatedRamBytes + 1024 ** 3) return { usable: false, reason: 'Zu wenig freier RAM mit Reserve für Browser und Betriebssystem.' };
  return { usable: true, reason: 'CPU-Kandidat mit Speicherreserve; Geschwindigkeit und Tool Calling werden erst gemessen.' };
}
