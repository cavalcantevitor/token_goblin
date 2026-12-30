export const TABLE_WINDOW_THRESHOLD = 80;
export const TABLE_WINDOW_SIZE = 36;
export const TABLE_ROW_HEIGHT = 41;

export function windowRange(scrollTop: number, viewport: number, total: number, rowHeight = TABLE_ROW_HEIGHT): { start: number; end: number } {
  if (total <= TABLE_WINDOW_THRESHOLD) return { start: 0, end: total };
  const visible = Math.max(TABLE_WINDOW_SIZE, Math.ceil(viewport / rowHeight) + 8);
  const start = Math.max(0, Math.min(total - 1, Math.floor(scrollTop / rowHeight) - 4));
  const end = Math.min(total, start + visible);
  return { start, end };
}
