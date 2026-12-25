import { CATS, esc, ic, int, levelLabel, nf, pct, providerLabel, providerLogo, segs, tok, usd, usd2 } from '../core/format';
import { agg, computeReasoningMatrix, repriceTokens } from '../core/metrics';
import { t } from '../i18n';
import { store } from '../state/store';
import type { CollapsedRow } from '../types/payload';

export function renderScatter(): void {
  const pts = store.viewRows().filter(r => r.cost.total > 0 && r.tokens.total > 0);
  const box = document.getElementById('scatter')!;
  const side = document.getElementById('scatterSide')!;
  const mob = document.getElementById('scatterMob')!;

  if (!pts.length) {
    const empty = `<div class="empty-msg empty-action"><span>${esc(t('compare.emptyPriced'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">${esc(t('common.resetFilters'))}</button></div>`;
    box.innerHTML = empty;
    side.innerHTML = '';
    mob.innerHTML = empty;
    return;
  }

  const W = 760;
  const H = 370;
  const m = { l: 82, r: 22, t: 18, b: 44 };
  const per = (r: CollapsedRow) => r.cost.total / (r.tokens.total / 1e6);
  const lx = pts.map(r => Math.log10(r.tokens.total));
  let x0 = Math.floor(Math.min(...lx));
  let x1 = Math.ceil(Math.max(...lx));
  if (x0 === x1) {
    x0 -= 1;
    x1 += 1;
  }
  const ymaxRaw = Math.max(...pts.map(per));
  const step = ymaxRaw > 2 ? 0.5 : ymaxRaw > 1 ? 0.25 : ymaxRaw > 0.4 ? 0.1 : 0.05;
  const y1 = Math.ceil((ymaxRaw * 1.08) / step) * step;
  const X = (v: number) => m.l + ((Math.log10(v) - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v: number) => H - m.b - (v / y1) * (H - m.t - m.b);
  const maxCost = Math.max(...pts.map(r => r.cost.total));
  const R = (c: number) => 5 + 21 * Math.sqrt(c / maxCost);
  const med = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    const k = Math.floor(s.length / 2);
    return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
  };
  const mx = Math.pow(10, med(lx));
  const my = med(pts.map(per));

  let g = '';
  for (let e = x0; e <= x1; e++) {
    const x = X(Math.pow(10, e));
    g += `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${H - m.b}" stroke="var(--border-subtle)" />`;
    g += `<text x="${x}" y="${H - m.b + 18}" text-anchor="middle" font-size="12" fill="var(--text-muted)">${tok(Math.pow(10, e))}</text>`;
  }
  for (let v = 0; v <= y1 + 1e-9; v += step) {
    const y = Y(v);
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" stroke="var(--border-subtle)" />`;
    g += `<text x="${m.l - 10}" y="${y + 4}" text-anchor="end" font-size="12" fill="var(--text-muted)">${v === 0 ? '0' : usd2(v)}</text>`;
  }
  g += `<text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-muted)">${esc(t('compare.axisTokensLog'))}</text>`;
  g += `<text transform="translate(14 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="var(--text-muted)">${esc(t('compare.axisPer1m'))}</text>`;

  if (pts.length >= 3) {
    g += `<line x1="${X(mx)}" x2="${X(mx)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--border-strong)" stroke-dasharray="4 4" />`;
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(my)}" y2="${Y(my)}" stroke="var(--border-strong)" stroke-dasharray="4 4" />`;
    g += `<text x="${W - m.r - 6}" y="${m.t + 14}" text-anchor="end" font-size="12" font-weight="600" fill="var(--accent)">${esc(t('compare.quadHighHigh'))}</text>`;
    g += `<text x="${m.l + 8}" y="${m.t + 14}" font-size="12" fill="var(--text-muted)">${esc(t('compare.quadLowHigh'))}</text>`;
  }

  // Collision-free labels capped at Top 5 by cost (with generous bubble clearance)
  const sorted = [...pts].sort((a, b) => b.cost.total - a.cost.total);
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const labelPos = new Map<string, { x: number; y: number; anchor: string }>();
  const labelText = (r: CollapsedRow) => `${r.model}${r.level !== 'mixed' && store.state.group === 'variant' ? ' (' + levelLabel(r.level) + ')' : ''}`;
  const bubbles = sorted.map(r => ({ x: X(r.tokens.total), y: Y(per(r)), rad: R(r.cost.total) + 4 }));

  sorted.forEach(r => {
    if (placed.length >= 5) return;
    const x = X(r.tokens.total);
    const y = Y(per(r));
    const rad = R(r.cost.total);
    const w = labelText(r).length * 6.9 + 10;
    const h = 18;
    const cands = [
      { x, y: y - rad - 10, anchor: 'middle', bx: x - w / 2, by: y - rad - 24 },
      { x: x - rad - 10, y: y + 4, anchor: 'end', bx: x - rad - 12 - w, by: y - 10 },
      { x: x + rad + 10, y: y + 4, anchor: 'start', bx: x + rad + 8, by: y - 10 },
      { x, y: y + rad + 20, anchor: 'middle', bx: x - w / 2, by: y + rad + 6 },
    ];
    for (const c of cands) {
      const b = { x0: c.bx, y0: c.by, x1: c.bx + w, y1: c.by + h };
      if (b.x0 < m.l || b.x1 > W - 6 || b.y0 < m.t + 18 || b.y1 > H - m.b) continue;
      if (placed.some(p => !(b.x1 < p.x0 || b.x0 > p.x1 || b.y1 < p.y0 || b.y0 > p.y1))) continue;
      if (bubbles.some(o => o.x + o.rad > b.x0 && o.x - o.rad < b.x1 && o.y + o.rad > b.y0 && o.y - o.rad < b.y1)) continue;
      placed.push(b);
      labelPos.set(r.id, c);
      break;
    }
  });

  const shape = (p: string, x: number, y: number, r: number) =>
    p === 'OpenAI'
      ? `<rect class="mark" x="${x - r * 0.85}" y="${y - r * 0.85}" width="${r * 1.7}" height="${r * 1.7}" rx="2" />`
      : p === 'Anthropic'
        ? `<path class="mark" d="M${x} ${y - r * 1.1}L${x + r * 1.1} ${y}L${x} ${y + r * 1.1}L${x - r * 1.1} ${y}Z" />`
        : `<circle class="mark" cx="${x}" cy="${y}" r="${r}" />`;

  sorted.forEach(r => {
    const x = X(r.tokens.total);
    const y = Y(per(r));
    const rad = R(r.cost.total);
    const hot = pts.length >= 3 && r.tokens.total >= mx && per(r) >= my;
    const tipStr = `${r.model} (${levelLabel(r.level)})|${usd(r.cost.total, 2)} — ${usd2(per(r))}/1M — ${tok(r.tokens.total)} tok`;
    g += `<g class="pt ${store.state.detail === r.id ? 'is-active' : ''}" data-pt-id="${esc(r.id)}" data-row="${esc(r.id)}" data-tip="${esc(tipStr)}" fill="${hot ? 'var(--accent)' : 'var(--bar-neutral)'}" fill-opacity="${hot ? 0.88 : 0.65}" stroke="var(--bg-surface)" stroke-width="1.5">${shape(r.provider, x, y, rad)}</g>`;
  });
  sorted.forEach(r => {
    const c = labelPos.get(r.id);
    if (c) {
      g += `<text x="${c.x}" y="${c.y}" text-anchor="${c.anchor}" font-size="11.5" fill="var(--text-primary)" pointer-events="none" style="paint-order:stroke;stroke:var(--bg-surface);stroke-width:4px;stroke-linejoin:round">${esc(labelText(r))}</text>`;
    }
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('compare.scatterAria'))}">${g}</svg>`;

  const hot = pts.length >= 3 ? pts.filter(r => r.tokens.total >= mx && per(r) >= my).sort((a, b) => b.cost.total - a.cost.total) : [];
  const hotCost = hot.reduce((s, r) => s + r.cost.total, 0);
  const tot = pts.reduce((s, r) => s + r.cost.total, 0);

  if (pts.length >= 3) {
    side.innerHTML = `
      <h4>${esc(t('compare.optPriorityTitle'))}</h4>
      <p>${esc(t('compare.aboveMedians', { cost: usd(hotCost, 2), pct: pct(hotCost / tot) }))}</p>
      <div>${
        hot.length
          ? hot
              .slice(0, 6)
              .map(
                r =>
                  `<div class="quad-item" data-hi-pt="${esc(r.id)}" data-row="${esc(r.id)}">
                    <div>
                      <b>${esc(r.model)}${store.state.group === 'variant' ? ` <span style="font-weight:400;color:var(--text-muted)">${esc(levelLabel(r.level))}</span>` : ''}</b>
                      <div class="quad-item-meta"><span>${usd(r.cost.total, 2)}</span><span>${usd2(per(r))}/1M</span></div>
                    </div>
                    <span class="row-cue" aria-hidden="true">${ic('chev-right')}</span>
                  </div>`,
              )
              .join('')
          : `<p>${esc(t('compare.noPointsAboveMedians'))}</p>`
      }</div>
      <div class="shape-legend">
        <span><svg width="10" height="10"><circle cx="5" cy="5" r="4.5" fill="var(--bar-neutral)"/></svg>${providerLogo('Google')}Google</span>
        <span><svg width="10" height="10"><rect x="1" y="1" width="8" height="8" rx="1" fill="var(--bar-neutral)"/></svg>${providerLogo('OpenAI')}OpenAI</span>
        <span><svg width="10" height="10"><path d="M5 0L10 5L5 10L0 5Z" fill="var(--bar-neutral)"/></svg>${providerLogo('Anthropic')}Anthropic</span>
      </div>`;

    side.querySelectorAll<HTMLElement>('[data-hi-pt]').forEach(item => {
      const id = item.dataset.hiPt!;
      item.addEventListener('mouseenter', () => {
        item.classList.add('is-hi');
        box.querySelector(`[data-pt-id="${CSS.escape(id)}"]`)?.classList.add('is-hi');
      });
      item.addEventListener('mouseleave', () => {
        item.classList.remove('is-hi');
        box.querySelector(`[data-pt-id="${CSS.escape(id)}"]`)?.classList.remove('is-hi');
      });
    });
  } else {
    side.innerHTML = `<h4>${esc(t('compare.smallSampleTitle'))}</h4><p>${esc(t('compare.smallSampleBody'))}</p>`;
  }

  // Mobile (<640px) legible priority cards replacing squeezed SVG
  const mobList = hot.length ? hot : sorted.slice(0, 6);
  const maxMob = Math.max(...mobList.map(r => r.cost.total), 1);
  mob.innerHTML = `
    <div style="font-size:var(--text-xs);color:var(--text-muted)">${esc(hot.length ? t('compare.mobHighHigh', { count: hot.length, cost: usd(hotCost, 2) }) : t('compare.mobTopVariants'))}</div>
    ${mobList
      .slice(0, 6)
      .map(
        r => `<button class="mob-card" data-row="${esc(r.id)}" type="button">
          <div class="mob-card-top">
            <span class="mob-card-title">${esc(r.model)}${store.state.group === 'variant' ? ` <span style="font-weight:400;color:var(--text-muted)">${esc(levelLabel(r.level))}</span>` : ''}</span>
            <span class="mob-card-cost">${usd(r.cost.total, 2)}</span>
          </div>
          <div class="ds-meter"><div class="ds-meter-fill" style="width:${((r.cost.total / maxMob) * 100).toFixed(1)}%;background:var(--accent)"></div></div>
          <div class="mob-card-meta"><span class="ds-mono">${usd2(per(r))}/1M</span><span class="ds-mono">${tok(r.tokens.total)} tok</span><span style="display:inline-flex;align-items:center;gap:4px">${providerLogo(r.provider)}${esc(providerLabel(r.provider))}</span></div>
        </button>`,
      )
      .join('')}`;
}

