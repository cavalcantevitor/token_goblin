import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveCollectorCommand, resolveDemoPath } from './source';

describe('collector source resolution', () => {
  test('demo path resolves inside the checkout', () => {
    expect(resolveDemoPath().endsWith(path.join('public', 'data', 'demo.v2.json'))).toBe(true);
  });

  test('checkout collector does not use a PATH token-goblin binary', () => {
    const resolved = resolveCollectorCommand();
    expect(resolved.command).toBe('python3');
    expect(resolved.argsPrefix).toEqual(['-m', 'collector.cli']);
    expect(resolved.cwd).toBeTruthy();
  });

  test('a PATH entry named token-goblin is ignored when resolving the collector binary name', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tg-path-'));
    const fake = path.join(dir, 'token-goblin');
    writeFileSync(fake, '#!/bin/sh\necho tui\n', { mode: 0o755 });
    const previous = process.env.PATH;
    process.env.PATH = `${dir}${path.delimiter}${previous || ''}`;
    try {
      const resolved = resolveCollectorCommand();
      expect(resolved.command).not.toBe(fake);
    } finally {
      process.env.PATH = previous;
    }
  });
});
