import { describe, expect, it } from 'vitest';
import {
  LARGE_PAYLOAD_CHARS,
  LARGE_RECORD_COUNT,
  isLargePayloadText,
  isLargeRecordSet,
  parsePayloadJson,
} from '../../src/core/payload-load';
import type { TokenGoblinPayload } from '@token-goblin/core/types';

describe('large payload load', () => {
  it('treats only big JSON text as large', () => {
    expect(isLargePayloadText('{"records":[]}')).toBe(false);
    expect(isLargePayloadText('x'.repeat(LARGE_PAYLOAD_CHARS))).toBe(true);
  });

  it('treats record counts at the threshold as large', () => {
    const small = { records: new Array(LARGE_RECORD_COUNT - 1) } as TokenGoblinPayload;
    const large = { records: new Array(LARGE_RECORD_COUNT) } as TokenGoblinPayload;
    expect(isLargeRecordSet(small)).toBe(false);
    expect(isLargeRecordSet(large)).toBe(true);
  });

  it('parses a small payload without changing its records', async () => {
    const payload = await parsePayloadJson('{"schemaVersion":2,"records":[{"model":"gpt"}]}');
    expect(payload.records).toHaveLength(1);
  });
});
