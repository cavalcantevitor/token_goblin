import {
  esc,
  fmtDuration,
  fmtHour,
  ic,
  infoTipBtn,
  int,
  labelSource,
  labelTask,
  nf,
  pct,
  providerLogo,
  tok,
  usd,
  usd2,
} from '../core/format';
import { t } from '../i18n';
import { store } from '../state/store';
import { syncTableScrollFades } from '../ui/layout';
import { attachScrubber } from '../ui/tooltip';

const HOUR_TICKS = new Set([0, 3, 6, 9, 12, 15, 18, 21, 23]);

export function renderHermes(): void {
  const view = store.hermesView();
  if (!view) return;

  const { isFiltered, filteredSessions, totals, systemPrompt, chatCacheHitRate, cronCacheHitRate, models, tasks, sources, tools, hourly } = view;

  const avgAmp = totals.userTurns ? totals.apiCalls / totals.userTurns : 0;
  const ampTip = infoTipBtn(t('hermes.ampTipTitle'), t('hermes.ampTipBody'), t('hermes.ampTipAria'));
  const spTip = infoTipBtn(t('hermes.spTipTitle'), t('hermes.spTipBody'), t('hermes.spTipAria'));

  const chatShare = totals.totalCost > 0 ? totals.chatCost / totals.totalCost : 1;
  const bgShare = totals.totalCost > 0 ? totals.backgroundCost / totals.totalCost : 0;

  document.getElementById('hermesKpis')!.innerHTML = `
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">${esc(isFiltered ? t('hermes.filteredSpend') : t('hermes.totalApiSpend'))}</span></div>
      <div class="kpi-val">${usd(totals.totalCost, 2)}</div>
      <div class="kpi-sub kpi-sub-row"><span>${esc(t('hermes.chat'))} ${usd(totals.chatCost, 2)} (${pct(chatShare)})</span><span>${esc(t('hermes.background'))} ${usd(totals.backgroundCost, 2)} (${pct(bgShare)})</span></div>
    </div>
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">${esc(t('hermes.avgAmp'))} ${ampTip}</span></div>
      <div class="kpi-val">${nf(2).format(avgAmp)}×</div>
      <div class="kpi-sub kpi-sub-row"><span>${int(totals.apiCalls)} ${esc(t('common.calls'))}</span><span>${int(totals.userTurns)} ${esc(t('common.turns'))}</span><span>${int(totals.toolCalls)} ${esc(t('common.tools'))}</span></div>
    </div>
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">${esc(t('hermes.sysPromptWeight'))} ${spTip}</span></div>
      <div class="kpi-val">~${tok(systemPrompt.avgTokens)} <span style="font-size:13px;color:var(--text-muted)">tok</span></div>
      <div class="kpi-sub kpi-sub-row"><span>${esc(t('hermes.peak', { val: tok(systemPrompt.maxTokens) }))}</span><span>${esc(t('hermes.versions', { count: int(systemPrompt.versions) }))}</span></div>
    </div>
    <div class="ds-card">
      <div class="kpi-head"><span class="kpi-label">${esc(t('hermes.cacheChatVsCron'))}</span></div>
      <div class="kpi-val">${pct(chatCacheHitRate)} <span style="font-size:14px;color:var(--text-muted)">vs ${pct(cronCacheHitRate)}</span></div>
      <div class="kpi-sub kpi-sub-row"><span>${esc(t('hermes.compactions', { count: int(totals.compactions) }))}</span><span>${esc(t('hermes.perTurn', { val: usd2(totals.userTurns ? totals.chatCost / totals.userTurns : 0) }))}</span></div>
    </div>`;

  const emptyHermes = `<div class="empty-action"><span>${esc(t('hermes.emptyHermes'))}</span><button class="ds-btn ds-btn--secondary ds-btn--sm" type="button" data-clear-filters="1">${esc(t('common.resetFilters'))}</button></div>`;

  const renderAmpCell = (amp: number) => {
    if (!amp) return '<span style="color:var(--text-muted)">—</span>';
    if (amp >= 8) return `<span class="ds-badge ds-badge--crit ds-mono">${nf(1).format(amp)}×</span>`;
    if (amp >= 4) return `<span class="ds-badge ds-badge--warn ds-mono">${nf(1).format(amp)}×</span>`;
    return `<span class="ds-mono">${nf(1).format(amp)}×</span>`;
  };

  const renderErrCell = (rate: number, calls: number) => {
    if (!calls) return '<span style="color:var(--text-muted)">—</span>';
    if (rate >= 0.15) return `<span class="ds-badge ds-badge--crit ds-mono">${pct(rate, 1)}</span>`;
    if (rate >= 0.05) return `<span class="ds-badge ds-badge--warn ds-mono">${pct(rate, 1)}</span>`;
    return `<span style="color:var(--text-muted)">${pct(rate, 1)}</span>`;
  };

  // Model behavior & cost
  const isolatedModel = store.state.hermesModels.size === 1 ? [...store.state.hermesModels][0] : null;
  document.getElementById('hermesModelsBody')!.innerHTML = models.length
    ? models
        .map(m => {
          const chatPct = m.totalCost > 0 ? (m.chatCost / m.totalCost) * 100 : 100;
          const bgPct = Math.max(0, 100 - chatPct);
          const isIso = isolatedModel === m.model;
          const splitTip = `${m.model}|${t('hermes.chat')} ${usd(m.chatCost, 2)} (${pct(chatPct / 100)}) — ${t('hermes.background')} ${usd(m.backgroundCost, 2)} (${pct(bgPct / 100)})`;
          return `<tr class="clickable-row hmodel-row ${isIso ? 'is-active' : ''}" data-hermes-model="${esc(m.model)}">
            <td><span class="model-cell">${providerLogo(m.provider)}<span>${esc(m.model)}</span></span></td>
            <td class="is-num">${int(m.sessions)}</td>
            <td class="is-num">${m.userTurns ? int(m.userTurns) : '—'}</td>
            <td class="is-num">${renderAmpCell(m.amplification)}</td>
            <td class="is-num">${m.userTurns ? nf(1).format(m.toolsPerTurn) : '—'}</td>
            <td class="is-num">${renderErrCell(m.toolErrorRate, m.toolCalls)}</td>
            <td class="is-num">${pct(m.cacheHitRate, 1)}</td>
            <td class="is-num">${m.userTurns ? usd2(m.costPerTurn) : '—'}</td>
            <td class="is-num">${m.costPer1m ? usd2(m.costPer1m) : '—'}</td>
            <td class="hmodel-bar-cell" data-tip="${esc(splitTip)}"><div class="hmodel-split"><div class="hmodel-split-chat" style="width:${chatPct.toFixed(1)}%"></div><div class="hmodel-split-bg" style="width:${bgPct.toFixed(1)}%"></div></div></td>
            <td class="is-num" style="font-weight:600">${usd(m.totalCost, 2)}</td>
            <td class="col-cue"><span class="row-cue" aria-hidden="true">${ic('chev-right')}</span></td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="12" class="empty-msg">${emptyHermes}</td></tr>`;

  document.getElementById('hermesModelsMobCards')!.innerHTML = models.length
    ? models
        .map(m => {
          const isIso = isolatedModel === m.model;
          const chatPct = m.totalCost > 0 ? (m.chatCost / m.totalCost) * 100 : 100;
          const bgPct = Math.max(0, 100 - chatPct);
          return `<button class="mob-card ${isIso ? 'is-active' : ''}" data-hermes-model="${esc(m.model)}" type="button">
            <div class="mob-card-top">
              <span class="mob-card-title model-cell">${providerLogo(m.provider)}<span>${esc(m.model)}</span></span>
              <span class="mob-card-cost">${usd(m.totalCost, 2)}</span>
            </div>
            <div class="hmodel-split hmodel-split--mob"><div class="hmodel-split-chat" style="width:${chatPct.toFixed(1)}%"></div><div class="hmodel-split-bg" style="width:${bgPct.toFixed(1)}%"></div></div>
            <div class="mob-card-meta">
              <span class="ds-mono">${int(m.sessions)} ${esc(t('common.sessionsShort'))}</span>
              ${renderAmpCell(m.amplification)}
              <span class="ds-mono">cache ${pct(m.cacheHitRate, 1)}</span>
              ${m.toolCalls ? `<span class="ds-mono">${esc(t('hermes.colToolErr'))} ${renderErrCell(m.toolErrorRate, m.toolCalls)}</span>` : ''}
            </div>
          </button>`;
        })
        .join('')
    : `<div class="empty-msg">${emptyHermes}</div>`;

  // Spend by activity (with models per task)
  const taskTip = infoTipBtn(t('hermes.spendByActivity'), t('hermes.spendByActivityTipBody'), t('hermes.spendByActivityTipAria'));
  const taskBarSegs = tasks
    .map(task => {
      if (task.share <= 0) return '';
      const bg = task.task === 'chat' ? 'var(--c-cacheHit)' : task.task === 'background_review' ? 'var(--c-answer)' : 'var(--c-reasoning)';
      const lbl = task.share >= 0.12 ? `${task.task === 'chat' ? t('hermes.chat') + ' ' : ''}${pct(task.share)}` : '';
      return `<div class="s" style="flex:${(task.share * 100).toFixed(2)};background:${bg}" data-tip="${esc(labelTask(task.task) + '|' + usd(task.cost, 2) + ' — ' + int(task.calls) + ' ' + t('common.callsShort'))}">${lbl}</div>`;
    })
    .join('');

  const renderModelChips = (mods: string[]) => {
    if (!mods.length) return '<span style="color:var(--text-muted)">—</span>';
    const shown = mods.slice(0, 2);
    const extra = mods.length - shown.length;
    return `<span class="task-models">${shown.map(m => `<span class="task-model-chip">${esc(m)}</span>`).join('')}${extra > 0 ? `<span class="task-model-chip">+${extra}</span>` : ''}</span>`;
  };

  document.getElementById('hermesTasksCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:12px">
      <div>
        <h2 class="ds-card-title">${esc(t('hermes.spendByActivity'))} ${taskTip}</h2>
      </div>
    </div>
    ${
      tasks.length
        ? `<div class="stack" style="margin-bottom:14px">${taskBarSegs}</div>
          <div class="ds-table-wrap desktop-table-only">
            <table class="ds-table">
              <thead><tr><th>${esc(t('hermes.colActivity'))}</th><th>${esc(t('hermes.colModels'))}</th><th class="is-num">${esc(t('sessions.colCallsShort'))}</th><th class="is-num">${esc(t('hermes.colBillPct'))}</th><th class="is-num">${esc(t('sessions.colCost'))}</th></tr></thead>
              <tbody>${tasks
                .map(
                  task => `<tr>
                    <td>${task.task === 'chat' ? `<b>${esc(labelTask(task.task))}</b>` : esc(labelTask(task.task))}</td>
                    <td>${renderModelChips(task.models)}</td>
                    <td class="is-num">${int(task.calls)}</td>
                    <td class="is-num">${pct(task.share, 1)}</td>
                    <td class="is-num" style="font-weight:600">${usd(task.cost, 2)}</td>
                  </tr>`,
                )
                .join('')}</tbody>
            </table>
          </div>
          <div class="mob-cards">${tasks
            .map(
              task => `<div class="mob-card">
                <div class="mob-card-top"><span class="mob-card-title">${esc(labelTask(task.task))}</span><span class="mob-card-cost">${usd(task.cost, 2)}</span></div>
                <div class="mob-card-meta"><span>${renderModelChips(task.models)}</span><span class="ds-mono">${int(task.calls)} ${esc(t('sessions.colCallsShort'))}</span><span class="ds-mono">${pct(task.share, 1)}</span></div>
              </div>`,
            )
            .join('')}</div>`
        : `<div class="empty-msg">${emptyHermes}</div>`
    }`;

  // Usage by hour — Real 24h Chronological Axis (00–23) + Quiet Zone + Live Scrubbing
  const byHour = Array.from({ length: 24 }, (_, hr) => {
    const found = hourly.find(x => x.hour === hr);
    return { hour: hr, cost: found?.cost || 0, sessions: found?.sessions || 0 };
  });
  const activeHours = byHour.filter(h => h.cost > 0 || h.sessions > 0);
  const maxHrCost = Math.max(...byHour.map(h => h.cost), 1e-6);
  const totHrCost = byHour.reduce((s, h) => s + h.cost, 0) || 1;
  const peakHr = activeHours.length ? activeHours.reduce((best, h) => (h.cost > best.cost ? h : best), activeHours[0]) : null;

  let qStart = -1;
  let qLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let hr = 0; hr < 24; hr++) {
    if (byHour[hr].cost === 0 && byHour[hr].sessions === 0) {
      if (curStart === -1) curStart = hr;
      curLen += 1;
      if (curLen > qLen) {
        qStart = curStart;
        qLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  const hasQuietBand = qStart >= 0 && qLen >= 3;
  const quietLabel = hasQuietBand
    ? t('hermes.inactiveRange', { start: fmtHour(qStart), end: fmtHour(qStart + qLen - 1) })
    : t('hermes.axis24h');

  let bestWinStart = 13;
  let bestWinCost = 0;
  for (let start = 0; start < 24; start++) {
    let sum = 0;
    for (let k = 0; k < 6; k++) sum += byHour[(start + k) % 24].cost;
    if (sum > bestWinCost) {
      bestWinCost = sum;
      bestWinStart = start;
    }
  }
  const bestWinEnd = (bestWinStart + 5) % 24;
  const offHoursCost = byHour.filter(h => h.hour <= 8 || h.hour >= 22).reduce((s, h) => s + h.cost, 0);
  const offHoursSess = byHour.filter(h => h.hour <= 8 || h.hour >= 22).reduce((s, h) => s + h.sessions, 0);

  const hrTip = infoTipBtn(t('hermes.usageByHour'), t('hermes.usageByHourTipBody'), t('hermes.usageByHourTipAria'));
  const quietBandHtml = hasQuietBand
    ? `<div class="quiet-band" style="left:${((qStart / 24) * 100).toFixed(2)}%;width:${((qLen / 24) * 100).toFixed(2)}%" aria-hidden="true"></div>`
    : '';

  document.getElementById('hermesHourlyCard')!.innerHTML = `
    <div class="ds-card-head" style="margin-bottom:8px">
      <div>
        <h2 class="ds-card-title">${esc(t('hermes.usageByHour'))} ${hrTip}</h2>
      </div>
      <span class="scrub-readout" id="hourlyScrubReadout">${esc(quietLabel)}</span>
    </div>
    ${
      activeHours.length
        ? `<div class="hourly-chart-wrap">
            <div class="hourly-guides" aria-hidden="true">
              <div class="hourly-guide"></div>
              <div class="hourly-guide"><span>${usd(maxHrCost / 2, 2)}</span></div>
            </div>
            ${quietBandHtml}
            <div class="hourly-bars hourly-bars--24" id="hourlyBars24">${byHour
              .map(h => {
                const isPeak = peakHr && h.hour === peakHr.hour;
                const isActive = h.cost > 0 || h.sessions > 0;
                const showTick = HOUR_TICKS.has(h.hour);
                const hh = String(h.hour).padStart(2, '0');
                const hLbl = fmtHour(h.hour);
                const tip = isActive
                  ? `${hLbl}|${usd(h.cost, 2)} — ${int(h.sessions)} ${h.sessions === 1 ? t('hermes.sessionOne') : t('hermes.sessionMany')}`
                  : `${hLbl}|${t('hermes.noSessionsRecorded')}`;
                return `<div class="hbar-col hbar-col--24 ${isPeak ? 'is-peak' : ''}" data-hour="${h.hour}" data-tip="${esc(tip)}">
                  ${isPeak ? `<span class="hbar-peak-val">${usd(h.cost, 2)}</span>` : ''}
                  ${isActive ? `<div class="hbar hbar--24" style="height:${Math.max(5, (h.cost / maxHrCost) * 78).toFixed(1)}%"></div>` : '<div class="hbar--empty"></div>'}
                  <span class="hbar-lbl ${showTick ? 'hbar-lbl--tick' : 'hbar-lbl--muted'}">${hh}</span>
                </div>`;
              })
              .join('')}</div>
          </div>
          <div class="hourly-stats">
            <div class="hourly-stat">
              <div class="hourly-stat-k">${esc(t('hermes.peakHour'))}</div>
              <div class="hourly-stat-v">${peakHr ? fmtHour(peakHr.hour) : '—'}</div>
              <div class="hourly-stat-s">${peakHr ? `${usd(peakHr.cost, 2)} (${int(peakHr.sessions)} ${esc(t('common.sessionsShort'))})` : '—'}</div>
            </div>
            <div class="hourly-stat">
              <div class="hourly-stat-k">${esc(t('hermes.mostActiveWindow'))}</div>
              <div class="hourly-stat-v">${fmtHour(bestWinStart)}–${fmtHour(bestWinEnd)}</div>
              <div class="hourly-stat-s">${esc(t('hermes.ofSpend', { pct: pct(bestWinCost / totHrCost) }))}</div>
            </div>
            <div class="hourly-stat">
              <div class="hourly-stat-k">${esc(t('hermes.overnight'))}</div>
              <div class="hourly-stat-v">${usd(offHoursCost, 2)}</div>
              <div class="hourly-stat-s">${esc(t('hermes.overnightSub', { count: int(offHoursSess) }))}</div>
            </div>
          </div>`
        : `<div class="empty-msg">${esc(t('hermes.noHourlyData'))}</div>`
    }`;

  const bars24 = document.getElementById('hourlyBars24');
  const readout = document.getElementById('hourlyScrubReadout');
  if (bars24 && readout) {
    attachScrubber(
      bars24,
      '.hbar-col',
      (idx, el) => {
        bars24.querySelectorAll('.hbar-col.is-scrub').forEach(x => x.classList.remove('is-scrub'));
        el.classList.add('is-scrub');
        const h = byHour[idx];
        const hLbl = fmtHour(h.hour);
        readout.classList.add('is-live');
        readout.textContent =
          h.cost > 0 || h.sessions > 0
            ? `${hLbl} — ${usd(h.cost, 2)} (${int(h.sessions)} ${t('common.sessionsShort')})`
            : `${hLbl} — ${t('hermes.noSessionsShort')}`;
      },
      () => {
        bars24.querySelectorAll('.hbar-col.is-scrub').forEach(x => x.classList.remove('is-scrub'));
        readout.classList.remove('is-live');
        readout.textContent = quietLabel;
      },
    );
  }

  // Execution by source (with Avg duration)
  document.getElementById('hermesSourceBody')!.innerHTML = sources.length
    ? sources
        .map(s => `<tr>
          <td><b>${esc(labelSource(s.source))}</b></td>
          <td class="is-num">${int(s.sessions)}</td>
          <td class="is-num">${esc(fmtDuration(s.avgDurationSec))}</td>
          <td class="is-num">${int(s.userTurns)}</td>
          <td class="is-num">${int(s.apiCalls)}</td>
          <td class="is-num">${int(s.toolCalls)}</td>
          <td class="is-num">${renderAmpCell(s.amplification)}</td>
          <td class="is-num" style="font-weight:600">${pct(s.cacheHitRate, 1)}</td>
          <td class="is-num" style="font-weight:600">${usd(s.cost, 2)}</td>
        </tr>`)
        .join('')
    : `<tr><td colspan="9" class="empty-msg">${emptyHermes}</td></tr>`;

  document.getElementById('hermesSourceMobCards')!.innerHTML = sources.length
    ? sources
        .map(
          s => `<div class="mob-card" style="cursor:default">
            <div class="mob-card-top"><span class="mob-card-title">${esc(labelSource(s.source))}</span><span class="mob-card-cost">${usd(s.cost, 2)}</span></div>
            <div class="mob-card-meta">
              <span class="ds-mono">${int(s.sessions)} ${esc(t('common.sessionsShort'))}</span>
              ${s.avgDurationSec ? `<span class="ds-mono">${esc(fmtDuration(s.avgDurationSec))}</span>` : ''}
              ${renderAmpCell(s.amplification)}
              <span class="ds-mono">cache ${pct(s.cacheHitRate, 1)}</span>
            </div>
          </div>`,
        )
        .join('')
    : `<div class="empty-msg">${emptyHermes}</div>`;

  // Amplification by session (with Model & Duration)
  const sortedSess = [...filteredSessions].sort((a, b) =>
    store.state.hermesSessSort === 'amp'
      ? b.amplification - a.amplification
      : store.state.hermesSessSort === 'cpt'
        ? b.costPerTurn - a.costPerTurn
        : store.state.hermesSessSort === 'payload'
          ? b.toolPayloadChars - a.toolPayloadChars
          : store.state.hermesSessSort === 'date'
            ? b.date.localeCompare(a.date)
            : b.cost - a.cost,
  );

  const showAllBtn = document.getElementById('hermesShowAllBtn')!;
  if (sortedSess.length > 10) {
    showAllBtn.hidden = false;
    showAllBtn.textContent = store.state.hermesShowAll
      ? t('common.showTop10')
      : t('common.showAllCount', { count: sortedSess.length });
  } else {
    showAllBtn.hidden = true;
  }
  const visibleSess = store.state.hermesShowAll ? sortedSess : sortedSess.slice(0, 10);

  document.getElementById('hermesSessBody')!.innerHTML = visibleSess.length
    ? visibleSess
        .map(
          s => `<tr class="clickable-row" data-hermes-sess="${esc(s.id)}">
            <td class="ds-mono" style="color:var(--text-muted)">${esc(s.date)}</td>
            <td class="trunc" title="${esc(s.title)}"><b>${esc(s.title)}</b></td>
            <td class="ds-mono" style="color:var(--text-secondary)">${esc(s.model)}</td>
            <td style="color:var(--text-secondary)">${esc(labelSource(s.source))}</td>
            <td class="is-num">${esc(fmtDuration(s.durationSec || 0))}</td>
            <td class="is-num">${int(s.userTurns)}</td>
            <td class="is-num">${renderAmpCell(s.amplification)}</td>
            <td class="is-num">${pct(s.cacheHitRate)}</td>
            <td class="is-num">${usd2(s.costPerTurn)}</td>
            <td class="is-num" style="font-weight:600">${usd(s.cost, 2)}</td>
            <td class="col-cue"><span class="row-cue" aria-hidden="true">${ic('chev-right')}</span></td>
          </tr>`,
        )
        .join('')
    : `<tr><td colspan="11" class="empty-msg">${emptyHermes}</td></tr>`;

  document.getElementById('hermesSessMobCards')!.innerHTML = visibleSess.length
    ? visibleSess
        .map(
          s => `<button class="mob-card" data-hermes-sess="${esc(s.id)}" type="button">
            <div class="mob-card-top">
              <span class="mob-card-title">${esc(s.title)}</span>
              <span class="mob-card-cost">${usd(s.cost, 2)}</span>
            </div>
            <div class="mob-card-meta">
              <span class="ds-mono">${esc(s.model)}</span>
              <span>${esc(labelSource(s.source))}</span>
              ${s.durationSec ? `<span class="ds-mono">${esc(fmtDuration(s.durationSec))}</span>` : ''}
              ${renderAmpCell(s.amplification)}
              <span>${pct(s.cacheHitRate)} cache</span>
            </div>
          </button>`,
        )
        .join('')
    : `<div class="empty-msg">${emptyHermes}</div>`;

  // Volume by tool (reactive to all Hermes filters!)
  const allTools = [...tools].sort((a, b) =>
    store.state.hermesToolSort === 'avg'
      ? b.avgChars - a.avgChars
      : store.state.hermesToolSort === 'err'
        ? b.errorRate - a.errorRate || b.errorCount - a.errorCount
        : b.totalChars - a.totalChars,
  );
  const toolsBtn = document.getElementById('hermesToolsShowAllBtn')!;
  if (allTools.length > 10) {
    toolsBtn.hidden = false;
    toolsBtn.textContent = store.state.hermesToolsShowAll
      ? t('common.showTop10')
      : t('common.showAllCount', { count: allTools.length });
  } else {
    toolsBtn.hidden = true;
  }
  const visTools = store.state.hermesToolsShowAll ? allTools : allTools.slice(0, 10);
  const valOfTool = (x: (typeof visTools)[number]) =>
    store.state.hermesToolSort === 'avg' ? x.avgChars : store.state.hermesToolSort === 'err' ? x.errorRate : x.totalChars;
  const maxT = Math.max(...visTools.map(valOfTool), 1e-6);

  document.getElementById('hermesToolBox')!.innerHTML = visTools.length
    ? visTools
        .map(x => {
          const val = valOfTool(x);
          const w = (val / maxT) * 100;
          const errBadge =
            x.errorCount > 0 && x.errorRate >= 0.05
              ? `<span class="ds-badge ${x.errorRate >= 0.15 ? 'ds-badge--crit' : 'ds-badge--warn'} ds-mono" style="height:18px;font-size:10px;padding:0 5px">${esc(t('hermes.errBadge', { pct: pct(x.errorRate) }))}</span>`
              : '';
          const tipStr = `${x.tool}|${t('hermes.toolTip', { total: tok(x.estTokens), avg: tok(x.estAvgTokens), errors: int(x.errorCount), rate: pct(x.errorRate, 1) })}`;
          return `<div class="rgrid" style="padding:7px 0;border-top:1px solid var(--border-subtle)" data-tip="${esc(tipStr)}">
            <div class="rname"><span class="m ds-mono">${esc(x.tool)}</span><span class="meta"><span>${int(x.calls)} ${esc(t('common.callsShort'))}</span><span>${esc(t('hermes.peakChars', { val: tok(Math.round(x.maxChars / 4)) }))}</span>${errBadge}</span></div>
            <div class="rtrack"><div class="rfill" style="width:${w.toFixed(2)}%"><div class="s ${store.state.hermesToolSort === 'err' ? 'c-answer' : 'c-input'}" style="flex:1"></div></div></div>
            <div class="rval"><div class="v">${store.state.hermesToolSort === 'err' ? pct(x.errorRate, 1) : '~' + tok(store.state.hermesToolSort === 'avg' ? x.estAvgTokens : x.estTokens) + ' tok'}</div><div class="d">${store.state.hermesToolSort === 'err' ? esc(t('hermes.errorsOf', { errors: int(x.errorCount), calls: int(x.calls) })) : esc(t('hermes.avgTokPerCall', { val: tok(x.estAvgTokens) }))}</div></div>
          </div>`;
        })
        .join('') +
      `<div class="card-foot"><span>${esc(t('hermes.showingTools', { shown: visTools.length, total: allTools.length }))}</span><span>${esc(t('hermes.estTokensPerChar'))}</span></div>`
    : `<div class="empty-msg">${emptyHermes}</div>`;
  requestAnimationFrame(syncTableScrollFades);
}