export function renderVersus(): void {
  const vars = store.collapsedVariants().filter(r => r.cost.total > 0).sort((a, b) => b.cost.total - a.cost.total);
  const matrixEl = document.getElementById('reasoningMatrix')!;
  const body = document.getElementById('vsBody')!;

  if (vars.length < 2) {
    matrixEl.innerHTML = '';
    body.innerHTML = `<div class="empty-msg empty-action"><span>${esc(t('compare.needTwoVariants'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">${esc(t('common.resetFilters'))}</button></div>`;
    return;
  }

  if (!vars.find(v => v.id === store.state.vsA)) store.state.vsA = vars[0].id;
  if (!vars.find(v => v.id === store.state.vsB) || store.state.vsB === store.state.vsA) store.state.vsB = vars[1].id;

  const jumps = computeReasoningMatrix(vars);
  matrixEl.innerHTML = jumps.length
    ? `<div class="rmatrix-wrap">
        <div class="ds-table-wrap">
          <table class="ds-table">
            <thead><tr><th>${esc(t('compare.colModel'))}</th><th>${esc(t('compare.colReasoningJump'))}</th><th class="is-num">${esc(t('compare.colCostPerCall'))}</th><th class="is-num">${esc(t('compare.colDelta'))}</th><th class="col-cue" aria-hidden="true"></th></tr></thead>
            <tbody>${jumps
              .map(j => {
                const active =
                  (store.state.vsA === j.base.id && store.state.vsB === j.top.id) ||
                  (store.state.vsA === j.top.id && store.state.vsB === j.base.id);
                const badgeCls = j.deltaPct >= 1 ? 'ds-badge--crit' : j.deltaPct >= 0.25 ? 'ds-badge--warn' : j.deltaPct <= -0.15 ? 'ds-badge--ok' : '';
                const deltaStr = `${j.deltaPct >= 0 ? '+' : ''}${pct(j.deltaPct)}`;
                const deltaHTML = badgeCls
                  ? `<span class="ds-badge ${badgeCls} ds-mono">${deltaStr}</span>`
                  : `<span class="ds-mono" style="color:var(--text-secondary)">${deltaStr}</span>`;
                return `<tr class="rmatrix-row ${active ? 'is-active' : ''}" data-vsa="${esc(j.base.id)}" data-vsb="${esc(j.top.id)}">
                  <td><b>${esc(j.model)}</b></td>
                  <td style="color:var(--text-secondary)">${esc(levelLabel(j.base.level))} → ${esc(levelLabel(j.top.level))}</td>
                  <td class="is-num">${usd2(j.basePerCall)} → ${usd2(j.topPerCall)}</td>
                  <td class="is-num">${deltaHTML}</td>
                  <td class="col-cue"><span class="row-cue" aria-hidden="true">${ic('chev-right')}</span></td>
                </tr>`;
              })
              .join('')}</tbody>
          </table>
        </div>
      </div>`
    : '';

  const A = vars.find(v => v.id === store.state.vsA)!;
  const B = vars.find(v => v.id === store.state.vsB)!;
  const optHTML = (sel: string | null) =>
    vars.map(v => `<option value="${esc(v.id)}" ${v.id === sel ? 'selected' : ''}>${esc(v.model)} (${esc(levelLabel(v.level))}) — ${usd(v.cost.total, 2)}</option>`).join('');
  const aAtB = repriceTokens(A.tokens, B.pricing);
  const bAtA = repriceTokens(B.tokens, A.pricing);

  const colHTML = (r: CollapsedRow) => {
    const per1m = r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0;
    const hr = r.tokens.input + r.tokens.cacheHit ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0;
    const outT = r.tokens.reasoning + r.tokens.answer;
    return `<div class="vs-col">
      <h4>${providerLogo(r.provider)}<span>${esc(r.model)}</span></h4>
      <div class="vs-meta"><span>${esc(levelLabel(r.level))}</span><span>${esc(r.tools.join(' + '))}</span><span>${int(r.calls)} ${esc(t('common.callsShort'))}</span></div>
      <div class="stack stack--thin" style="margin-bottom:10px">${segs(CATS.map(c => r.cost[c.key]), r.cost.total, null, r.model)}</div>
      <div class="vs-kv"><span>${esc(t('compare.kvTotalSpend'))}</span><b>${usd(r.cost.total, 2)}</b></div>
      <div class="vs-kv"><span>${esc(t('compare.kvCostPer1m'))}</span><b>${usd2(per1m)}</b></div>
      <div class="vs-kv"><span>${esc(t('compare.kvCostPerCall'))}</span><b>${usd2(r.cost.total / r.calls)}</b></div>
      <div class="vs-kv"><span>${esc(t('compare.kvTokensPerCall'))}</span><b>${tok(r.tokens.total / r.calls)}</b></div>
      <div class="vs-kv"><span>${esc(t('compare.kvCacheHit'))}</span><b>${pct(hr, 1)}</b></div>
      <div class="vs-kv"><span>${esc(t('compare.kvOutputReasoning'))}</span><b>${outT ? pct(r.tokens.reasoning / outT, 1) : '0%'}</b></div>
      <div class="vs-kv"><span>${esc(t('compare.kvPricingTable'))}</span><b>${nf(2).format(r.pricing.input)} / ${nf(3).format(r.pricing.cache_read)} / ${nf(2).format(r.pricing.output)}</b></div>
    </div>`;
  };

  body.innerHTML = `
    <div class="vs-pick">
      <div class="ds-select-wrap" style="width:100%"><select class="ds-select" id="vsSelA" aria-label="${esc(t('compare.variantAAria'))}">${optHTML(store.state.vsA)}</select>${ic('chev-down', 'ds-icon ds-icon--sm ds-select-chevron')}</div>
      <span class="ds-mono" style="text-align:center;color:var(--text-muted);font-size:12px">vs</span>
      <div class="ds-select-wrap" style="width:100%"><select class="ds-select" id="vsSelB" aria-label="${esc(t('compare.variantBAria'))}">${optHTML(store.state.vsB)}</select>${ic('chev-down', 'ds-icon ds-icon--sm ds-select-chevron')}</div>
    </div>
    <div class="vs-grid">${colHTML(A)}${colHTML(B)}</div>
    <div class="vs-cross">
      <div>${t('compare.crossWorkload', { modelA: `<b>${esc(A.model)}</b>`, modelB: `<b>${esc(B.model)}</b>` })} <b class="ds-mono">${usd(aAtB, 2)}</b> <span class="ds-mono ${aAtB <= A.cost.total ? 'dl-down' : 'dl-up'}">(${aAtB >= A.cost.total ? '+' : ''}${pct(aAtB / A.cost.total - 1)})</span></div>
      <div>${t('compare.crossWorkload', { modelA: `<b>${esc(B.model)}</b>`, modelB: `<b>${esc(A.model)}</b>` })} <b class="ds-mono">${usd(bAtA, 2)}</b> <span class="ds-mono ${bAtA <= B.cost.total ? 'dl-down' : 'dl-up'}">(${bAtA >= B.cost.total ? '+' : ''}${pct(bAtA / B.cost.total - 1)})</span></div>
    </div>`;

  (document.getElementById('vsSelA') as HTMLSelectElement).onchange = e => {
    store.state.vsA = (e.target as HTMLSelectElement).value;
    renderVersus();
  };
  (document.getElementById('vsSelB') as HTMLSelectElement).onchange = e => {
    store.state.vsB = (e.target as HTMLSelectElement).value;
    renderVersus();
  };
}

