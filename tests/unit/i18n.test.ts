import { afterEach, describe, expect, it } from 'vitest';
import { fmtHour, fmtMonth, labelSource, levelLabel, providerLabel, usd, usd2 } from '../../src/core/format';
import { getLocale, normalizeLocale, setLocale, t, toggleLocale } from '../../src/i18n';
import { en } from '../../src/i18n/locales/en';
import { ptBR } from '../../src/i18n/locales/pt-BR';

describe('i18n & locale formatting', () => {
  afterEach(() => {
    setLocale('en', false);
  });

  it('keeps 100% key parity with non-empty values across EN and PT-BR dictionaries', () => {
    const enKeys = Object.keys(en).sort();
    const ptKeys = Object.keys(ptBR).sort();
    expect(ptKeys).toEqual(enKeys);
    for (const key of enKeys) {
      expect(en[key as keyof typeof en].trim().length).toBeGreaterThan(0);
      expect(ptBR[key as keyof typeof ptBR].trim().length).toBeGreaterThan(0);
    }
  });

  it('normalizes locale codes cleanly', () => {
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('pt')).toBe('pt-BR');
    expect(normalizeLocale('pt-BR')).toBe('pt-BR');
    expect(normalizeLocale('pt_br')).toBe('pt-BR');
    expect(normalizeLocale('fr')).toBeNull();
    expect(normalizeLocale('')).toBeNull();
  });

  it('interpolates parameters and formats currency, months, hours, and labels per locale', () => {
    setLocale('en', false);
    expect(getLocale()).toBe('en');
    expect(t('overview.showingCount', { shown: 5, total: 12, unit: t('common.variants') })).toBe(
      'Showing 5 of 12 variants',
    );
    expect(usd(191.57, 2)).toBe('$191.57');
    expect(usd2(0.59)).toBe('$0.590');
    expect(fmtMonth('2026-12')).toBe('Dec/26');
    expect(fmtHour(14)).toBe('14:00');
    expect(labelSource('cron')).toBe('Scheduled');
    expect(levelLabel('default')).toBe('default');
    expect(providerLabel('Other')).toBe('Other');

    const next = toggleLocale();
    expect(next).toBe('pt-BR');
    expect(t('overview.showingCount', { shown: 5, total: 12, unit: t('common.variants') })).toBe(
      'Mostrando 5 de 12 variantes',
    );
    expect(usd(191.57, 2)).toBe('US$ 191,57');
    expect(usd2(0.59)).toBe('US$ 0,590');
    expect(fmtMonth('2026-12')).toBe('Dez/26');
    expect(fmtHour(14)).toBe('14h');
    expect(labelSource('cron')).toBe('Agendado');
    expect(levelLabel('default')).toBe('padrão');
    expect(providerLabel('Other')).toBe('Outros');
  });
});
