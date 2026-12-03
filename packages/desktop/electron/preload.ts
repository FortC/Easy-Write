import { contextBridge, ipcRenderer } from 'electron';
import type {
  AgentEngineStatus,
  AgentEngineType,
  AgentWorkerProfile,
  AppSettings,
  ArticleReviewReport,
  ArticleScreenshot,
  CaptureRouteSpec,
  ContentScheduleItem,
  DashboardBundle,
  DraftPushRecord,
  MediaArticle,
  MediaPlatformVariant,
  NovelPlatformStyle,
  NovelProject,
  PlatformAccountState,
  PlatformId,
  PlatformMetricsSyncResult,
  PlatformSnapshotMetric,
  ProjectSnapshot,
  SwarmMission,
  VariantPerformanceMetrics,
  WorkspaceOverview,
  XhsSlide,
} from '@easywrite/core/shared';

export interface RunnerStateDto {
  running: boolean;
  projectPath: string;
  command: string;
  url: string;
  port: number;
  mode: 'static' | 'process' | 'idle';
  pid?: number;
  startedAt?: string;
  logs: string[];
}

export interface AppMetaDto {
  name: string;
  version: string;
  description: string;
  author: string;
  email: string;
  homepage: string;
  githubUrl: string;
  giteeUrl: string;
  issuesUrl: string;
  license: string;
}

export interface DraftProgressDto {
  platform: PlatformId;
  stage: string;
  message: string;
}

export interface MetricsSyncProgressDto {
  platform: PlatformId;
  stage: 'checking' | 'loading' | 'parsing' | 'done' | 'skipped' | 'error';
  message: string;
}

export interface OpenEmbeddedTabDto {
  platform?: PlatformId;
  url: string;
  mode?: 'login' | 'draft' | 'editor';
  focus?: boolean;
}

export interface DispatchSwarmDto {
  topic: string;
  publicRepoUrl?: string;
  platforms: PlatformId[];
  projectSnapshotId?: string;
  dispatchMode: 'auto' | 'engine' | 'profile';
  preferredEngine?: AgentEngineType;
  workerProfileId?: string;
  autoPushDraft?: boolean;
  enableCloudReview?: boolean;
  notifyFeishu?: boolean;
  fallbackToBuiltinAi?: boolean;
  maxConcurrency?: number;
}

export interface EasyWriteAPI {
  // Overview & Settings
  getAppMeta: () => Promise<AppMetaDto>;
  getOverview: () => Promise<WorkspaceOverview>;
  getDashboardBundle: () => Promise<DashboardBundle>;
  listSchedules: () => Promise<ContentScheduleItem[]>;
  saveSchedule: (item: ContentScheduleItem) => Promise<ContentScheduleItem>;
  deleteSchedule: (id: string) => Promise<boolean>;
  updatePlatformStats: (input: {
    platform: PlatformId;
    patch: Partial<Omit<PlatformSnapshotMetric, 'platform'>>;
  }) => Promise<PlatformSnapshotMetric[]>;
  syncAllPlatformMetrics: () => Promise<PlatformMetricsSyncResult[]>;
  syncPlatformMetrics: (platform: PlatformId) => Promise<PlatformMetricsSyncResult>;
  syncMetricsFromWebContents: (input: {
    platform: PlatformId;
    webContentsId: number;
  }) => Promise<PlatformMetricsSyncResult>;
  resetPlatformStats: () => Promise<PlatformSnapshotMetric[]>;
  reviewArticleVariant: (input: {
    platform: PlatformId;
    title: string;
    content: string;
    topic?: string;
    publicRepoUrl?: string;
    wechatThemeId?: string;
  }) => Promise<{
    title: string;
    content: string;
    htmlContent?: string;
    xhsSlides?: XhsSlide[];
    report: ArticleReviewReport;
  }>;
  detectAgentEngines: () => Promise<AgentEngineStatus[]>;
  listAgentProfiles: () => Promise<AgentWorkerProfile[]>;
  saveAgentProfile: (profile: AgentWorkerProfile) => Promise<AgentWorkerProfile>;
  deleteAgentProfile: (id: string) => Promise<boolean>;
  listSwarmMissions: () => Promise<SwarmMission[]>;
  dispatchSwarmMission: (input: DispatchSwarmDto) => Promise<SwarmMission>;
  cancelSwarmMission: (missionId: string) => Promise<SwarmMission | null>;
  deleteSwarmMission: (id: string) => Promise<boolean>;
  updateVariantMetrics: (input: {
    articleId: string;
    platform: PlatformId;
    metrics: VariantPerformanceMetrics;
    status?: 'draft' | 'ready' | 'synced' | 'published';
  }) => Promise<MediaArticle | null>;
  sendFeishuDailyCard: (input?: {
    title?: string;
    subtitle?: string;
    lines?: string[];
  }) => Promise<{ ok: boolean; message: string }>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  testAiConnection: () => Promise<{
    ok: boolean;
    provider: string;
    model: string;
    latencyMs: number;
    message: string;
  }>;
  pickFolder: () => Promise<string | null>;
  pickImageFile: () => Promise<string | null>;
  savePastedImage: (input: { base64: string; ext?: string; bucket?: string }) => Promise<string>;
  exportMarkdownFile: (input: { fileName: string; content: string }) => Promise<string | null>;
  openPath: (targetPath: string) => Promise<void>;
  copyRichText: (payload: { text: string; html?: string }) => Promise<boolean>;
  getBridgeInfo: () => Promise<{ running: boolean; port: number; cliPath: string }>;

