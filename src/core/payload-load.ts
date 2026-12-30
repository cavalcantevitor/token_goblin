import type { TokenGoblinPayload } from '@token-goblin/core/types';

/** Payloads above this size yield once so the shell can paint before JSON.parse. */
export const LARGE_PAYLOAD_CHARS = 1_500_000;
export const LARGE_RECORD_COUNT = 20_000;

export function isLargePayloadText(text: string): boolean {
  return text.length >= LARGE_PAYLOAD_CHARS;
}

export function isLargeRecordSet(payload: TokenGoblinPayload): boolean {
  return (payload.records?.length || 0) >= LARGE_RECORD_COUNT;
}

export function yieldForPaint(): Promise<void> {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame !== 'function') {
      resolve();
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export async function parsePayloadJson(text: string): Promise<TokenGoblinPayload> {
  if (isLargePayloadText(text)) await yieldForPaint();
  const payload = JSON.parse(text) as TokenGoblinPayload;
  if (isLargeRecordSet(payload)) await yieldForPaint();
  return payload;
}
