import { CATS, LEVELS, esc, ic, infoTipBtn, int, levelHTML, nf, pct, tok, usd, usd2 } from '../core/format';
import { agg, levelMatch, periodMatch } from '../core/metrics';
import { store } from '../state/store';
import type { CatKey, CollapsedRow } from '../types/payload';

export function renderHealth(): void {
  const f = store.filteredRaw();
  const a = agg(f);
  const buckets = [
    { k: '<50k', l: '< 50k', warn: false },
    { k: '50k-150k', l: '50k–150k', warn: false },
    { k: '150k-200k', l: '150k–200k', warn: false },
    { k: '>200k', l: '> 200k', warn: true },
  ];
  const totB = buckets.reduce((s, b) => s + (a.ctxBuckets[b.k] || 0), 0);
  const safeTot = totB || 1;
  const maxB = Math.max(...buckets.map(b => a.ctxBuckets[b.k] || 0), 1);
  const over200 = a.ctxBuckets['>200k'] || 0;
  const domBucket = buckets.reduce((best, b) => ((a.ctxBuckets[b.k] || 0) > (a.ctxBuckets[best.k] || 0) ? b : best), buckets[0]);
  const domCount = a.ctxBuckets[domBucket.k] || 0;
  const ctxTip = infoTipBtn(
    'Janela de contexto',
    'Distribuição das chamadas pelo tamanho do prompt. Acima de 200k tokens alguns modelos aplicam tarifa de contexto longo.',
    'Sobre Janela de contexto',
  );

  document.getElementById('ctxCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:12px">
      <div>
        <h2 class="ds-card-title">Janela de contexto ${ctxTip}</h2>
      </div>
    </div>
    <div class="ctx-bars-wrap">
      ${buckets
        .map(b => {
          const c = a.ctxBuckets[b.k] || 0;
          const tip = `Prompt ${b.l}|${int(c)} chamadas (${pct(c / safeTot, 1)})`;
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
        <div class="ctx-stat-k">Faixa dominante</div>
        <div class="ctx-stat-v">${totB > 0 ? domBucket.l : '—'}</div>
        <div class="ctx-stat-s">${totB > 0 ? `${int(domCount)} cham. (${pct(domCount / safeTot)})` : 'Sem chamadas'}</div>
      </div>
      <div class="ctx-stat">
        <div class="ctx-stat-k">Acima de 200k</div>
        <div class="ctx-stat-v">${int(over200)}</div>
        <div class="ctx-stat-s">${pct(over200 / safeTot, 1)} das chamadas</div>
      </div>
      <div class="ctx-stat">
        <div class="ctx-stat-k">Extra faixa longa</div>
        <div class="ctx-stat-v">${usd(a.longExtraCost, 2)}</div>
        <div class="ctx-stat-s">${a.longExtraCost > 0 ? 'tarifa > 200k' : 'sem acréscimo'}</div>
      </div>
    </div>`;

  const vars = store
    .collapsedVariants(f)
    .filter(r => r.tokens.input + r.tokens.cacheHit > 100000)
    .map(r => ({ r, hr: r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit), missCost: r.cost.input }))
    .sort((x, y) => y.missCost - x.missCost)
    .slice(0, 6);

  const cacheTip = infoTipBtn(
    'Como ler Eficiência de cache',
    'Mostra a parcela do prompt lida com desconto do cache (~90% mais barato) frente ao valor gasto em tokens novos sem cache.',
    'O que mede Eficiência de cache?',
  );

  document.getElementById('cacheCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:12px">
      <div>
        <h2 class="ds-card-title">Eficiência de cache ${cacheTip}</h2>
      </div>
    </div>
    ${
      vars.length
        ? vars
            .map(
              ({ r, hr, missCost }) => `
            <div class="cache-row">
              <span class="cache-name" title="${esc(r.model)} (${LEVELS[r.level]?.label || r.level})"><span>${esc(r.model)}</span><span class="cache-lvl">${LEVELS[r.level]?.label || r.level}</span></span>
              <div class="ds-meter"><div class="ds-meter-fill ds-meter-fill--ok" style="width:${(hr * 100).toFixed(1)}%"></div></div>
              <span class="cache-stat"><b>${pct(hr)} cache</b><span style="color:var(--text-muted)">${usd(missCost, 2)} novo</span></span>
            </div>`,
            )
            .join('')
        : '<div class="empty-msg">Sem dados suficientes.</div>'
    }`;

  // ROI Card: Assinaturas vs API direta
  const subRows = f.filter(r => r.billing === 'subscription');
  const apiRows = f.filter(r => r.billing === 'api');
  const subEquiv = agg(subRows).cost.total;
  const apiOut = agg(apiRows).cost.total;
  const activeSubMonths = Math.max(1, new Set(subRows.map(r => r.month)).size);
  const paidSub = store.state.subMonthlyUsd * activeSubMonths;
  const roi = paidSub > 0 ? subEquiv / paidSub : 0;
  const roiBadge =
    roi > 0 && roi < 1
      ? `<span class="ds-badge ds-badge--warn ds-mono">${nf(1).format(roi)}× retorno</span>`
      : roi >= 1
        ? `<span class="ds-mono" style="font-size:var(--text-xs);font-weight:600;color:var(--status-ok)">${nf(1).format(roi)}× retorno sobre assinatura</span>`
        : '';

  document.getElementById('roiCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:12px">
      <div>
        <h2 class="ds-card-title">Assinaturas vs. API direta</h2>
      </div>
      ${roiBadge}
    </div>
    <div class="roi-grid">
      <div class="roi-box">
        <div class="kpi-label">Equivalente coberto por assinaturas</div>
        <div class="kpi-val">${usd(subEquiv, 2)}</div>
        <div class="kpi-sub">Codex e Antigravity (${activeSubMonths} ${activeSubMonths === 1 ? 'mês ativo' : 'meses ativos'})</div>
      </div>
      <div class="roi-box">
        <div class="kpi-label">Gasto direto em API</div>
        <div class="kpi-val">${usd(apiOut, 2)}</div>
        <div class="kpi-sub">Hermes (faturado por token)</div>
      </div>
    </div>
    <div class="roi-input-row">
      <label for="subMonthlyInput">Custo mensal das assinaturas (US$/mês — ${activeSubMonths}m = <b class="ds-mono">${usd(paidSub, 2)}</b>)</label>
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
        periodMatch(s.month, store.state.period, store.allMonths) &&
        (store.state.tool === 'all' || s.tool === store.state.tool) &&
        levelMatch(s.level, store.state.level) &&
        (store.state.billing === 'all' || s.billing === store.state.billing),
    )
    .slice(0, 10);

  const emptyAction = `<div class="empty-action"><span>Nenhuma sessão nos filtros atuais.</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">Limpar filtros</button></div>`;

  document.getElementById('sessBody')!.innerHTML = list.length
    ? list
        .map(s => {
          const hr = s.input + s.cacheHit ? s.cacheHit / (s.input + s.cacheHit) : 0;
          return `<tr class="clickable-row" data-sess-id="${esc(s.id)}">
            <td class="ds-mono" style="color:var(--text-muted)">${esc(s.date)}</td>
            <td class="trunc" title="${esc(s.title)}"><b>${esc(s.title)}</b></td>
            <td style="color:var(--text-secondary)">${esc(s.tool)}</td>
            <td>${esc(s.model)} <span style="color:var(--text-muted)">${LEVELS[s.level]?.label || s.level}</span></td>
            <td class="is-num">${int(s.calls)}</td>
            <td class="is-num">${tok(s.maxPrompt)}</td>
            <td class="is-num">${pct(hr)}</td>
            <td class="is-num" style="font-weight:600">${usd(s.cost, 2)}</td>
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
              <span class="mob-card-cost">${usd(s.cost, 2)}</span>
            </div>
            <div class="mob-card-meta">
              <span>${esc(s.tool)}</span>
              <span>${esc(s.model)}</span>
              <span class="ds-mono">${int(s.calls)} cham.</span>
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
    { k: 'model', l: 'Modelo', num: false, get: r => r.model, fmt: r => `<b>${esc(r.model)}</b>` },
    { k: 'level', l: 'Nível', num: false, get: r => LEVELS[r.level]?.order ?? 9, fmt: r => levelHTML(r.level) },
    { k: 'tools', l: 'Fonte', num: false, get: r => r.tools.join(), fmt: r => `<span style="color:var(--text-muted)">${esc(r.tools.join('+'))}</span>` },
    { k: 'calls', l: 'Cham.', num: true, get: r => r.calls, fmt: r => int(r.calls) },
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
      l: 'Cache %',
      num: true,
      get: r => (r.tokens.input + r.tokens.cacheHit ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0),
      fmt: r => pct(r.tokens.input + r.tokens.cacheHit ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0),
    },
    {
      k: 'total',
      l: u === 'cost' ? 'Total' : 'Tokens',
      num: true,
      bold: true,
      get: r => (u === 'cost' ? r.cost.total : r.tokens.total),
      fmt: r => (u === 'cost' ? usd(r.cost.total, 2) : tok(r.tokens.total)),
    },
    {
      k: 'per1m',
      l: 'US$/1M',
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
    zBtn.textContent = store.state.showZeroCols ? 'Ocultar zeradas' : `Mostrar zeradas (${hiddenZeroCount})`;
  } else {
    zBtn.hidden = true;
  }

  document.getElementById('thead')!.innerHTML = `<tr>${cols
    .map(
      c =>
        `<th class="${c.num ? 'is-num' : ''} ${c.k === s.key ? 'is-sorted' : ''}"><button class="sort-btn" data-sort="${c.k}">${c.cat ? `<span class="sw c-${c.cat}"></span>` : ''}${c.l}${c.k === s.key ? `<span>${s.dir < 0 ? '↓' : '↑'}</span>` : ''}</button></th>`,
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
    : `<tr><td colspan="${cols.length}" class="empty-msg"><div class="empty-action"><span>Nenhuma linha nos filtros atuais.</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">Limpar filtros</button></div></td></tr>`;

  const a = agg(sorted);
  const totHr = a.tokens.input + a.tokens.cacheHit ? a.tokens.cacheHit / (a.tokens.input + a.tokens.cacheHit) : 0;
  document.getElementById('tfoot')!.innerHTML = sorted.length
    ? `<tr><td>Total</td><td></td><td></td><td class="is-num">${int(a.calls)}</td>${activeCats
        .map(c => `<td class="is-num">${u === 'cost' ? usd(a.cost[c.key], 2) : tok(a.tokens[c.key])}</td>`)
        .join('')}<td class="is-num">${pct(totHr)}</td><td class="is-num">${u === 'cost' ? usd(a.cost.total, 2) : tok(a.tokens.total)}</td><td class="is-num">${usd2(a.tokens.total ? a.cost.total / (a.tokens.total / 1e6) : 0)}</td></tr>`
    : '';
}

export function renderSourcesStatus(): void {
  const list = store.payload.sourcesStatus || [];
  const totalWarn = list.reduce((s, x) => s + (x.warnings?.length || 0), 0);
  const tag = document.getElementById('sourcesTag');
  if (tag) {
    tag.innerHTML =
      totalWarn > 0
        ? `<span class="ds-badge ds-badge--warn">${totalWarn} ${totalWarn === 1 ? 'aviso' : 'avisos'}</span>`
        : `<span class="src-ok">${list.length} fontes ativas</span>`;
  }
  const box = document.getElementById('sourcesStatusBox');
  if (!box) return;
  box.innerHTML = `<div class="src-grid">${list
    .map(
      st => `<div class="src-item">
        <div class="src-item-top"><span>${esc(st.tool)}</span>${st.warnings?.length ? `<span class="ds-badge ds-badge--warn">${st.warnings.length} aviso</span>` : '<span class="src-ok">OK</span>'}</div>
        <div class="ds-mono" style="color:var(--text-muted)">Último dado: ${esc(st.lastActivityAt || '—')}</div>
        <div class="meta-row ds-mono" style="color:var(--text-muted)"><span>${int(st.sessions)} sessões</span><span>${int(st.calls)} cham.</span></div>
        ${st.warnings?.length ? `<div style="color:var(--status-warn);margin-top:4px">${st.warnings.map(esc).join('<br>')}</div>` : ''}
      </div>`,
    )
    .join('')}</div>`;
}
