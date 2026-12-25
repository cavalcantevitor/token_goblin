import { CATS, esc, fmtMetric, fmtMonth, ic, int, levelHTML, nf, pct, providerLogo, segs, tok, usd, usd2 } from '../core/format';
import { agg, catVal } from '../core/metrics';
import { store } from '../state/store';
import { animateBarSizes, captureFlipPositions, playFlipPositions, prefersReducedMotion, tweenNumber } from '../ui/motion';

let monthScrollBound = false;

function deltaPill(delta: number, mode: 'cost' | 'neutral', prevMonthLabel: string): string {
  const up = delta > 0.005;
  const down = delta < -0.005;
  const cls = mode === 'neutral' || (!up && !down) ? 'kpi-delta--neutral' : down ? 'kpi-delta--ok' : 'kpi-delta--crit';
  const arrow = up ? '↑' : down ? '↓' : '→';
  const tip = `Variação mensal|Comparado a ${prevMonthLabel}`;
  return `<span class="kpi-delta ${cls}" data-tip="${esc(tip)}">${arrow} ${pct(Math.abs(delta), 1)}</span>`;
}

function ppDeltaPill(pp: number, label: string, invertGood: boolean, prevMonthLabel: string): string {
  let cls = 'kpi-delta--neutral';
  if (invertGood) {
    if (pp >= 0.5) cls = 'kpi-delta--ok';
    else if (pp <= -0.5) cls = 'kpi-delta--crit';
  }
  const sign = pp >= 0 ? '+' : '';
  const tip = `Variação mensal|${label} ${sign}${nf(1).format(pp)} pp comparado a ${prevMonthLabel}`;
  return `<span class="kpi-delta ${cls}" data-tip="${esc(tip)}">${sign}${nf(1).format(pp)} pp</span>`;
}

