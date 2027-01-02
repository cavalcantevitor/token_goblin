import { CATS, esc, ic, int, levelHTML, levelLabel, nf, pct, providerLabel, providerLogo, segs, tok, usd, usd2 } from '../core/format';
import { computeReasoningGroups, repriceTokens } from '../core/metrics';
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

  // Collision-free labels capped at Top 5 by cost (with leader-line fallback for Top 3)
  const sorted = [...pts].sort((a, b) => b.cost.total - a.cost.total);
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const labelPos = new Map<string, { x: number; y: number; anchor: string; lx?: number; ly?: number; tx?: number; ty?: number }>();
  const labelText = (r: CollapsedRow) => `${r.model}${r.level !== 'mixed' && store.state.group === 'variant' ? ' (' + levelLabel(r.level) + ')' : ''}`;
  const bubbles = sorted.map(r => ({ x: X(r.tokens.total), y: Y(per(r)), rad: R(r.cost.total) + 4 }));

  const tryPlace = (
    cands: { x: number; y: number; anchor: string; bx: number; by: number; lx?: number; ly?: number; tx?: number; ty?: number }[],
    w: number,
    h: number,
    checkBubbles: boolean,
  ) => {
    for (const c of cands) {
      const b = { x0: c.bx, y0: c.by, x1: c.bx + w, y1: c.by + h };
      if (b.x0 < m.l || b.x1 > W - 6 || b.y0 < m.t + 18 || b.y1 > H - m.b) continue;
      if (placed.some(p => !(b.x1 < p.x0 || b.x0 > p.x1 || b.y1 < p.y0 || b.y0 > p.y1))) continue;
      if (checkBubbles && bubbles.some(o => o.x + o.rad > b.x0 && o.x - o.rad < b.x1 && o.y + o.rad > b.y0 && o.y - o.rad < b.y1)) continue;
      placed.push(b);
      return c;
    }
    return null;
  };

  sorted.forEach((r, rankIdx) => {
    if (placed.length >= 5) return;
    const x = X(r.tokens.total);
    const y = Y(per(r));
    const rad = R(r.cost.total);
    const w = labelText(r).length * 6.9 + 10;
    const h = 18;
    const direct = tryPlace(
      [
        { x, y: y - rad - 10, anchor: 'middle', bx: x - w / 2, by: y - rad - 24 },
        { x: x - rad - 10, y: y + 4, anchor: 'end', bx: x - rad - 12 - w, by: y - 10 },
        { x: x + rad + 10, y: y + 4, anchor: 'start', bx: x + rad + 8, by: y - 10 },
        { x, y: y + rad + 20, anchor: 'middle', bx: x - w / 2, by: y + rad + 6 },
      ],
      w,
      h,
      true,
    );
    if (direct) {
      labelPos.set(r.id, direct);
      return;
    }
    // Leader-line fallback so Top-3 highest-spend bubbles are never left unlabeled
    if (rankIdx < 3) {
      const dist = rad + 36;
      const leaderCands = [
        { x: x - dist, y: y - dist * 0.65, anchor: 'end', bx: x - dist - w, by: y - dist * 0.65 - 13, lx: x - rad * 0.7, ly: y - rad * 0.7, tx: x - dist + 3, ty: y - dist * 0.65 - 3 },
        { x, y: y - dist - 6, anchor: 'middle', bx: x - w / 2, by: y - dist - 20, lx: x, ly: y - rad, tx: x, ty: y - dist - 1 },
        { x: x - dist - 10, y: y + 4, anchor: 'end', bx: x - dist - 12 - w, by: y - 10, lx: x - rad, ly: y, tx: x - dist - 7, ty: y },
        { x: x + dist, y: y - dist * 0.65, anchor: 'start', bx: x + dist, by: y - dist * 0.65 - 13, lx: x + rad * 0.7, ly: y - rad * 0.7, tx: x + dist - 3, ty: y - dist * 0.65 - 3 },
      ];
      const fallback = tryPlace(leaderCands, w, h, true) || tryPlace(leaderCands, w, h, false);
      if (fallback) labelPos.set(r.id, fallback);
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
      if (c.lx != null && c.ly != null && c.tx != null && c.ty != null) {
        g += `<line x1="${c.lx.toFixed(1)}" y1="${c.ly.toFixed(1)}" x2="${c.tx.toFixed(1)}" y2="${c.ty.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1" pointer-events="none" />`;
      }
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

function renderVariantCol(r: CollapsedRow): string {
  const per1m = r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0;
  const hr = r.tokens.input + r.tokens.cacheHit ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0;
  const outT = r.tokens.reasoning + r.tokens.answer;
  return `<div class="vs-col">
    <h4>${providerLogo(r.provider)}<span>${esc(r.model)}</span><span class="vs-col-lvl">${esc(levelLabel(r.level))}</span></h4>
    <div class="vs-meta"><span>${esc(levelLabel(r.level))}</span><span>${esc(r.tools.join(' + '))}</span><span>${int(r.calls)} ${esc(t('common.callsShort'))}</span></div>
    <div class="stack stack--thin" style="margin-bottom:10px">${segs(CATS.map(c => r.cost[c.key]), r.cost.total, null, r.model)}</div>
    <div class="vs-kv"><span>${esc(t('compare.kvTotalSpend'))}</span><b>${usd(r.cost.total, 2)}</b></div>
    <div class="vs-kv"><span>${esc(t('compare.kvCostPer1m'))}</span><b>${usd2(per1m)}</b></div>
    <div class="vs-kv"><span>${esc(t('compare.kvCostPerCall'))}</span><b>${usd2(r.calls ? r.cost.total / r.calls : 0)}</b></div>
    <div class="vs-kv"><span>${esc(t('compare.kvTokensPerCall'))}</span><b>${tok(r.calls ? r.tokens.total / r.calls : 0)}</b></div>
    <div class="vs-kv"><span>${esc(t('compare.kvCacheHit'))}</span><b>${pct(hr, 1)}</b></div>
    <div class="vs-kv"><span>${esc(t('compare.kvOutputReasoning'))}</span><b>${outT ? pct(r.tokens.reasoning / outT, 1) : '0%'}</b></div>
    <div class="vs-kv"><span>${esc(t('compare.kvPricingTable'))}</span><b>${nf(2).format(r.pricing.input)} / ${nf(3).format(r.pricing.cache_read)} / ${nf(2).format(r.pricing.output)}</b></div>
  </div>`;
}

function renderEffortCallout(lower: CollapsedRow, higher: CollapsedRow): string {
  const perCallA = lower.calls ? lower.cost.total / lower.calls : 0;
  const estCost = higher.calls * perCallA;
  const diff = estCost - higher.cost.total;
  const diffPct = higher.cost.total > 0 ? diff / higher.cost.total : 0;
  const pctStr = `${diff <= 0 ? '' : '+'}${pct(diffPct, 1)}`;
  const deltaText =
    diff <= 0
      ? t('compare.equivSaved', { pct: pctStr, diff: usd(Math.abs(diff), 2) })
      : t('compare.equivHigher', { pct: pctStr, diff: usd(Math.abs(diff), 2) });
  const deltaCls = diff <= 0 ? 'dl-down' : 'dl-up';
  const body = t('compare.effortCallout', {
    calls: `<b>${int(higher.calls)}</b>`,
    tierB: `<b>${esc(levelLabel(higher.level))}</b>`,
    tierA: `<b>${esc(levelLabel(lower.level))}</b>`,
    perCallA: `<span class="ds-mono">${usd2(perCallA)}</span>`,
    estCost: `<b class="ds-mono">${usd(estCost, 2)}</b>`,
    actualCost: `<b class="ds-mono">${usd(higher.cost.total, 2)}</b>`,
  });
  return `<div class="vs-callout"><div class="vs-callout-text">${body}</div><div class="vs-callout-delta ${deltaCls}">${esc(deltaText)}</div></div>`;
}

function renderCrossCallout(A: CollapsedRow, B: CollapsedRow): string {
  if (A.model === B.model) {
    return renderEffortCallout(A, B);
  }
  const aAtB = repriceTokens(A.tokens, B.pricing);
  const diff = aAtB - A.cost.total;
  const diffPct = A.cost.total > 0 ? diff / A.cost.total : 0;
  const pctStr = `${diff <= 0 ? '' : '+'}${pct(diffPct, 1)}`;
  const deltaText =
    diff <= 0
      ? t('compare.crossLower', { pct: pctStr, diff: usd(Math.abs(diff), 2) })
      : t('compare.crossHigher', { pct: pctStr, diff: usd(Math.abs(diff), 2) });
  const deltaCls = diff <= 0 ? 'dl-down' : 'dl-up';
  const body = t('compare.crossCallout', {
    modelA: `<b>${esc(A.model)}</b>`,
    modelB: `<b>${esc(B.model)}</b>`,
    estCost: `<b class="ds-mono">${usd(aAtB, 2)}</b>`,
    actualCost: `<b class="ds-mono">${usd(A.cost.total, 2)}</b>`,
  });
  return `<div class="vs-callout"><div class="vs-callout-text">${body}</div><div class="vs-callout-delta ${deltaCls}">${esc(deltaText)}</div></div>`;
}

export function selectReasoningTier(tierId: string): void {
  const vars = store.collapsedVariants().filter(r => r.cost.total > 0);
  const groups = computeReasoningGroups(vars);
  const grp = groups.find(g => g.model === store.state.vsModel) || groups[0];
  if (!grp || grp.tiers.length <= 2) return;
  const ids = grp.tiers.map(x => x.id);
  if (!ids.includes(tierId)) return;
  if (tierId === store.state.vsA || tierId === store.state.vsB) {
    store.state.vsLastTier = tierId;
    return;
  }
  const anchor =
    store.state.vsLastTier && (store.state.vsLastTier === store.state.vsA || store.state.vsLastTier === store.state.vsB)
      ? store.state.vsLastTier
      : store.state.vsB;
  const pair = [anchor || ids[ids.length - 1], tierId].sort((x, y) => ids.indexOf(x) - ids.indexOf(y));
  store.state.vsA = pair[0];
  store.state.vsB = pair[1];
  store.state.vsLastTier = tierId;
  renderVersus();
}

export function renderVersus(): void {
  const vars = store.collapsedVariants().filter(r => r.cost.total > 0).sort((a, b) => b.cost.total - a.cost.total);
  const body = document.getElementById('vsBody')!;

  if (vars.length < 2) {
    body.innerHTML = `<div class="empty-msg empty-action"><span>${esc(t('compare.needTwoVariants'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">${esc(t('common.resetFilters'))}</button></div>`;
    return;
  }

  if (store.state.vsMode === 'reasoning') {
    const groups = computeReasoningGroups(vars);
    if (!groups.length) {
      body.innerHTML = `<div class="empty-msg empty-action"><span>${esc(t('compare.noReasoningModels'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-vs-mode="free">${esc(t('compare.switchToFree'))}</button></div>`;
      return;
    }

    const grp = groups.find(g => g.model === store.state.vsModel) || groups[0];
    store.state.vsModel = grp.model;
    const tierIds = grp.tiers.map(x => x.id);

    let idA = store.state.vsA;
    let idB = store.state.vsB;
    if (!idA || !idB || idA === idB || !tierIds.includes(idA) || !tierIds.includes(idB)) {
      idA = grp.tiers[grp.tiers.length - 2].id;
      idB = grp.tiers[grp.tiers.length - 1].id;
      store.state.vsLastTier = idB;
    }
    const orderedPair = [idA, idB].sort((x, y) => tierIds.indexOf(x) - tierIds.indexOf(y));
    store.state.vsA = orderedPair[0];
    store.state.vsB = orderedPair[1];

    const A = grp.tiers.find(x => x.id === store.state.vsA)!;
    const B = grp.tiers.find(x => x.id === store.state.vsB)!;

    const modelPills = groups
      .map(
        g =>
          `<button class="rmodel-pill ${g.model === grp.model ? 'is-active' : ''}" type="button" data-vs-model="${esc(g.model)}" aria-pressed="${g.model === grp.model}">
            ${providerLogo(g.provider)}
            <span class="rmodel-name">${esc(g.model)}</span>
            <span class="rmodel-cnt">${esc(t('compare.nLevels', { count: g.tiers.length }))}</span>
          </button>`,
      )
      .join('');

    const tierCards = grp.tiers
      .map((ti, idx) => {
        const perCall = ti.calls ? ti.cost.total / ti.calls : 0;
        const prev = idx > 0 ? grp.tiers[idx - 1] : null;
        const prevPerCall = prev && prev.calls ? prev.cost.total / prev.calls : 0;
        const deltaPct = prev && prevPerCall > 0 ? perCall / prevPerCall - 1 : null;
        let topRight = `<span class="tier-base">${esc(t('compare.tierBaseline'))}</span>`;
        if (prev && deltaPct !== null) {
          const deltaStr = `${deltaPct >= 0 ? '+' : ''}${pct(deltaPct)}`;
          const badgeText = t('compare.tierVsPrev', { delta: deltaStr, prev: levelLabel(prev.level) });
          const badgeCls =
            deltaPct >= 1 ? 'ds-badge--crit' : deltaPct >= 0.25 ? 'ds-badge--warn' : deltaPct <= -0.15 ? 'ds-badge--ok' : '';
          topRight = badgeCls
            ? `<span class="ds-badge ${badgeCls} ds-mono">${esc(badgeText)}</span>`
            : `<span class="tier-delta-neutral ds-mono">${esc(badgeText)}</span>`;
        }
        const outT = ti.tokens.reasoning + ti.tokens.answer;
        const reasPct = outT ? pct(ti.tokens.reasoning / outT, 0) : '0%';
        const isA = ti.id === A.id;
        const isB = ti.id === B.id;
        const isSel = isA || isB;
        const roleTag = isA
          ? `<span class="tier-role">${esc(t('compare.variantA'))}</span>`
          : isB
            ? `<span class="tier-role">${esc(t('compare.variantB'))}</span>`
            : '';

        return `<button class="tier-card ${isSel ? 'is-selected' : ''}" type="button" data-tier-id="${esc(ti.id)}" aria-pressed="${isSel}">
          <div class="tier-head">
            <span class="tier-name">${levelHTML(ti.level)}</span>
            ${topRight}
          </div>
          <div class="tier-val">${usd2(perCall)} <small>${esc(t('compare.perCallUnit'))}</small></div>
          <div class="stack stack--thin">${segs(CATS.map(c => ti.cost[c.key]), ti.cost.total, null, `${ti.model} ${levelLabel(ti.level)}`)}</div>
          <div class="tier-foot">
            <span class="tier-foot-left"><span>${int(ti.calls)} ${esc(t('common.callsShort'))}</span>${roleTag}</span>
            <span>${esc(t('compare.reasoningShare', { pct: reasPct }))}</span>
          </div>
        </button>`;
      })
      .join('');

    body.innerHTML = `
      <div class="rmodel-bar">
        <div class="rmodel-pills">
          <span class="rmodel-lbl">${esc(t('compare.modelLabel'))}</span>
          ${modelPills}
        </div>
        ${grp.tiers.length > 2 ? `<span class="rmodel-hint">${esc(t('compare.tierClickHint'))}</span>` : ''}
      </div>
      <div class="tier-grid" style="--tier-cols:${grp.tiers.length}">${tierCards}</div>
      <div class="vs-grid">${renderVariantCol(A)}${renderVariantCol(B)}</div>
      ${renderEffortCallout(A, B)}`;
    return;
  }

  // Free 1x1 comparison mode (Any 2 variants)
  if (!vars.find(v => v.id === store.state.vsA)) store.state.vsA = vars[0].id;
  if (!vars.find(v => v.id === store.state.vsB) || store.state.vsB === store.state.vsA) {
    store.state.vsB = vars.find(v => v.id !== store.state.vsA)?.id || vars[1].id;
  }
  const A = vars.find(v => v.id === store.state.vsA)!;
  const B = vars.find(v => v.id === store.state.vsB)!;
  const optHTML = (sel: string | null) =>
    vars.map(v => `<option value="${esc(v.id)}" ${v.id === sel ? 'selected' : ''}>${esc(v.model)} (${esc(levelLabel(v.level))}) — ${usd(v.cost.total, 2)}</option>`).join('');

  body.innerHTML = `
    <div class="vs-pick">
      <div class="ds-select-wrap" style="width:100%"><select class="ds-select" id="vsSelA" aria-label="${esc(t('compare.variantAAria'))}">${optHTML(store.state.vsA)}</select>${ic('chev-down', 'ds-icon ds-icon--sm ds-select-chevron')}</div>
      <span class="ds-mono" style="text-align:center;color:var(--text-muted);font-size:12px">vs</span>
      <div class="ds-select-wrap" style="width:100%"><select class="ds-select" id="vsSelB" aria-label="${esc(t('compare.variantBAria'))}">${optHTML(store.state.vsB)}</select>${ic('chev-down', 'ds-icon ds-icon--sm ds-select-chevron')}</div>
    </div>
    <div class="vs-grid">${renderVariantCol(A)}${renderVariantCol(B)}</div>
    ${renderCrossCallout(A, B)}`;

  (document.getElementById('vsSelA') as HTMLSelectElement).onchange = e => {
    store.state.vsA = (e.target as HTMLSelectElement).value;
    renderVersus();
  };
  (document.getElementById('vsSelB') as HTMLSelectElement).onchange = e => {
    store.state.vsB = (e.target as HTMLSelectElement).value;
    renderVersus();
  };
}
