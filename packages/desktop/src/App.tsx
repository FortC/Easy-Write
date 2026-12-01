import { useEffect, useState } from 'react';
import {
  BookOpen,
  Camera,
  Feather,
  Home,
  Info,
  Moon,
  Search,
  Send,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AboutDialog } from './components/AboutDialog';
import { CommandPalette } from './components/CommandPalette';
import { useAppStore, type NavSection } from './store/useAppStore';
import { DistributionHubView } from './views/DistributionHubView';
import { HomeView } from './views/HomeView';
import { MediaStudioView } from './views/MediaStudioView';
import { NovelStudioView } from './views/NovelStudioView';
import { ProjectStudioView } from './views/ProjectStudioView';
import { SettingsView } from './views/SettingsView';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: 'home', label: '总览', icon: Home },
  { id: 'novel', label: '小说', icon: BookOpen },
  { id: 'media', label: '自媒体', icon: Sparkles },
  { id: 'studio', label: '截图室', icon: Camera },
  { id: 'hub', label: '草稿箱', icon: Send },
  { id: 'settings', label: '设置', icon: Settings },
];

export function App() {
  const initialized = useAppStore((s) => s.initialized);
  const activeNav = useAppStore((s) => s.activeNav);
  const zenMode = useAppStore((s) => s.zenMode);
  const theme = useAppStore((s) => s.settings?.theme || 'light');
  const toasts = useAppStore((s) => s.toasts);

  const bootstrap = useAppStore((s) => s.bootstrap);
  const setNav = useAppStore((s) => s.setNav);
  const setCommandOpen = useAppStore((s) => s.setCommandOpen);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const setRunnerState = useAppStore((s) => s.setRunnerState);
  const setDraftProgress = useAppStore((s) => s.setDraftProgress);
  const setAccounts = useAppStore((s) => s.setAccounts);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const draftProgress = useAppStore((s) => s.draftProgress);
  const [aboutOpen, setAboutOpen] = useState(false);

  useEffect(() => {
    void bootstrap();
    const unsubRunner = window.easywrite.onRunnerState((st) => setRunnerState(st));
    const unsubAccounts = window.easywrite.onAccountsUpdated((acc) => setAccounts(acc));
    const unsubWorkspace = window.easywrite.onWorkspaceChanged(() => {
      void refreshAll();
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
      unsubProgress();
      if (progressTimer) clearTimeout(progressTimer);
    };
  }, []);

  if (!initialized) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)]">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-white shadow-lg">
          <Feather className="h-6 w-6" />
        </div>
        <div className="text-sm font-semibold text-[var(--text-secondary)]">
          正在唤醒 EasyWrite 易写工作台...
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Left Navigation Rail */}
      {!zenMode && (
        <aside className="flex w-[74px] shrink-0 flex-col items-center justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] py-4">
          <div className="flex flex-col items-center gap-2">
            {/* Brand Emblem */}
            <button
              onClick={() => setNav('home')}
              className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md transition hover:scale-105"
              title="EasyWrite 易写创作平台"
            >
              <Feather className="h-5 w-5" />
            </button>

            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setNav(item.id)}
                  className={`flex w-14 flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-semibold transition ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              onClick={() => setCommandOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              title="全局命令面板 (Ctrl + K)"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              onClick={() => void toggleTheme()}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              title={theme === 'dark' ? '切换晴纸白主题' : '切换墨韵暗主题'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => setAboutOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              title="关于 EasyWrite / 联系作者"
            >
              <Info className="h-4 w-4" />
            </button>
          </div>
        </aside>
      )}

      {/* Main Content Switcher */}
      <main className="min-w-0 flex-1 overflow-hidden">
        {activeNav === 'home' && <HomeView />}
        {activeNav === 'novel' && <NovelStudioView />}
        {activeNav === 'media' && <MediaStudioView />}
        {activeNav === 'studio' && <ProjectStudioView />}
        {activeNav === 'hub' && <DistributionHubView />}
        {activeNav === 'settings' && <SettingsView />}
      </main>

      {/* Command Palette & About Dialog */}
      <CommandPalette />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />

      {/* Live Draft Sync Progress Indicator */}
      {draftProgress && (
        <div className="fixed bottom-5 left-24 z-40 flex items-center gap-2.5 rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-surface)] px-4 py-2.5 text-xs font-semibold shadow-xl">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--accent)]" />
          <span className="text-[var(--text-primary)]">{draftProgress.message}</span>
        </div>
      )}

      {/* Toast Stack */}
      <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-xl backdrop-blur-md ${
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