export function renderOverview(): void {
  const f = store.filteredRaw();
  const a = agg(f);
  const apiCost = agg(f.filter(r => r.billing === 'api')).cost.total;
  const subCost = agg(f.filter(r => r.billing === 'subscription')).cost.total;
  const promptCost = a.cost.input + a.cost.cacheHit + a.cost.cacheWrite;
  const outputCost = a.cost.reasoning + a.cost.answer;
  const promptPct = a.cost.total ? promptCost / a.cost.total : 0;
  const outputPct = a.cost.total ? outputCost / a.cost.total : 0;
  const per1m = a.tokens.total ? a.cost.total / (a.tokens.total / 1e6) : 0;
  const hitRate = a.tokens.input + a.tokens.cacheHit ? a.tokens.cacheHit / (a.tokens.input + a.tokens.cacheHit) : 0;
  const noCache = a.cost.total + a.savings;

  // Automatic Month-over-Month deltas when a single month with a prior month is selected
  let dCostHtml = '';
  let dTokHtml = '';
  let dPer1mHtml = '';
  let dOutHtml = '';
  let dHitHtml = '';
  const monthIdx = store.allMonths.indexOf(store.state.period);
  if (monthIdx > 0) {
    const prevMonth = store.allMonths[monthIdx - 1];
    const prevA = agg(store.filteredRaw(true).filter(r => r.month === prevMonth));
    const prevLbl = fmtMonth(prevMonth);
    if (prevA.cost.total > 0 && prevA.tokens.total > 0) {
      dCostHtml = deltaPill(a.cost.total / prevA.cost.total - 1, 'cost', prevLbl);
      dTokHtml = deltaPill(a.tokens.total / prevA.tokens.total - 1, 'neutral', prevLbl);
      const prevPer1m = prevA.cost.total / (prevA.tokens.total / 1e6);
      if (prevPer1m > 0) dPer1mHtml = deltaPill(per1m / prevPer1m - 1, 'cost', prevLbl);
      const prevOutPct = (prevA.cost.reasoning + prevA.cost.answer) / prevA.cost.total;
      dOutHtml = ppDeltaPill((outputPct - prevOutPct) * 100, 'Output', false, prevLbl);
      const prevHit = prevA.tokens.input + prevA.tokens.cacheHit ? prevA.tokens.cacheHit / (prevA.tokens.input + prevA.tokens.cacheHit) : 0;
      dHitHtml = ppDeltaPill((hitRate - prevHit) * 100, 'Cache hit', true, prevLbl);
    }
  }

  document.getElementById('kpiRow')!.innerHTML = `
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">Gasto total</span>${dCostHtml}</div>
      <div class="kpi-val kpi-val--hero" id="kpiValCost">${usd(a.cost.total, 2)}</div>
      <div class="kpi-sub kpi-sub-row"><span>API ${usd(apiCost, 2)}</span><span>Assin. ${usd(subCost, 2)}</span></div>
    </div>
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">Tokens processados</span>${dTokHtml}</div>
      <div class="kpi-val" id="kpiValTok">${tok(a.tokens.total)}</div>
      <div class="kpi-sub kpi-sub-row"><span>${int(a.calls)} cham.</span><span>Cache ${pct(hitRate, 1)}</span></div>
    </div>
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">Custo efetivo / 1M</span>${dPer1mHtml}</div>
      <div class="kpi-val" id="kpiValPer1m">${usd2(per1m)}</div>
      <div class="kpi-sub">Média ${a.calls ? usd2(a.cost.total / a.calls) : 'US$ 0'} / chamada</div>
    </div>
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">Prompt vs. Output</span>${dOutHtml}</div>
      <div class="kpi-val">${pct(promptPct, 1)} / ${pct(outputPct, 1)}</div>
      <div class="kpi-sub kpi-sub-row"><span>Prompt ${usd(promptCost, 2)}</span><span>Output ${usd(outputCost, 2)}</span></div>
    </div>
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">Economia do cache</span>${dHitHtml}</div>
      <div class="kpi-val" id="kpiValSav">${usd(a.savings, 2)}</div>
      <div class="kpi-sub">Sem cache: ${usd(noCache, 0)}${a.cost.total ? ` (${nf(1).format(noCache / a.cost.total)}×)` : ''}</div>
    </div>`;

  // Smooth fast tabular-nums tween on filter changes
  tweenNumber('kpi-cost', document.getElementById('kpiValCost'), a.cost.total, v => usd(v, 2));
  tweenNumber('kpi-tok', document.getElementById('kpiValTok'), a.tokens.total, v => tok(v));
  tweenNumber('kpi-per1m', document.getElementById('kpiValPer1m'), per1m, v => usd2(v));
  tweenNumber('kpi-sav', document.getElementById('kpiValSav'), a.savings, v => usd(v, 2));

  document.getElementById('anatCost')!.innerHTML = segs(CATS.map(c => a.cost[c.key]), a.cost.total, 0.08, 'Custo');
  document.getElementById('anatTok')!.innerHTML = segs(CATS.map(c => a.tokens[c.key]), a.tokens.total, 0.1, 'Tokens');
  document.getElementById('anatomy')!.dataset.focus = store.state.focus || '';

  // Hide Cache write tile when inapplicable (0 cost & 0 tokens in selection)
  const visibleCats = CATS.filter(c => c.key !== 'cacheWrite' || a.cost.cacheWrite > 0 || a.tokens.cacheWrite > 0);
  if (store.state.focus === 'cacheWrite' && !visibleCats.some(c => c.key === 'cacheWrite')) {
    store.state.focus = null;
  }

  const catGrid = document.getElementById('catGrid')!;
  catGrid.classList.toggle('cat-grid--4', visibleCats.length === 4);
  catGrid.innerHTML = visibleCats
    .map(c => {
      const v = a.cost[c.key];
      const t = a.tokens[c.key];
      const cs = a.cost.total ? v / a.cost.total : 0;
      const ts = a.tokens.total ? t / a.tokens.total : 0;
      const barW = v > 0 ? Math.max(3, cs * 100) : 0;
      return `<button class="cat-btn ${v === 0 ? 'is-zero' : ''}" data-cat="${c.key}" aria-pressed="${store.state.focus === c.key}">
        <div class="cat-btn-top"><span class="cat-btn-name"><span class="sw c-${c.key}"></span>${c.label}</span><span class="cat-btn-pct">${pct(cs, 1)}</span></div>
        <div class="cat-btn-val">${usd(v, 2)}</div>
        <div class="cat-meter"><div class="cat-meter-fill c-${c.key}" style="width:${barW.toFixed(1)}%"></div></div>
        <div class="cat-btn-sub"><span>${t > 0 ? tok(t) + ' tok' : '0 tok'}</span><span>${t > 0 ? pct(ts, 1) : ''}</span></div>
      </button>`;
    })
    .join('');
}

function updateMonthScrollFade(): void {
  const wrap = document.getElementById('monthScrollWrap');
  const sc = document.getElementById('monthScroll');
  if (!wrap || !sc) return;
  const hasMoreRight = sc.scrollWidth - sc.clientWidth - sc.scrollLeft > 8;
  wrap.classList.toggle('has-scroll-right', hasMoreRight);
}

