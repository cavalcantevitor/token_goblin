import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { store } from '../../src/state/store';
import type { TokenGoblinPayload } from '@token-goblin/core/types';
import { windowRange } from '../../src/ui/table-window';

const demo = JSON.parse(readFileSync(path.resolve('public/data/demo.v2.json'), 'utf8')) as TokenGoblinPayload;

describe('enriched record memo', () => {
  it('reuses enriched rows for the same payload and rebuilds for a new payload', () => {
    store.setPayload(demo, false);
    const first = store.raw;
    store.setPayload(demo, true);
    expect(store.raw).toBe(first);

    const next = { ...demo, records: demo.records.slice() };
    store.setPayload(next, true);
    expect(store.raw).not.toBe(first);
    expect(store.raw).toHaveLength(next.records.length);
  });

  it('reuses the filtered rows until a filter changes', () => {
    store.setPayload(demo, false);
    const first = store.filteredRaw();
    expect(store.filteredRaw()).toBe(first);
    const model = [...store.state.models][0];
    store.state.models = new Set([model]);
    const second = store.filteredRaw();
    expect(second).not.toBe(first);
    expect(second.every(row => row.model === model)).toBe(true);
  });
});

describe('table window', () => {
  it('returns the full range for a short table and a slice for a long one', () => {
    expect(windowRange(0, 400, 12)).toEqual({ start: 0, end: 12 });
    const range = windowRange(410, 400, 400);
    expect(range.start).toBeGreaterThan(0);
    expect(range.end).toBeGreaterThan(range.start);
    expect(range.end).toBeLessThanOrEqual(400);
  });
});
