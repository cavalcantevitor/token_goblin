import {
  CATS,
  esc,
  fmtDuration,
  ic,
  int,
  labelEndReason,
  labelNote,
  labelSource,
  labelTask,
  levelHTML,
  levelLabel,
  nf,
  pct,
  providerLabel,
  providerLogo,
  segs,
  tok,
  usd,
  usd2,
} from '../core/format';
import {
  WHATS_NEW_RELEASE_URL,
  WHATS_NEW_STORAGE_KEY,
  WHATS_NEW_VERSION,
  getWhatsNewItems,
} from '@token-goblin/core/whats-new';
import { getLocale, t } from '../i18n';
import { store } from '../state/store';
import type { HermesSessionDetail, SessionItem } from '../types/payload';
import { attachDragToDismiss } from './drag-sheet';
import { isCompactLayout } from './layout';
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
let isWhatsNewOpen = false;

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

export function isWhatsNewModalOpen(): boolean {
  return isModalOpen() && isWhatsNewOpen;
}

async function copyMarkdownSummary(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(t('modal.copiedSummary'));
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
    showToast(t('modal.copiedSummary'));
  } catch {
    showToast(t('modal.copyFailed'));
  }
}

function showModal(): void {
  const bd = document.getElementById('drawerBackdrop');
  if (!bd) return;
  if (!bd.classList.contains('is-open') && document.activeElement instanceof HTMLElement) {
    lastTriggerEl = document.activeElement;
  }
  bd.classList.add('is-open');
  bd.removeAttribute('inert');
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
  if (isWhatsNewOpen) {
    isWhatsNewOpen = false;
    try {
      localStorage.setItem(WHATS_NEW_STORAGE_KEY, WHATS_NEW_VERSION);
    } catch {
      // ignore storage errors
    }
  }
  setModalNav(null);
  const bd = document.getElementById('drawerBackdrop');
  if (!bd) return;
  bd.classList.remove('is-open');
  bd.setAttribute('inert', '');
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
  const baseCostTotal = CATS.reduce((sum, c) => sum + r.cost[c.key], 0);

  const listIds = navIds && navIds.length > 1 ? navIds : scope.map(x => x.id);
  const curIdx = listIds.indexOf(id);
  setModalNav(
    curIdx >= 0 && listIds.length > 1
      ? { count: listIds.length, index: curIdx, openAt: i => openModelDetail(listIds[i], listIds) }
      : null,
  );

  document.getElementById('dTitle')!.innerHTML = `${providerLogo(r.provider, 'prov-logo')}<span>${esc(r.model)}</span>`;
  document.getElementById('dSub')!.innerHTML =
    `${levelHTML(r.level)}<span>${esc(r.tools.join(' + '))}</span><span>${esc(providerLabel(r.provider))}</span><span>${int(r.calls)} ${esc(t('common.callsShort'))}</span><span>${int(r.sessions)} ${esc(t('common.sessions'))}</span>`;

  const visibleCats = CATS.filter(c => c.key !== 'cacheWrite' || r.tokens.cacheWrite > 0 || r.cost.cacheWrite > 0);
  const noteText = labelNote(r.note);
  document.getElementById('dBody')!.innerHTML = `
    <div class="d-top-grid">
      <div class="d-hero-card">
        <span class="d-hero-label">${esc(t('modal.spendInSelection'))}</span>
        <div class="d-hero-val">${usd(r.cost.total, 2)}</div>
        <div class="d-hero-meta">${rank ? esc(t('modal.rankOfScope', { rank, total: scope.length, pct: pct(scopeTotal ? r.cost.total / scopeTotal : 0, 1) })) : esc(t('modal.freeModel'))}<br>${esc(t('modal.cacheSavingsLabel'))} <b class="ds-mono">${usd(r.savings, 2)}</b></div>
      </div>
      <div class="d-stat-grid">
        <div class="d-stat"><div class="d-stat-k">${esc(t('modal.statPer1m'))}</div><div class="d-stat-v">${usd2(per1m)}</div></div>
        <div class="d-stat"><div class="d-stat-k">${esc(t('modal.statPerCall'))}</div><div class="d-stat-v">${usd2(r.cost.total / r.calls)}</div></div>
        <div class="d-stat"><div class="d-stat-k">${esc(t('modal.statPerSess'))}</div><div class="d-stat-v">${r.sessions ? usd2(r.cost.total / r.sessions) : '—'}</div></div>
        <div class="d-stat"><div class="d-stat-k">${esc(t('modal.statCacheHit'))}</div><div class="d-stat-v">${pct(hr, 1)}</div></div>
      </div>
    </div>
    <div class="d-sec">
      <h4>${esc(t('modal.compositionTitle'))}</h4>
      <div class="anat-row" style="grid-template-columns:52px 1fr;margin-bottom:8px"><span class="anat-label">${esc(t('common.cost'))}</span><div class="stack">${segs(CATS.map(c => r.cost[c.key]), baseCostTotal, 0.1)}</div></div>
      <div class="anat-row" style="grid-template-columns:52px 1fr"><span class="anat-label">${esc(t('common.tokens'))}</span><div class="stack stack--thin">${segs(CATS.map(c => r.tokens[c.key]), r.tokens.total, 0.12)}</div></div>
    </div>
    <div class="d-sec">
      <h4>${esc(t('modal.catBreakdownTitle'))}</h4>
      <div class="ds-table-wrap desktop-table-only">
        <table class="ds-table">
          <thead><tr><th>${esc(t('modal.colCategory'))}</th><th class="is-num">${esc(t('common.tokens'))}</th><th class="is-num">${esc(t('common.currencyPer1m'))}</th><th class="is-num">${esc(t('common.cost'))}</th><th class="is-num">%</th></tr></thead>
          <tbody>${visibleCats
            .map(
              c =>
                `<tr><td><span class="lvl"><span class="sw c-${c.key}"></span>${c.label}</span></td><td class="is-num">${tok(r.tokens[c.key])}</td><td class="is-num">${usd2(r.pricing[c.price])}</td><td class="is-num">${usd(r.cost[c.key], 2)}</td><td class="is-num">${pct(baseCostTotal ? r.cost[c.key] / baseCostTotal : 0, 1)}</td></tr>`,
            )
            .join('')}${r.longExtraCost > 0 ? `<tr><td>${esc(t('modal.longContextExtra'))}</td><td class="is-num">—</td><td class="is-num">—</td><td class="is-num">${usd(r.longExtraCost, 2)}</td><td class="is-num">—</td></tr>` : ''}</tbody>
        </table>
      </div>
      <div class="d-cat-list">
        ${visibleCats
          .map(
            c => `<div class="d-cat-row"><span class="lvl"><span class="sw c-${c.key}"></span>${esc(c.label)}</span><span class="ds-mono">${tok(r.tokens[c.key])}</span><span class="ds-mono">${usd(r.cost[c.key], 2)}</span><span class="ds-mono">${pct(baseCostTotal ? r.cost[c.key] / baseCostTotal : 0, 1)}</span></div>`,
          )
          .join('')}
        ${r.longExtraCost > 0 ? `<div class="d-cat-row"><span>${esc(t('modal.longContextExtra'))}</span><span class="ds-mono">—</span><span class="ds-mono">${usd(r.longExtraCost, 2)}</span><span class="ds-mono">—</span></div>` : ''}
      </div>
    </div>
    ${noteText ? `<div class="d-note">${esc(noteText)}</div>` : ''}`;

  const summaryMd = [
    `**${r.model}** (${levelLabel(r.level)}, ${r.tools.join(' + ')})`,
    t('modal.mdSpend', { total: usd(r.cost.total, 2), per1m: usd2(per1m), calls: int(r.calls), sessions: int(r.sessions) }),
    t('modal.mdTokens', { total: tok(r.tokens.total), hit: pct(hr, 1), savings: usd(r.savings, 2) }),
    t('modal.mdCategories', { list: visibleCats.map(c => `${c.label} ${usd(r.cost[c.key], 2)}`).join(', ') }),
  ].join('\n');

  const foot = document.getElementById('dFoot')!;
  const canCompare = r.cost.total > 0 && id.startsWith('var:');
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>${esc(t('modal.outputInReasoning'))} <b class="ds-mono">${outTok ? pct(r.tokens.reasoning / outTok, 1) : '0%'}</b></span></span>
    <div class="modal-foot-actions">
      <button class="ds-btn ds-btn--secondary ds-btn--sm" id="dCopyBtn" type="button">${ic('copy')} ${esc(t('modal.copySummary'))}</button>
      ${canCompare ? `<button class="ds-btn ds-btn--primary ds-btn--sm" data-compare="${esc(id)}" type="button">${esc(t('modal.compareVariant'))}</button>` : ''}
    </div>`;
  document.getElementById('dCopyBtn')?.addEventListener('click', () => copyMarkdownSummary(summaryMd));
  showModal();
}

export function openSessionDetail(s: SessionItem, list?: SessionItem[]): void {
  isShortcutsOpen = false;
  store.state.detail = s.id;
  const hr = s.input + s.cacheHit ? s.cacheHit / (s.input + s.cacheHit) : 0;
  const displayCost = s.cost + (s.longExtraCost || 0);
  const per1m = s.tokens ? displayCost / (s.tokens / 1e6) : 0;

  if (list && list.length > 1) {
    const idx = list.findIndex(x => x.id === s.id);
    setModalNav(idx >= 0 ? { count: list.length, index: idx, openAt: i => openSessionDetail(list[i], list) } : null);
  } else {
    setModalNav(null);
  }

  document.getElementById('dTitle')!.textContent = s.title;
  document.getElementById('dSub')!.innerHTML =
    `<span>${esc(s.tool)}</span><span>${esc(s.date)}</span><span>${esc(s.model)} (${esc(levelLabel(s.level))})</span>`;

  document.getElementById('dBody')!.innerHTML = `
    <div class="d-stat-grid d-stat-grid--4">
      <div class="d-stat"><div class="d-stat-k">${esc(t('modal.totalCost'))}</div><div class="d-stat-v">${usd(displayCost, 2)}</div></div>
      <div class="d-stat"><div class="d-stat-k">${esc(t('sessions.colCalls'))}</div><div class="d-stat-v">${int(s.calls)}</div></div>
      <div class="d-stat"><div class="d-stat-k">${esc(t('sessions.colPeakPrompt'))}</div><div class="d-stat-v">${tok(s.maxPrompt)}</div></div>
      <div class="d-stat"><div class="d-stat-k">${esc(t('modal.statCacheHit'))}</div><div class="d-stat-v">${pct(hr, 1)}</div></div>
    </div>
    <div class="d-sec">
      <h4>${esc(t('modal.sessionTokens', { total: tok(s.tokens), per1m: usd2(per1m) }))}</h4>
      <div class="d-stat-grid">
        <div class="d-stat"><div class="d-stat-k">${esc(t('modal.newInput'))}</div><div class="d-stat-v">${tok(s.input)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Cache hit</div><div class="d-stat-v">${tok(s.cacheHit)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Reasoning</div><div class="d-stat-v">${tok(s.reasoning)}</div></div>
        <div class="d-stat"><div class="d-stat-k">Answer</div><div class="d-stat-v">${tok(s.answer)}</div></div>
      </div>
    </div>`;

  const foot = document.getElementById('dFoot')!;
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>${esc(t('modal.billingLabel'))} <b>${esc(s.billing === 'api' ? t('sidebar.billingApi') : t('sidebar.billingSub'))}</b></span></span><button class="ds-btn ds-btn--secondary ds-btn--sm" id="dFootClose" type="button">${esc(t('common.close'))}</button>`;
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
  let chartHTML = `<div class="empty-msg" style="padding:16px">${esc(t('modal.noTurnTimeline'))}</div>`;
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
      <svg class="snowball-svg" id="snowballSvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('modal.ctxGrowthAria'))}">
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
    `<span>${esc(labelSource(s.source))}</span><span>${esc(s.date)}</span>${s.durationSec ? `<span>${esc(fmtDuration(s.durationSec))}</span>` : ''}<span>${int(s.userTurns)} ${esc(t('common.turns'))}</span><span>${int(s.apiCalls)} ${esc(t('common.calls'))}</span><span>${esc(labelEndReason(s.endReason))}</span>`;

  const activitiesHtml =
    s.usageByModelTask && s.usageByModelTask.length > 0
      ? `<div class="d-sec">
          <h4>${esc(t('modal.sessionActivities'))}</h4>
          <div class="ds-table-wrap"><table class="ds-table">
            <thead><tr><th>${esc(t('hermes.colActivity'))}</th><th>${esc(t('sessions.colModel'))}</th><th class="is-num">${esc(t('sessions.colCallsShort'))}</th><th class="is-num">${esc(t('sessions.colCost'))}</th></tr></thead>
            <tbody>${[...s.usageByModelTask]
              .sort((a, b) => b.cost - a.cost)
              .map(
                u =>
                  `<tr><td>${u.task === 'chat' ? `<b>${esc(labelTask(u.task))}</b>` : esc(labelTask(u.task))}</td><td class="ds-mono">${esc(u.model)}</td><td class="is-num">${int(u.calls)}</td><td class="is-num" style="font-weight:600">${usd(u.cost, 2)}</td></tr>`,
              )
              .join('')}</tbody>
          </table></div>
        </div>`
      : '';

  document.getElementById('dBody')!.innerHTML = `
    <div class="d-stat-grid d-stat-grid--4">
      <div class="d-stat"><div class="d-stat-k">${esc(t('modal.totalCost'))}</div><div class="d-stat-v">${usd(s.cost, 2)}</div></div>
      <div class="d-stat"><div class="d-stat-k">${esc(t('hermes.colAmp'))}</div><div class="d-stat-v">${ampHTML}</div></div>
      <div class="d-stat"><div class="d-stat-k">${esc(t('modal.toolVolume'))}</div><div class="d-stat-v">~${tok(Math.round(s.toolPayloadChars / 4))} tok</div></div>
      <div class="d-stat"><div class="d-stat-k">${esc(t('hermes.compactions', { count: '' }).replace(': ', ''))}</div><div class="d-stat-v">${int(s.compactions)}</div></div>
    </div>
    <div class="d-sec">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <h4 style="margin:0">${esc(t('modal.ctxGrowthTitle'))}</h4>
        ${tl.length ? `<span class="scrub-readout" id="snowballReadout">${esc(t('modal.turnsCount', { count: tl.length }))}</span>` : ''}
      </div>
      ${chartHTML}
    </div>
    ${activitiesHtml}
    <div class="d-sec">
      <h4>${esc(t('modal.topInflatingTools'))}</h4>
      ${
        s.topTools.length
          ? `<div class="ds-table-wrap"><table class="ds-table raiox-tools-tbl">
              <thead><tr><th>${esc(t('modal.colTool'))}</th><th class="is-num">${esc(t('sessions.colCallsShort'))}</th><th class="is-num">${esc(t('modal.colErrors'))}</th><th class="is-num">${esc(t('modal.colVolume'))}</th><th class="is-num">${esc(t('modal.colPeak'))}</th></tr></thead>
              <tbody>${s.topTools
                .map(
                  tool =>
                    `<tr><td class="ds-mono"><b>${esc(tool.tool)}</b></td><td class="is-num">${int(tool.calls)}</td><td class="is-num">${tool.errors ? `<span class="ds-badge ${tool.errorRate >= 0.15 ? 'ds-badge--crit' : 'ds-badge--warn'} ds-mono">${pct(tool.errorRate)}</span>` : '<span style="color:var(--text-muted)">0%</span>'}</td><td class="is-num">~${tok(Math.round(tool.chars / 4))} tok</td><td class="is-num">${tok(tool.maxChars)} ch</td></tr>`,
                )
                .join('')}</tbody>
            </table></div>`
          : `<div class="empty-msg" style="padding:16px">${esc(t('modal.noToolsInSession'))}</div>`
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
    const defaultLbl = t('modal.turnsCount', { count: coords.length });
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

  const topToolsStr = s.topTools.slice(0, 3).map(tool => `${tool.tool} (~${tok(Math.round(tool.chars / 4))} tok)`).join(', ');
  const summaryMd = [
    t('modal.mdHermesTitle', { title: s.title, source: labelSource(s.source), date: s.date }),
    t('modal.mdHermesCost', { total: usd(s.cost, 2), cpt: usd2(s.costPerTurn), model: s.model }),
    t('modal.mdHermesAmp', { amp: nf(1).format(s.amplification), calls: int(s.apiCalls), turns: int(s.userTurns), hit: pct(s.cacheHitRate) }),
    t('modal.mdHermesTools', { tokens: tok(Math.round(s.toolPayloadChars / 4)), top: topToolsStr ? ` (${topToolsStr})` : '' }),
  ].join('\n');

  const foot = document.getElementById('dFoot')!;
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>Cache hit <b class="ds-mono">${pct(s.cacheHitRate)}</b></span><span>${esc(t('modal.costPerTurn'))} <b class="ds-mono">${usd2(s.costPerTurn)}</b></span><span>${esc(t('sessions.colModel'))} <b class="ds-mono">${esc(s.model)}</b></span></span>
    <div class="modal-foot-actions">
      <button class="ds-btn ds-btn--secondary ds-btn--sm" id="dCopyBtn" type="button">${ic('copy')} ${esc(t('modal.copySummary'))}</button>
      <button class="ds-btn ds-btn--secondary ds-btn--sm" id="dFootClose" type="button">${esc(t('common.close'))}</button>
    </div>`;
  document.getElementById('dCopyBtn')?.addEventListener('click', () => copyMarkdownSummary(summaryMd));
  document.getElementById('dFootClose')?.addEventListener('click', closeDetail);
  showModal();
}

export function openShortcutsModal(): void {
  isShortcutsOpen = true;
  store.state.detail = null;
  setModalNav(null);

  document.getElementById('dTitle')!.textContent = t('modal.shortcutsTitle');
  document.getElementById('dSub')!.innerHTML = `<span>${esc(t('modal.shortcutsSub'))}</span>`;

  const rows: [string[], string][] = [
    [['1–4'], t('modal.scTabs')],
    [['[', ']'], t('modal.scMonths')],
    [['/'], t('modal.scSearch')],
    [['G'], t('modal.scGroup')],
    [['0'], t('modal.scReset')],
    [['←', '→'], t('modal.scModalNav')],
    [['T'], t('modal.scTheme')],
    [['L'], t('modal.scLang')],
    [['R'], t('modal.scRefresh')],
    [['?'], t('modal.scGuide')],
    [['Esc'], t('modal.scEsc')],
  ];

  document.getElementById('dBody')!.innerHTML = `<div class="kbd-list">${rows
    .map(
      ([keys, desc]) =>
        `<div class="kbd-row"><span>${esc(desc)}</span><span class="kbd-keys">${keys.map(k => `<kbd class="kbd-key">${esc(k)}</kbd>`).join('')}</span></div>`,
    )
    .join('')}</div>`;

  const foot = document.getElementById('dFoot')!;
  foot.hidden = false;
  foot.innerHTML = `<span class="d-foot-meta"><span>${esc(t('modal.shortcutsMobileHint'))}</span></span><button class="ds-btn ds-btn--secondary ds-btn--sm" id="dFootClose" type="button">${esc(t('common.close'))}</button>`;
  document.getElementById('dFootClose')?.addEventListener('click', closeDetail);
  showModal();
}

export function openWhatsNewModal(): void {
  isShortcutsOpen = false;
  isWhatsNewOpen = true;
  store.state.detail = null;
  setModalNav(null);

  const items = getWhatsNewItems(getLocale());
  document.getElementById('dTitle')!.innerHTML = `<span class="ds-badge ds-badge--accent" style="margin-right:8px;vertical-align:middle">v${esc(WHATS_NEW_VERSION)}</span>${esc(t('whatsNew.title'))}`;
  document.getElementById('dSub')!.innerHTML = `<span>${esc(t('whatsNew.subtitle'))}</span>`;
  document.getElementById('dBody')!.innerHTML = `<div class="wn-list">${items
    .map(
      item => `<div class="wn-item">
        <span class="wn-dot" aria-hidden="true"></span>
        <div class="wn-item-body"><b>${esc(item.title)}</b><span>${esc(item.desc)}</span></div>
      </div>`,
    )
    .join('')}</div>`;

  const foot = document.getElementById('dFoot')!;
  foot.hidden = false;
  foot.innerHTML = `<a class="wn-release-link" href="${esc(WHATS_NEW_RELEASE_URL)}" target="_blank" rel="noopener noreferrer">${esc(t('whatsNew.releaseNotesLink'))} ↗</a>
    <button class="ds-btn ds-btn--primary ds-btn--sm" id="dFootClose" type="button">${esc(t('whatsNew.dismiss'))}</button>`;
  document.getElementById('dFootClose')?.addEventListener('click', closeDetail);
  showModal();
}

export function maybeOpenWhatsNew(isDemo: boolean): void {
  if (isDemo) return;
  try {
    if (localStorage.getItem(WHATS_NEW_STORAGE_KEY) === WHATS_NEW_VERSION) return;
  } catch {
    return;
  }
  openWhatsNewModal();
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
    isEnabled: isCompactLayout,
  });

  attachModalSwipe(
    modal,
    () => navigateModal(-1),
    () => navigateModal(1),
  );
}