export function renderMonthly(): void {
  const rowsAllMonths = store.filteredRaw(true);
  const byM = store.allMonths.map(month => {
    const a = agg(rowsAllMonths.filter(r => r.month === month));
    return { month, a, per1m: a.tokens.total ? a.cost.total / (a.tokens.total / 1e6) : 0 };
  });

  const m = store.state.monthMetric;
  const valOf = (x: (typeof byM)[number]) => (m === 'cost' ? x.a.cost.total : m === 'per1m' ? x.per1m : x.a.tokens.total);
  const max = Math.max(...byM.map(valOf), 1e-9);
  const cols = document.getElementById('monthCols')!;

  // Capture previous bar heights for smooth morph between Custo / US$/1M / Tokens
  const prevHeights = new Map<string, string>();
  cols.querySelectorAll<HTMLElement>('[data-mbar]').forEach(bar => {
    const id = bar.getAttribute('data-mbar');
    if (id && bar.style.height) prevHeights.set(id, bar.style.height);
  });

  cols.style.gridTemplateColumns = `repeat(${Math.max(byM.length, 1)}, minmax(0, 1fr))`;
  cols.dataset.focus = store.state.focus || '';

  cols.innerHTML = byM
    .map((x, idx) => {
      const v = valOf(x);
      const hPct = Math.max(v > 0 ? 4 : 0, (v / max) * 100);
      let inner = '';
      if (m === 'cost' || m === 'tokens') {
        const src = m === 'cost' ? x.a.cost : x.a.tokens;
        const tot = src.total || 1;
        inner = CATS.map(c => (src[c.key] > 0 ? `<div class="s c-${c.key}" style="flex:${((src[c.key] / tot) * 100).toFixed(2)}"></div>` : '')).join('');
      } else {
        inner = `<div class="s" style="flex:1;background:var(--accent-solid)"></div>`;
      }
      const lblVal = m === 'cost' ? usd(v, v >= 10 ? 0 : 2) : m === 'per1m' ? usd2(v) : tok(v);
      const subVal = m === 'cost' ? tok(x.a.tokens.total) : usd(x.a.cost.total, 0);
      const prev = idx > 0 ? byM[idx - 1] : null;
      const mom = prev && prev.per1m > 0 && x.per1m > 0 ? ` (${x.per1m >= prev.per1m ? '+' : ''}${pct(x.per1m / prev.per1m - 1)} vs mês anterior)` : '';
      const tipStr = `${fmtMonth(x.month)}|${usd(x.a.cost.total, 2)} — ${usd2(x.per1m)}/1M${mom} — ${tok(x.a.tokens.total)} tok`;
      return `<button class="mcol ${store.state.period === x.month ? 'is-selected' : ''}" data-month="${x.month}" data-tip="${esc(tipStr)}">
        <span class="mval">${v > 0 ? lblVal : '—'}</span>
        <div class="mbar-wrap"><div class="mbar" data-mbar="${x.month}" style="height:${hPct.toFixed(1)}%">${inner}</div></div>
        <span class="mlbl">${fmtMonth(x.month)}</span>
        <span class="msub">${subVal}</span>
      </button>`;
    })
    .join('');

  if (prevHeights.size) {
    animateBarSizes(cols, 'data-mbar', 'height', prevHeights);
  }

  if (!monthScrollBound) {
    monthScrollBound = true;
    document.getElementById('monthScroll')?.addEventListener('scroll', updateMonthScrollFade, { passive: true });
    window.addEventListener('resize', updateMonthScrollFade, { passive: true });
  }
  requestAnimationFrame(updateMonthScrollFade);

  // Straight dashed US$/1M trend line with square marks on all active points (including isolated points)
  const svg = document.getElementById('monthTrendSvg')!;
  const trendBtn = document.getElementById('trendToggleBtn')!;
  trendBtn.hidden = m === 'per1m';
  trendBtn.setAttribute('aria-pressed', String(store.state.showTrendLine));

  if (store.state.showTrendLine && m !== 'per1m' && byM.length >= 1) {
    const maxPer = Math.max(...byM.map(x => x.per1m), 1e-6);
    const W = 1000;
    const H = 132;
    const pts = byM
      .map((x, i) => {
        if (x.per1m <= 0) return null;
        const px = ((i + 0.5) / byM.length) * W;
        const py = H - 10 - (x.per1m / maxPer) * (H - 22);
        return { px, py };
      })
      .filter((p): p is { px: number; py: number } => p !== null);
    if (pts.length >= 1) {
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.setAttribute('preserveAspectRatio', 'none');
      const line =
        pts.length >= 2
          ? `<path d="M${pts.map(p => `${p.px.toFixed(1)} ${p.py.toFixed(1)}`).join(' L')}" fill="none" stroke="var(--accent)" stroke-width="1.75" stroke-dasharray="5 4" opacity="0.82" vector-effect="non-scaling-stroke"/>`
          : '';
      const marks = pts
        .map(p => `<rect x="${(p.px - 3.5).toFixed(1)}" y="${(p.py - 3.5).toFixed(1)}" width="7" height="7" fill="var(--accent)" stroke="var(--bg-surface)" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`)
        .join('');
      svg.innerHTML = line + marks;
      if (!prefersReducedMotion()) {
        svg.style.clipPath = 'inset(0 100% 0 0)';
        svg.style.transition = 'none';
        requestAnimationFrame(() => {
          svg.style.transition = 'clip-path 360ms cubic-bezier(0.22, 1, 0.36, 1)';
          svg.style.clipPath = 'inset(0 0 0 0)';
        });
      }
    } else {
      svg.innerHTML = '';
    }
  } else {
    svg.innerHTML = '';
  }

  const activeMonths = byM.filter(x => x.a.tokens.total > 0);
  const focusIdx =
    store.state.period !== 'all' && store.state.period !== 'last3'
      ? activeMonths.findIndex(x => x.month === store.state.period)
      : activeMonths.length - 1;
  const cur = focusIdx >= 0 ? activeMonths[focusIdx] : activeMonths[activeMonths.length - 1];
  const prev = focusIdx > 0 ? activeMonths[focusIdx - 1] : null;
  const last3 = activeMonths.slice(-3);
  const avg3 = last3.length ? last3.reduce((s, x) => s + x.per1m, 0) / last3.length : 0;

  let note = '';
  if (cur && prev && prev.per1m > 0) {
    const delta = cur.per1m / prev.per1m - 1;
    const cls = delta > 0.05 ? 'dl-up' : delta < -0.05 ? 'dl-down' : '';
    note = `<span class="meta-row"><span><b>${fmtMonth(cur.month)}:</b> ${usd2(cur.per1m)}/1M <span class="${cls}">(${delta >= 0 ? '+' : ''}${pct(delta)} vs. ${fmtMonth(prev.month)})</span></span><span>Média 3m: ${usd2(avg3)}/1M</span></span>`;
  } else if (cur) {
    note = `<span class="meta-row"><span><b>${fmtMonth(cur.month)}:</b> ${usd2(cur.per1m)}/1M</span><span>${tok(cur.a.tokens.total)} tokens</span></span>`;
  }
  const rightLbl =
    store.state.period !== 'all'
      ? 'Filtro mensal ativo'
      : store.state.showTrendLine && m !== 'per1m'
        ? 'Linha tracejada: US$/1M'
        : '';
  document.getElementById('monthFoot')!.innerHTML = `<span>${note}</span><span>${rightLbl}</span>`;
}

