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

export function collectViaLocalBridge(options: {
  outPath?: string;
  pricingPath?: string;
  noCache?: boolean;
} = {}): TokenGoblinPayload {
  const outPath = options.outPath || DEFAULT_CACHE_JSON;
  mkdirSync(path.dirname(outPath), { recursive: true });
  const args = ['-m', 'collector.cli', 'export', '--format', 'json', '--out', outPath];
  if (options.pricingPath) args.push('--pricing', path.resolve(options.pricingPath));
  if (options.noCache) args.push('--no-cache');

  execFileSync('python3', args, {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return loadFromFile(outPath);
}

export function loadPayload(options: LoadPayloadOptions = {}): { payload: TokenGoblinPayload; source: string } {
  if (options.inputPath) {
    return { payload: loadFromFile(options.inputPath), source: path.resolve(options.inputPath) };
  }

  if (options.demo) {
    const demoPath = path.join(REPO_ROOT, 'public', 'data', 'demo.v2.json');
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