function getSimSource() {
  const vars = store.collapsedVariants().filter(r => r.cost.total > 0).sort((a, b) => b.cost.total - a.cost.total);
  if (store.state.sim === 'selection') return { src: agg(store.filteredRaw()), srcModel: null as string | null, vars };
  const found = vars.find(v => v.id === store.state.sim);
  if (found) return { src: found, srcModel: found.model, vars };
  store.state.sim = 'selection';
  return { src: agg(store.filteredRaw()), srcModel: null as string | null, vars };
}

export function updateMixOutputs(): void {
  const { src } = getSimSource();
  const pSec = store.payload.pricing[store.state.mixSec];
  if (!src || !pSec) return;
  const secFull = repriceTokens(src.tokens, pSec);
  const ratio = store.state.mixPct / 100;
  const mixCost = src.cost.total * (1 - ratio) + secFull * ratio;
  const diff = mixCost - src.cost.total;
  const diffPct = src.cost.total ? diff / src.cost.total : 0;

  const slider = document.getElementById('mixSlider') as HTMLInputElement;
  slider.value = String(store.state.mixPct);
  slider.style.setProperty('--pct', `${store.state.mixPct}%`);
  document.querySelectorAll<HTMLButtonElement>('#mixTicks .mix-tick').forEach(b => {
    b.classList.toggle('is-on', Number(b.dataset.pct) === store.state.mixPct);
  });

  document.getElementById('mixSecName')!.textContent = store.state.mixSec;
  document.getElementById('mixPctVal')!.textContent = `${store.state.mixPct}%`;
  document.getElementById('mixCostVal')!.textContent = usd(mixCost, 2);
  const dEl = document.getElementById('mixDiffVal')!;
  const pctStr = `${diff >= 0 ? '+' : ''}${pct(diffPct, 1)}`;
  dEl.textContent =
    diff <= 0
      ? t('compare.savingsOf', { val: usd(Math.abs(diff), 2), pct: pctStr })
      : t('compare.increaseOf', { val: usd(Math.abs(diff), 2), pct: pctStr });
  dEl.className = `mix-result-diff ${diff <= 0 ? 'dl-down' : 'dl-up'}`;
  document.getElementById('mixDetailVal')!.textContent = t('compare.mixDetail', {
    curPct: 100 - store.state.mixPct,
    curCost: usd(src.cost.total * (1 - ratio), 2),
    secPct: store.state.mixPct,
    secModel: store.state.mixSec,
    secCost: usd(secFull * ratio, 2),
  });
}