  // Novels
  listNovels: () => Promise<NovelProject[]>;
  saveNovel: (novel: NovelProject) => Promise<NovelProject>;
  deleteNovel: (id: string) => Promise<boolean>;
  exportNovelTxt: (id: string) => Promise<{ filePath: string; totalWords: number }>;
  aiGenerateNovelBlueprint: (input: {
    title?: string;
    genre: string;
    targetPlatform: NovelPlatformStyle;
    premise: string;
  }) => Promise<{ novel: NovelProject; usedFallback: boolean }>;
  aiWriteNovelChapter: (input: {
    novelId: string;
    chapterId: string;
    action: 'draft' | 'continue' | 'expand' | 'polish' | 'conflict_boost';
    customInstruction?: string;
    streamId?: string;
  }) => Promise<{ content: string; usedFallback: boolean; provider: string; model: string }>;
  aiSummarizeChapter: (input: {
    novelId: string;
    chapterId: string;
  }) => Promise<{ summary: string; hook: string; usedFallback: boolean }>;

  // Media Articles
  listArticles: () => Promise<MediaArticle[]>;
  saveArticle: (article: MediaArticle) => Promise<MediaArticle>;
  deleteArticle: (id: string) => Promise<boolean>;
  aiGenerateVariant: (input: {
    platform: PlatformId;
    prompt: string;
    projectId?: string;
    screenshots?: ArticleScreenshot[];
    baseContent?: string;
    wechatThemeId?: string;
    streamId?: string;
  }) => Promise<{ variant: MediaPlatformVariant; usedFallback: boolean }>;
  exportXhsSlides: (input: {
    slides: XhsSlide[];
    bucket: string;
  }) => Promise<{ outputDir: string; files: string[] }>;

  // Projects & Live Screenshot Studio
  listProjects: () => Promise<ProjectSnapshot[]>;
  analyzeProject: (input: string) => Promise<ProjectSnapshot>;
  deleteProject: (id: string) => Promise<boolean>;
  runnerGetState: () => Promise<RunnerStateDto>;
  runnerStart: (input: { projectPath: string; command: string; port?: number }) => Promise<RunnerStateDto>;
  runnerStop: () => Promise<RunnerStateDto>;
  captureRoutes: (input: {
    baseUrl: string;
    routes: CaptureRouteSpec[];
    bucket: string;
    device: 'desktop' | 'laptop' | 'mobile';
    frameStyle: ArticleScreenshot['frameStyle'];
  }) => Promise<ArticleScreenshot[]>;
  readImageAsDataUrl: (filePath: string) => Promise<string>;

