export type GeoEngineType = 'openai' | 'anthropic' | 'gemini' | 'builtin';

export interface GeoEngine {
  id: string;
  label: string;
  type: GeoEngineType;
  baseUrl?: string;
  model: string;
  /** 仅存 geo/config.json，任何输出（含 --json 与 run 快照）绝不打印 */
  apiKey?: string;
  /** 推荐通过环境变量名提供 API Key（如 OPENAI_API_KEY） */
  apiKeyEnv?: string;
}

/** 对外输出与 run 快照使用的脱敏引擎配置（永不含 apiKey） */
export interface GeoEngineSnapshot {
  id: string;
  label: string;
  type: GeoEngineType;
  baseUrl?: string;
  model: string;
  apiKeyEnv?: string;
  hasApiKey: boolean;
}

export interface GeoBrandConfig {
  name: string;
  aliases: string[];
  domain?: string;
}

export interface GeoCompetitorConfig {
  name: string;
  aliases?: string[];
}

export interface GeoConfig {
  brand: GeoBrandConfig;
  competitors: GeoCompetitorConfig[];
  engines: GeoEngine[];
  settings?: {
    language?: string;
  };
}

export interface GeoConfigPublic {
  brand: GeoBrandConfig;
  competitors: GeoCompetitorConfig[];
  engines: GeoEngineSnapshot[];
  settings?: {
    language?: string;
  };
}

export interface GeoPrompt {
  id: string;
  text: string;
  tags: string[];
  enabled: boolean;
  createdAt: string;
}

export type GeoSentiment = 'positive' | 'neutral' | 'negative' | 'unknown';

export interface GeoMention {
  brand: string;
  isPrimary: boolean;
  firstPosition: number;
  context: string;
}

export interface GeoCitation {
  url: string;
  domain: string;
}

export interface GeoRunPromptEntry {
  promptId: string;
  promptText?: string;
  engineId: string;
  answer: string;
  truncated: boolean;
  mentions: GeoMention[];
  sentiment: GeoSentiment;
  citations: GeoCitation[];
  competitorsMentioned: string[];
  error?: string;
}

export interface GeoRun {
  id: string;
  createdAt: string;
  engineIds: string[];
  engineSnapshots: GeoEngineSnapshot[];
  brandSnapshot: GeoBrandConfig;
  competitorsSnapshot: GeoCompetitorConfig[];
  prompts: GeoRunPromptEntry[];
}

export type GeoAuditGrade = 'A' | 'B' | 'C' | 'D';

export interface GeoAuditCheck {
  id: string;
  title: string;
  passed: boolean;
  weight: number;
  evidence: string;
  suggestion: string;
}

export interface GeoAuditResult {
  file: string;
  score: number;
  grade: GeoAuditGrade;
  checks: GeoAuditCheck[];
}

export type GeoOptimizeChangeStatus = 'applied' | 'kept' | 'skipped';

export interface GeoOptimizeChange {
  checkId: string;
  title: string;
  status: GeoOptimizeChangeStatus;
  note: string;
}

export interface GeoOptimizeResult {
  inputFile: string;
  outputFile: string;
  beforeScore: number;
  beforeGrade: GeoAuditGrade;
  afterScore: number;
  afterGrade: GeoAuditGrade;
  changes: GeoOptimizeChange[];
  optimizedMarkdown: string;
  provider: string;
  model: string;
}

export interface GeoSovItem {
  brand: string;
  isPrimary: boolean;
  mentionCount: number;
  mentionRatePct: number;
  shareOfVoicePct: number;
  avgFirstPosition: number | null;
}

export interface GeoEngineBreakdownItem {
  engineId: string;
  label: string;
  model: string;
  totalPrompts: number;
  succeededPrompts: number;
  failedPrompts: number;
  mentionCount: number;
  mentionRatePct: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  unknownCount: number;
}

export interface GeoSentimentDistribution {
  positive: number;
  neutral: number;
  negative: number;
  unknown: number;
  positiveRatePct: number;
  neutralRatePct: number;
  negativeRatePct: number;
}

export interface GeoCitationDomainItem {
  domain: string;
  count: number;
  sharePct: number;
  sampleUrls: string[];
}

export interface GeoReportDelta {
  previousRunId: string;
  previousCreatedAt: string;
  mentionRateDeltaPct: number;
  shareOfVoiceDeltaPct: number;
  positiveSentimentDeltaPct: number;
  citationsCountDelta: number;
}

export interface GeoReportData {
  runId: string;
  createdAt: string;
  brand: string;
  totalChecks: number;
  succeededChecks: number;
  failedChecks: number;
  mentionCount: number;
  mentionRatePct: number;
  primaryShareOfVoicePct: number;
  shareOfVoice: GeoSovItem[];
  engineBreakdown: GeoEngineBreakdownItem[];
  sentimentDistribution: GeoSentimentDistribution;
  topCitationDomains: GeoCitationDomainItem[];
  delta: GeoReportDelta | null;
}

export interface GeoHistoryItem {
  id: string;
  createdAt: string;
  engineIds: string[];
  totalChecks: number;
  succeededChecks: number;
  failedChecks: number;
  mentionRatePct: number;
  shareOfVoicePct: number;
}

export interface GeoErrorInfo {
  message: string;
  suggestion: string;
}

export class GeoError extends Error {
  public readonly suggestion: string;

  constructor(message: string, suggestion: string) {
    super(message);
    this.name = 'GeoError';
    this.suggestion = suggestion;
  }
}
