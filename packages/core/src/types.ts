export type PlatformId =
  | 'fanqie'
  | 'qidian'
  | 'csdn'
  | 'oschina'
  | 'zhihu'
  | 'wechat'
  | 'xiaohongshu'
  | 'douyin';

export type PlatformCategory = 'novel' | 'media';

export type PlatformContentFormat =
  | 'plain'
  | 'markdown'
  | 'html'
  | 'xhs-cards'
  | 'douyin-script';

export interface PlatformMeta {
  id: PlatformId;
  name: string;
  shortName: string;
  category: PlatformCategory;
  accentColor: string;
  badgeBg: string;
  loginUrl: string;
  editorUrl: string;
  draftBoxUrl: string;
  supportsApi: boolean;
  supportsBrowserSession: boolean;
  contentFormat: PlatformContentFormat;
  recommendedWordRange: [number, number];
  description: string;
  draftBehaviorHint: string;
}

export type NovelPlatformStyle = 'fanqie' | 'qidian' | 'general';

export type WorldRuleCategory =
  | 'power'
  | 'geography'
  | 'faction'
  | 'timeline'
  | 'glossary'
  | 'taboo';

export interface WorldRule {
  id: string;
  category: WorldRuleCategory;
  title: string;
  content: string;
  importance: 'core' | 'normal';
}

export interface NovelCharacter {
  id: string;
  name: string;
  aliases: string[];
  role: 'protagonist' | 'deuteragonist' | 'antagonist' | 'supporting';
  realmOrIdentity: string;
  personality: string;
  motivation: string;
  goldenFinger: string;
  speechStyle: string;
  relations: string;
  status: string;
}

export interface NovelForeshadowing {
  id: string;
  title: string;
  detail: string;
  plantedChapterTitle: string;
  plannedPayoff: string;
  status: 'open' | 'resolved' | 'abandoned';
}

export interface NovelVolume {
  id: string;
  order: number;
  title: string;
  summary: string;
  arcGoal: string;
}

export interface NovelChapter {
  id: string;
  volumeId: string;
  order: number;
  title: string;
  outline: string;
  targetWords: number;
  wordCount: number;
  content: string;
  summary: string;
  hook: string;
  pacingTag: '铺垫' | '推进' | '小高潮' | '大高潮' | '反转' | '收束';
  featuredCharacterIds: string[];
  status: 'outline' | 'draft' | 'polished' | 'synced';
  updatedAt: string;
  syncedPlatforms: Partial<Record<'fanqie' | 'qidian', { syncedAt: string; draftUrl?: string }>>;
}

export interface NovelProject {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  targetPlatform: NovelPlatformStyle;
  blurb: string;
  tags: string[];
  coreConflict: string;
  goldenThreeChaptersPlan: string;
  worldRules: WorldRule[];
  characters: NovelCharacter[];
  foreshadowings: NovelForeshadowing[];
  volumes: NovelVolume[];
  chapters: NovelChapter[];
  createdAt: string;
  updatedAt: string;
}

export interface XhsSlide {
  id: string;
  index: number;
  layout: 'cover' | 'points' | 'screenshot' | 'quote' | 'summary';
  badge: string;
  title: string;
  subtitle?: string;
  bullets: string[];
  screenshotPath?: string;
  themeColor: string;
}

export interface DouyinScene {
  id: string;
  index: number;
  durationSec: number;
  shotType: string;
  visualCue: string;
  voiceover: string;
  subtitleText: string;
  screenshotPath?: string;
  bgmHint?: string;
}

export interface ArticleScreenshot {
  id: string;
  route: string;
  label: string;
  caption: string;
  device: 'desktop' | 'laptop' | 'mobile';
  frameStyle: 'macos' | 'browser' | 'minimal' | 'none';
  rawPath: string;
  styledPath?: string;
  width: number;
  height: number;
  createdAt: string;
}

export interface VariantPerformanceMetrics {
  views: number;
  likes: number;
  comments: number;
  favorites: number;
  shares: number;
  publishedUrl?: string;
  publishedAt?: string;
}

export interface ArticleReviewIssue {
  severity: 'critical' | 'warning';
  category: 'local_path' | 'localhost_url' | 'ai_chatter' | 'secret_leak' | 'placeholder' | 'format';
  snippet: string;
  suggestion: string;
}

