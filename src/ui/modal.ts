import {
  CATS,
  LEVELS,
  esc,
  ic,
  int,
  labelEndReason,
  labelSource,
  levelHTML,
  nf,
  pct,
  providerLogo,
  segs,
  tok,
  usd,
  usd2,
} from '../core/format';
import { store } from '../state/store';
import type { HermesSessionDetail, SessionItem } from '../types/payload';
import { attachDragToDismiss } from './drag-sheet';
import { syncFabVisibility } from './filters';
import { attachModalSwipe } from './swipe';
import { showToast } from './toast';
import { attachScrubber } from './tooltip';

interface ModalNavContext {
  count: number;
  index: number;
  openAt: (idx: number) => void;
}

let navCtx: ModalNavContext | null = null;
let lastTriggerEl: HTMLElement | null = null;
let isShortcutsOpen = false;

function setModalNav(ctx: ModalNavContext | null): void {
  navCtx = ctx;
  const grp = document.getElementById('modalNavGroup');
  const cnt = document.getElementById('modalNavCount');
  const prev = document.getElementById('modalPrev') as HTMLButtonElement | null;
  const next = document.getElementById('modalNext') as HTMLButtonElement | null;
  if (!grp || !cnt || !prev || !next) return;
  if (!ctx || ctx.count <= 1) {
    grp.hidden = true;
    return;
  }
  grp.hidden = false;
  cnt.textContent = `${ctx.index + 1} / ${ctx.count}`;
  prev.disabled = ctx.index <= 0;
  next.disabled = ctx.index >= ctx.count - 1;
}

export function navigateModal(dir: -1 | 1): boolean {
  if (!navCtx) return false;
  const nextIdx = navCtx.index + dir;
  if (nextIdx < 0 || nextIdx >= navCtx.count) return false;
  navCtx.openAt(nextIdx);
  return true;
}

export function isModalOpen(): boolean {
  return document.getElementById('drawerBackdrop')?.classList.contains('is-open') ?? false;
}

export function isShortcutsModalOpen(): boolean {
  return isModalOpen() && isShortcutsOpen;
}

async function copyMarkdownSummary(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast('Resumo copiado');
      return;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast('Resumo copiado');
  } catch {
    showToast('Não foi possível copiar');
  }
}

function showModal(): void {
  const bd = document.getElementById('drawerBackdrop');
  if (!bd) return;
  if (!bd.classList.contains('is-open') && document.activeElement instanceof HTMLElement) {
    lastTriggerEl = document.activeElement;
  }
  bd.classList.add('is-open');
  bd.setAttribute('aria-hidden', 'false');
  syncFabVisibility();
  const modal = document.getElementById('detailModal');
  if (modal) {
    const body = document.getElementById('dBody');
    if (body) body.scrollTop = 0;
    modal.focus({ preventScroll: true });
  }
}

export function closeDetail(): void {
  store.state.detail = null;
  isShortcutsOpen = false;
  setModalNav(null);
  const bd = document.getElementById('drawerBackdrop');
  if (!bd) return;
  bd.classList.remove('is-open');
  bd.setAttribute('aria-hidden', 'true');
  syncFabVisibility();
  if (lastTriggerEl && lastTriggerEl.isConnected) {
    lastTriggerEl.focus({ preventScroll: true });
  }
  lastTriggerEl = null;
}

