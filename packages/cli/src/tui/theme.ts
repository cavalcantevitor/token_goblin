import { StyledText, bg, bold, dim, fg, type StylableInput, type TextChunk } from '@opentui/core';
import type { CatKey } from '@token-goblin/core/types';

export interface TuiPalette {
  bg: string;
  surface: string;
  border: string;
  borderFocus: string;
  text: string;
  textSecondary: string;
  muted: string;
  accent: string;
  accentBg: string;
  accentText: string;
  selectionBg: string;
  ok: string;
  warn: string;
  crit: string;
  cats: Record<CatKey, string>;
  heat: [string, string, string, string, string];
}

export const DARK_PALETTE: TuiPalette = {
  bg: '#0F1117',
  surface: '#141722',
  border: '#262A36',
  borderFocus: '#FE5196',
  text: '#E6E8EF',
  textSecondary: '#B3B9CC',
  muted: '#7B8296',
  accent: '#FE5196',
  accentBg: '#FE5196',
  accentText: '#0F1117',
  selectionBg: '#271929',
  ok: '#2DD4BF',
  warn: '#F59E0B',
  crit: '#F43F5E',
  cats: {
    cacheHit: '#2DD4BF',
    input: '#60A5FA',
    cacheWrite: '#A855F7',
    reasoning: '#F59E0B',
    answer: '#FE5196',
  },
  heat: ['#1A1D27', '#4D1E38', '#832954', '#C23D77', '#FE5196'],
};

export const LIGHT_PALETTE: TuiPalette = {
  bg: '#F8F9FC',
  surface: '#FFFFFF',
  border: '#D5DAE5',
  borderFocus: '#D92D75',
  text: '#161925',
  textSecondary: '#3E4559',
  muted: '#667085',
  accent: '#D92D75',
  accentBg: '#D92D75',
  accentText: '#FFFFFF',
  selectionBg: '#FCE7F1',
  ok: '#0D9488',
  warn: '#D97706',
  crit: '#DC2626',
  cats: {
    cacheHit: '#0D9488',
    input: '#2563EB',
    cacheWrite: '#7C3AED',
    reasoning: '#D97706',
    answer: '#D92D75',
  },
  heat: ['#EAEDF4', '#F8C6DC', '#F28DBA', '#E65395', '#D92D75'],
};

export function getPalette(theme: 'dark' | 'light'): TuiPalette {
  return theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
}

export function styled(...parts: (TextChunk | string)[]): StyledText {
  const chunks: TextChunk[] = parts.map(p => (typeof p === 'string' ? { __isChunk: true, text: p } : p));
  return new StyledText(chunks);
}

export function chunk(
  text: string,
  opts: { fg?: string; bg?: string; bold?: boolean; dim?: boolean } = {},
): TextChunk {
  let out: StylableInput = text;
  if (opts.fg) out = fg(opts.fg)(out);
  if (opts.bg) out = bg(opts.bg)(out);
  if (opts.bold) out = bold(out);
  if (opts.dim) out = dim(out);
  return typeof out === 'string' ? { __isChunk: true, text: out } : (out as TextChunk);
}

export function joinLines(lines: TextChunk[][]): StyledText {
  const all: TextChunk[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) all.push({ __isChunk: true, text: '\n' });
    all.push(...line);
  });
  return new StyledText(all);
}

export function padRight(str: string, width: number): string {
  if (str.length >= width) return width > 1 ? str.slice(0, width - 1) + '…' : str.slice(0, width);
  return str + ' '.repeat(width - str.length);
}

export function padLeft(str: string, width: number): string {
  if (str.length >= width) return str.slice(0, width);
  return ' '.repeat(width - str.length) + str;
}

export function trunc(str: string, width: number): string {
  if (width <= 0) return '';
  if (str.length <= width) return str;
  return width > 1 ? str.slice(0, width - 1) + '…' : str.slice(0, width);
}

export function buildHorizontalBar(
  ratio: number,
  width: number,
  fillColor: string,
  trackColor: string,
  fillChar = '█',
  emptyChar = '░',
): TextChunk[] {
  const safeW = Math.max(4, width);
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = clamped > 0 ? Math.max(1, Math.round(clamped * safeW)) : 0;
  const empty = Math.max(0, safeW - filled);
  const out: TextChunk[] = [];
  if (filled > 0) out.push(chunk(fillChar.repeat(filled), { fg: fillColor }));
  if (empty > 0) out.push(chunk(emptyChar.repeat(empty), { fg: trackColor }));
  return out;
}

export function buildStackedBar(
  segments: { value: number; color: string }[],
  width: number,
  trackColor: string,
  char = '█',
): TextChunk[] {
  const safeW = Math.max(6, width);
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (total <= 0) {
    return [chunk('░'.repeat(safeW), { fg: trackColor })];
  }
  const active = segments.filter(s => s.value > 0);
  const counts = active.map(s => Math.max(1, Math.round((s.value / total) * safeW)));
  let sum = counts.reduce((a, b) => a + b, 0);
  while (sum > safeW) {
    let maxIdx = 0;
    for (let i = 1; i < counts.length; i++) {
      if (counts[i] > counts[maxIdx]) maxIdx = i;
    }
    if (counts[maxIdx] <= 1) break;
    counts[maxIdx] -= 1;
    sum -= 1;
  }
  while (sum < safeW && counts.length > 0) {
    let maxIdx = 0;
    for (let i = 1; i < active.length; i++) {
      if (active[i].value > active[maxIdx].value) maxIdx = i;
    }
    counts[maxIdx] += 1;
    sum += 1;
  }
  return active.map((seg, i) => chunk(char.repeat(counts[i]), { fg: seg.color }));
}

export function sparklineChar(ratio: number): string {
  const glyphs = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
  if (ratio <= 0) return ' ';
  const idx = Math.min(glyphs.length - 1, Math.max(0, Math.floor(ratio * glyphs.length)));
  return glyphs[idx];
}
