import { getLocale, getNumberLocale, t, type MessageKey } from '../i18n';
import type { CatKey, MetricKey, PriceKey } from '../types/payload';

export const CATS: { key: CatKey; label: string; price: PriceKey }[] = [
  { key: 'input',      label: 'Input',       price: 'input' },
  { key: 'cacheHit',   label: 'Cache hit',   price: 'cache_read' },
  { key: 'cacheWrite', label: 'Cache write', price: 'cache_write' },
  { key: 'reasoning',  label: 'Reasoning',   price: 'output' },
  { key: 'answer',     label: 'Answer',      price: 'output' },
];

export const LEVELS: Record<string, { key: MessageKey; dots: number | null; order: number }> = {
  none:     { key: 'level.none', dots: 0, order: 0 },
  low:      { key: 'level.low', dots: 1, order: 1 },
  medium:   { key: 'level.medium', dots: 2, order: 2 },
  high:     { key: 'level.high', dots: 3, order: 3 },
  xhigh:    { key: 'level.xhigh', dots: 3, order: 4 },
  thinking: { key: 'level.thinking', dots: null, order: 5 },
  default:  { key: 'level.default', dots: null, order: 6 },
  mixed:    { key: 'level.mixed', dots: null, order: 7 },
};

export const levelLabel = (l: string): string => {
  const info = LEVELS[l];
  return info ? t(info.key) : l;
};

const SOURCE_KEYS: Record<string, MessageKey> = {
  local: 'source.local',
  tui: 'source.tui',
  cron: 'source.cron',
  oneshot: 'source.oneshot',
  subagent: 'source.subagent',
  telegram: 'source.telegram',
};

const TASK_KEYS: Record<string, MessageKey> = {
  chat: 'task.chat',
  background_review: 'task.background_review',
  approval: 'task.approval',
  side_question: 'task.side_question',
  title_generation: 'task.title_generation',
};

const END_REASON_KEYS: Record<string, MessageKey> = {
  cli_close: 'endReason.cli_close',
  user_exit: 'endReason.user_exit',
  completed: 'endReason.completed',
  timeout: 'endReason.timeout',
  error: 'endReason.error',
  active: 'endReason.active',
};

const NOTE_KEYS: Record<string, MessageKey> = {
  'note.claudeAntigravity': 'note.claudeAntigravity',
  'note.opencodeFree': 'note.opencodeFree',
};

export const labelSource = (s: string): string => (SOURCE_KEYS[s] ? t(SOURCE_KEYS[s]) : s);
export const labelTask = (k: string): string => (TASK_KEYS[k] ? t(TASK_KEYS[k]) : k);
export const labelEndReason = (r: string): string => (END_REASON_KEYS[r] ? t(END_REASON_KEYS[r]) : r);
export const labelNote = (n: string | null): string | null => (!n ? null : NOTE_KEYS[n] ? t(NOTE_KEYS[n]) : n);

const MONTH_NAMES: Record<'en' | 'pt-BR', Record<string, string>> = {
  en: {
    '01': 'Jan', '02': 'Feb', '03': 'Mar', '04': 'Apr', '05': 'May', '06': 'Jun',
    '07': 'Jul', '08': 'Aug', '09': 'Sep', '10': 'Oct', '11': 'Nov', '12': 'Dec',
  },
  'pt-BR': {
    '01': 'Jan', '02': 'Fev', '03': 'Mar', '04': 'Abr', '05': 'Mai', '06': 'Jun',
    '07': 'Jul', '08': 'Ago', '09': 'Set', '10': 'Out', '11': 'Nov', '12': 'Dez',
  },
};

export const PROVIDERS = ['OpenAI', 'Google', 'Anthropic', 'xAI', 'Meta', 'Other'] as const;

export const providerOf = (m: string): string => {
  const low = m.toLowerCase();
  if (low.startsWith('gpt') || low.startsWith('o1') || low.startsWith('o3') || low.startsWith('o4')) return 'OpenAI';
  if (low.startsWith('gemini')) return 'Google';
  if (low.startsWith('claude')) return 'Anthropic';
  if (low.startsWith('grok')) return 'xAI';
  if (low.startsWith('muse') || low.startsWith('llama')) return 'Meta';
  return 'Other';
};

export const providerLabel = (p: string): string => (p === 'Other' ? t('common.other') : p);

