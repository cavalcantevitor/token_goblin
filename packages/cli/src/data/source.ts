import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importUsageText } from '@token-goblin/core/importers';
import type { TokenGoblinPayload } from '@token-goblin/core/types';

export interface LoadPayloadOptions {
  inputPath?: string;
  refresh?: boolean;
  demo?: boolean;
  pricingPath?: string;
  noCache?: boolean;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../../../..');
export const DEFAULT_CACHE_JSON = path.join(homedir(), '.cache', 'token-goblin', 'usage.v2.json');

export function loadFromFile(filePath: string): TokenGoblinPayload {
  const abs = path.resolve(filePath);
  const raw = readFileSync(abs, 'utf-8');
  return importUsageText(raw, path.basename(abs)).payload;
}

function checkoutCollector(): string | null {
  const cli = path.join(REPO_ROOT, 'collector', 'cli.py');
  return existsSync(cli) ? cli : null;
}

function findOnPath(name: string): string | null {
  const pathValue = process.env.PATH || '';
  for (const dir of pathValue.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function pythonCanImportCollector(): boolean {
  try {
    execFileSync('python3', ['-c', 'import collector'], { stdio: ['ignore', 'pipe', 'pipe'] });
    return true;
  } catch {
    return false;
  }
}

export function resolveCollectorCommand(): { command: string; argsPrefix: string[]; cwd?: string } {
  if (checkoutCollector()) {
    return { command: 'python3', argsPrefix: ['-m', 'collector.cli'], cwd: REPO_ROOT };
  }
  const collectorBin = findOnPath('token-goblin-collector');
  if (collectorBin) {
    return { command: collectorBin, argsPrefix: [] };
  }
  if (pythonCanImportCollector()) {
    return { command: 'python3', argsPrefix: ['-m', 'collector.cli'] };
  }
  throw new Error(
    'Python collector not found. Install the collector so `token-goblin-collector` is on PATH, or run from a checkout that contains collector/cli.py. The `token-goblin` command on PATH is not used for collection.',
  );
}

export function resolveDemoPath(): string {
  const checkoutDemo = path.join(REPO_ROOT, 'public', 'data', 'demo.v2.json');
  if (existsSync(checkoutDemo)) return checkoutDemo;
  const besidePackage = path.join(__dirname, 'demo.v2.json');
  if (existsSync(besidePackage)) return besidePackage;
  throw new Error('Demo dataset not found. Pass --input with a usage file, or run from a checkout that contains public/data/demo.v2.json.');
}

export function collectViaLocalBridge(options: {
  outPath?: string;
  pricingPath?: string;
  noCache?: boolean;
} = {}): TokenGoblinPayload {
  const outPath = options.outPath || DEFAULT_CACHE_JSON;
  mkdirSync(path.dirname(outPath), { recursive: true });
  const resolved = resolveCollectorCommand();
  const args = [...resolved.argsPrefix, 'export', '--format', 'json', '--out', outPath];
  if (options.pricingPath) args.push('--pricing', path.resolve(options.pricingPath));
  if (options.noCache) args.push('--no-cache');

  execFileSync(resolved.command, args, {
    cwd: resolved.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return loadFromFile(outPath);
}

export function loadPayload(options: LoadPayloadOptions = {}): { payload: TokenGoblinPayload; source: string } {
  if (options.inputPath) {
    return { payload: loadFromFile(options.inputPath), source: path.resolve(options.inputPath) };
  }

  if (options.demo) {
    const demoPath = resolveDemoPath();
    return { payload: loadFromFile(demoPath), source: demoPath };
  }

  if (!options.refresh && existsSync(DEFAULT_CACHE_JSON)) {
    try {
      return { payload: loadFromFile(DEFAULT_CACHE_JSON), source: DEFAULT_CACHE_JSON };
    } catch {
      // fall through to re-collect
    }
  }

  const collected = collectViaLocalBridge({
    outPath: DEFAULT_CACHE_JSON,
    pricingPath: options.pricingPath,
    noCache: options.noCache,
  });
  return { payload: collected, source: DEFAULT_CACHE_JSON };
}
