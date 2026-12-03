import { create } from 'zustand';
import {
  PLATFORMS,
  type AgentEngineStatus,
  type AgentWorkerProfile,
  type AppSettings,
  type ContentScheduleItem,
  type DashboardBundle,
  type DraftPushRecord,
  type MediaArticle,
  type NovelProject,
  type PlatformAccountState,
  type PlatformId,
  type PlatformMetricsSyncResult,
  type PlatformSnapshotMetric,
  type ProjectSnapshot,
  type SwarmMission,
  type VariantPerformanceMetrics,
  type WorkspaceOverview,
} from '@easywrite/core/shared';
import type {
  DispatchSwarmDto,
  DraftProgressDto,
  MetricsSyncProgressDto,
  OpenEmbeddedTabDto,
  RunnerStateDto,
} from '../../electron/preload';

export type TopNavSection = 'home' | 'create' | 'publish' | 'calendar' | 'settings';
export type CreateSubTab = 'media' | 'agents' | 'studio' | 'novel';
export type NavSection = TopNavSection | CreateSubTab | 'hub';

export interface EmbeddedPlatformTab {
  id: string;
  platform: PlatformId;
  url: string;
  title: string;
  loading?: boolean;
  webContentsId?: number;
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

function detectPlatformFromUrl(url: string): PlatformId {
  const u = url.toLowerCase();
  if (u.includes('csdn.net')) return 'csdn';
  if (u.includes('zhihu.com')) return 'zhihu';
  if (u.includes('oschina.net')) return 'oschina';
  if (u.includes('weixin.qq.com') || u.includes('mp.weixin')) return 'wechat';
  if (u.includes('xiaohongshu.com')) return 'xiaohongshu';
  if (u.includes('douyin.com')) return 'douyin';
  if (u.includes('fanqienovel.com')) return 'fanqie';
  if (u.includes('write.qq.com') || u.includes('qidian.com')) return 'qidian';
  return 'csdn';
}

interface AppState {
  initialized: boolean;
  activeNav: TopNavSection;
  createSubTab: CreateSubTab;
  publishTabs: EmbeddedPlatformTab[];
  activePublishTabId: string; // 'hub' or tab.id
  zenMode: boolean;
  kioskMode: boolean;
  commandOpen: boolean;

  overview: WorkspaceOverview | null;
  dashboard: DashboardBundle | null;
  settings: AppSettings | null;
  novels: NovelProject[];
  articles: MediaArticle[];
  projects: ProjectSnapshot[];
  accounts: PlatformAccountState[];
  pushRecords: DraftPushRecord[];
  schedules: ContentScheduleItem[];
  agentEngines: AgentEngineStatus[];
  agentProfiles: AgentWorkerProfile[];
  swarmMissions: SwarmMission[];
  runnerState: RunnerStateDto;
  draftProgress: DraftProgressDto | null;
  metricsSyncProgress: MetricsSyncProgressDto | null;
  syncingMetrics: boolean;
  bridgeInfo: { running: boolean; port: number; cliPath: string } | null;

  activeNovelId: string | null;
  activeChapterId: string | null;
  activeArticleId: string | null;
  activeProjectId: string | null;
  toasts: ToastMessage[];

  setNav: (nav: NavSection) => void;
  setCreateSubTab: (sub: CreateSubTab) => void;
  openEmbeddedTab: (ev: OpenEmbeddedTabDto) => void;
  setActivePublishTab: (tabId: string) => void;
  closePublishTab: (tabId: string) => void;
  updatePublishTab: (tabId: string, patch: Partial<EmbeddedPlatformTab>) => void;
  setZenMode: (zen: boolean) => void;
  setKioskMode: (kiosk: boolean) => void;
  setCommandOpen: (open: boolean) => void;
  setActiveNovel: (novelId: string | null, chapterId?: string | null) => void;
  setActiveArticle: (articleId: string | null) => void;
  setActiveProject: (projectId: string | null) => void;

