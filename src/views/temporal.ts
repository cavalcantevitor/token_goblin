import { esc, fmtHour, int, pct, providerLogo, tok, usd } from '../core/format';
import {
  computeTemporalSummary,
  filterHourlyBuckets,
  type TemporalCell,
  type TemporalSummary,
} from '../core/temporal';
import { t, type MessageKey } from '../i18n';
import { store } from '../state/store';
import type { TemporalMetricKey } from '../types/payload';
import { attachScrubber, hideTip, showRichTip, showTouchTip } from '../ui/tooltip';

let heatmapEventsBound = false;
let latestSummary: TemporalSummary | null = null;
let concScrubBound = false;

function weekdayLabel(dayIdx: number): string {
  return t(`weekday.${dayIdx}` as MessageKey);
}

function fmtTemporalVal(val: number, metric: TemporalMetricKey, compact = false): string {
  if (metric === 'calls') return int(val);
  if (metric === 'tokens') return tok(val);
  return compact ? usd(val, val >= 10 ? 0 : 2) : usd(val, 2);
}

function fmtHourClock(h: number): string {
  return `${String(h).padStart(2, '0')}:00`;
}

function buildCellRichTooltip(cell: TemporalCell, metric: TemporalMetricKey): {
  html: string;
  touchTitle: string;
  touchBody: string;
} {
  const day = weekdayLabel(cell.weekday);
  const clock = fmtHourClock(cell.hour);
  const headerVal = fmtTemporalVal(cell.value, metric);
  const subParts: string[] = [];
  if (metric !== 'cost') subParts.push(usd(cell.cost, 2));
  if (metric !== 'calls') subParts.push(`${int(cell.calls)} ${t('common.callsShort')}`);
  if (metric !== 'tokens') subParts.push(`${tok(cell.tokens)} tok`);
  const subText = subParts.join(' — ');

  const bdRows = cell.topBreakdown
    .map(
      b => `<div class="tip-bd-row">
        <span class="tip-bd-left">${providerLogo(b.provider)}<span class="tip-bd-model">${esc(b.model)}</span><span class="tip-bd-tool">${esc(b.tool)}</span></span>
        <span class="tip-bd-share">${pct(b.share, 0)}</span>
      </div>`,
    )
    .join('');

  const html = `<div class="tip-rich">
    <div class="tip-head"><b>${esc(day)} ${esc(clock)}</b><span class="tip-val">${esc(headerVal)}</span></div>
    ${subText ? `<div class="tip-sub">${esc(subText)}</div>` : ''}
    ${bdRows ? `<div class="tip-bd-list">${bdRows}</div>` : ''}
  </div>`;

  const topPlain = cell.topBreakdown
    .map(b => `${b.model} (${b.tool}) ${pct(b.share, 0)}`)
    .join(', ');
  const touchTitle = `${day} ${clock} — ${headerVal}`;
  const touchBody = [subText, topPlain].filter(Boolean).join(' | ');

  return { html, touchTitle, touchBody };
}

function bindHeatmapInteractions(): void {
  if (heatmapEventsBound) return;
  heatmapEventsBound = true;
  const host = document.getElementById('temporalHeatmapBody');
  if (!host) return;

  const resolveCell = (target: EventTarget | null): TemporalCell | null => {
    if (!latestSummary || !(target instanceof HTMLElement)) return null;
    const el = target.closest<HTMLElement>('.hm-cell[data-day][data-hour]');
    if (!el) return null;
    const d = Number(el.dataset.day);
    const h = Number(el.dataset.hour);
    return latestSummary.matrix[d]?.[h] || null;
  };

  host.addEventListener('mousemove', e => {
    const cell = resolveCell(e.target);
    if (!cell || !latestSummary) {
      hideTip();
      return;
    }
    const { html, touchTitle, touchBody } = buildCellRichTooltip(cell, latestSummary.metric);
    showRichTip(html, e.clientX, e.clientY, touchTitle, touchBody);
  });

  host.addEventListener('mouseleave', () => hideTip());

  host.addEventListener('click', e => {
    const cell = resolveCell(e.target);
    if (!cell || !latestSummary) return;
    const { touchTitle, touchBody } = buildCellRichTooltip(cell, latestSummary.metric);
    showTouchTip(touchTitle, touchBody);
  });
}

