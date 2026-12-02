import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  CalendarDays,
  Camera,
  FolderGit2,
  Home,
  Maximize2,
  Moon,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function CommandPalette() {
  const open = useAppStore((s) => s.commandOpen);
  const setOpen = useAppStore((s) => s.setCommandOpen);
  const setNav = useAppStore((s) => s.setNav);
  const kioskMode = useAppStore((s) => s.kioskMode);
  const setKioskMode = useAppStore((s) => s.setKioskMode);
  const syncAllPlatformMetrics = useAppStore((s) => s.syncAllPlatformMetrics);
  const notify = useAppStore((s) => s.notify);
  const novels = useAppStore((s) => s.novels);
  const articles = useAppStore((s) => s.articles);
  const setActiveNovel = useAppStore((s) => s.setActiveNovel);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const theme = useAppStore((s) => s.settings?.theme || 'light');

  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  const items = useMemo(() => {
    const base = [
      { id: 'nav-home', label: '前往 数据大屏中控台', group: '导航', icon: Home, run: () => setNav('home') },
      { id: 'nav-agents', label: '前往 多子代理 Agent 派单中心（PicoClaw / Claude / 并发 AI）', group: '导航', icon: Bot, run: () => setNav('agents') },
      { id: 'nav-calendar', label: '前往 发布日历与单篇复盘', group: '导航', icon: CalendarDays, run: () => setNav('calendar') },
      { id: 'nav-media', label: '前往 自媒体矩阵工坊（CSDN / 知乎 / 公众号 / 小红书 / 抖音）', group: '导航', icon: Sparkles, run: () => setNav('media') },
      { id: 'nav-novel', label: '前往 网文小说工坊（番茄 / 起点）', group: '导航', icon: BookOpen, run: () => setNav('novel') },
      { id: 'nav-studio', label: '前往 项目运行 & 仿真截图室', group: '导航', icon: Camera, run: () => setNav('studio') },
      { id: 'nav-hub', label: '前往 平台草稿箱 & Agent CLI 控制台', group: '导航', icon: Send, run: () => setNav('hub') },
      { id: 'nav-settings', label: '前往 AI 模型与系统设置', group: '导航', icon: Settings, run: () => setNav('settings') },
      {
        id: 'sync-real-metrics',
        label: '一键采集已授权平台真实粉丝与阅读数据',
        group: '数据',
        icon: RefreshCw,
        run: () => {
          setNav('home');
          void syncAllPlatformMetrics().then((res) => {
            const okCount = res.filter((r) => r.ok).length;
            notify(
              okCount > 0
                ? `已完成 ${okCount} 个已授权平台的真实数据采集`
                : '未发现已登录平台或暂无可采指标，请先在草稿箱登录授权',
              okCount > 0 ? 'success' : 'info'
            );
          });
        },
      },
      {
        id: 'toggle-kiosk',
        label: kioskMode ? '退出大屏全屏展示模式' : '进入大屏全屏展示模式（Kiosk）',
        group: '视图',
        icon: Maximize2,
        run: () => {
          setNav('home');
          setKioskMode(!kioskMode);
        },
      },
      {
        id: 'toggle-theme',
        label: theme === 'dark' ? '切换为 晴纸白（浅色主题）' : '切换为 墨韵暗（护眼暗色）',
        group: '外观',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => void toggleTheme(),
      },
    ];

    const novelItems = novels.map((n) => ({
      id: `novel-${n.id}`,
      label: `打开小说《${n.title}》（${n.chapters.length} 章）`,
      group: '小说',
      icon: BookOpen,
      run: () => {
        setActiveNovel(n.id);
        setNav('novel');
      },
    }));

    const articleItems = articles.map((a) => ({
      id: `art-${a.id}`,
      label: `打开自媒体稿件：${a.title}`,
      group: '稿件',
      icon: FolderGit2,
      run: () => {
        setActiveArticle(a.id);
        setNav('media');
      },
    }));

    const all = [...base, ...novelItems, ...articleItems];
    if (!query.trim()) return all;
    const q = query.toLowerCase();
    return all.filter((i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
  }, [
    novels,
    articles,
    query,
    theme,
    kioskMode,
    setNav,
    setKioskMode,
    setActiveNovel,
    setActiveArticle,
    toggleTheme,
    syncAllPlatformMetrics,
    notify,
  ]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-24 backdrop-blur-[2px]"
      onClick={() => setOpen(false)}
    >
      <div
        className="ew-card w-full max-w-xl overflow-hidden rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索小说、稿件、功能模块或快捷指令..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none"
          />
          <kbd className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>
        <div className="max-h-96 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]">没有匹配的快捷指令</div>
          ) : (
            items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    item.run();
                    setOpen(false);
                    setQuery('');
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-[var(--bg-subtle)]"
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4 text-[var(--accent)]" />
                    <span className="text-[var(--text-primary)]">{item.label}</span>
                  </span>
                  <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
