import { CATS, LEVELS, esc, ic, int, nf, pct, providerLogo, segs, tok, usd, usd2 } from '../core/format';
import { agg, computeReasoningMatrix, repriceTokens } from '../core/metrics';
import { store } from '../state/store';
import type { CollapsedRow } from '../types/payload';

export function renderScatter(): void {
  const pts = store.viewRows().filter(r => r.cost.total > 0 && r.tokens.total > 0);
  const box = document.getElementById('scatter')!;
  const side = document.getElementById('scatterSide')!;
  const mob = document.getElementById('scatterMob')!;

  if (!pts.length) {
    const empty = `<div class="empty-msg empty-action"><span>Sem dados precificados nos filtros atuais.</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">Limpar filtros</button></div>`;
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
  g += `<text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-muted)">Tokens consumidos (log)</text>`;
  g += `<text transform="translate(14 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="var(--text-muted)">US$ / 1M tokens</text>`;

  if (pts.length >= 3) {
    g += `<line x1="${X(mx)}" x2="${X(mx)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--border-strong)" stroke-dasharray="4 4" />`;
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(my)}" y2="${Y(my)}" stroke="var(--border-strong)" stroke-dasharray="4 4" />`;
    g += `<text x="${W - m.r - 6}" y="${m.t + 14}" text-anchor="end" font-size="12" font-weight="600" fill="var(--accent)">Alto volume + alto preço</text>`;
    g += `<text x="${m.l + 8}" y="${m.t + 14}" font-size="12" fill="var(--text-muted)">Baixo volume + alto preço</text>`;
  }

  // Collision-free labels capped at Top 5 by cost (with generous bubble clearance)
  const sorted = [...pts].sort((a, b) => b.cost.total - a.cost.total);
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const labelPos = new Map<string, { x: number; y: number; anchor: string }>();
  const labelText = (r: CollapsedRow) => `${r.model}${r.level !== 'mixed' && store.state.group === 'variant' ? ' (' + (LEVELS[r.level]?.label || r.level) + ')' : ''}`;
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
    const tipStr = `${r.model} (${LEVELS[r.level]?.label || r.level})|${usd(r.cost.total, 2)} — ${usd2(per(r))}/1M — ${tok(r.tokens.total)} tok`;
    g += `<g class="pt ${store.state.detail === r.id ? 'is-active' : ''}" data-pt-id="${esc(r.id)}" data-row="${esc(r.id)}" data-tip="${esc(tipStr)}" fill="${hot ? 'var(--accent)' : 'var(--bar-neutral)'}" fill-opacity="${hot ? 0.88 : 0.65}" stroke="var(--bg-surface)" stroke-width="1.5">${shape(r.provider, x, y, rad)}</g>`;
  });
  sorted.forEach(r => {
    const c = labelPos.get(r.id);
    if (c) {
      g += `<text x="${c.x}" y="${c.y}" text-anchor="${c.anchor}" font-size="11.5" fill="var(--text-primary)" pointer-events="none" style="paint-order:stroke;stroke:var(--bg-surface);stroke-width:4px;stroke-linejoin:round">${esc(labelText(r))}</text>`;
    }
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Preço contra volume">${g}</svg>`;

  const hot = pts.length >= 3 ? pts.filter(r => r.tokens.total >= mx && per(r) >= my).sort((a, b) => b.cost.total - a.cost.total) : [];
  const hotCost = hot.reduce((s, r) => s + r.cost.total, 0);
  const tot = pts.reduce((s, r) => s + r.cost.total, 0);

  if (pts.length >= 3) {
    side.innerHTML = `
      <h4>Prioridade de otimização</h4>
      <p>Acima das medianas (${usd(hotCost, 2)}, ${pct(hotCost / tot)} do total).</p>
      <div>${
        hot.length
          ? hot
              .slice(0, 6)
              .map(
                r =>
                  `<div class="quad-item" data-hi-pt="${esc(r.id)}" data-row="${esc(r.id)}">
                    <div>
                      <b>${esc(r.model)}${store.state.group === 'variant' ? ` <span style="font-weight:400;color:var(--text-muted)">${LEVELS[r.level]?.label || r.level}</span>` : ''}</b>
                      <div class="quad-item-meta"><span>${usd(r.cost.total, 2)}</span><span>${usd2(per(r))}/1M</span></div>
                    </div>
                    <span class="row-cue" aria-hidden="true">${ic('chev-right')}</span>
                  </div>`,
              )
              .join('')
          : '<p>Nenhum ponto acima das duas medianas.</p>'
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
    side.innerHTML = `<h4>Amostra reduzida</h4><p>Selecione 3 ou mais variantes para exibir medianas.</p>`;
  }

  // Mobile (<640px) legible priority cards replacing squeezed SVG
  const mobList = hot.length ? hot : sorted.slice(0, 6);
  const maxMob = Math.max(...mobList.map(r => r.cost.total), 1);
  mob.innerHTML = `
    <div style="font-size:var(--text-xs);color:var(--text-muted)">${hot.length ? `Alto volume + alto preço (${hot.length} variantes, ${usd(hotCost, 2)})` : 'Principais variantes por custo'}</div>
    ${mobList
      .slice(0, 6)
      .map(
        r => `<button class="mob-card" data-row="${esc(r.id)}" type="button">
          <div class="mob-card-top">
            <span class="mob-card-title">${esc(r.model)}${store.state.group === 'variant' ? ` <span style="font-weight:400;color:var(--text-muted)">${LEVELS[r.level]?.label || r.level}</span>` : ''}</span>
            <span class="mob-card-cost">${usd(r.cost.total, 2)}</span>
          </div>
          <div class="ds-meter"><div class="ds-meter-fill" style="width:${((r.cost.total / maxMob) * 100).toFixed(1)}%;background:var(--accent)"></div></div>
          <div class="mob-card-meta"><span class="ds-mono">${usd2(per(r))}/1M</span><span class="ds-mono">${tok(r.tokens.total)} tok</span><span style="display:inline-flex;align-items:center;gap:4px">${providerLogo(r.provider)}${esc(r.provider)}</span></div>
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
    body.innerHTML = `<div class="empty-msg empty-action"><span>Selecione ao menos 2 variantes precificadas para comparar.</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">Limpar filtros</button></div>`;
    return;
  }

  if (!vars.find(v => v.id === store.state.vsA)) store.state.vsA = vars[0].id;
  if (!vars.find(v => v.id === store.state.vsB) || store.state.vsB === store.state.vsA) store.state.vsB = vars[1].id;

  const jumps = computeReasoningMatrix(vars);
  matrixEl.innerHTML = jumps.length
    ? `<div class="rmatrix-wrap">
        <div class="ds-table-wrap">
          <table class="ds-table">
            <thead><tr><th>Modelo</th><th>Salto de raciocínio</th><th class="is-num">Custo / cham.</th><th class="is-num">Delta</th><th class="col-cue" aria-hidden="true"></th></tr></thead>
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
                  <td style="color:var(--text-secondary)">${LEVELS[j.base.level]?.label || j.base.level} → ${LEVELS[j.top.level]?.label || j.top.level}</td>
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
    vars.map(v => `<option value="${esc(v.id)}" ${v.id === sel ? 'selected' : ''}>${esc(v.model)} (${LEVELS[v.level]?.label || v.level}) — ${usd(v.cost.total, 2)}</option>`).join('');
  const aAtB = repriceTokens(A.tokens, B.pricing);
  const bAtA = repriceTokens(B.tokens, A.pricing);

  const colHTML = (r: CollapsedRow) => {
    const per1m = r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0;
    const hr = r.tokens.input + r.tokens.cacheHit ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0;
    const outT = r.tokens.reasoning + r.tokens.answer;
    return `<div class="vs-col">
      <h4>${providerLogo(r.provider)}<span>${esc(r.model)}</span></h4>
      <div class="vs-meta"><span>${LEVELS[r.level]?.label || r.level}</span><span>${esc(r.tools.join(' + '))}</span><span>${int(r.calls)} cham.</span></div>
      <div class="stack stack--thin" style="margin-bottom:10px">${segs(CATS.map(c => r.cost[c.key]), r.cost.total, null, r.model)}</div>
      <div class="vs-kv"><span>Gasto total</span><b>${usd(r.cost.total, 2)}</b></div>
      <div class="vs-kv"><span>Custo / 1M tokens</span><b>${usd2(per1m)}</b></div>
      <div class="vs-kv"><span>Custo / chamada</span><b>${usd2(r.cost.total / r.calls)}</b></div>
      <div class="vs-kv"><span>Tokens / chamada</span><b>${tok(r.tokens.total / r.calls)}</b></div>
      <div class="vs-kv"><span>Cache hit</span><b>${pct(hr, 1)}</b></div>
      <div class="vs-kv"><span>Output em reasoning</span><b>${outT ? pct(r.tokens.reasoning / outT, 1) : '0%'}</b></div>
      <div class="vs-kv"><span>Tabela (in / cache / out)</span><b>${nf(2).format(r.pricing.input)} / ${nf(3).format(r.pricing.cache_read)} / ${nf(2).format(r.pricing.output)}</b></div>
    </div>`;
  };

  body.innerHTML = `
    <div class="vs-pick">
      <div class="ds-select-wrap" style="width:100%"><select class="ds-select" id="vsSelA" aria-label="Variante A">${optHTML(store.state.vsA)}</select>${ic('chev-down', 'ds-icon ds-icon--sm ds-select-chevron')}</div>
      <span class="ds-mono" style="text-align:center;color:var(--text-muted);font-size:12px">vs</span>
      <div class="ds-select-wrap" style="width:100%"><select class="ds-select" id="vsSelB" aria-label="Variante B">${optHTML(store.state.vsB)}</select>${ic('chev-down', 'ds-icon ds-icon--sm ds-select-chevron')}</div>
    </div>
    <div class="vs-grid">${colHTML(A)}${colHTML(B)}</div>
    <div class="vs-cross">
      <div>Trabalho de <b>${esc(A.model)}</b> no preço de <b>${esc(B.model)}</b>: <b class="ds-mono">${usd(aAtB, 2)}</b> <span class="ds-mono ${aAtB <= A.cost.total ? 'dl-down' : 'dl-up'}">(${aAtB >= A.cost.total ? '+' : ''}${pct(aAtB / A.cost.total - 1)})</span></div>
      <div>Trabalho de <b>${esc(B.model)}</b> no preço de <b>${esc(A.model)}</b>: <b class="ds-mono">${usd(bAtA, 2)}</b> <span class="ds-mono ${bAtA <= B.cost.total ? 'dl-down' : 'dl-up'}">(${bAtA >= B.cost.total ? '+' : ''}${pct(bAtA / B.cost.total - 1)})</span></div>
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
  dEl.textContent = `${diff <= 0 ? 'Economia de ' : 'Aumento de '}${usd(Math.abs(diff), 2)} (${diff >= 0 ? '+' : ''}${pct(diffPct, 1)})`;
  dEl.className = `mix-result-diff ${diff <= 0 ? 'dl-down' : 'dl-up'}`;
  document.getElementById('mixDetailVal')!.textContent =
    `${100 - store.state.mixPct}% atual (${usd(src.cost.total * (1 - ratio), 2)}) + ${store.state.mixPct}% ${store.state.mixSec} (${usd(secFull * ratio, 2)})`;
}

export function renderSimulator(): void {
  const { src, srcModel, vars } = getSimSource();
  const sel = document.getElementById('simSource') as HTMLSelectElement;
  const opts = [{ v: 'selection', l: `Seleção atual (${vars.length} variantes)` }].concat(
    vars.map(r => ({ v: r.id, l: `${r.model} (${LEVELS[r.level]?.label || r.level})` })),
  );
  sel.innerHTML = opts.map(o => `<option value="${esc(o.v)}" ${o.v === store.state.sim ? 'selected' : ''}>${esc(o.l)}</option>`).join('');

  const presetsBox = document.getElementById('simPresets')!;
  presetsBox.innerHTML =
    store.state.simMode === 'mix'
      ? `<span class="kpi-label" style="margin-right:4px">Cenários:</span>
         <button class="ds-pill" data-sim-preset="gemini-3.8-flash|80" type="button">20% atual + 80% Flash</button>
         <button class="ds-pill" data-sim-preset="gemini-4-hydrogen|70" type="button">30% atual + 70% Hydrogen</button>
         <button class="ds-pill" data-sim-preset="gemini-3.1-flash-lite|80" type="button">20% atual + 80% Flash-Lite</button>`
      : '';

  const head = document.getElementById('simHead')!;
  const allBox = document.getElementById('simAllBox')!;
  const mixBox = document.getElementById('simMixBox')!;

  if (!src || !src.tokens.total) {
    head.innerHTML = '';
    allBox.hidden = false;
    mixBox.hidden = true;
    allBox.innerHTML = `<div class="empty-msg empty-action"><span>Sem tokens na seleção atual.</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">Limpar filtros</button></div>`;
    return;
  }

  head.innerHTML = `<span class="meta-row"><span>${tok(src.tokens.total)} tokens</span><span>${tok(src.tokens.input)} in</span><span>${tok(src.tokens.cacheHit)} cache</span><span>${tok(src.tokens.reasoning + src.tokens.answer)} out</span></span><span>Custo real: <b>${usd(src.cost.total, 2)}</b></span>`;

  const pricedModels = store.allModels.filter(m => store.payload.pricing[m] && store.payload.pricing[m].output > 0);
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
    const max = Math.max(...targets.map(t => t.total), src.cost.total);
    const actualX = (src.cost.total / max) * 100;
    allBox.innerHTML =
      targets
        .map(t => {
          const d = src.cost.total ? t.total / src.cost.total - 1 : 0;
          const cls = Math.abs(d) < 0.005 ? 'dl-same' : d < 0 ? 'dl-down' : 'dl-up';
          return `<div class="srow ${t.m === srcModel ? 'is-current' : ''}">
            <div class="nm"><span class="nm-title">${esc(t.m)}</span><small><span>in ${nf(2).format(t.p.input)}</span><span>cache ${nf(3).format(t.p.cache_read)}</span><span>out ${nf(2).format(t.p.output)}</span></small></div>
            <div class="sim-track"><div class="rfill" style="width:${((t.total / max) * 100).toFixed(3)}%">${segs(t.vals, t.total, null, t.m)}</div><div class="sim-actual" style="left:${actualX.toFixed(3)}%"></div></div>
            <div class="val">${usd(t.total, 2)}</div>
            <div class="dl ${cls}">${t.m === srcModel ? 'atual' : (d >= 0 ? '+' : '') + pct(d)}</div>
          </div>`;
        })
        .join('') + `<div class="card-foot"><span>Linha vertical marca o custo real (preços em US$/1M)</span><span>Gratuitos ocultos</span></div>`;
  } else {
    allBox.hidden = true;
    mixBox.hidden = false;
    if (!pricedModels.includes(store.state.mixSec)) store.state.mixSec = pricedModels[0];
    const secSel = document.getElementById('mixSecSel') as HTMLSelectElement;
    secSel.innerHTML = pricedModels
      .map(m => `<option value="${esc(m)}" ${m === store.state.mixSec ? 'selected' : ''}>${esc(m)} (in ${nf(2).format(store.payload.pricing[m].input)} / out ${nf(2).format(store.payload.pricing[m].output)})</option>`)
      .join('');
    updateMixOutputs();
  }
}