  // Platform Accounts & Draft Delivery
  listAccounts: () => Promise<PlatformAccountState[]>;
  checkAllAccounts: () => Promise<PlatformAccountState[]>;
  openPlatformLogin: (platform: PlatformId) => Promise<{ opened: boolean; url: string }>;
  openPlatformDraftBox: (platform: PlatformId, customUrl?: string) => Promise<{ opened: boolean; url: string }>;
  disconnectPlatform: (platform: PlatformId) => Promise<PlatformAccountState[]>;
  pushDraft: (input: {
    targetType: 'novel_chapter' | 'media_article';
    targetId: string;
    subId?: string;
    platform: PlatformId;
    title: string;
    content: string;
    htmlContent?: string;
    summary?: string;
    tags?: string[];
    coverImagePath?: string;
    keepWindowOpen?: boolean;
    webContentsId?: number;
  }) => Promise<DraftPushRecord>;
  listPushRecords: () => Promise<DraftPushRecord[]>;

  // Built-in CLI executor
  runCliCommand: (args: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

  // Events
  onAiChunk: (cb: (payload: { streamId: string; chunk: string }) => void) => () => void;
  onRunnerState: (cb: (state: RunnerStateDto) => void) => () => void;
  onAccountsUpdated: (cb: (accounts: PlatformAccountState[]) => void) => () => void;
  onWorkspaceChanged: (cb: () => void) => () => void;
  onDraftProgress: (cb: (ev: DraftProgressDto) => void) => () => void;
  onMetricsSyncProgress: (cb: (ev: MetricsSyncProgressDto) => void) => () => void;
  onSwarmMissionUpdated: (cb: (mission: SwarmMission) => void) => () => void;
  onOpenEmbeddedTab: (cb: (ev: OpenEmbeddedTabDto) => void) => () => void;
}

const api: EasyWriteAPI = {
  getAppMeta: () => ipcRenderer.invoke('app:meta'),
  getOverview: () => ipcRenderer.invoke('workspace:overview'),
  getDashboardBundle: () => ipcRenderer.invoke('dashboard:bundle'),
  listSchedules: () => ipcRenderer.invoke('schedules:list'),
  saveSchedule: (item) => ipcRenderer.invoke('schedules:save', item),
  deleteSchedule: (id) => ipcRenderer.invoke('schedules:delete', id),
  updatePlatformStats: (input) => ipcRenderer.invoke('metrics:updatePlatform', input),
  syncAllPlatformMetrics: () => ipcRenderer.invoke('metrics:syncAll'),
  syncPlatformMetrics: (platform) => ipcRenderer.invoke('metrics:syncPlatform', platform),
  syncMetricsFromWebContents: (input) => ipcRenderer.invoke('metrics:syncFromWebContents', input),
  resetPlatformStats: () => ipcRenderer.invoke('metrics:resetStats'),
  reviewArticleVariant: (input) => ipcRenderer.invoke('ai:reviewVariant', input),
  detectAgentEngines: () => ipcRenderer.invoke('swarm:detectEngines'),
  listAgentProfiles: () => ipcRenderer.invoke('swarm:listProfiles'),
  saveAgentProfile: (profile) => ipcRenderer.invoke('swarm:saveProfile', profile),
  deleteAgentProfile: (id) => ipcRenderer.invoke('swarm:deleteProfile', id),
  listSwarmMissions: () => ipcRenderer.invoke('swarm:listMissions'),
  dispatchSwarmMission: (input) => ipcRenderer.invoke('swarm:dispatch', input),
  cancelSwarmMission: (missionId) => ipcRenderer.invoke('swarm:cancel', missionId),
  deleteSwarmMission: (id) => ipcRenderer.invoke('swarm:deleteMission', id),
  updateVariantMetrics: (input) => ipcRenderer.invoke('metrics:updateVariant', input),
  sendFeishuDailyCard: (input) => ipcRenderer.invoke('feishu:sendCard', input),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  testAiConnection: () => ipcRenderer.invoke('ai:testConnection'),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  pickImageFile: () => ipcRenderer.invoke('dialog:pickImage'),
  savePastedImage: (input) => ipcRenderer.invoke('fs:savePastedImage', input),
  exportMarkdownFile: (input) => ipcRenderer.invoke('fs:exportMarkdown', input),
  openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  copyRichText: (payload) => ipcRenderer.invoke('clipboard:write', payload),
  getBridgeInfo: () => ipcRenderer.invoke('bridge:info'),

  listNovels: () => ipcRenderer.invoke('novels:list'),
  saveNovel: (novel) => ipcRenderer.invoke('novels:save', novel),
  deleteNovel: (id) => ipcRenderer.invoke('novels:delete', id),
  exportNovelTxt: (id) => ipcRenderer.invoke('novels:exportTxt', id),
  aiGenerateNovelBlueprint: (input) => ipcRenderer.invoke('ai:novelBlueprint', input),
  aiWriteNovelChapter: (input) => ipcRenderer.invoke('ai:writeChapter', input),
  aiSummarizeChapter: (input) => ipcRenderer.invoke('ai:summarizeChapter', input),

  listArticles: () => ipcRenderer.invoke('articles:list'),
  saveArticle: (article) => ipcRenderer.invoke('articles:save', article),
  deleteArticle: (id) => ipcRenderer.invoke('articles:delete', id),
  aiGenerateVariant: (input) => ipcRenderer.invoke('ai:generateVariant', input),
  exportXhsSlides: (input) => ipcRenderer.invoke('xhs:exportSlides', input),

  listProjects: () => ipcRenderer.invoke('projects:list'),
  analyzeProject: (input) => ipcRenderer.invoke('projects:analyze', input),
  deleteProject: (id) => ipcRenderer.invoke('projects:delete', id),
  runnerGetState: () => ipcRenderer.invoke('runner:state'),
  runnerStart: (input) => ipcRenderer.invoke('runner:start', input),
  runnerStop: () => ipcRenderer.invoke('runner:stop'),
  captureRoutes: (input) => ipcRenderer.invoke('studio:captureRoutes', input),
  readImageAsDataUrl: (filePath) => ipcRenderer.invoke('fs:readImageDataUrl', filePath),

  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  checkAllAccounts: () => ipcRenderer.invoke('accounts:checkAll'),
  openPlatformLogin: (platform) => ipcRenderer.invoke('accounts:login', platform),
  openPlatformDraftBox: (platform, customUrl) =>
    ipcRenderer.invoke('accounts:draftBox', platform, customUrl),
  disconnectPlatform: (platform) => ipcRenderer.invoke('accounts:disconnect', platform),
  pushDraft: (input) => ipcRenderer.invoke('draft:push', input),
  listPushRecords: () => ipcRenderer.invoke('draft:records'),

  runCliCommand: (args) => ipcRenderer.invoke('cli:run', args),

  onAiChunk: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: { streamId: string; chunk: string }) =>
      cb(payload);
    ipcRenderer.on('ai:chunk', listener);
    return () => ipcRenderer.removeListener('ai:chunk', listener);
  },
  onRunnerState: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, state: RunnerStateDto) => cb(state);
    ipcRenderer.on('runner:stateChanged', listener);
    return () => ipcRenderer.removeListener('runner:stateChanged', listener);
  },
  onAccountsUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, accounts: PlatformAccountState[]) => cb(accounts);
    ipcRenderer.on('accounts:updated', listener);
    return () => ipcRenderer.removeListener('accounts:updated', listener);
  },
  onWorkspaceChanged: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('workspace:changed', listener);
    return () => ipcRenderer.removeListener('workspace:changed', listener);
  },
  onDraftProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: DraftProgressDto) => cb(ev);
    ipcRenderer.on('draft:progress', listener);
    return () => ipcRenderer.removeListener('draft:progress', listener);
  },
  onMetricsSyncProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: MetricsSyncProgressDto) => cb(ev);
    ipcRenderer.on('metrics:syncProgress', listener);
    return () => ipcRenderer.removeListener('metrics:syncProgress', listener);
  },
  onSwarmMissionUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, mission: SwarmMission) => cb(mission);
    ipcRenderer.on('swarm:missionUpdated', listener);
    return () => ipcRenderer.removeListener('swarm:missionUpdated', listener);
  },
  onOpenEmbeddedTab: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: OpenEmbeddedTabDto) => cb(ev);
    ipcRenderer.on('publish:openTab', listener);
    return () => ipcRenderer.removeListener('publish:openTab', listener);
  },
};

contextBridge.exposeInMainWorld('easywrite', api);
