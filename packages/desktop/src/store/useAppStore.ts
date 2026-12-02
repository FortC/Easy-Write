import { create } from 'zustand';
import type {
  AppSettings,
  ContentScheduleItem,
  DashboardBundle,
  DraftPushRecord,
  MediaArticle,
  NovelProject,
  PlatformAccountState,
  PlatformId,
  PlatformSnapshotMetric,
  ProjectSnapshot,
  VariantPerformanceMetrics,
  WorkspaceOverview,
} from '@easywrite/core/shared';
import type { DraftProgressDto, RunnerStateDto } from '../../electron/preload';

export type NavSection = 'home' | 'calendar' | 'media' | 'novel' | 'studio' | 'hub' | 'settings';

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

interface AppState {
  initialized: boolean;
  activeNav: NavSection;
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
  runnerState: RunnerStateDto;
  draftProgress: DraftProgressDto | null;
  bridgeInfo: { running: boolean; port: number; cliPath: string } | null;

  activeNovelId: string | null;
  activeChapterId: string | null;
  activeArticleId: string | null;
  activeProjectId: string | null;
  toasts: ToastMessage[];

  setNav: (nav: NavSection) => void;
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
  updateVariantMetrics: (
    articleId: string,
    platform: PlatformId,
    metrics: VariantPerformanceMetrics,
    status?: 'draft' | 'ready' | 'synced' | 'published'
  ) => Promise<void>;
  setRunnerState: (state: RunnerStateDto) => void;
  setDraftProgress: (ev: DraftProgressDto | null) => void;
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
  runnerState: DEFAULT_RUNNER,
  draftProgress: null,
  bridgeInfo: null,

  activeNovelId: null,
  activeChapterId: null,
  activeArticleId: null,
  activeProjectId: null,
  toasts: [],

  setNav: (activeNav) => set({ activeNav, zenMode: false, kioskMode: false }),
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
    }, 4200);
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
      runnerState,
      bridgeInfo,
    });
  },

  refreshDashboard: async () => {
    const dashboard = await window.easywrite.getDashboardBundle();
    set({ dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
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

  updateVariantMetrics: async (articleId, platform, metrics, status) => {
    await window.easywrite.updateVariantMetrics({ articleId, platform, metrics, status });
    const [articles, dashboard] = await Promise.all([
      window.easywrite.listArticles(),
      window.easywrite.getDashboardBundle(),
    ]);
    set({ articles, dashboard, overview: dashboard.overview, schedules: dashboard.schedules });
  },

  setRunnerState: (runnerState) => set({ runnerState }),
  setDraftProgress: (draftProgress) => set({ draftProgress }),
  setAccounts: (accounts) => set({ accounts }),
}));