export interface ArticleReviewReport {
  score: number;
  passed: boolean;
  usedCloudAi: boolean;
  reviewerModel: string;
  summary: string;
  issuesDetected: ArticleReviewIssue[];
  fixedIssues: string[];
  remainingWarnings: string[];
  reviewedAt: string;
}

export interface MediaPlatformVariant {
  platform: PlatformId;
  title: string;
  summary: string;
  tags: string[];
  content: string;
  htmlContent?: string;
  wechatThemeId?: string;
  xhsSlides?: XhsSlide[];
  douyinScript?: DouyinScene[];
  coverImagePath?: string;
  status: 'draft' | 'ready' | 'synced' | 'published';
  lastSyncedAt?: string;
  lastSyncUrl?: string;
  lastSyncMessage?: string;
  metrics?: VariantPerformanceMetrics;
  reviewReport?: ArticleReviewReport;
}

export interface MediaArticle {
  id: string;
  title: string;
  sourceType: 'prompt' | 'github' | 'local-project';
  sourceRef: string;
  prompt: string;
  projectSnapshotId?: string;
  screenshots: ArticleScreenshot[];
  baseContent: string;
  variants: Partial<Record<PlatformId, MediaPlatformVariant>>;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFileExcerpt {
  relativePath: string;
  language: string;
  excerpt: string;
}

export interface ProjectSnapshot {
  id: string;
  name: string;
  sourceType: 'github' | 'local';
  repoUrl?: string;
  localPath: string;
  techStack: string[];
  framework: string;
  detectedRunCommand: string;
  detectedInstallCommand?: string;
  detectedPort: number;
  suggestedRoutes: string[];
  treeSummary: string;
  readmeExcerpt: string;
  coreExcerpts: ProjectFileExcerpt[];
  architectureSummary: string;
  highlights: string[];
  analyzedAt: string;
}

export interface CaptureRouteSpec {
  route: string;
  label: string;
  waitMs?: number;
  selector?: string;
  fullPage?: boolean;
}

export interface PlatformAccountState {
  platform: PlatformId;
  status: 'disconnected' | 'connected' | 'expired' | 'api_configured';
  accountName?: string;
  lastCheckedAt?: string;
  mode: 'browser_session' | 'official_api' | 'export_only';
  note?: string;
}

export interface DraftPushRecord {
  id: string;
  targetType: 'novel_chapter' | 'media_article';
  targetId: string;
  subId?: string;
  platform: PlatformId;
  title: string;
  status: 'pending' | 'running' | 'success' | 'needs_user_action' | 'failed';
  draftUrl?: string;
  message: string;
  createdAt: string;
  finishedAt?: string;
}

export type AIProviderPreset =
  | 'deepseek'
  | 'openai'
  | 'qwen'
  | 'kimi'
  | 'glm'
  | 'anthropic'
  | 'ollama'
  | 'custom';

export interface AIProviderConfig {
  preset: AIProviderPreset;
  name: string;
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface WeChatApiConfig {
  appId: string;
  appSecret: string;
  defaultAuthor: string;
}

export interface CustomWebhookConfig {
  enabled: boolean;
  name: string;
  endpointUrl: string;
  authHeader?: string;
}

export interface AppSettings {
  workspaceDir: string;
  theme: 'light' | 'dark';
  activeProvider: AIProviderPreset;
  providers: Record<AIProviderPreset, AIProviderConfig>;
  wechatApi: WeChatApiConfig;
  customWebhook: CustomWebhookConfig;
  feishuWebhookUrl?: string;
  githubToken: string;
  bridgePort: number;
  editorFontSize: number;
  defaultNovelPlatform: NovelPlatformStyle;
}

export type ScheduleStatus = 'planned' | 'awaiting_publish' | 'draft_synced' | 'published' | 'failed';

export interface ContentScheduleItem {
  id: string;
  title: string;
  targetType: 'media_article' | 'novel_chapter';
  targetId: string;
  subId?: string;
  platforms: PlatformId[];
  scheduledAt: string;
  status: ScheduleStatus;
  coverImagePath?: string;
  note?: string;
  totalViews?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyActivityMetric {
  date: string;
  wordsByPlatform: Partial<Record<PlatformId, number>>;
  draftsByPlatform: Partial<Record<PlatformId, number>>;
  viewsByPlatform: Partial<Record<PlatformId, number>>;
  followersDeltaByPlatform: Partial<Record<PlatformId, number>>;
  milestoneLabel?: string;
}

export type MetricDataSource = 'none' | 'manual' | 'synced' | 'cli';

export interface PlatformSnapshotMetric {
  platform: PlatformId;
  followers: number;
  followersDeltaToday: number;
  followersDelta7d: number;
  totalViews: number;
  engagementRatePct: number;
  updatedAt: string;
  dataSource?: MetricDataSource;
  accountName?: string;
  postsCount?: number;
  lastSyncError?: string;
}

export interface PlatformMetricsSyncResult {
  platform: PlatformId;
  ok: boolean;
  skipped?: boolean;
  message: string;
  snapshot?: PlatformSnapshotMetric;
}

export interface DashboardInsight {
  id: string;
  tag: string;
  tone: 'info' | 'good' | 'purple' | 'warn';
  text: string;
  highlight?: string;
}

export interface DashboardBundle {
  overview: WorkspaceOverview;
  dailyMetrics: DailyActivityMetric[];
  platformSnapshots: PlatformSnapshotMetric[];
  schedules: ContentScheduleItem[];
  insights: DashboardInsight[];
  hasRealPlatformData: boolean;
  syncedPlatformsCount: number;
  totals: {
    totalWords: number;
    wordsToday: number;
    words7d: number;
    words30d: number;
    totalFollowers: number;
    followersToday: number;
    followers7d: number;
    totalViews: number;
    avgEngagementPct: number;
  };
}

// ===== Multi-Agent Swarm (PicoClaw / OpenClaw / Claude Code / Codex / Built-in AI) =====

export type AgentEngineType =
  | 'picoclaw'
  | 'openclaw'
  | 'claude'
  | 'codex'
  | 'gemini'
  | 'builtin_ai'
  | 'custom_cli';

export interface AgentEngineStatus {
  engine: AgentEngineType;
  label: string;
  available: boolean;
  command: string;
  resolvedPath?: string;
  versionText?: string;
  installHint: string;
}

export interface AgentWorkerProfile {
  id: string;
  name: string;
  engine: AgentEngineType;
  role: string;
  platforms: PlatformId[];
  command: string;
  argsTemplate: string;
  systemPrompt: string;
  enabled: boolean;
  concurrency: number;
  createdAt: string;
  updatedAt: string;
}

export type SwarmTaskStatus =
  | 'queued'
  | 'running'
  | 'reviewing'
  | 'writing_done'
  | 'pushing_draft'
  | 'awaiting_publish'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface SwarmSubTask {
  id: string;
  platform: PlatformId;
  workerProfileId: string;
  workerName: string;
  engine: AgentEngineType;
  status: SwarmTaskStatus;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  title?: string;
  wordCount?: number;
  articleId?: string;
  draftUrl?: string;
  draftMessage?: string;
  reviewReport?: ArticleReviewReport;
  logs: string[];
  error?: string;
}

export interface SwarmMission {
  id: string;
  topic: string;
  publicRepoUrl?: string;
  sourceType: 'prompt' | 'github' | 'local-project';
  projectSnapshotId?: string;
  platforms: PlatformId[];
  autoPushDraft: boolean;
  enableCloudReview?: boolean;
  notifyFeishu: boolean;
  fallbackToBuiltinAi: boolean;
  maxConcurrency: number;
  status: 'running' | 'awaiting_publish' | 'completed' | 'partial_failed' | 'cancelled';
  articleId?: string;
  tasks: SwarmSubTask[];
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface WorkspaceOverview {
  novelsCount: number;
  chaptersCount: number;
  totalNovelWords: number;
  articlesCount: number;
  projectsCount: number;
  screenshotsCount: number;
  syncedDraftsCount: number;
  connectedPlatformsCount: number;
}

export interface NovelChapterMetrics {
  wordCount: number;
  targetWords: number;
  completionPct: number;
  paragraphCount: number;
  avgParagraphLength: number;
  dialogueRatioPct: number;
  hasEndingHook: boolean;
  platformTips: string[];
}
