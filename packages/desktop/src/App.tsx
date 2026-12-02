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
import { useAppStore, type NavSection } from './store/useAppStore';
import { AgentSwarmView } from './views/AgentSwarmView';
import { CalendarReviewView } from './views/CalendarReviewView';
import { DistributionHubView } from './views/DistributionHubView';
import { HomeView } from './views/HomeView';
import { MediaStudioView } from './views/MediaStudioView';
import { NovelStudioView } from './views/NovelStudioView';
import { ProjectStudioView } from './views/ProjectStudioView';
import { SettingsView } from './views/SettingsView';

const NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'home', label: '大屏' },
  { id: 'agents', label: 'Agent 派单' },
  { id: 'calendar', label: '日历与复盘' },
  { id: 'media', label: '自媒体' },
  { id: 'novel', label: '小说' },
  { id: 'studio', label: '截图室' },
  { id: 'hub', label: '草稿箱' },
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
  const theme = settings?.theme || 'light';
  const toasts = useAppStore((s) => s.toasts);

  const bootstrap = useAppStore((s) => s.bootstrap);
  const setNav = useAppStore((s) => s.setNav);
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
          正在唤醒 EasyWrite 易写创作大屏...
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Ambient Twin Radial Light Wash */}
      <div className="ew-bgfx" />

      {/* Apple / Maitian-Style Floating Top Bar */}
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
                <span className="hidden text-[11px] tracking-widest text-[var(--text-muted)] 2xl:inline">
                  创作与分发中控
                </span>
              </div>
            </button>

            {/* Segmented Pill Navigation */}
            {!kioskMode && (
              <nav className="ew-nav-track ml-1 overflow-x-auto" aria-label="主导航">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setNav(item.id)}
                    className={`ew-nav-pill ${activeNav === item.id ? 'active' : ''}`}
                  >
                    <span>{item.label}</span>
                    {item.id === 'agents' && runningSwarmCount > 0 && (
                      <span className="h-2 w-2 animate-pulse rounded-full bg-[#30d158]" />
                    )}
                  </button>
                ))}
              </nav>
            )}

            {/* Right Status Lights + Digital Clock + Utility Controls */}
            <div className="ml-auto flex items-center gap-2">
              <div className="hidden items-center gap-1.5 xl:flex">
                <button
                  onClick={() => setNav('hub')}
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
                      ? `AI 已就绪：${activeAiCfg?.name} (${activeAiCfg?.model})`
                      : '当前为离线模板模式，点击前往配置大模型 API Key'
                  }
                >
                  <span className="ew-light-dot" />
                  {aiReady ? 'AI 就绪' : '离线模板'}
                </button>
                <button
                  onClick={() => setNav('hub')}
                  className={`ew-light ${connectedCount > 0 ? 'ok' : 'warn'}`}
                  title={`已授权 ${connectedCount} / 8 个平台草稿箱`}
                >
                  <span className="ew-light-dot" />
                  平台 {connectedCount}/8
                </button>
              </div>

              {/* Apple Thin Digital Clock */}
              <div className="ml-1 hidden items-baseline gap-2 select-none sm:flex">
                <span className="text-[11px] text-[var(--text-muted)]">{clock.dateLabel}</span>
                <span className="text-[23px] font-light leading-none tracking-tight text-[var(--text-primary)] ew-tabular">
                  {clock.timeLabel}
                </span>
              </div>

              {/* Compact Utility Actions */}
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

      {/* Main Content Switcher */}
      <main className="relative z-10 min-h-0 flex-1 overflow-hidden">
        {activeNav === 'home' && <HomeView />}
        {activeNav === 'agents' && <AgentSwarmView />}
        {activeNav === 'calendar' && <CalendarReviewView />}
        {activeNav === 'novel' && <NovelStudioView />}
        {activeNav === 'media' && <MediaStudioView />}
        {activeNav === 'studio' && <ProjectStudioView />}
        {activeNav === 'hub' && <DistributionHubView />}
        {activeNav === 'settings' && <SettingsView />}
      </main>

      {/* Command Palette & About Dialog */}
      <CommandPalette />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />

      {/* Live Draft / Metrics Sync Progress Indicator */}
      {(draftProgress || metricsSyncProgress) && (
        <div className="fixed bottom-5 left-6 z-40 flex items-center gap-2.5 rounded-full border border-[var(--accent)]/30 bg-[var(--bg-surface)]/95 px-4 py-2 text-xs font-semibold shadow-xl backdrop-blur-md">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--accent)]" />
          <span className="text-[var(--text-primary)]">
            {metricsSyncProgress?.message || draftProgress?.message}
          </span>
        </div>
      )}

      {/* Toast Stack */}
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