function renderConcentration(summary: TemporalSummary): void {
  const body = document.getElementById('temporalConcBody');
  const winBox = document.getElementById('temporalWindows');
  if (!body || !winBox) return;

  const metric = summary.metric;
  const mode = store.state.temporalMode;
  const bins = mode === 'day' ? summary.byDay : summary.byHour;
  const peak = mode === 'day' ? summary.peakDay : summary.peakHour;
  const maxVal = Math.max(...bins.map(b => b.value), 1e-9);

  if (summary.totalCalls === 0) {
    body.innerHTML = `<div class="empty-msg">${esc(t('overview.temporalNoActivity'))}</div>`;
    winBox.innerHTML = '';
    return;
  }

  const labelFor = (key: number) => (mode === 'day' ? weekdayLabel(key) : fmtHour(key));
  const showTick = (key: number) => mode === 'day' || key % 4 === 0 || key === 23;

  const defaultReadout = peak
    ? `${labelFor(peak.key)} — ${fmtTemporalVal(peak.value, metric)} (${pct(peak.share, 1)})`
    : '';

  body.innerHTML = `
    <div class="tconc-readout-row">
      <span class="scrub-readout" id="tconcReadout">${esc(defaultReadout)}</span>
    </div>
    <div class="hourly-chart-wrap tconc-chart-wrap">
      <div class="hourly-guides" aria-hidden="true">
        <div class="hourly-guide"><span>${esc(fmtTemporalVal(maxVal, metric, true))}</span></div>
        <div class="hourly-guide"><span>${esc(fmtTemporalVal(maxVal / 2, metric, true))}</span></div>
      </div>
      <div class="hourly-bars ${mode === 'hour' ? 'hourly-bars--24 tconc-bars--24' : 'tconc-bars--7'}" id="tconcBars">
        ${bins
          .map(b => {
            const isPeak = peak !== null && b.key === peak.key;
            const hPct = b.value > 0 ? Math.max(4, (b.value / maxVal) * 100) : 0;
            const lbl = labelFor(b.key);
            const tipStr = `${lbl}|${fmtTemporalVal(b.value, metric)} (${pct(b.share, 1)}) — ${int(b.calls)} ${t('common.callsShort')}`;
            return `<div class="hbar-col ${mode === 'hour' ? 'hbar-col--24' : 'tconc-col--day'} ${isPeak ? 'is-peak' : ''}" data-tbin="${b.key}" data-tip="${esc(tipStr)}">
              ${b.value > 0 ? `<div class="hbar ${mode === 'hour' ? 'hbar--24' : 'tconc-bar--day'} ${isPeak ? '' : 'tconc-bar--soft'}" style="height:${hPct.toFixed(1)}%"></div>` : '<div class="hbar--empty"></div>'}
              <span class="hbar-lbl ${showTick(b.key) ? 'hbar-lbl--tick' : 'hbar-lbl--muted'}">${esc(lbl)}</span>
            </div>`;
          })
          .join('')}
      </div>
    </div>`;

  const w = summary.windows;
  const winCards = [
    { k: t('overview.temporalWorkday'), d: w.workday },
    { k: t('overview.temporalOffHours'), d: w.offHours },
    { k: t('overview.temporalWeekend'), d: w.weekend },
  ];
  winBox.innerHTML = winCards
    .map(
      item => `<div class="hourly-stat">
        <div class="hourly-stat-k">${esc(item.k)}</div>
        <div class="hourly-stat-v">${pct(item.d.share, 1)}</div>
        <div class="hourly-stat-s">${esc(fmtTemporalVal(item.d.value, metric, true))}</div>
      </div>`,
    )
    .join('');

  const barsEl = document.getElementById('tconcBars');
  if (barsEl) {
    concScrubBound = false;
    if (!concScrubBound) {
      concScrubBound = true;
      attachScrubber(
        barsEl,
        '.hbar-col',
        (idx, el) => {
          barsEl.querySelectorAll('.hbar-col.is-scrub').forEach(x => x.classList.remove('is-scrub'));
          el.classList.add('is-scrub');
          const bin = bins[idx];
          const readout = document.getElementById('tconcReadout');
          if (bin && readout) {
            readout.classList.add('is-live');
            readout.textContent = `${labelFor(bin.key)} — ${fmtTemporalVal(bin.value, metric)} (${pct(bin.share, 1)}, ${int(bin.calls)} ${t('common.callsShort')})`;
          }
        },
        () => {
          barsEl.querySelectorAll('.hbar-col.is-scrub').forEach(x => x.classList.remove('is-scrub'));
          const readout = document.getElementById('tconcReadout');
          if (readout) {
            readout.classList.remove('is-live');
            readout.textContent = defaultReadout;
          }
        },
      );
    }
  }
}

