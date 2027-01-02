import { CATS, LEVELS, esc, ic, infoTipBtn, int, levelHTML, levelLabel, nf, pct, tok, usd, usd2 } from '../core/format';
import { agg, levelMatch, periodMatch, resolveCtxBuckets } from '../core/metrics';
import { t } from '../i18n';
import { store } from '../state/store';
import type { CatKey, CollapsedRow } from '../types/payload';
import { syncTableScrollFades } from '../ui/layout';

let breakdownMobShowAll = false;

export function renderHealth(): void {
  const f = store.filteredRaw();
  const a = agg(f);
  const { buckets, over200 } = resolveCtxBuckets(a.ctxBuckets);
  const totB = buckets.reduce((s, b) => s + (a.ctxBuckets[b.k] || 0), 0);
  const safeTot = totB || 1;
  const maxB = Math.max(...buckets.map(b => a.ctxBuckets[b.k] || 0), 1);
  const domBucket = buckets.reduce((best, b) => ((a.ctxBuckets[b.k] || 0) > (a.ctxBuckets[best.k] || 0) ? b : best), buckets[0]);
  const domCount = a.ctxBuckets[domBucket.k] || 0;
  const ctxTip = infoTipBtn(t('sessions.ctxTitle'), t('sessions.ctxTipBody'), t('sessions.ctxTipAria'));

  document.getElementById('ctxCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:12px">
      <div>
        <h2 class="ds-card-title">${esc(t('sessions.ctxTitle'))} ${ctxTip}</h2>
      </div>
    </div>
    <div class="ctx-bars-wrap">
      ${buckets
        .map(b => {
          const c = a.ctxBuckets[b.k] || 0;
          const tip = `${t('sessions.ctxPrompt', { range: b.l })}|${int(c)} ${t('common.calls')} (${pct(c / safeTot, 1)})`;
          return `<div class="ctx-row" data-tip="${esc(tip)}">
            <span class="ds-mono" style="color:var(--text-secondary)">${b.l}</span>
            <div class="ds-meter"><div class="ds-meter-fill ${b.warn ? 'ds-meter-fill--warn' : ''}" style="width:${((c / maxB) * 100).toFixed(1)}%"></div></div>
            <span class="ds-mono" style="text-align:right"><b>${int(c)}</b> <span style="color:var(--text-muted)">(${pct(c / safeTot)})</span></span>
          </div>`;
        })
        .join('')}
    </div>
    <div class="ctx-stats">
      <div class="ctx-stat">
        <div class="ctx-stat-k">${esc(t('sessions.dominantRange'))}</div>
        <div class="ctx-stat-v">${totB > 0 ? domBucket.l : '—'}</div>
        <div class="ctx-stat-s">${totB > 0 ? `${int(domCount)} ${esc(t('common.callsShort'))} (${pct(domCount / safeTot)})` : esc(t('sessions.noCalls'))}</div>
      </div>
      <div class="ctx-stat">
        <div class="ctx-stat-k">${esc(t('sessions.above200k'))}</div>
        <div class="ctx-stat-v">${int(over200)}</div>
        <div class="ctx-stat-s">${esc(t('sessions.ofCalls', { pct: pct(over200 / safeTot, 1) }))}</div>
      </div>
      <div class="ctx-stat">
        <div class="ctx-stat-k">${esc(t('sessions.longContextExtra'))}</div>
        <div class="ctx-stat-v">${usd(a.longExtraCost, 2)}</div>
        <div class="ctx-stat-s">${esc(a.longExtraCost > 0 ? t('sessions.longTierRate') : t('sessions.noSurcharge'))}</div>
      </div>
    </div>`;

  const vars = store
    .collapsedVariants(f)
    .filter(r => r.tokens.input + r.tokens.cacheHit > 100000)
    .map(r => ({ r, hr: r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit), missCost: r.cost.input }))
    .sort((x, y) => y.missCost - x.missCost)
    .slice(0, 6);

  const cacheTip = infoTipBtn(t('sessions.cacheTipTitle'), t('sessions.cacheTipBody'), t('sessions.cacheTipAria'));
  const totalPromptTok = a.tokens.input + a.tokens.cacheHit;
  const weightedHit = totalPromptTok > 0 ? a.tokens.cacheHit / totalPromptTok : 0;
  const lowestCache = vars.length ? vars.reduce((min, x) => (x.hr < min.hr ? x : min), vars[0]) : null;

  document.getElementById('cacheCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:12px">
      <div>
        <h2 class="ds-card-title">${esc(t('sessions.cacheTitle'))} ${cacheTip}</h2>
      </div>
    </div>
    <div class="cache-rows-wrap">
      ${
        vars.length
          ? vars
              .map(
                ({ r, hr, missCost }) => `
              <div class="cache-row">
                <span class="cache-name" title="${esc(r.model)} (${esc(levelLabel(r.level))})"><span>${esc(r.model)}</span><span class="cache-lvl">${esc(levelLabel(r.level))}</span></span>
                <div class="ds-meter"><div class="ds-meter-fill ds-meter-fill--ok" style="width:${(hr * 100).toFixed(1)}%"></div></div>
                <span class="cache-stat"><b>${pct(hr)} cache</b><span style="color:var(--text-muted)">${esc(t('sessions.cacheNew', { val: usd(missCost, 2) }))}</span></span>
              </div>`,
              )
              .join('')
          : `<div class="empty-msg">${esc(t('sessions.notEnoughData'))}</div>`
      }
    </div>
    <div class="ctx-stats">
      <div class="ctx-stat">
        <div class="ctx-stat-k">${esc(t('sessions.cacheWeightedHit'))}</div>
        <div class="ctx-stat-v">${totalPromptTok > 0 ? pct(weightedHit, 1) : '—'}</div>
        <div class="ctx-stat-s">${esc(t('sessions.cacheOfPrompt'))}</div>
      </div>
      <div class="ctx-stat">
        <div class="ctx-stat-k">${esc(t('sessions.cacheSavedTotal'))}</div>
        <div class="ctx-stat-v">${usd(a.savings, 2)}</div>
        <div class="ctx-stat-s">${tok(a.tokens.cacheHit)} tok</div>
      </div>
      <div class="ctx-stat">
        <div class="ctx-stat-k">${esc(t('sessions.cacheLowestModel'))}</div>
        <div class="ctx-stat-v">${lowestCache ? pct(lowestCache.hr, 1) : '—'}</div>
        <div class="ctx-stat-s">${lowestCache ? esc(lowestCache.r.model) : '—'}</div>
      </div>
    </div>`;

  // ROI Card: Subscriptions vs Direct API
  const subRows = f.filter(r => r.billing === 'subscription');
  const apiRows = f.filter(r => r.billing === 'api');
  const subEquiv = agg(subRows).cost.total;
  const apiOut = agg(apiRows).cost.total;
  const activeSubMonths = Math.max(1, new Set(subRows.map(r => r.month)).size);
  const paidSub = store.state.subMonthlyUsd * activeSubMonths;
  const roi = paidSub > 0 ? subEquiv / paidSub : 0;
  const roiBadge =
    roi > 0 && roi < 1
      ? `<span class="ds-badge ds-badge--warn ds-mono">${esc(t('sessions.roiReturn', { val: nf(1).format(roi) }))}</span>`
      : roi >= 1
        ? `<span class="ds-mono" style="font-size:var(--text-xs);font-weight:600;color:var(--status-ok)">${esc(t('sessions.roiReturnSub', { val: nf(1).format(roi) }))}</span>`
        : '';

  const subToolsList = [...new Set(subRows.map(r => r.tool))].sort((x, y) => x.localeCompare(y));
  const apiToolsList = [...new Set(apiRows.map(r => r.tool))].sort((x, y) => x.localeCompare(y));
  const subToolsLabel = subToolsList.length ? subToolsList.join(', ') : t('sessions.subToolsFallback');
  const apiToolsLabel = apiToolsList.length ? apiToolsList.join(', ') : t('sessions.apiToolsFallback');
  const monthsLabel =
    activeSubMonths === 1
      ? t('sessions.activeMonthOne')
      : t('sessions.activeMonthMany', { count: activeSubMonths });

  document.getElementById('roiCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:12px">
      <div>
        <h2 class="ds-card-title">${esc(t('sessions.roiTitle'))}</h2>
      </div>
      ${roiBadge}
    </div>
    <div class="roi-grid">
      <div class="roi-box">
        <div class="kpi-label">${esc(t('sessions.subEquivLabel'))}</div>
        <div class="kpi-val">${usd(subEquiv, 2)}</div>
        <div class="kpi-sub">${esc(subToolsLabel)} (${esc(monthsLabel)})</div>
      </div>
      <div class="roi-box">
        <div class="kpi-label">${esc(t('sessions.apiDirectLabel'))}</div>
        <div class="kpi-val">${usd(apiOut, 2)}</div>
        <div class="kpi-sub">${esc(t('sessions.billedPerToken', { tools: apiToolsLabel }))}</div>
      </div>
    </div>
    <div class="roi-input-row">
      <label for="subMonthlyInput">${t('sessions.subMonthlyLabel', { months: activeSubMonths, paid: `<b class="ds-mono">${usd(paidSub, 2)}</b>` })}</label>
      <input class="ds-input ds-input--sm roi-input" id="subMonthlyInput" type="number" min="0" step="5" value="${store.state.subMonthlyUsd}" />
    </div>`;

  document.getElementById('subMonthlyInput')?.addEventListener('change', e => {
    const val = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
    store.state.subMonthlyUsd = val;
    try {
      localStorage.setItem('token-goblin-sub-usd', String(val));
    } catch {
      // ignore
    }
    renderHealth();
  });
}

export function renderTopSessions(): void {
  const list = (store.payload.sessions || [])
    .filter(
      s =>
        store.state.models.has(s.model) &&
        periodMatch(s.month, s.date, store.state.periodPreset, store.state.periodMonths, store.periodCtx()) &&
        store.state.tools.has(s.tool) &&
        levelMatch(s.level, store.state.levels) &&
        store.state.billings.has(s.billing),
    )
    .slice(0, 10);

  const emptyAction = `<div class="empty-action"><span>${esc(t('sessions.emptySessions'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">${esc(t('common.resetFilters'))}</button></div>`;

  document.getElementById('sessBody')!.innerHTML = list.length
    ? list
        .map(s => {
          const hr = s.input + s.cacheHit ? s.cacheHit / (s.input + s.cacheHit) : 0;
          return `<tr class="clickable-row" data-sess-id="${esc(s.id)}">
            <td class="ds-mono" style="color:var(--text-muted)">${esc(s.date)}</td>
            <td class="trunc" title="${esc(s.title)}"><b>${esc(s.title)}</b></td>
            <td style="color:var(--text-secondary)">${esc(s.tool)}</td>
            <td>${esc(s.model)} <span style="color:var(--text-muted)">${esc(levelLabel(s.level))}</span></td>
            <td class="is-num">${int(s.calls)}</td>
            <td class="is-num">${tok(s.maxPrompt)}</td>
            <td class="is-num">${pct(hr)}</td>
            <td class="is-num" style="font-weight:600">${usd(s.cost + (s.longExtraCost || 0), 2)}</td>
            <td class="col-cue"><span class="row-cue" aria-hidden="true">${ic('chev-right')}</span></td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="9" class="empty-msg">${emptyAction}</td></tr>`;

  document.getElementById('sessMobCards')!.innerHTML = list.length
    ? list
        .map(s => {
          const hr = s.input + s.cacheHit ? s.cacheHit / (s.input + s.cacheHit) : 0;
          return `<button class="mob-card" data-sess-id="${esc(s.id)}" type="button">
            <div class="mob-card-top">
              <span class="mob-card-title">${esc(s.title)}</span>
              <span class="mob-card-cost">${usd(s.cost + (s.longExtraCost || 0), 2)}</span>
            </div>
            <div class="mob-card-meta">
              <span>${esc(s.tool)}</span>
              <span>${esc(s.model)}</span>
              <span class="ds-mono">${int(s.calls)} ${esc(t('common.callsShort'))}</span>
              <span class="ds-mono">${pct(hr)} cache</span>
            </div>
          </button>`;
        })
        .join('')
    : `<div class="empty-msg">${emptyAction}</div>`;
}

export function getTableData() {
  const rows = store.viewRows();
  const u = store.state.unit;
  const zeroCats = new Set<CatKey>();
  if (!store.state.showZeroCols) {
    for (const c of CATS) {
      if (rows.length > 0 && rows.every(r => (u === 'cost' ? r.cost[c.key] : r.tokens[c.key]) === 0)) {
        zeroCats.add(c.key);
      }
    }
  }
  const activeCats = CATS.filter(c => !zeroCats.has(c.key));
  const cols: {
    k: string;
    l: string;
    cat?: CatKey;
    num: boolean;
    bold?: boolean;
    get: (r: CollapsedRow) => string | number;
    fmt: (r: CollapsedRow) => string;
  }[] = [
    { k: 'model', l: t('sessions.colModel'), num: false, get: r => r.model, fmt: r => `<b>${esc(r.model)}</b>` },
    { k: 'level', l: t('sessions.colLevel'), num: false, get: r => LEVELS[r.level]?.order ?? 9, fmt: r => levelHTML(r.level) },
    { k: 'tools', l: t('sessions.colSource'), num: false, get: r => r.tools.join(), fmt: r => `<span style="color:var(--text-muted)">${esc(r.tools.join('+'))}</span>` },
    { k: 'calls', l: t('sessions.colCallsShort'), num: true, get: r => r.calls, fmt: r => int(r.calls) },
    ...activeCats.map(c => ({
      k: c.key,
      l: c.label,
      cat: c.key,
      num: true,
      get: (r: CollapsedRow) => (u === 'cost' ? r.cost[c.key] : r.tokens[c.key]),
      fmt: (r: CollapsedRow) => (u === 'cost' ? usd(r.cost[c.key], 2) : tok(r.tokens[c.key])),
    })),
    {
      k: 'hit',
      l: t('sessions.colCachePct'),
      num: true,
      get: r => (r.tokens.input + r.tokens.cacheHit ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0),
      fmt: r => pct(r.tokens.input + r.tokens.cacheHit ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0),
    },
    {
      k: 'total',
      l: u === 'cost' ? t('common.total') : t('common.tokens'),
      num: true,
      bold: true,
      get: r => (u === 'cost' ? r.cost.total : r.tokens.total),
      fmt: r => (u === 'cost' ? usd(r.cost.total, 2) : tok(r.tokens.total)),
    },
    {
      k: 'per1m',
      l: t('common.currencyPer1m'),
      num: true,
      get: r => (r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0),
      fmt: r => usd2(r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0),
    },
  ];
  const s = store.state.tSort;
  const col = cols.find(c => c.k === s.key) || cols[cols.length - 2];
  const sorted = [...rows].sort((a, b) => {
    const va = col.get(a);
    const vb = col.get(b);
    return (typeof va === 'string' && typeof vb === 'string' ? va.localeCompare(vb) : Number(va) - Number(vb)) * s.dir;
  });
  return { cols, activeCats, hiddenZeroCount: zeroCats.size, sorted };
}

export function renderTable(): void {
  const { cols, activeCats, hiddenZeroCount, sorted } = getTableData();
  const s = store.state.tSort;
  const u = store.state.unit;

  const zBtn = document.getElementById('zeroColsBtn')!;
  if (hiddenZeroCount > 0 || store.state.showZeroCols) {
    zBtn.hidden = false;
    zBtn.textContent = store.state.showZeroCols
      ? t('sessions.hideZeroCols')
      : t('sessions.showZeroCols', { count: hiddenZeroCount });
  } else {
    zBtn.hidden = true;
  }

  document.getElementById('thead')!.innerHTML = `<tr>${cols
    .map(
      c =>
        `<th class="${c.num ? 'is-num' : ''} ${c.k === s.key ? 'is-sorted' : ''}"><button class="sort-btn" data-sort="${c.k}">${c.cat ? `<span class="sw c-${c.cat}"></span>` : ''}${esc(c.l)}${c.k === s.key ? `<span>${s.dir < 0 ? '↓' : '↑'}</span>` : ''}</button></th>`,
    )
    .join('')}</tr>`;

  document.getElementById('tbody')!.innerHTML = sorted.length
    ? sorted
        .map(
          r =>
            `<tr class="clickable-row" data-row="${esc(r.id)}">${cols
              .map(c => `<td class="${c.num ? 'is-num' : ''}" ${c.bold ? 'style="font-weight:600"' : ''}>${c.fmt(r)}</td>`)
              .join('')}</tr>`,
        )
        .join('')
    : `<tr><td colspan="${cols.length}" class="empty-msg"><div class="empty-action"><span>${esc(t('sessions.emptyRows'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">${esc(t('common.resetFilters'))}</button></div></td></tr>`;

  const a = agg(sorted);
  const totHr = a.tokens.input + a.tokens.cacheHit ? a.tokens.cacheHit / (a.tokens.input + a.tokens.cacheHit) : 0;
  document.getElementById('tfoot')!.innerHTML = sorted.length
    ? `<tr><td>${esc(t('common.total'))}</td><td></td><td></td><td class="is-num">${int(a.calls)}</td>${activeCats
        .map(c => `<td class="is-num">${u === 'cost' ? usd(a.cost[c.key], 2) : tok(a.tokens[c.key])}</td>`)
        .join('')}<td class="is-num">${pct(totHr)}</td><td class="is-num">${u === 'cost' ? usd(a.cost.total, 2) : tok(a.tokens.total)}</td><td class="is-num">${usd2(a.tokens.total ? a.cost.total / (a.tokens.total / 1e6) : 0)}</td></tr>`
    : '';

  const cards = document.getElementById('breakdownMobCards');
  const mobFoot = document.getElementById('breakdownMobFoot');
  if (cards) {
    const visMob = breakdownMobShowAll ? sorted : sorted.slice(0, 10);
    cards.innerHTML = visMob.length
      ? visMob
          .map(r => {
            const per1m = r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0;
            return `<button class="mob-card" data-row="${esc(r.id)}" type="button">
              <div class="mob-card-top">
                <span class="mob-card-title">${esc(r.model)}</span>
                <span class="mob-card-cost">${usd(r.cost.total, 2)}</span>
              </div>
              <div class="mob-card-meta">
                <span>${esc(levelLabel(r.level))}</span>
                <span>${esc(r.tools.join(' + '))}</span>
                <span class="ds-mono">${tok(r.tokens.total)} ${esc(t('common.tokens'))}</span>
                <span class="ds-mono">${usd2(per1m)} ${esc(t('common.currencyPer1m'))}</span>
              </div>
            </button>`;
          })
          .join('')
      : `<div class="empty-msg">${esc(t('sessions.emptyRows'))}</div>`;

    if (mobFoot) {
      const hasToggle = sorted.length > 10;
      mobFoot.hidden = !hasToggle;
      mobFoot.classList.toggle('mob-cards', hasToggle);
      if (hasToggle) {
        mobFoot.innerHTML = `<span>${esc(t('overview.showingCount', { shown: visMob.length, total: sorted.length, unit: store.state.group === 'model' ? t('common.models') : t('common.variants') }))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" id="breakdownMobToggle" type="button">${esc(breakdownMobShowAll ? t('common.showTop10') : t('common.showAllCount', { count: sorted.length }))}</button>`;
        document.getElementById('breakdownMobToggle')?.addEventListener('click', () => {
          breakdownMobShowAll = !breakdownMobShowAll;
          renderTable();
        });
      }
    }
  }
  requestAnimationFrame(syncTableScrollFades);
}

function labelWarning(warning: string): string {
  if (warning === 'invalid-timestamp') {
    return t('sessions.invalidTimestamp');
  }
  if (warning.startsWith('unpriced-model:')) {
    return t('sessions.unpricedModel', { model: warning.slice('unpriced-model:'.length) });
  }
  if (warning.startsWith('invalid-jsonl:')) {
    return t('sessions.warnInvalidJsonl', { count: warning.slice('invalid-jsonl:'.length) });
  }
  if (warning.startsWith('collector-failed:')) {
    return t('sessions.warnAdapterFailed', { tool: warning.slice('collector-failed:'.length) });
  }
  if (warning === 'codex-negative-delta') {
    return t('sessions.codexNegativeDelta');
  }
  return warning;
}

export function renderSourcesStatus(): void {
  const list = store.payload.sourcesStatus || [];
  const totalWarn = list.reduce((s, x) => s + (x.warnings?.length || 0), 0);
  const tag = document.getElementById('sourcesTag');
  if (tag) {
    tag.innerHTML =
      totalWarn > 0
        ? `<span class="ds-badge ds-badge--warn">${esc(totalWarn === 1 ? t('sessions.warningOne') : t('sessions.warningMany', { count: totalWarn }))}</span>`
        : `<span class="src-ok">${esc(t('sessions.activeSources', { count: list.length }))}</span>`;
  }
  const box = document.getElementById('sourcesStatusBox');
  if (!box) return;
  box.innerHTML = `<div class="src-grid">${list
    .map(
      st => `<div class="src-item">
        <div class="src-item-top"><span>${esc(st.tool)}</span>${st.warnings?.length ? `<span class="ds-badge ds-badge--warn">${esc(st.warnings.length === 1 ? t('sessions.warningOne') : t('sessions.warningMany', { count: st.warnings.length }))}</span>` : '<span class="src-ok">OK</span>'}</div>
        <div class="ds-mono" style="color:var(--text-muted)">${esc(t('sessions.lastData', { date: st.lastActivityAt || '—' }))}</div>
        <div class="meta-row ds-mono" style="color:var(--text-muted)"><span>${int(st.sessions)} ${esc(t('common.sessions'))}</span><span>${int(st.calls)} ${esc(t('common.callsShort'))}</span></div>
        ${st.warnings?.length ? `<div style="color:var(--status-warn);margin-top:4px">${st.warnings.map(w => esc(labelWarning(w))).join('<br>')}</div>` : ''}
      </div>`,
    )
    .join('')}</div>`;
}