export function renderSimulator(): void {
  const { src, srcModel, vars } = getSimSource();
  const sel = document.getElementById('simSource') as HTMLSelectElement;
  const opts = [{ v: 'selection', l: t('compare.simSelectionOption', { count: vars.length }) }].concat(
    vars.map(r => ({ v: r.id, l: `${r.model} (${levelLabel(r.level)})` })),
  );
  sel.innerHTML = opts.map(o => `<option value="${esc(o.v)}" ${o.v === store.state.sim ? 'selected' : ''}>${esc(o.l)}</option>`).join('');

  const pricedCatalog = Object.keys(store.payload.pricing || {}).filter(
    m => store.payload.pricing[m] && store.payload.pricing[m].output > 0,
  );
  const PREFERRED_MIX_TARGETS: { model: string; pct: number }[] = [
    { model: 'gpt-6-luna', pct: 80 },
    { model: 'gemini-helium', pct: 70 },
    { model: 'claude-haiku-5-5', pct: 80 },
    { model: 'gpt-6.2-sol', pct: 70 },
    { model: 'gemini-3.1-flash-lite', pct: 80 },
    { model: 'gemini-3.8-flash', pct: 80 },
    { model: 'gpt-5-mini', pct: 80 },
  ];
  const mixPresets: { model: string; pct: number }[] = [];
  for (const cand of PREFERRED_MIX_TARGETS) {
    if (mixPresets.length >= 3) break;
    if (pricedCatalog.includes(cand.model)) mixPresets.push(cand);
  }
  if (mixPresets.length < 3) {
    const byCheapest = [...pricedCatalog].sort(
      (a, b) => store.payload.pricing[a].output - store.payload.pricing[b].output,
    );
    for (const m of byCheapest) {
      if (mixPresets.length >= 3) break;
      if (!mixPresets.some(x => x.model === m)) {
        mixPresets.push({ model: m, pct: mixPresets.length === 1 ? 70 : 80 });
      }
    }
  }

  const presetsBox = document.getElementById('simPresets')!;
  presetsBox.innerHTML =
    store.state.simMode === 'mix' && mixPresets.length
      ? `<span class="kpi-label" style="margin-right:4px">${esc(t('compare.scenarios'))}</span>` +
        mixPresets
          .map(
            p =>
              `<button class="ds-pill" data-sim-preset="${esc(p.model)}|${p.pct}" type="button">${esc(t('compare.presetMix', { cur: 100 - p.pct, sec: p.pct, model: p.model }))}</button>`,
          )
          .join('')
      : '';

  const head = document.getElementById('simHead')!;
  const allBox = document.getElementById('simAllBox')!;
  const mixBox = document.getElementById('simMixBox')!;

  if (!src || !src.tokens.total) {
    head.innerHTML = '';
    allBox.hidden = false;
    mixBox.hidden = true;
    allBox.innerHTML = `<div class="empty-msg empty-action"><span>${esc(t('compare.emptyTokens'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">${esc(t('common.resetFilters'))}</button></div>`;
    return;
  }

  head.innerHTML = `<span class="meta-row"><span>${tok(src.tokens.total)} tokens</span><span>${tok(src.tokens.input)} in</span><span>${tok(src.tokens.cacheHit)} cache</span><span>${tok(src.tokens.reasoning + src.tokens.answer)} out</span></span><span>${esc(t('compare.actualCost'))} <b>${usd(src.cost.total, 2)}</b></span>`;

  const pricedModels = Array.from(new Set([...store.allModels, ...pricedCatalog])).filter(
    m => store.payload.pricing[m] && store.payload.pricing[m].output > 0,
  );
  if (store.state.simMode === 'all') {
    allBox.hidden = false;
    mixBox.hidden = true;
    const targets = pricedModels
      .map(m => {
        const p = store.payload.pricing[m];
        const vals = CATS.map(c => (src.tokens[c.key] * p[c.price]) / 1e6);
        return { m, vals, total: vals.reduce((s, v) => s + v, 0), p };
      })
      .sort((a, b) => a.total - b.total);
    const max = Math.max(...targets.map(x => x.total), src.cost.total);
    const actualX = (src.cost.total / max) * 100;
    allBox.innerHTML =
      targets
        .map(item => {
          const d = src.cost.total ? item.total / src.cost.total - 1 : 0;
          const cls = Math.abs(d) < 0.005 ? 'dl-same' : d < 0 ? 'dl-down' : 'dl-up';
          return `<div class="srow ${item.m === srcModel ? 'is-current' : ''}">
            <div class="nm"><span class="nm-title">${esc(item.m)}</span><small><span>in ${nf(2).format(item.p.input)}</span><span>cache ${nf(3).format(item.p.cache_read)}</span><span>out ${nf(2).format(item.p.output)}</span></small></div>
            <div class="sim-track"><div class="rfill" style="width:${((item.total / max) * 100).toFixed(3)}%">${segs(item.vals, item.total, null, item.m)}</div><div class="sim-actual" style="left:${actualX.toFixed(3)}%"></div></div>
            <div class="val">${usd(item.total, 2)}</div>
            <div class="dl ${cls}">${item.m === srcModel ? esc(t('common.current')) : (d >= 0 ? '+' : '') + pct(d)}</div>
          </div>`;
        })
        .join('') + `<div class="card-foot"><span>${esc(t('compare.simFootLeft'))}</span><span>${esc(t('compare.simFootRight'))}</span></div>`;
  } else {
    allBox.hidden = true;
    mixBox.hidden = false;
    if (!pricedModels.includes(store.state.mixSec)) {
      store.state.mixSec = mixPresets[0]?.model || pricedModels[0];
    }
    const secSel = document.getElementById('mixSecSel') as HTMLSelectElement;
    secSel.innerHTML = pricedModels
      .map(m => `<option value="${esc(m)}" ${m === store.state.mixSec ? 'selected' : ''}>${esc(m)} (in ${nf(2).format(store.payload.pricing[m].input)} / out ${nf(2).format(store.payload.pricing[m].output)})</option>`)
      .join('');
    updateMixOutputs();
  }
}