export const providerLogo = (provider: string, cls = 'prov-logo'): string => {
  const id = provider === 'OpenAI' ? 'logo-openai' : provider === 'Google' ? 'logo-google' : provider === 'Anthropic' ? 'logo-anthropic' : null;
  if (!id) return '';
  return `<svg class="ds-icon ${cls}" aria-hidden="true"><use href="#ic-${id}"/></svg>`;
};

export const fmtMonth = (ym: string): string => {
  const [y, m] = ym.split('-');
  const names = MONTH_NAMES[getLocale()] || MONTH_NAMES.en;
  return `${names[m] || m}/${y.slice(2)}`;
};

export const fmtHour = (hour: number): string => {
  const hh = String(hour).padStart(2, '0');
  return getLocale() === 'pt-BR' ? `${hh}h` : `${hh}:00`;
};

export const fmtDuration = (sec: number): string => {
  if (!sec || sec <= 0) return '—';
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
};

const nfCache = new Map<string, Intl.NumberFormat>();

export const nf = (d: number): Intl.NumberFormat => {
  const loc = getNumberLocale();
  const key = `${loc}:${d}`;
  let fmt = nfCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(loc, { minimumFractionDigits: d, maximumFractionDigits: d });
    nfCache.set(key, fmt);
  }
  return fmt;
};

const currencyPrefix = (): string => (getLocale() === 'pt-BR' ? 'US$ ' : '$');

export const usd = (v: number, d?: number): string => {
  const prefix = currencyPrefix();
  if (!v) return `${prefix}0`;
  const a = Math.abs(v);
  const digits = d != null ? d : a >= 100 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return `${v < 0 ? '-' : ''}${prefix}${nf(digits).format(a)}`;
};

export const usd2 = (v: number): string => {
  const prefix = currencyPrefix();
  if (!v) return `${prefix}0`;
  const a = Math.abs(v);
  return `${v < 0 ? '-' : ''}${prefix}${nf(a >= 1 ? 2 : a >= 0.01 ? 3 : 4).format(a)}`;
};

export const tok = (n: number): string => {
  if (n >= 1e9) return nf(2).format(n / 1e9) + ' B';
  if (n >= 1e6) return nf(n >= 1e8 ? 0 : 1).format(n / 1e6) + ' M';
  if (n >= 1e3) return nf(n >= 1e5 ? 0 : 1).format(n / 1e3) + ' k';
  return nf(0).format(n);
};

export const pct = (p: number, d = 0): string => nf(d).format(p * 100) + '%';
export const int = (n: number): string => nf(0).format(n);

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c));

export const ic = (name: string, cls = 'ds-icon ds-icon--sm'): string =>
  `<svg class="${cls}" aria-hidden="true"><use href="#ic-${name}"/></svg>`;

export const infoTipBtn = (title: string, body: string, ariaLabel?: string): string =>
  `<button class="info-tip" type="button" aria-label="${esc(ariaLabel || title)}" data-tip-wide="1" data-tip="${esc(title + '|' + body)}">${ic('help')}</button>`;

export const levelHTML = (l: string): string => {
  const i = LEVELS[l] || LEVELS.default;
  const lbl = t(i.key);
  if (i.dots) {
    return `<span class="lvl"><span class="dots" aria-hidden="true">${[1, 2, 3].map(n => `<i class="${n <= i.dots! ? 'on' : ''}"></i>`).join('')}</span>${lbl}</span>`;
  }
  return `<span class="lvl">${lbl}</span>`;
};

export const segs = (values: number[], total: number, labelMin: number | null, tipPrefix = ''): string =>
  CATS.map((c, i) => {
    const v = values[i];
    if (!(v > 0) || !(total > 0)) return '';
    const share = v / total;
    const label = labelMin != null && share >= labelMin ? pct(share) : '';
    const tipAttr = tipPrefix ? ` data-tip="${esc(tipPrefix + ' — ' + c.label + '|' + pct(share, 1))}"` : '';
    return `<div class="s c-${c.key}" style="flex:0 0 ${(share * 100).toFixed(3)}%"${tipAttr}>${label}</div>`;
  }).join('');

export const fmtMetric = (v: number, metric: MetricKey): string => {
  if (metric === 'tokens') return tok(v);
  if (metric === 'per1m' || metric === 'perCall' || metric === 'perSess') return usd2(v);
  return usd(v, v >= 100 ? 2 : undefined);
};
