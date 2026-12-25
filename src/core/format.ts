import type { CatKey, MetricKey, PriceKey } from '../types/payload';

export const CATS: { key: CatKey; label: string; price: PriceKey }[] = [
  { key: 'input',      label: 'Input',       price: 'input' },
  { key: 'cacheHit',   label: 'Cache hit',   price: 'cache_read' },
  { key: 'cacheWrite', label: 'Cache write', price: 'cache_write' },
  { key: 'reasoning',  label: 'Reasoning',   price: 'output' },
  { key: 'answer',     label: 'Answer',      price: 'output' },
];

export const LEVELS: Record<string, { label: string; dots: number | null; order: number }> = {
  none:     { label: 'sem raciocínio', dots: 0, order: 0 },
  low:      { label: 'low', dots: 1, order: 1 },
  medium:   { label: 'medium', dots: 2, order: 2 },
  high:     { label: 'high', dots: 3, order: 3 },
  xhigh:    { label: 'xhigh', dots: 3, order: 4 },
  thinking: { label: 'thinking', dots: null, order: 5 },
  default:  { label: 'padrão', dots: null, order: 6 },
  mixed:    { label: 'vários', dots: null, order: 7 },
};

export const SOURCE_LABELS: Record<string, string> = {
  local: 'Chat local',
  tui: 'Terminal',
  cron: 'Agendado',
  oneshot: 'Automação',
  subagent: 'Subagente',
  telegram: 'Telegram',
};

export const TASK_LABELS: Record<string, string> = {
  chat: 'Chat principal',
  background_review: 'Revisão em segundo plano',
  approval: 'Aprovações',
  side_question: 'Pergunta paralela',
  title_generation: 'Geração de título',
};

export const END_REASON_LABELS: Record<string, string> = {
  cli_close: 'Encerrada no terminal',
  user_exit: 'Encerrada pelo usuário',
  completed: 'Concluída',
  timeout: 'Tempo esgotado',
  error: 'Erro na execução',
  active: 'Em andamento',
};

export const labelSource = (s: string): string => SOURCE_LABELS[s] || s;
export const labelTask = (t: string): string => TASK_LABELS[t] || t;
export const labelEndReason = (r: string): string => END_REASON_LABELS[r] || r;

const MONTH_NAMES: Record<string, string> = {
  '01': 'Jan', '02': 'Fev', '03': 'Mar', '04': 'Abr', '05': 'Mai', '06': 'Jun',
  '07': 'Jul', '08': 'Ago', '09': 'Set', '10': 'Out', '11': 'Nov', '12': 'Dez',
};

export const PROVIDERS = ['OpenAI', 'Google', 'Anthropic', 'Outros'] as const;

export const providerOf = (m: string): string =>
  m.startsWith('gpt') ? 'OpenAI' : m.startsWith('gemini') ? 'Google' : m.startsWith('claude') ? 'Anthropic' : 'Outros';

export const providerLogo = (provider: string, cls = 'prov-logo'): string => {
  const id = provider === 'OpenAI' ? 'logo-openai' : provider === 'Google' ? 'logo-google' : provider === 'Anthropic' ? 'logo-anthropic' : null;
  if (!id) return '';
  return `<svg class="ds-icon ${cls}" aria-hidden="true"><use href="#ic-${id}"/></svg>`;
};

export const fmtMonth = (ym: string): string => {
  const [y, m] = ym.split('-');
  return `${MONTH_NAMES[m] || m}/${y.slice(2)}`;
};

export const nf = (d: number): Intl.NumberFormat =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

export const usd = (v: number, d?: number): string => {
  if (!v) return 'US$ 0';
  const a = Math.abs(v);
  const digits = d != null ? d : a >= 100 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return 'US$ ' + nf(digits).format(v);
};

export const usd2 = (v: number): string =>
  !v ? 'US$ 0' : 'US$ ' + nf(Math.abs(v) >= 1 ? 2 : Math.abs(v) >= 0.01 ? 3 : 4).format(v);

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
  if (i.dots) {
    return `<span class="lvl"><span class="dots" aria-hidden="true">${[1, 2, 3].map(n => `<i class="${n <= i.dots! ? 'on' : ''}"></i>`).join('')}</span>${i.label}</span>`;
  }
  return `<span class="lvl">${i.label}</span>`;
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