export function openModelDetail(id: string, navIds?: string[]): void {
  const r = store.findRow(id);
  if (!r) return;
  isShortcutsOpen = false;
  store.state.detail = id;
  const scope = (id.startsWith('mod:') ? store.collapsedModels() : store.collapsedVariants())
    .filter(x => x.cost.total > 0)
    .sort((a, b) => b.cost.total - a.cost.total);
  const rank = scope.findIndex(x => x.id === id) + 1;
  const scopeTotal = scope.reduce((s, x) => s + x.cost.total, 0);
  const outTok = r.tokens.reasoning + r.tokens.answer;
  const hr = r.tokens.cacheHit + r.tokens.input ? r.tokens.cacheHit / (r.tokens.cacheHit + r.tokens.input) : 0;
  const per1m = r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0;

  const listIds = navIds && navIds.length > 1 ? navIds : scope.map(x => x.id);
  const curIdx = listIds.indexOf(id);
  setModalNav(
    curIdx >= 0 && listIds.length > 1
      ? { count: listIds.length, index: curIdx, openAt: i => openModelDetail(listIds[i], listIds) }
      : null,
  );

  document.getElementById('dTitle')!.innerHTML = `${providerLogo(r.provider, 'prov-logo')}<span>${esc(r.model)}</span>`;
  document.getElementById('dSub')!.innerHTML =
    `${levelHTML(r.level)}<span>${esc(r.tools.join(' + '))}</span><span>${esc(r.provider)}</span><span>${int(r.calls)} cham.</span><span>${int(r.sessions)} sessões</span>`;

  const visibleCats = CATS.filter(c => c.key !== 'cacheWrite' || r.tokens.cacheWrite > 0 || r.cost.cacheWrite > 0);
  document.getElementById('dBody')!.innerHTML = `
    <div class="d-top-grid">
      <div class="d-hero-card">
        <span class="d-hero-label">Gasto na seleção</span>
        <div class="d-hero-val">${usd(r.cost.total, 2)}</div>
        <div class="d-hero-meta">${rank ? `${rank}º de ${scope.length} (${pct(scopeTotal ? r.cost.total / scopeTotal : 0, 1)} do total)` : 'Modelo gratuito'}<br>Economia do cache: <b class="ds-mono">${usd(r.savings, 2)}</b></div>
      </div>
      <div class="d-stat-grid">
        <div class="d-stat"><div class="d-stat-k">Custo / 1M tok</div><div class="d-stat-v">${usd2(per1m)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Por chamada</div><div class="d-stat-v">${usd2(r.cost.total / r.calls)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Por sessão</div><div class="d-stat-v">${r.sessions ? usd2(r.cost.total / r.sessions) : '—'}</div></div>
        <div class="d-stat"><div class="d-stat-k">Cache hit</div><div class="d-stat-v">${pct(hr, 1)}</div></div>
      </div>
    </div>
    <div class="d-sec">
      <h4>Composição (custo e tokens)</h4>
      <div class="anat-row" style="grid-template-columns:52px 1fr;margin-bottom:8px"><span class="anat-label">Custo</span><div class="stack">${segs(CATS.map(c => r.cost[c.key]), r.cost.total, 0.1)}</div></div>
      <div class="anat-row" style="grid-template-columns:52px 1fr"><span class="anat-label">Tokens</span><div class="stack stack--thin">${segs(CATS.map(c => r.tokens[c.key]), r.tokens.total, 0.12)}</div></div>
    </div>
    <div class="d-sec">
      <h4>Detalhamento por categoria</h4>
      <div class="ds-table-wrap">
        <table class="ds-table">
          <thead><tr><th>Categoria</th><th class="is-num">Tokens</th><th class="is-num">US$/1M</th><th class="is-num">Custo</th><th class="is-num">%</th></tr></thead>
          <tbody>${visibleCats
            .map(
              c =>
                `<tr><td><span class="lvl"><span class="sw c-${c.key}"></span>${c.label}</span></td><td class="is-num">${tok(r.tokens[c.key])}</td><td class="is-num">${usd2(r.pricing[c.price])}</td><td class="is-num">${usd(r.cost[c.key], 2)}</td><td class="is-num">${pct(r.cost.total ? r.cost[c.key] / r.cost.total : 0, 1)}</td></tr>`,
            )
            .join('')}</tbody>
        </table>
      </div>
    </div>
    ${r.note ? `<div class="d-note">${esc(r.note)}</div>` : ''}`;

  const summaryMd = [
    `**${r.model}** (${LEVELS[r.level]?.label || r.level}, ${r.tools.join(' + ')})`,
    `- Gasto: ${usd(r.cost.total, 2)} (${usd2(per1m)}/1M, ${int(r.calls)} chamadas, ${int(r.sessions)} sessões)`,
    `- Tokens: ${tok(r.tokens.total)} (cache hit ${pct(hr, 1)}, economia ${usd(r.savings, 2)})`,
    `- Categorias: ${visibleCats.map(c => `${c.label} ${usd(r.cost[c.key], 2)}`).join(', ')}`,
  ].join('\n');

  const foot = document.getElementById('dFoot')!;
  const canSim = r.cost.total > 0 && id.startsWith('var:');
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>Output em reasoning: <b class="ds-mono">${outTok ? pct(r.tokens.reasoning / outTok, 1) : '0%'}</b></span></span>
    <div class="modal-foot-actions">
      <button class="ds-btn ds-btn--secondary ds-btn--sm" id="dCopyBtn" type="button">${ic('copy')} Copiar resumo</button>
      ${canSim ? `<button class="ds-btn ds-btn--primary ds-btn--sm" data-simulate="${esc(id)}" type="button">Simular este modelo ${ic('arrow-right')}</button>` : ''}
    </div>`;
  document.getElementById('dCopyBtn')?.addEventListener('click', () => copyMarkdownSummary(summaryMd));
  showModal();
}

export function openSessionDetail(s: SessionItem, list?: SessionItem[]): void {
  isShortcutsOpen = false;
  store.state.detail = s.id;
  const hr = s.input + s.cacheHit ? s.cacheHit / (s.input + s.cacheHit) : 0;
  const per1m = s.tokens ? s.cost / (s.tokens / 1e6) : 0;

  if (list && list.length > 1) {
    const idx = list.findIndex(x => x.id === s.id);
    setModalNav(idx >= 0 ? { count: list.length, index: idx, openAt: i => openSessionDetail(list[i], list) } : null);
  } else {
    setModalNav(null);
  }

  document.getElementById('dTitle')!.textContent = s.title;
  document.getElementById('dSub')!.innerHTML =
    `<span>${esc(s.tool)}</span><span>${esc(s.date)}</span><span>${esc(s.model)} (${LEVELS[s.level]?.label || s.level})</span>`;

  document.getElementById('dBody')!.innerHTML = `
    <div class="d-stat-grid d-stat-grid--4">
      <div class="d-stat"><div class="d-stat-k">Custo total</div><div class="d-stat-v">${usd(s.cost, 2)}</div></div>
      <div class="d-stat"><div class="d-stat-k">Chamadas</div><div class="d-stat-v">${int(s.calls)}</div></div>
      <div class="d-stat"><div class="d-stat-k">Pico prompt</div><div class="d-stat-v">${tok(s.maxPrompt)}</div></div>
      <div class="d-stat"><div class="d-stat-k">Cache hit</div><div class="d-stat-v">${pct(hr, 1)}</div></div>
    </div>
    <div class="d-sec">
      <h4>Tokens da sessão (${tok(s.tokens)} no total, ${usd2(per1m)}/1M)</h4>
      <div class="d-stat-grid">
        <div class="d-stat"><div class="d-stat-k">Input novo</div><div class="d-stat-v">${tok(s.input)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Cache hit</div><div class="d-stat-v">${tok(s.cacheHit)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Reasoning</div><div class="d-stat-v">${tok(s.reasoning)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Answer</div><div class="d-stat-v">${tok(s.answer)}</div></div>
      </div>
    </div>`;

  const foot = document.getElementById('dFoot')!;
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>Cobrança: <b>${s.billing === 'api' ? 'API direta' : 'Assinatura'}</b></span></span><button class="ds-btn ds-btn--secondary ds-btn--sm" id="dFootClose" type="button">Fechar</button>`;
  document.getElementById('dFootClose')?.addEventListener('click', closeDetail);
  showModal();
}

export function openHermesSessionDetail(s: HermesSessionDetail, list?: HermesSessionDetail[]): void {
  isShortcutsOpen = false;
  store.state.detail = 'hs:' + s.id;

  if (list && list.length > 1) {
    const idx = list.findIndex(x => x.id === s.id);
    setModalNav(idx >= 0 ? { count: list.length, index: idx, openAt: i => openHermesSessionDetail(list[i], list) } : null);
  } else {
    setModalNav(null);
  }

  const tl = s.turnTimeline || [];
  let chartHTML = '<div class="empty-msg" style="padding:16px">Sem linha do tempo de turnos nesta sessão.</div>';
  let coords: { x: number; y: number; turn: number; estTokens: number }[] = [];

  if (tl.length >= 1) {
    const W = 620;
    const H = 128;
    const ml = 42;
    const mr = 14;
    const mt = 14;
    const mb = 22;
    const maxTok = Math.max(...tl.map(p => p.estTokens), 1000);
    const xOf = (i: number) => (tl.length === 1 ? (ml + W - mr) / 2 : ml + (i / (tl.length - 1)) * (W - ml - mr));
    const yOf = (v: number) => H - mb - (v / maxTok) * (H - mt - mb);
    coords = tl.map((p, i) => ({ x: xOf(i), y: yOf(p.estTokens), turn: p.turn, estTokens: p.estTokens }));
    const pts = coords.map(c => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`);
    const lineD = coords.length >= 2 ? `M${pts.join(' L')}` : '';
    const areaD =
      coords.length >= 2
        ? `${lineD} L${coords[coords.length - 1].x.toFixed(1)} ${(H - mb).toFixed(1)} L${ml} ${(H - mb).toFixed(1)} Z`
        : '';
    const midIdx = Math.floor(tl.length / 2);
    const step = Math.max(1, Math.ceil(coords.length / 14));
    const marks = coords
      .filter((_, i) => i === 0 || i === coords.length - 1 || i % step === 0)
      .map(c => `<rect x="${(c.x - 2.5).toFixed(1)}" y="${(c.y - 2.5).toFixed(1)}" width="5" height="5" fill="var(--accent)" stroke="var(--bg-subtle)" stroke-width="1"/>`)
      .join('');
    const hitStrips = coords
      .map(
        (c, i) =>
          `<rect class="sb-hit" data-idx="${i}" x="${(c.x - 4).toFixed(1)}" y="${mt}" width="8" height="${H - mt - mb}" fill="transparent"/>`,
      )
      .join('');

    chartHTML = `<div class="snowball-box">
      <svg class="snowball-svg" id="snowballSvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Crescimento de contexto por turno">
        <line x1="${ml}" y1="${mt}" x2="${W - mr}" y2="${mt}" stroke="var(--border-subtle)"/>
        <line x1="${ml}" y1="${(mt + H - mb) / 2}" x2="${W - mr}" y2="${(mt + H - mb) / 2}" stroke="var(--border-subtle)"/>
        <line x1="${ml}" y1="${H - mb}" x2="${W - mr}" y2="${H - mb}" stroke="var(--border)"/>
        ${areaD ? `<path d="${areaD}" fill="var(--accent-soft)"/>` : ''}
        ${lineD ? `<path class="svg-draw-line" id="snowballPath" d="${lineD}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="miter"/>` : ''}
        ${marks}
        <line id="sbCursor" x1="0" y1="${mt}" x2="0" y2="${H - mb}" stroke="var(--accent)" stroke-dasharray="3 3" opacity="0"/>
        <rect id="sbDot" x="0" y="0" width="7" height="7" fill="var(--accent)" stroke="var(--bg-surface)" stroke-width="1.5" opacity="0"/>
        ${hitStrips}
        <text x="${ml - 6}" y="${mt + 4}" text-anchor="end" font-size="10" fill="var(--text-muted)">${tok(maxTok)}</text>
        <text x="${ml - 6}" y="${(mt + H - mb) / 2 + 4}" text-anchor="end" font-size="10" fill="var(--text-muted)">${tok(maxTok / 2)}</text>
        <text x="${ml - 6}" y="${H - mb + 3}" text-anchor="end" font-size="10" fill="var(--text-muted)">0</text>
        <text x="${ml}" y="${H - 5}" font-size="10" fill="var(--text-muted)">T${tl[0].turn}</text>
        ${tl.length >= 3 ? `<text x="${xOf(midIdx)}" y="${H - 5}" text-anchor="middle" font-size="10" fill="var(--text-muted)">T${tl[midIdx].turn}</text>` : ''}
        ${tl.length >= 2 ? `<text x="${W - mr}" y="${H - 5}" text-anchor="end" font-size="10" fill="var(--text-muted)">T${tl[tl.length - 1].turn}</text>` : ''}
      </svg>
    </div>`;
  }

  const ampHTML =
    s.amplification >= 8
      ? `<span class="ds-badge ds-badge--crit ds-mono">${nf(1).format(s.amplification)}×</span>`
      : s.amplification >= 4
        ? `<span class="ds-badge ds-badge--warn ds-mono">${nf(1).format(s.amplification)}×</span>`
        : `${nf(1).format(s.amplification)}×`;

  document.getElementById('dTitle')!.textContent = s.title;
  document.getElementById('dSub')!.innerHTML =
    `<span>${esc(labelSource(s.source))}</span><span>${esc(s.date)}</span><span>${int(s.userTurns)} turnos</span><span>${int(s.apiCalls)} chamadas</span><span>${esc(labelEndReason(s.endReason))}</span>`;

  document.getElementById('dBody')!.innerHTML = `
    <div class="d-stat-grid d-stat-grid--4">
      <div class="d-stat"><div class="d-stat-k">Custo total</div><div class="d-stat-v">${usd(s.cost, 2)}</div></div>
      <div class="d-stat"><div class="d-stat-k">Amplificação</div><div class="d-stat-v">${ampHTML}</div></div>
      <div class="d-stat"><div class="d-stat-k">Volume tools</div><div class="d-stat-v">~${tok(Math.round(s.toolPayloadChars / 4))} tok</div></div>
      <div class="d-stat"><div class="d-stat-k">Compactações</div><div class="d-stat-v">${int(s.compactions)}</div></div>
    </div>
    <div class="d-sec">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <h4 style="margin:0">Crescimento de contexto por turno (tokens estimados)</h4>
        ${tl.length ? `<span class="scrub-readout" id="snowballReadout">${tl.length} turnos</span>` : ''}
      </div>
      ${chartHTML}
    </div>
    <div class="d-sec">
      <h4>Ferramentas que mais inflaram esta sessão</h4>
      ${
        s.topTools.length
          ? `<div class="ds-table-wrap"><table class="ds-table raiox-tools-tbl">
              <thead><tr><th>Ferramenta</th><th class="is-num">Cham.</th><th class="is-num">Erros</th><th class="is-num">Volume</th><th class="is-num">Pico</th></tr></thead>
              <tbody>${s.topTools
                .map(
                  t =>
                    `<tr><td class="ds-mono"><b>${esc(t.tool)}</b></td><td class="is-num">${int(t.calls)}</td><td class="is-num">${t.errors ? `<span class="ds-badge ${t.errorRate >= 0.15 ? 'ds-badge--crit' : 'ds-badge--warn'} ds-mono">${pct(t.errorRate)}</span>` : '<span style="color:var(--text-muted)">0%</span>'}</td><td class="is-num">~${tok(Math.round(t.chars / 4))} tok</td><td class="is-num">${tok(t.maxChars)} ch</td></tr>`,
                )
                .join('')}</tbody>
            </table></div>`
          : '<div class="empty-msg" style="padding:16px">Nenhuma ferramenta chamada nesta sessão.</div>'
      }
    </div>`;

  // Measure real SVG path length for progressive draw + bind live scrubbing
  const pathEl = document.getElementById('snowballPath') as SVGPathElement | null;
  if (pathEl && typeof pathEl.getTotalLength === 'function') {
    const len = Math.ceil(pathEl.getTotalLength());
    pathEl.style.setProperty('--path-len', String(len));
  }
  const sbSvg = document.getElementById('snowballSvg');
  const sbReadout = document.getElementById('snowballReadout');
  const sbCursor = document.getElementById('sbCursor');
  const sbDot = document.getElementById('sbDot');
  if (sbSvg && sbReadout && coords.length) {
    const defaultLbl = `${coords.length} turnos`;
    attachScrubber(
      sbSvg,
      '.sb-hit',
      idx => {
        const pt = coords[idx];
        if (!pt) return;
        sbReadout.classList.add('is-live');
        sbReadout.textContent = `T${pt.turn} — ~${tok(pt.estTokens)} tok`;
        if (sbCursor) {
          sbCursor.setAttribute('x1', pt.x.toFixed(1));
          sbCursor.setAttribute('x2', pt.x.toFixed(1));
          sbCursor.setAttribute('opacity', '0.75');
        }
        if (sbDot) {
          sbDot.setAttribute('x', (pt.x - 3.5).toFixed(1));
          sbDot.setAttribute('y', (pt.y - 3.5).toFixed(1));
          sbDot.setAttribute('opacity', '1');
        }
      },
      () => {
        sbReadout.classList.remove('is-live');
        sbReadout.textContent = defaultLbl;
        sbCursor?.setAttribute('opacity', '0');
        sbDot?.setAttribute('opacity', '0');
      },
    );
  }

  const topToolsStr = s.topTools.slice(0, 3).map(t => `${t.tool} (~${tok(Math.round(t.chars / 4))} tok)`).join(', ');
  const summaryMd = [
    `**Sessão Hermes: ${s.title}** (${labelSource(s.source)}, ${s.date})`,
    `- Custo: ${usd(s.cost, 2)} (${usd2(s.costPerTurn)}/turno, modelo ${s.model})`,
    `- Amplificação: ${nf(1).format(s.amplification)}× (${int(s.apiCalls)} chamadas em ${int(s.userTurns)} turnos, cache hit ${pct(s.cacheHitRate)})`,
    `- Volume de ferramentas: ~${tok(Math.round(s.toolPayloadChars / 4))} tok${topToolsStr ? ` (${topToolsStr})` : ''}`,
  ].join('\n');

  const foot = document.getElementById('dFoot')!;
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>Cache hit <b class="ds-mono">${pct(s.cacheHitRate)}</b></span><span>Custo/turno <b class="ds-mono">${usd2(s.costPerTurn)}</b></span><span>Modelo <b class="ds-mono">${esc(s.model)}</b></span></span>
    <div class="modal-foot-actions">
      <button class="ds-btn ds-btn--secondary ds-btn--sm" id="dCopyBtn" type="button">${ic('copy')} Copiar resumo</button>
      <button class="ds-btn ds-btn--secondary ds-btn--sm" id="dFootClose" type="button">Fechar</button>
    </div>`;
  document.getElementById('dCopyBtn')?.addEventListener('click', () => copyMarkdownSummary(summaryMd));
  document.getElementById('dFootClose')?.addEventListener('click', closeDetail);
  showModal();
}

export function openShortcutsModal(): void {
  isShortcutsOpen = true;
  store.state.detail = null;
  setModalNav(null);

  document.getElementById('dTitle')!.textContent = 'Atalhos de teclado';
  document.getElementById('dSub')!.innerHTML = '<span>Navegação rápida no desktop</span>';

  const rows: [string[], string][] = [
    [['1–4'], 'Alternar entre as abas'],
    [['[', ']'], 'Navegar mês anterior / próximo'],
    [['/'], 'Abrir busca de modelos'],
    [['G'], 'Alternar Variantes / Modelos'],
    [['0'], 'Limpar filtros ativos (com desfazer)'],
    [['←', '→'], 'Item anterior / próximo no modal'],
    [['T'], 'Alternar tema claro / escuro'],
    [['R'], 'Atualizar dados locais (servidor)'],
    [['?'], 'Abrir ou fechar este guia'],
    [['Esc'], 'Fechar modal, filtros ou busca'],
  ];

  document.getElementById('dBody')!.innerHTML = `<div class="kbd-list">${rows
    .map(
      ([keys, desc]) =>
        `<div class="kbd-row"><span>${esc(desc)}</span><span class="kbd-keys">${keys.map(k => `<kbd class="kbd-key">${esc(k)}</kbd>`).join('')}</span></div>`,
    )
    .join('')}</div>`;

  const foot = document.getElementById('dFoot')!;
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>No celular, deslize horizontalmente entre abas e itens do modal.</span></span><button class="ds-btn ds-btn--secondary ds-btn--sm" id="dFootClose" type="button">Fechar</button>`;
  document.getElementById('dFootClose')?.addEventListener('click', closeDetail);
  showModal();
}

export function initModal(): void {
  const modal = document.getElementById('detailModal');
  const backdrop = document.getElementById('drawerBackdrop');

  document.getElementById('dClose')?.addEventListener('click', closeDetail);
  document.getElementById('modalPrev')?.addEventListener('click', () => navigateModal(-1));
  document.getElementById('modalNext')?.addEventListener('click', () => navigateModal(1));
  backdrop?.addEventListener('click', e => {
    if ((e.target as HTMLElement).id === 'drawerBackdrop') closeDetail();
  });

  // Focus trap inside modal while open
  modal?.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !isModalOpen()) return;
    const focusables = Array.from(
      modal.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'),
    ).filter(el => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  attachDragToDismiss(document.getElementById('modalSheetHandle'), modal, closeDetail, {
    scrollEl: document.getElementById('dBody'),
    backdropEl: backdrop,
    extraHandles: [document.getElementById('modalHead')],
  });

  attachModalSwipe(
    modal,
    () => navigateModal(-1),
    () => navigateModal(1),
  );
}
