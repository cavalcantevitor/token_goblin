import type { Locale } from './i18n';

export const WHATS_NEW_VERSION = '0.3.5';
export const WHATS_NEW_RELEASE_URL = 'https://github.com/cavalcantevitor/token_goblin/releases';
export const WHATS_NEW_STORAGE_KEY = 'token-goblin-last-seen-version';

export interface WhatsNewItem {
  title: string;
  desc: string;
}

const ITEMS_BY_LOCALE: Record<Locale, WhatsNewItem[]> = {
  en: [
    {
      title: 'Activity by day & hour',
      desc: '7×24 heatmap and work-window concentration in Overview.',
    },
    {
      title: 'Daily trend & monthly pace',
      desc: 'Switch Monthly/Daily and track projected month-end spend.',
    },
    {
      title: 'Group ranking by Harness',
      desc: 'Compare spend across Claude Code, Codex, Antigravity, and Hermes.',
    },
    {
      title: 'Collapsible model filter & language menu',
      desc: 'Provider accordions and inline language submenu in Settings.',
    },
  ],
  'pt-BR': [
    {
      title: 'Atividade por dia e hora',
      desc: 'Heatmap 7×24 e concentração por janelas de trabalho na Visão Geral.',
    },
    {
      title: 'Evolução diária e ritmo mensal',
      desc: 'Alterne Mensal/Diário e acompanhe a projeção de fechamento do mês.',
    },
    {
      title: 'Ranking por Harness',
      desc: 'Compare gastos entre Claude Code, Codex, Antigravity e Hermes.',
    },
    {
      title: 'Filtro de modelos colapsável e menu de idioma',
      desc: 'Accordions por provedor e submenu de idioma nas Configurações.',
    },
  ],
};

export function getWhatsNewItems(locale: Locale): WhatsNewItem[] {
  return ITEMS_BY_LOCALE[locale] || ITEMS_BY_LOCALE.en;
}