  notify: (text: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;

  bootstrap: () => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshDashboard: () => Promise<void>;
  refreshSwarm: () => Promise<void>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  toggleTheme: () => Promise<void>;
  saveNovel: (novel: NovelProject) => Promise<NovelProject>;
  deleteNovel: (id: string) => Promise<void>;
  saveArticle: (article: MediaArticle) => Promise<MediaArticle>;
  deleteArticle: (id: string) => Promise<void>;
  saveSchedule: (item: ContentScheduleItem) => Promise<ContentScheduleItem>;
  deleteSchedule: (id: string) => Promise<void>;
  updatePlatformStats: (
    platform: PlatformId,
    patch: Partial<Omit<PlatformSnapshotMetric, 'platform'>>
  ) => Promise<void>;
  syncAllPlatformMetrics: () => Promise<PlatformMetricsSyncResult[]>;
  syncPlatformMetrics: (platform: PlatformId) => Promise<PlatformMetricsSyncResult>;
  syncMetricsFromWebContents: (
    platform: PlatformId,
    webContentsId: number
  ) => Promise<PlatformMetricsSyncResult>;
  resetPlatformStats: () => Promise<void>;
  updateVariantMetrics: (
    articleId: string,
    platform: PlatformId,
    metrics: VariantPerformanceMetrics,
    status?: 'draft' | 'ready' | 'synced' | 'published'
  ) => Promise<void>;
  saveAgentProfile: (profile: AgentWorkerProfile) => Promise<AgentWorkerProfile>;
  deleteAgentProfile: (id: string) => Promise<void>;
  dispatchSwarmMission: (input: DispatchSwarmDto) => Promise<SwarmMission>;
  cancelSwarmMission: (missionId: string) => Promise<void>;
  deleteSwarmMission: (id: string) => Promise<void>;
  upsertSwarmMission: (mission: SwarmMission) => void;
  setRunnerState: (state: RunnerStateDto) => void;
  setDraftProgress: (ev: DraftProgressDto | null) => void;
  setMetricsSyncProgress: (ev: MetricsSyncProgressDto | null) => void;
  setAccounts: (accounts: PlatformAccountState[]) => void;
}

const DEFAULT_RUNNER: RunnerStateDto = {
  running: false,
  projectPath: '',
  command: '',
  url: '',
  port: 0,
  mode: 'idle',
  logs: [],
};

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  activeNav: 'home',
  createSubTab: 'media',
  publishTabs: [],
  activePublishTabId: 'hub',
  zenMode: false,
  kioskMode: false,
  commandOpen: false,

  overview: null,
  dashboard: null,
  settings: null,
  novels: [],
  articles: [],
  projects: [],
  accounts: [],
  pushRecords: [],
  schedules: [],
  agentEngines: [],
  agentProfiles: [],
  swarmMissions: [],
  runnerState: DEFAULT_RUNNER,
  draftProgress: null,
  metricsSyncProgress: null,
  syncingMetrics: false,
  bridgeInfo: null,

  activeNovelId: null,
  activeChapterId: null,
  activeArticleId: null,
  activeProjectId: null,
  toasts: [],

  setNav: (nav) => {
    if (nav === 'media' || nav === 'agents' || nav === 'studio' || nav === 'novel') {
      set({ activeNav: 'create', createSubTab: nav, zenMode: false, kioskMode: false });
      return;
    }
    if (nav === 'hub') {
      set({ activeNav: 'publish', activePublishTabId: 'hub', zenMode: false, kioskMode: false });
      return;
    }
    set({ activeNav: nav, zenMode: false, kioskMode: false });
  },

  setCreateSubTab: (createSubTab) => set({ activeNav: 'create', createSubTab, zenMode: false }),

  openEmbeddedTab: (ev) => {
    const platform = ev.platform || detectPlatformFromUrl(ev.url);
    const meta = PLATFORMS[platform];
    const targetUrl = ev.url && /^https?:\/\//i.test(ev.url) ? ev.url : meta.draftBoxUrl;
    const existing = get().publishTabs.find((t) => t.platform === platform);

    if (existing) {
      const nextTabs = get().publishTabs.map((t) =>
        t.id === existing.id
          ? {
              ...t,
              url: targetUrl,
              title: meta.name,
            }
          : t
      );
      set({
        publishTabs: nextTabs,
        ...(ev.focus !== false
          ? { activeNav: 'publish', activePublishTabId: existing.id, zenMode: false, kioskMode: false }
          : {}),
      });
      return;
    }

    const tab: EmbeddedPlatformTab = {
      id: `tab_${platform}`,
      platform,
      url: targetUrl,
      title: meta.name,
      loading: true,
    };
    set((s) => ({
      publishTabs: [...s.publishTabs, tab],
      ...(ev.focus !== false
        ? { activeNav: 'publish', activePublishTabId: tab.id, zenMode: false, kioskMode: false }
        : {}),
    }));
  },