export function renderRanking(): void {
  const all = store.viewRows();
  const baseRows = store.state.metric === 'tokens' ? all : all.filter(r => r.cost.total > 0);
  const hidden = all.length - baseRows.length;

  const items = baseRows
    .map(r => {
      const vals = CATS.map(c => catVal(r, c.key, store.state.metric));
      const tot = vals.reduce((s, v) => s + v, 0);
      let key = tot;
      if (store.state.focus) {
        const fv = catVal(r, store.state.focus, store.state.metric);
        key = store.state.scale === 'pct' ? (tot ? fv / tot : 0) : fv;
      }
      return { r, vals, tot, key };
    })
    .sort((x, y) => y.key - x.key || y.tot - x.tot);

  const focusLabel = store.state.focus ? CATS.find(c => c.key === store.state.focus)!.label : null;
  const descEl = document.getElementById('rankDesc')!;
  if (focusLabel) {
    descEl.hidden = false;
    descEl.textContent = `Ordenado por ${focusLabel}${store.state.scale === 'pct' ? ' (%)' : ''}.`;
  } else {
    descEl.hidden = true;
    descEl.textContent = '';
  }

  const hasCW = baseRows.some(r => r.cost.cacheWrite > 0 || r.tokens.cacheWrite > 0);
  const pillCats = CATS.filter(c => c.key !== 'cacheWrite' || hasCW);
  document.getElementById('rankPills')!.innerHTML = pillCats
    .map(
      c => `<button class="ds-pill" data-cat="${c.key}" aria-pressed="${store.state.focus === c.key}"><span class="sw c-${c.key}"></span>${c.label}</button>`,
    )
    .join('');

  const max = Math.max(...items.map(i => i.tot), 1e-12);
  document.getElementById('rankAxis')!.innerHTML = items.length
    ? `<div class="rgrid rgrid--cue raxis"><span></span><div class="ticks">${[0, 0.25, 0.5, 0.75, 1]
        .map(t => `<span style="left:${t * 100}%">${store.state.scale === 'pct' ? pct(t) : t === 0 ? '0' : fmtMetric(max * t, store.state.metric)}</span>`)
        .join('')}</div><span></span><span></span></div>`
    : '';

  const totalAll = items.reduce((s, i) => s + i.r.cost.total, 0);
  const totalTok = items.reduce((s, i) => s + i.r.tokens.total, 0);
  const visibleItems = store.state.rankShowAll ? items : items.slice(0, 10);
  const box = document.getElementById('rankRows')!;
  const prevPositions = captureFlipPositions(box, 'data-row');

  box.dataset.focus = store.state.focus || '';
  box.innerHTML = visibleItems.length
    ? visibleItems
        .map(({ r, vals, tot }) => {
          const w = store.state.scale === 'pct' ? 100 : (tot / max) * 100;
          const sub =
            store.state.metric === 'cost'
              ? `${pct(totalAll ? r.cost.total / totalAll : 0, 1)} do total`
              : store.state.metric === 'tokens'
                ? `${pct(totalTok ? r.tokens.total / totalTok : 0, 1)}`
                : store.state.metric === 'perSess'
                  ? `${int(r.sessions)} sessões`
                  : store.state.metric === 'per1m'
                    ? `${tok(r.tokens.total)} tok`
                    : `${int(r.calls)} cham.`;
          const valMain =
            store.state.scale === 'pct' && store.state.focus
              ? pct(tot ? catVal(r, store.state.focus, store.state.metric) / tot : 0, 1)
              : fmtMetric(tot, store.state.metric);
          const hr = r.tokens.input + r.tokens.cacheHit > 0 ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 1;
          const lowCacheBadge = hr < 0.7 && r.cost.total >= 1 ? `<span class="ds-badge ds-badge--warn" style="height:18px;font-size:10px;padding:0 5px">cache ${pct(hr)}</span>` : '';
          const barSegs = CATS.map((c, i) => {
            const v = vals[i];
            if (!(v > 0) || !(tot > 0)) return '';
            const share = v / tot;
            const lbl = store.state.scale === 'pct' && share >= 0.09 ? pct(share) : '';
            const tipStr = `${r.model} — ${c.label}|${fmtMetric(v, store.state.metric)} (${pct(share, 1)}) — ${tok(r.tokens[c.key])} tok`;
            return `<div class="s c-${c.key}" style="flex:0 0 ${(share * 100).toFixed(3)}%" data-tip="${esc(tipStr)}">${lbl}</div>`;
          }).join('');
          return `<button class="rrow ${store.state.detail === r.id ? 'is-active' : ''}" data-row="${esc(r.id)}">
            <div class="rgrid rgrid--cue">
              <div class="rname"><span class="m">${providerLogo(r.provider)}<span>${esc(r.model)}</span></span><span class="meta">${levelHTML(r.level)}<span>${esc(r.tools.join(' + '))}</span>${lowCacheBadge}</span></div>
              <div class="rtrack"><div class="rfill" style="width:${w.toFixed(3)}%">${barSegs}</div></div>
              <div class="rval"><div class="v">${valMain}</div><div class="d">${sub}</div></div>
              <span class="row-cue" aria-hidden="true">${ic('chev-right')}</span>
            </div>
          </button>`;
        })
        .join('')
    : `<div class="empty-msg empty-action"><span>Nenhuma variante nos filtros atuais.</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">Limpar filtros</button></div>`;

  if (prevPositions.size && visibleItems.length) {
    playFlipPositions(box, 'data-row', prevPositions);
  }

  const unitWord = store.state.group === 'model' ? 'modelos' : 'variantes';
  const showAllControl =
    items.length > 10
      ? `<button class="ds-btn ds-btn--secondary ds-btn--sm" data-rank-toggle="1" type="button">${store.state.rankShowAll ? 'Mostrar top 10' : `Ver todas (${items.length})`}</button>`
      : '';
  document.getElementById('rankFoot')!.innerHTML =
    `<span class="meta-row"><span>Mostrando ${visibleItems.length} de ${items.length} ${unitWord}</span>${hidden ? `<span>${hidden} gratuito oculto</span>` : ''}</span>${showAllControl}`;
}
