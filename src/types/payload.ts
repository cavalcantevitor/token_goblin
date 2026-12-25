export type CatKey = 'input' | 'cacheHit' | 'cacheWrite' | 'reasoning' | 'answer';
export type PriceKey = 'input' | 'cache_read' | 'cache_write' | 'output';
export type TabId = 'overview' | 'compare' | 'sessions' | 'hermes';
export type MetricKey = 'cost' | 'per1m' | 'perCall' | 'perSess' | 'tokens';
export type MonthMetricKey = 'cost' | 'per1m' | 'tokens';
export type PeriodPreset = 'all' | 'ytd' | '30d' | '90d';

export interface ModelPricing {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
  long_threshold: number;
  long_input?: number;
  long_output?: number;
  long_cache_read?: number;
  long_cache_write?: number;
}

export interface TokenBreakdown {
  input: number;
  cacheHit: number;
  cacheWrite: number;
  reasoning: number;
  answer: number;
}

export interface UsageRecord {
  date?: string;
  month: string;
  model: string;
  level: string;
  tool: string;
  billing: 'api' | 'subscription' | 'free' | string;
  calls: number;
  sessions: number;
  longCalls: number;
  longExtraCost: number;
  ctxBuckets: Record<string, number>;
  tokens: TokenBreakdown;
  pricing: ModelPricing;
}

export interface EnrichedRecord extends UsageRecord {
  provider: string;
  tokens: TokenBreakdown & { total: number };
  cost: Record<CatKey, number> & { total: number };
  savings: number;
  note: string | null;
}

export interface CollapsedRow {
  id: string;
  model: string;
  provider: string;
  pricing: ModelPricing;
  level: string;
  tools: string[];
  note: string | null;
  tokens: TokenBreakdown & { total: number };
  cost: Record<CatKey, number> & { total: number };
  calls: number;
  sessions: number;
  savings: number;
  longCalls: number;
  longExtraCost: number;
  ctxBuckets: Record<string, number>;
}

export interface SessionItem {
  id: string;
  title: string;
  date: string;
  month: string;
  tool: string;
  billing: string;
  model: string;
  level: string;
  calls: number;
  maxPrompt: number;
  tokens: number;
  input: number;
  cacheHit: number;
  reasoning: number;
  answer: number;
  cost: number;
  longExtraCost: number;
}

export interface SourceStatus {
  tool: string;
  billing: string;
  lastActivityAt: string | null;
  sessions: number;
  calls: number;
  warnings: string[];
}

export interface HermesTaskBreakdown {
  task: string;
  calls: number;
  models: string[];
  cost: number;
  share: number;
}

export interface HermesSourceRow {
  source: string;
  sessions: number;
  subagents: number;
  userTurns: number;
  apiCalls: number;
  toolCalls: number;
  compactions: number;
  input: number;
  cacheHit: number;
  cacheWrite: number;
  reasoning: number;
  answer: number;
  cost: number;
}

export interface HermesSessionTool {
  tool: string;
  calls: number;
  chars: number;
  maxChars: number;
  errors: number;
  errorRate: number;
}

export interface HermesTurnPoint {
  turn: number;
  estTokens: number;
  toolChars: number;
}

export interface HermesModelTaskUsage {
  model: string;
  task: string;
  calls: number;
  input: number;
  cacheHit: number;
  cacheWrite: number;
  reasoning: number;
  answer: number;
  cost: number;
}

export interface HermesSessionDetail {
  id: string;
  title: string;
  date: string;
  month?: string;
  hour?: number;
  durationSec?: number;
  source: string;
  endReason: string;
  model: string;
  systemPromptTokens?: number;
  userTurns: number;
  apiCalls: number;
  toolCalls: number;
  amplification: number;
  cacheHitRate: number;
  costPerTurn: number;
  cost: number;
  input?: number;
  cacheHit?: number;
  cacheWrite?: number;
  reasoning?: number;
  answer?: number;
  toolPayloadChars: number;
  compactions: number;
  topTools: HermesSessionTool[];
  tools?: HermesSessionTool[];
  usageByModelTask?: HermesModelTaskUsage[];
  turnTimeline: HermesTurnPoint[];
}

export interface HermesToolRow {
  tool: string;
  calls: number;
  totalChars: number;
  avgChars: number;
  maxChars: number;
  estTokens: number;
  estAvgTokens: number;
  errorCount: number;
  errorRate: number;
}

export interface HermesAuditV2 {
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
  tasks: HermesTaskBreakdown[];
  systemPrompt: {
    versions: number;
    avgChars: number;
    minChars: number;
    maxChars: number;
    estAvgTokens: number;
    estMaxTokens: number;
  };
  sources: HermesSourceRow[];
  sessions: HermesSessionDetail[];
  tools: HermesToolRow[];
  hourly: { hour: number; sessions: number; cost: number }[];
}

export interface TokenGoblinPayload {
  schemaVersion: number;
  generatedAt: string;
  sourcesStatus: SourceStatus[];
  records: UsageRecord[];
  sessions: SessionItem[];
  hermes: HermesAuditV2;
  pricing: Record<string, ModelPricing>;
}