  setActivePublishTab: (activePublishTabId) =>
    set({ activeNav: 'publish', activePublishTabId, zenMode: false, kioskMode: false }),

  closePublishTab: (tabId) =>
    set((s) => {
      const nextTabs = s.publishTabs.filter((t) => t.id !== tabId);
      const nextActive =
        s.activePublishTabId === tabId
          ? nextTabs[nextTabs.length - 1]?.id || 'hub'
          : s.activePublishTabId;
      return { publishTabs: nextTabs, activePublishTabId: nextActive };
    }),

  updatePublishTab: (tabId, patch) =>
    set((s) => ({
      publishTabs: s.publishTabs.map((t) => (t.id === tabId ? { ...t, ...patch } : t)),
    })),

  setZenMode: (zenMode) => set({ zenMode }),
  setKioskMode: (kioskMode) => set({ kioskMode }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setActiveNovel: (novelId, chapterId) => {
    const novel = get().novels.find((n) => n.id === novelId);
    const nextChapter = chapterId ?? novel?.chapters[0]?.id ?? null;
    set({ activeNovelId: novelId, activeChapterId: nextChapter });
  },
  setActiveArticle: (activeArticleId) => set({ activeArticleId }),
  setActiveProject: (activeProjectId) => set({ activeProjectId }),

  notify: (text, type = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, type, text }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4600);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  bootstrap: async () => {
    await get().refreshAll();
    const { novels, articles, projects, settings } = get();
    if (settings?.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    set({
      initialized: true,
      activeNovelId: get().activeNovelId || novels[0]?.id || null,
      activeChapterId: get().activeChapterId || novels[0]?.chapters[0]?.id || null,
      activeArticleId: get().activeArticleId || articles[0]?.id || null,
      activeProjectId: get().activeProjectId || projects[0]?.id || null,
    });
  },

  refreshAll: async () => {
    const [
      overview,
      dashboard,
      settings,
      novels,
      articles,
      projects,
      accounts,
      pushRecords,
      agentEngines,
      agentProfiles,
      swarmMissions,
      runnerState,
      bridgeInfo,
    ] = await Promise.all([
      window.easywrite.getOverview(),
      window.easywrite.getDashboardBundle(),
      window.easywrite.getSettings(),
      window.easywrite.listNovels(),
      window.easywrite.listArticles(),
      window.easywrite.listProjects(),
      window.easywrite.listAccounts(),
      window.easywrite.listPushRecords(),
      window.easywrite.detectAgentEngines(),
      window.easywrite.listAgentProfiles(),
      window.easywrite.listSwarmMissions(),
      window.easywrite.runnerGetState(),
      window.easywrite.getBridgeInfo(),
    ]);

    set({
      overview,
      dashboard,
      schedules: dashboard.schedules,
      settings,
      novels,
      articles,
      projects,
      accounts,
      pushRecords,
      agentEngines,
      agentProfiles,
      swarmMissions,
      runnerState,
      bridgeInfo,
    });
  },

  refreshDashboard: async () => {
    const dashboard = await window.easywrite.getDashboardBundle();
    set({ dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
  },

  refreshSwarm: async () => {
    const [agentEngines, agentProfiles, swarmMissions] = await Promise.all([
      window.easywrite.detectAgentEngines(),
      window.easywrite.listAgentProfiles(),
      window.easywrite.listSwarmMissions(),
    ]);
    set({ agentEngines, agentProfiles, swarmMissions });
  },

  saveSettings: async (patch) => {
    const updated = await window.easywrite.saveSettings(patch);
    if (updated.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    set({ settings: updated });
    const accounts = await window.easywrite.listAccounts();
    set({ accounts });
    return updated;
  },

  toggleTheme: async () => {
    const current = get().settings?.theme || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    await get().saveSettings({ theme: next });
  },

  saveNovel: async (novel) => {
    const saved = await window.easywrite.saveNovel(novel);
    const [novels, dashboard] = await Promise.all([
      window.easywrite.listNovels(),
      window.easywrite.getDashboardBundle(),
    ]);
    set({ novels, dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
    return saved;
  },

  deleteNovel: async (id) => {
    await window.easywrite.deleteNovel(id);
    const [novels, dashboard] = await Promise.all([
      window.easywrite.listNovels(),
      window.easywrite.getDashboardBundle(),
    ]);
    set({
      novels,
      dashboard,
      overview: dashboard.overview,
      schedules: dashboard.schedules,
      activeNovelId: novels[0]?.id || null,
      activeChapterId: novels[0]?.chapters[0]?.id || null,
    });
  },

  saveArticle: async (article) => {
    const saved = await window.easywrite.saveArticle(article);
    const [articles, dashboard] = await Promise.all([
      window.easywrite.listArticles(),
      window.easywrite.getDashboardBundle(),
    ]);
    set({ articles, dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
    return saved;
  },

  deleteArticle: async (id) => {
    await window.easywrite.deleteArticle(id);
    const [articles, dashboard] = await Promise.all([
      window.easywrite.listArticles(),
      window.easywrite.getDashboardBundle(),
    ]);
    set({
      articles,
      dashboard,
      overview: dashboard.overview,
      schedules: dashboard.schedules,
      activeArticleId: articles[0]?.id || null,
    });
  },

  saveSchedule: async (item) => {
    const saved = await window.easywrite.saveSchedule(item);
    await get().refreshDashboard();
    return saved;
  },

  deleteSchedule: async (id) => {
    await window.easywrite.deleteSchedule(id);
    await get().refreshDashboard();
  },

  updatePlatformStats: async (platform, patch) => {
    await window.easywrite.updatePlatformStats({ platform, patch });
    await get().refreshDashboard();
  },

  syncAllPlatformMetrics: async () => {
    set({ syncingMetrics: true });
    try {
      const results = await window.easywrite.syncAllPlatformMetrics();
      const [accounts, dashboard] = await Promise.all([
        window.easywrite.listAccounts(),
        window.easywrite.getDashboardBundle(),
      ]);
      set({ accounts, dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
      return results;
    } finally {
      set({ syncingMetrics: false, metricsSyncProgress: null });
    }
  },

  syncPlatformMetrics: async (platform) => {
    set({ syncingMetrics: true });
    try {
      const res = await window.easywrite.syncPlatformMetrics(platform);
      await get().refreshDashboard();
      return res;
    } finally {
      set({ syncingMetrics: false, metricsSyncProgress: null });
    }
  },

  syncMetricsFromWebContents: async (platform, webContentsId) => {
    set({ syncingMetrics: true });
    try {
      const res = await window.easywrite.syncMetricsFromWebContents({ platform, webContentsId });
      const [accounts, dashboard] = await Promise.all([
        window.easywrite.checkAllAccounts(),
        window.easywrite.getDashboardBundle(),
      ]);
      set({ accounts, dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
      return res;
    } finally {
      set({ syncingMetrics: false, metricsSyncProgress: null });
    }
  },

  resetPlatformStats: async () => {
    await window.easywrite.resetPlatformStats();
    await get().refreshDashboard();
  },

  updateVariantMetrics: async (articleId, platform, metrics, status) => {
    await window.easywrite.updateVariantMetrics({ articleId, platform, metrics, status });
    const [articles, dashboard] = await Promise.all([
      window.easywrite.listArticles(),
      window.easywrite.getDashboardBundle(),
    ]);
    set({ articles, dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
  },

  saveAgentProfile: async (profile) => {
    const saved = await window.easywrite.saveAgentProfile(profile);
    const agentProfiles = await window.easywrite.listAgentProfiles();
    set({ agentProfiles });
    return saved;
  },

  deleteAgentProfile: async (id) => {
    await window.easywrite.deleteAgentProfile(id);
    const agentProfiles = await window.easywrite.listAgentProfiles();
    set({ agentProfiles });
  },

  dispatchSwarmMission: async (input) => {
    const mission = await window.easywrite.dispatchSwarmMission(input);
    get().upsertSwarmMission(mission);
    return mission;
  },

  cancelSwarmMission: async (missionId) => {
    const updated = await window.easywrite.cancelSwarmMission(missionId);
    if (updated) get().upsertSwarmMission(updated);
  },

  deleteSwarmMission: async (id) => {
    await window.easywrite.deleteSwarmMission(id);
    const swarmMissions = await window.easywrite.listSwarmMissions();
    set({ swarmMissions });
  },

  upsertSwarmMission: (mission) =>
    set((s) => ({
      swarmMissions: [mission, ...s.swarmMissions.filter((m) => m.id !== mission.id)].slice(0, 50),
    })),

  setRunnerState: (runnerState) => set({ runnerState }),
  setDraftProgress: (draftProgress) => set({ draftProgress }),
  setMetricsSyncProgress: (metricsSyncProgress) => set({ metricsSyncProgress }),
  setAccounts: (accounts) => set({ accounts }),
}));
