import { serializePayloadToJSON, serializeRowsToCSV } from '@token-goblin/core/exporters';
import type { CollapsedRow, TokenGoblinPayload } from '@token-goblin/core/types';

function triggerDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function exportRowsToCSV(rows: CollapsedRow[], period: string): void {
  const csv = serializeRowsToCSV(rows);
  triggerDownload(csv, `token_goblin_${period}.csv`, 'text/csv;charset=utf-8;');
}

export function exportPayloadToJSON(payload: TokenGoblinPayload, filename = 'usage.v2.json', anonymize = false): void {
  const json = serializePayloadToJSON(payload, { pretty: true, anonymize });
  triggerDownload(json, filename, 'application/json;charset=utf-8;');
}
