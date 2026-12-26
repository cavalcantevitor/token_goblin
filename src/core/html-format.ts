import { CATS, LEVELS, pct } from '@token-goblin/core/format';
import { t } from '@token-goblin/core/i18n';

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c));

export const ic = (name: string, cls = 'ds-icon ds-icon--sm'): string =>
  `<svg class="${cls}" aria-hidden="true"><use href="#ic-${name}"/></svg>`;

export const providerLogo = (provider: string, cls = 'prov-logo'): string => {
  const id =
    provider === 'OpenAI'
      ? 'logo-openai'
      : provider === 'Google'
        ? 'logo-google'
        : provider === 'Anthropic'
          ? 'logo-anthropic'
          : null;
  if (!id) return '';
  return `<svg class="ds-icon ${cls}" aria-hidden="true"><use href="#ic-${id}"/></svg>`;
};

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