export function renderTemporal(): void {
  const section = document.getElementById('temporalSection');
  if (!section) return;

  const rawHourly = store.payload?.hourly;
  if (!rawHourly || rawHourly.length === 0) {
    section.hidden = true;
    latestSummary = null;
    return;
  }

  section.hidden = false;
  const filtered = filterHourlyBuckets(rawHourly, store.state, store.periodCtx());
  const metric = store.state.temporalMetric;
  const summary = computeTemporalSummary(filtered, metric);
  latestSummary = summary;

  const hmBody = document.getElementById('temporalHeatmapBody');
  const hmFoot = document.getElementById('temporalHeatmapFoot');
  if (!hmBody || !hmFoot) return;

  if (summary.totalCalls === 0) {
    hmBody.innerHTML = `<div class="empty-msg">${esc(t('overview.temporalNoActivity'))}</div>`;
    hmFoot.innerHTML = '';
    renderConcentration(summary);
    return;
  }

  const hourHeaders = Array.from({ length: 24 }, (_, h) => {
    const show = h % 3 === 0;
    return `<span class="hm-hlbl">${show ? esc(fmtHour(h)) : ''}</span>`;
  }).join('');

  const rowsHtml = summary.matrix
    .map((dayRow, d) => {
      const cellsHtml = dayRow
        .map(cell => {
          const isPeak =
            summary.peakCell !== null &&
            cell.weekday === summary.peakCell.weekday &&
            cell.hour === summary.peakCell.hour;
          return `<button type="button" class="hm-cell hm-lvl-${cell.level}${isPeak ? ' is-peak' : ''}" data-rich-tip="1" data-day="${cell.weekday}" data-hour="${cell.hour}" aria-label="${esc(weekdayLabel(cell.weekday))} ${esc(fmtHourClock(cell.hour))}: ${esc(fmtTemporalVal(cell.value, metric))}"></button>`;
        })
        .join('');
      return `<div class="hm-row"><span class="hm-dlbl">${esc(weekdayLabel(d))}</span><div class="hm-cells">${cellsHtml}</div></div>`;
    })
    .join('');

  hmBody.innerHTML = `
    <div class="hm-scroll">
      <div class="hm-grid">
        <div class="hm-head"><span class="hm-dlbl"></span><div class="hm-hcols">${hourHeaders}</div></div>
        ${rowsHtml}
      </div>
    </div>
    <div class="hm-legend">
      <span class="hm-legend-lbl">${esc(t('overview.temporalLess'))}</span>
      <span class="hm-swatch hm-lvl-0"></span>
      <span class="hm-swatch hm-lvl-1"></span>
      <span class="hm-swatch hm-lvl-2"></span>
      <span class="hm-swatch hm-lvl-3"></span>
      <span class="hm-swatch hm-lvl-4"></span>
      <span class="hm-legend-lbl">${esc(t('overview.temporalMore'))}</span>
    </div>`;

  const peakText = summary.peakCell
    ? t('overview.temporalPeak', {
        day: weekdayLabel(summary.peakCell.weekday),
        hour: fmtHourClock(summary.peakCell.hour),
        val: fmtTemporalVal(summary.peakCell.value, metric),
        calls: int(summary.peakCell.calls),
      })
    : '';

  hmFoot.innerHTML = `<span>${esc(peakText)}</span><span>${esc(t('overview.temporalTimestampedCalls', { calls: int(summary.totalCalls) }))}</span>`;

  bindHeatmapInteractions();
  renderConcentration(summary);
}
