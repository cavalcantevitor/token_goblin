import type {
  HermesAuditV2,
  HermesModelTaskUsage,
  HermesSessionDetail,
  HermesToolRow,
  PeriodPreset,
} from '../types/payload';
import { providerOf } from './format';
import { periodMatch, type PeriodContext } from './metrics';

export interface HermesFilterCriteria {
  models: Set<string>;
  periodPreset: PeriodPreset | null;
  periodMonths: Set<string>;
  sources: Set<string>;
  tasks: Set<string>;
  minAmp: number;
}

export interface HermesModelRow {
  model: string;
  provider: string;
  sessions: number;
  userTurns: number;
  apiCalls: number;
  toolCalls: number;
  toolErrors: number;
  toolErrorRate: number;
  amplification: number;
  toolsPerTurn: number;
  cacheHitRate: number;
  costPerTurn: number;
  costPer1m: number;
  chatCost: number;
  backgroundCost: number;
  totalCost: number;
}

export interface HermesSourceAgg {
  source: string;
  sessions: number;
  avgDurationSec: number;
  userTurns: number;
  apiCalls: number;
  toolCalls: number;
  amplification: number;
  cacheHitRate: number;
  cost: number;
  input: number;
  cacheHit: number;
}

export interface HermesTaskAgg {
  task: string;
  calls: number;
  models: string[];
  cost: number;
  share: number;
}

export interface HermesComputedView {
  isFiltered: boolean;
  filteredSessions: HermesSessionDetail[];
  totals: {
    chatCost: number;
    backgroundCost: number;
    totalCost: number;
    sessions: number;
    userTurns: number;
    apiCalls: number;
    toolCalls: number;
    compactions: number;
  };
  systemPrompt: {
    avgTokens: number;
    maxTokens: number;
    versions: number;
  };
  chatCacheHitRate: number;
  cronCacheHitRate: number;
  models: HermesModelRow[];
  tasks: HermesTaskAgg[];
  sources: HermesSourceAgg[];
  tools: HermesToolRow[];
  hourly: { hour: number; sessions: number; cost: number }[];
}

export function sessionUsageRows(s: HermesSessionDetail): HermesModelTaskUsage[] {
  if (s.usageByModelTask && s.usageByModelTask.length > 0) return s.usageByModelTask;
  const inp = s.input ?? 0;
  const cr = s.cacheHit ?? 0;
  const cw = s.cacheWrite ?? 0;
  const reas = s.reasoning ?? 0;
  const ans = s.answer ?? 0;
  return [
    {
      model: s.model,
      task: 'chat',
      calls: Math.max(1, s.apiCalls),
      input: inp,
      cacheHit: cr,
      cacheWrite: cw,
      reasoning: reas,
      answer: ans,
      cost: s.cost,
    },
  ];
}

export function extractHermesCatalog(H: HermesAuditV2 | undefined) {
  if (!H) {
    return {
      allModels: [] as string[],
      modelTotal: {} as Record<string, number>,
      allMonths: [] as string[],
      allYears: [] as string[],
      monthTotal: {} as Record<string, number>,
      anchorDate: null as string | null,
      allSources: [] as string[],
      allTasks: [] as string[],
    };
  }

  const modelTotal: Record<string, number> = {};
  const monthTotal: Record<string, number> = {};
  const sourceSet = new Set<string>();
  const taskSet = new Set<string>();
  const dates: string[] = [];

  for (const s of H.sessions || []) {
    const m = s.month || (s.date ? s.date.slice(0, 7) : '');
    if (s.date && s.date.length === 10) dates.push(s.date);
    if (s.source) sourceSet.add(s.source);
    const rows = sessionUsageRows(s);
    let sessCost = 0;
    for (const u of rows) {
      modelTotal[u.model] = (modelTotal[u.model] || 0) + u.cost;
      taskSet.add(u.task || 'chat');
      sessCost += u.cost;
    }
    if (m) monthTotal[m] = (monthTotal[m] || 0) + (sessCost || s.cost);
  }

  for (const src of H.sources || []) {
    if (src.source) sourceSet.add(src.source);
  }
  for (const tk of H.tasks || []) {
    if (tk.task) taskSet.add(tk.task);
    for (const mod of tk.models || []) {
      if (!(mod in modelTotal)) modelTotal[mod] = 0;
    }
  }

  const allModels = Object.keys(modelTotal).sort((a, b) => modelTotal[b] - modelTotal[a] || a.localeCompare(b));
  const allMonths = Object.keys(monthTotal).sort();
  const allYears = [...new Set(allMonths.map(m => m.slice(0, 4)))].sort().reverse();
  dates.sort();
  const anchorDate = dates.length ? dates[dates.length - 1] : null;
  const allSources = [...sourceSet].sort((a, b) => a.localeCompare(b));
  const taskOrder = ['chat', 'background_review', 'approval', 'side_question', 'title_generation'];
  const allTasks = [...taskSet].sort((a, b) => {
    const ia = taskOrder.indexOf(a);
    const ib = taskOrder.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b);
  });

  return { allModels, modelTotal, allMonths, allYears, monthTotal, anchorDate, allSources, allTasks };
}

