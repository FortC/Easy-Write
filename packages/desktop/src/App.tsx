import { useEffect, useState } from 'react';
import {
  Info,
  Maximize2,
  Minimize2,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import logoImg from './assets/logo.png';
import { AboutDialog } from './components/AboutDialog';
import { CommandPalette } from './components/CommandPalette';
import { useAppStore, type TopNavSection } from './store/useAppStore';
import { CalendarReviewView } from './views/CalendarReviewView';
import { CreateWorkspaceView } from './views/CreateWorkspaceView';
import { HomeView } from './views/HomeView';
import { PublishWorkspaceView } from './views/PublishWorkspaceView';
import { SettingsView } from './views/SettingsView';

const NAV_ITEMS: Array<{ id: TopNavSection; label: string }> = [
  { id: 'home', label: '总览' },
  { id: 'create', label: '创作工坊' },
  { id: 'publish', label: '发布工作台' },
  { id: 'calendar', label: '排期复盘' },
  { id: 'settings', label: '设置' },
];

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function useLiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const wd = WEEKDAY_CN[now.getDay()];
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return { dateLabel: `${m}/${d} ${wd}`, timeLabel: `${hh}:${mm}` };
}

export function App() {
  const initialized = useAppStore((s) => s.initialized);
  const activeNav = useAppStore((s) => s.activeNav);
  const zenMode = useAppStore((s) => s.zenMode);
  const kioskMode = useAppStore((s) => s.kioskMode);
  const settings = useAppStore((s) => s.settings);
  const accounts = useAppStore((s) => s.accounts);
  const bridgeInfo = useAppStore((s) => s.bridgeInfo);
  const swarmMissions = useAppStore((s) => s.swarmMissions);
  const publishTabsCount = useAppStore((s) => s.publishTabs.length);
  const theme = settings?.theme || 'light';
  const toasts = useAppStore((s) => s.toasts);

  const bootstrap = useAppStore((s) => s.bootstrap);
  const setNav = useAppStore((s) => s.setNav);
  const openEmbeddedTab = useAppStore((s) => s.openEmbeddedTab);
  const setKioskMode = useAppStore((s) => s.setKioskMode);
  const setCommandOpen = useAppStore((s) => s.setCommandOpen);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const setRunnerState = useAppStore((s) => s.setRunnerState);
  const setDraftProgress = useAppStore((s) => s.setDraftProgress);
  const setMetricsSyncProgress = useAppStore((s) => s.setMetricsSyncProgress);
  const upsertSwarmMission = useAppStore((s) => s.upsertSwarmMission);
  const setAccounts = useAppStore((s) => s.setAccounts);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const draftProgress = useAppStore((s) => s.draftProgress);
  const metricsSyncProgress = useAppStore((s) => s.metricsSyncProgress);
  const [aboutOpen, setAboutOpen] = useState(false);

  const clock = useLiveClock();

  const activeAiCfg = settings ? settings.providers[settings.activeProvider] : null;
  const aiReady = Boolean(
    activeAiCfg &&
      activeAiCfg.apiBaseUrl &&
      activeAiCfg.model &&
      (activeAiCfg.preset === 'ollama' || (activeAiCfg.apiKey && activeAiCfg.apiKey.trim().length > 4))
  );
  const connectedCount = accounts.filter(
    (a) => a.status === 'connected' || a.status === 'api_configured'
  ).length;
  const runningSwarmCount = swarmMissions.filter((m) => m.status === 'running').length;

  useEffect(() => {
    void bootstrap();
    const unsubRunner = window.easywrite.onRunnerState((st) => setRunnerState(st));
    const unsubAccounts = window.easywrite.onAccountsUpdated((acc) => setAccounts(acc));
    const unsubWorkspace = window.easywrite.onWorkspaceChanged(() => {
      void refreshAll();
    });
    const unsubMetrics = window.easywrite.onMetricsSyncProgress((ev) => {
      setMetricsSyncProgress(ev);
    });
    const unsubSwarm = window.easywrite.onSwarmMissionUpdated((mission) => {
      upsertSwarmMission(mission);
    });
    const unsubEmbeddedTab = window.easywrite.onOpenEmbeddedTab((ev) => {
      openEmbeddedTab(ev);
    });
    let progressTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubProgress = window.easywrite.onDraftProgress((ev) => {
      setDraftProgress(ev);
      if (progressTimer) clearTimeout(progressTimer);
      progressTimer = setTimeout(() => setDraftProgress(null), 9000);
    });
    return () => {
      unsubRunner();
      unsubAccounts();
      unsubWorkspace();
      unsubMetrics();
      unsubSwarm();
      unsubEmbeddedTab();
      unsubProgress();
      if (progressTimer) clearTimeout(progressTimer);
    };
  }, []);

  useEffect(() => {
    if (!kioskMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setKioskMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kioskMode, setKioskMode]);

  if (!initialized) {
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)]">
        <div className="ew-bgfx" />
        <img src={logoImg} alt="EasyWrite" className="relative z-10 h-14 w-14 rounded-2xl shadow-lg" />
        <div className="relative z-10 text-sm font-semibold text-[var(--text-secondary)]">
          正在唤醒 EasyWrite 易写创作工作台...
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Ambient Twin Radial Light Wash */}
      <div className="ew-bgfx" />

      {/* Streamlined 5-Tab Apple / Maitian-Style Floating Top Bar */}
      {!zenMode && (
        <header className="relative z-20 shrink-0 px-5 pb-2 pt-3">
          <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-3">
            {/* Brand Identity */}
            <button
              onClick={() => setNav('home')}
              className="inline-flex items-center gap-2.5 text-left transition hover:opacity-90"
              title="EasyWrite 易写综合创作平台"
            >
              <img
                src={logoImg}
                alt="EW"
                className="h-8 w-8 rounded-[10px] object-contain shadow-sm ring-2 ring-white/85 dark:ring-white/15"
              />
              <div className="flex items-baseline gap-2">
                <span className="text-[18px] font-bold tracking-tight text-[var(--text-primary)]">
                  Easy<span className="text-[var(--accent)]">Write</span>
                </span>
                <span className="hidden text-[11px] tracking-widest text-[var(--text-muted)] xl:inline">
                  一站式创作与分发
                </span>
              </div>
            </button>

            {/* Streamlined 5-Tab Segmented Pill Navigation */}
            {!kioskMode && (
              <nav className="ew-nav-track ml-2 overflow-x-auto" aria-label="主导航">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setNav(item.id)}
                    className={`ew-nav-pill ${activeNav === item.id ? 'active' : ''}`}
                  >
                    <span>{item.label}</span>
                    {item.id === 'create' && runningSwarmCount > 0 && (
                      <span
                        className="h-2 w-2 animate-pulse rounded-full bg-[#30d158]"
                        title={`${runningSwarmCount} 个多子代理任务运行中`}
                      />
                    )}
                    {item.id === 'publish' && publishTabsCount > 0 && (
                      <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.2 text-[10px] font-bold text-[var(--accent)]">
                        {publishTabsCount}
                      </span>
                    )}
                  </button>
                ))}
              </nav>
            )}

            {/* Right Status Lights + Digital Clock + Utility Controls */}
            <div className="ml-auto flex items-center gap-2">
              <div className="hidden items-center gap-1.5 lg:flex">
                <button
                  onClick={() => setNav('publish')}
                  className={`ew-light ${bridgeInfo?.running ? 'ok' : 'warn'}`}
                  title={`本地 Agent Bridge 端口：127.0.0.1:${bridgeInfo?.port || 18932}`}
                >
                  <span className="ew-light-dot" />
                  Bridge
                </button>
                <button
                  onClick={() => setNav('settings')}
                  className={`ew-light ${aiReady ? 'ok' : 'warn'}`}
                  title={
                    aiReady
                      ? `云端 AI 已就绪：${activeAiCfg?.name} (${activeAiCfg?.model})`
                      : '当前为离线模板模式，点击前往设置云端 AI API Key（同时开启云端二次审稿）'
                  }
                >
                  <span className="ew-light-dot" />
                  {aiReady ? '云端 AI 就绪' : '配置 AI'}
                </button>
                <button
                  onClick={() => setNav('publish')}
                  className={`ew-light ${connectedCount > 0 ? 'ok' : 'warn'}`}
                  title={`已授权 ${connectedCount} / 8 个平台（均在内置页签内登录与发布）`}
                >
                  <span className="ew-light-dot" />
                  平台 {connectedCount}/8
                </button>
              </div>

              <div className="ml-1 hidden items-baseline gap-2 select-none sm:flex">
                <span className="text-[11px] text-[var(--text-muted)]">{clock.dateLabel}</span>
                <span className="text-[23px] font-light leading-none tracking-tight text-[var(--text-primary)] ew-tabular">
                  {clock.timeLabel}
                </span>
              </div>

              <div className="ml-1 flex items-center gap-1">
                {activeNav === 'home' && (
                  <button
                    onClick={() => setKioskMode(!kioskMode)}
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                      kioskMode
                        ? 'bg-[var(--accent)] text-white shadow-sm'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                    }`}
                    title={kioskMode ? '退出大屏全屏模式 (ESC)' : '切换大屏纯净展示模式'}
                  >
                    {kioskMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  </button>
                )}
                {!kioskMode && (
                  <>
                    <button
                      onClick={() => setCommandOpen(true)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      title="全局命令面板 (Ctrl + K)"
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => void toggleTheme()}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      title={theme === 'dark' ? '切换晴纸白主题' : '切换墨韵暗主题'}
                    >
                      {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      onClick={() => setAboutOpen(true)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      title="关于 EasyWrite / 联系作者"
                    >
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </header>
      )}

      {/* Main Content — Keep PublishWorkspaceView mounted once opened so embedded <webview> tabs stay alive even when switching to Create/Home! */}
      <main className="relative z-10 min-h-0 flex-1 overflow-hidden">
        {activeNav === 'home' && <HomeView />}
        {activeNav === 'create' && <CreateWorkspaceView />}
        <div
          className="h-full w-full overflow-hidden"
          style={{ display: activeNav === 'publish' ? 'block' : 'none' }}
        >
          <PublishWorkspaceView />
        </div>
        {activeNav === 'calendar' && <CalendarReviewView />}
        {activeNav === 'settings' && <SettingsView />}
      </main>

      <CommandPalette />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />

      {(draftProgress || metricsSyncProgress) && (
        <div className="fixed bottom-5 left-6 z-40 flex items-center gap-2.5 rounded-full border border-[var(--accent)]/30 bg-[var(--bg-surface)]/95 px-4 py-2 text-xs font-semibold shadow-xl backdrop-blur-md">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--accent)]" />
          <span className="text-[var(--text-primary)]">
            {metricsSyncProgress?.message || draftProgress?.message}
          </span>
        </div>
      )}

      <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl border px-4 py-3 text-xs font-medium shadow-xl backdrop-blur-md ${
              t.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-600 text-white'
                : t.type === 'error'
                  ? 'border-red-500/30 bg-red-600 text-white'
                  : t.type === 'warning'
                    ? 'border-amber-500/30 bg-amber-600 text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
            }`}
          >
            <span className="flex-1 leading-relaxed">{t.text}</span>
            <button onClick={() => dismissToast(t.id)} className="opacity-75 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