export function computeHermesView(
  H: HermesAuditV2,
  criteria: HermesFilterCriteria,
  ctx: PeriodContext,
  catalog: { allModels: string[]; allSources: string[]; allTasks: string[] },
): HermesComputedView {
  const isFiltered =
    criteria.models.size !== catalog.allModels.length ||
    criteria.periodPreset !== 'all' ||
    criteria.sources.size !== catalog.allSources.length ||
    criteria.tasks.size !== catalog.allTasks.length ||
    criteria.minAmp > 0;

  const hasGranularUsage = (H.sessions || []).some(s => Array.isArray(s.usageByModelTask) && s.usageByModelTask.length > 0);
  const hasGranularHours = (H.sessions || []).some(s => typeof s.hour === 'number');
  const hasGranularTools = (H.sessions || []).some(s => Array.isArray(s.tools) && s.tools.length > 0);

  const filteredSessions: HermesSessionDetail[] = [];

  // Per-model accumulator
  const modelMap = new Map<
    string,
    {
      sessions: Set<string>;
      userTurns: number;
      apiCalls: number;
      chatCalls: number;
      toolCalls: number;
      toolErrors: number;
      input: number;
      cacheHit: number;
      totalTokens: number;
      chatCost: number;
      backgroundCost: number;
    }
  >();
  const ensureModel = (m: string) => {
    let entry = modelMap.get(m);
    if (!entry) {
      entry = {
        sessions: new Set(),
        userTurns: 0,
        apiCalls: 0,
        chatCalls: 0,
        toolCalls: 0,
        toolErrors: 0,
        input: 0,
        cacheHit: 0,
        totalTokens: 0,
        chatCost: 0,
        backgroundCost: 0,
      };
      modelMap.set(m, entry);
    }
    return entry;
  };

  // Per-task accumulator
  const taskMap = new Map<string, { calls: number; models: Set<string>; cost: number }>();

  // Per-source accumulator
  const srcMap = new Map<
    string,
    {
      sessions: number;
      durSum: number;
      durCount: number;
      userTurns: number;
      apiCalls: number;
      toolCalls: number;
      input: number;
      cacheHit: number;
      cost: number;
    }
  >();

  // Per-tool accumulator
  const toolMap = new Map<string, { calls: number; totalChars: number; maxChars: number; errors: number }>();

  // Per-hour accumulator
  const hourMap = new Map<number, { sessions: number; cost: number }>();

  let chatCost = 0;
  let backgroundCost = 0;
  let totalTurns = 0;
  let totalCalls = 0;
  let totalTools = 0;
  let totalCompactions = 0;
  const spList: number[] = [];

  for (const s of H.sessions || []) {
    const month = s.month || (s.date ? s.date.slice(0, 7) : '');
    if (!criteria.sources.has(s.source)) continue;
    if (s.amplification < criteria.minAmp) continue;
    if (!periodMatch(month, s.date, criteria.periodPreset, criteria.periodMonths, ctx)) continue;

    const uRows = sessionUsageRows(s);
    const matchingUsage = uRows.filter(u => criteria.models.has(u.model) && criteria.tasks.has(u.task || 'chat'));
    if (matchingUsage.length === 0) continue;

    filteredSessions.push(s);

    const primaryMatches = criteria.models.has(s.model) && criteria.tasks.has('chat');
    const sessMatchedCost = matchingUsage.reduce((acc, u) => acc + u.cost, 0);
    const sessMatchedChat = matchingUsage.filter(u => (u.task || 'chat') === 'chat').reduce((acc, u) => acc + u.cost, 0);
    const sessMatchedBg = sessMatchedCost - sessMatchedChat;

    chatCost += sessMatchedChat;
    backgroundCost += sessMatchedBg;

    if (primaryMatches) {
      totalTurns += s.userTurns;
      totalCalls += s.apiCalls;
      totalTools += s.toolCalls;
      totalCompactions += s.compactions;
      if (typeof s.systemPromptTokens === 'number' && s.systemPromptTokens > 0) {
        spList.push(s.systemPromptTokens);
      }

      // Attribute session-level turns, tools & tool errors to session's primary model
      const pm = ensureModel(s.model);
      pm.sessions.add(s.id);
      pm.userTurns += s.userTurns;
      pm.toolCalls += s.toolCalls;
      const sTools = s.tools && s.tools.length ? s.tools : s.topTools || [];
      for (const tl of sTools) {
        pm.toolErrors += tl.errors || 0;
        const tm = toolMap.get(tl.tool) || { calls: 0, totalChars: 0, maxChars: 0, errors: 0 };
        tm.calls += tl.calls;
        tm.totalChars += tl.chars;
        tm.maxChars = Math.max(tm.maxChars, tl.maxChars);
        tm.errors += tl.errors;
        toolMap.set(tl.tool, tm);
      }
    }

    // Usage rows → model & task accumulators
    let sessInp = 0;
    let sessCr = 0;
    for (const u of matchingUsage) {
      const m = ensureModel(u.model);
      m.sessions.add(s.id);
      m.apiCalls += u.calls;
      m.input += u.input;
      m.cacheHit += u.cacheHit;
      m.totalTokens += u.input + u.cacheHit + u.cacheWrite + u.reasoning + u.answer;
      if ((u.task || 'chat') === 'chat') {
        m.chatCost += u.cost;
        m.chatCalls += u.calls;
      } else {
        m.backgroundCost += u.cost;
      }

      sessInp += u.input;
      sessCr += u.cacheHit;

      const tk = u.task || 'chat';
      const te = taskMap.get(tk) || { calls: 0, models: new Set<string>(), cost: 0 };
      te.calls += u.calls;
      te.models.add(u.model);
      te.cost += u.cost;
      taskMap.set(tk, te);
    }

    // Source accumulator
    const se = srcMap.get(s.source) || {
      sessions: 0,
      durSum: 0,
      durCount: 0,
      userTurns: 0,
      apiCalls: 0,
      toolCalls: 0,
      input: 0,
      cacheHit: 0,
      cost: 0,
    };
    se.sessions += 1;
    if (typeof s.durationSec === 'number' && s.durationSec > 0) {
      se.durSum += s.durationSec;
      se.durCount += 1;
    }
    if (primaryMatches) {
      se.userTurns += s.userTurns;
      se.apiCalls += s.apiCalls;
      se.toolCalls += s.toolCalls;
    } else {
      se.apiCalls += matchingUsage.reduce((acc, u) => acc + u.calls, 0);
    }
    if (sessInp + sessCr > 0) {
      se.input += sessInp;
      se.cacheHit += sessCr;
    } else if (s.cacheHitRate > 0) {
      se.cacheHit += s.cacheHitRate * 1000;
      se.input += (1 - s.cacheHitRate) * 1000;
    }
    se.cost += sessMatchedCost;
    srcMap.set(s.source, se);

    // Hourly accumulator
    if (typeof s.hour === 'number') {
      const he = hourMap.get(s.hour) || { sessions: 0, cost: 0 };
      he.sessions += 1;
      he.cost += sessMatchedCost;
      hourMap.set(s.hour, he);
    }
  }

  // Fallback for legacy v0.1.x JSON payloads when unfiltered
  const useLegacyTotals = !isFiltered && !hasGranularUsage;
  const finalChatCost = useLegacyTotals ? H.totals.chatCost : chatCost;
  const finalBgCost = useLegacyTotals ? H.totals.backgroundCost : backgroundCost;
  const finalTotalCost = useLegacyTotals ? H.totals.totalCost : chatCost + backgroundCost;

  const models: HermesModelRow[] = [...modelMap.entries()]
    .map(([model, v]) => {
      const totalCost = v.chatCost + v.backgroundCost;
      const amp = v.userTurns > 0 ? v.chatCalls / v.userTurns : 0;
      const tpt = v.userTurns > 0 ? v.toolCalls / v.userTurns : 0;
      const errRate = v.toolCalls > 0 ? v.toolErrors / v.toolCalls : 0;
      const hr = v.input + v.cacheHit > 0 ? v.cacheHit / (v.input + v.cacheHit) : 0;
      const cpt = v.userTurns > 0 ? v.chatCost / v.userTurns : 0;
      const per1m = v.totalTokens > 0 ? totalCost / (v.totalTokens / 1e6) : 0;
      return {
        model,
        provider: providerOf(model),
        sessions: v.sessions.size,
        userTurns: v.userTurns,
        apiCalls: v.apiCalls,
        toolCalls: v.toolCalls,
        toolErrors: v.toolErrors,
        toolErrorRate: errRate,
        amplification: amp,
        toolsPerTurn: tpt,
        cacheHitRate: hr,
        costPerTurn: cpt,
        costPer1m: per1m,
        chatCost: v.chatCost,
        backgroundCost: v.backgroundCost,
        totalCost,
      };
    })
    .sort((a, b) => b.totalCost - a.totalCost);

  const tasks: HermesTaskAgg[] =
    useLegacyTotals && H.tasks?.length
      ? H.tasks.map(tk => ({ ...tk }))
      : [...taskMap.entries()]
          .map(([task, v]) => ({
            task,
            calls: v.calls,
            models: [...v.models].sort(),
            cost: v.cost,
            share: finalTotalCost > 0 ? v.cost / finalTotalCost : 0,
          }))
          .sort((a, b) => b.cost - a.cost);

  const sources: HermesSourceAgg[] = [...srcMap.entries()]
    .map(([source, v]) => ({
      source,
      sessions: v.sessions,
      avgDurationSec: v.durCount > 0 ? Math.round(v.durSum / v.durCount) : 0,
      userTurns: v.userTurns,
      apiCalls: v.apiCalls,
      toolCalls: v.toolCalls,
      amplification: v.userTurns > 0 ? v.apiCalls / v.userTurns : 0,
      cacheHitRate: v.input + v.cacheHit > 0 ? v.cacheHit / (v.input + v.cacheHit) : 0,
      cost: v.cost,
      input: v.input,
      cacheHit: v.cacheHit,
    }))
    .sort((a, b) => b.cost - a.cost);

  const tools: HermesToolRow[] =
    !isFiltered && !hasGranularTools && H.tools?.length
      ? H.tools
      : [...toolMap.entries()]
          .map(([tool, v]) => ({
            tool,
            calls: v.calls,
            totalChars: v.totalChars,
            avgChars: v.calls ? Math.round(v.totalChars / v.calls) : 0,
            maxChars: v.maxChars,
            estTokens: Math.round(v.totalChars / 4),
            estAvgTokens: v.calls ? Math.round(v.totalChars / v.calls / 4) : 0,
            errorCount: v.errors,
            errorRate: v.calls ? v.errors / v.calls : 0,
          }))
          .sort((a, b) => b.totalChars - a.totalChars);

  const hourly =
    !hasGranularHours && H.hourly?.length
      ? H.hourly
      : [...hourMap.entries()]
          .map(([hour, v]) => ({ hour, sessions: v.sessions, cost: v.cost }))
          .sort((a, b) => a.hour - b.hour);

  const loc = sources.find(x => x.source === 'local');
  const crn = sources.find(x => x.source === 'cron');

  const systemPrompt = spList.length
    ? {
        avgTokens: Math.round(spList.reduce((a, b) => a + b, 0) / spList.length),
        maxTokens: Math.max(...spList),
        versions: isFiltered ? new Set(spList).size : H.systemPrompt?.versions || new Set(spList).size,
      }
    : {
        avgTokens: H.systemPrompt?.estAvgTokens || 0,
        maxTokens: H.systemPrompt?.estMaxTokens || 0,
        versions: H.systemPrompt?.versions || 0,
      };

  return {
    isFiltered,
    filteredSessions,
    totals: {
      chatCost: finalChatCost,
      backgroundCost: finalBgCost,
      totalCost: finalTotalCost,
      sessions: filteredSessions.length,
      userTurns: useLegacyTotals ? H.totals.userTurns : totalTurns,
      apiCalls: useLegacyTotals ? H.totals.apiCalls : totalCalls,
      toolCalls: useLegacyTotals ? H.totals.toolCalls : totalTools,
      compactions: useLegacyTotals ? H.totals.compactions : totalCompactions,
    },
    systemPrompt,
    chatCacheHitRate: loc ? loc.cacheHitRate : 0,
    cronCacheHitRate: crn ? crn.cacheHitRate : 0,
    models,
    tasks,
    sources,
    tools,
    hourly,
  };
}
