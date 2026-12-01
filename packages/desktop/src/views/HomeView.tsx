import {
  ArrowRight,
  BookOpen,
  Camera,
  CheckCircle2,
  Feather,
  FolderGit2,
  Layers,
  Send,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { PLATFORM_LIST } from '@easywrite/core/shared';
import { useAppStore } from '../store/useAppStore';

export function HomeView() {
  const overview = useAppStore((s) => s.overview);
  const novels = useAppStore((s) => s.novels);
  const articles = useAppStore((s) => s.articles);
  const accounts = useAppStore((s) => s.accounts);
  const bridgeInfo = useAppStore((s) => s.bridgeInfo);
  const setNav = useAppStore((s) => s.setNav);
  const setActiveNovel = useAppStore((s) => s.setActiveNovel);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);

  const stats = [
    {
      label: '网文累计字数',
      value: (overview?.totalNovelWords ?? 0).toLocaleString(),
      sub: `${overview?.novelsCount ?? 0} 部作品 · ${overview?.chaptersCount ?? 0} 章节`,
      icon: BookOpen,
      tone: 'text-orange-600 bg-orange-500/10',
    },
    {
      label: '自媒体矩阵稿件',
      value: String(overview?.articlesCount ?? 0),
      sub: '覆盖 CSDN / 开源中国 / 知乎 / 公众号 / 小红书 / 抖音',
      icon: Layers,
      tone: 'text-indigo-600 bg-indigo-500/10',
    },
    {
      label: '项目解析与截图',
      value: `${overview?.projectsCount ?? 0} / ${overview?.screenshotsCount ?? 0}`,
      sub: 'GitHub 与本地项目一键仿真配图',
      icon: Camera,
      tone: 'text-emerald-600 bg-emerald-500/10',
    },
    {
      label: '平台草稿同步',
      value: `${overview?.connectedPlatformsCount ?? 0} / 8`,
      sub: `累计成功落入草稿箱 ${overview?.syncedDraftsCount ?? 0} 次`,
      icon: Send,
      tone: 'text-sky-600 bg-sky-500/10',
    },
  ];

  const quickActions = [
    {
      title: '开一本长篇网文（番茄 / 起点）',
      desc: 'AI 搭建完整世界观、角色档案、伏笔与分卷大纲，按章节带着记忆连续推进。',
      badge: '小说工坊',
      accent: 'from-orange-500/15 to-amber-500/5 border-orange-500/20',
      icon: BookOpen,
      onClick: () => setNav('novel'),
    },
    {
      title: '导入 GitHub / 本地项目仿真截图',
      desc: '自动读懂项目架构并一键启动运行，批量截取带 macOS 窗口框的演示图文。',
      badge: '截图室',
      accent: 'from-emerald-500/15 to-teal-500/5 border-emerald-500/20',
      icon: FolderGit2,
      onClick: () => setNav('studio'),
    },
    {
      title: '一段灵感生成 6 大平台爆款稿',
      desc: '同时生成 CSDN、开源中国、知乎、微信主题排版、小红书 3:4 卡片与抖音分镜。',
      badge: '自媒体矩阵',
      accent: 'from-indigo-500/15 to-violet-500/5 border-indigo-500/20',
      icon: Sparkles,
      onClick: () => setNav('media'),
    },
    {
      title: '连接平台草稿箱 & Agent CLI',
      desc: '安全授权登录各平台，支持外部 AI Agent 通过 easywrite CLI 自动生成并存草稿。',
      badge: '分发与 CLI',
      accent: 'from-sky-500/15 to-blue-500/5 border-sky-500/20',
      icon: Terminal,
      onClick: () => setNav('hub'),
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-6xl space-y-7">
        {/* Hero Header */}
        <div className="ew-card relative overflow-hidden rounded-2xl p-6">
          <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[var(--accent)]/10 blur-3xl" />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
                <Feather className="h-3.5 w-3.5" />
                EasyWrite 易写 · 综合 AI 创作与草稿分发工作台
              </div>
              <h1 className="text-2xl font-bold tracking-tight">今天想开启哪一段创作？</h1>
              <p className="text-sm text-[var(--text-secondary)]">
                网文世界观连载、GitHub 项目自动运行配图、6 大自媒体一稿多态与 Agent CLI 同步，一站打通。
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs">
                <div className="text-[var(--text-muted)]">本地 Agent Bridge</div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono font-semibold text-emerald-600">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  127.0.0.1:{bridgeInfo?.port || 18932}
                </div>
              </div>
              <button
                onClick={() => setNav('media')}
                className="ew-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium"
              >
                <Sparkles className="h-4 w-4" />
                立即创作
              </button>
            </div>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.label} className="ew-card rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-muted)]">{s.label}</span>
                  <span className={`rounded-lg p-2 ${s.tone}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2.5 text-2xl font-bold tracking-tight">{s.value}</div>
                <div className="mt-1 truncate text-xs text-[var(--text-secondary)]">{s.sub}</div>
              </div>
            );
          })}
        </div>

        {/* 4 Quick Workflow Cards */}
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-secondary)]">快速开始工作流</h2>
            <span className="text-xs text-[var(--text-muted)]">按 Ctrl + K 随时呼出全局命令面板</span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.title}
                  onClick={act.onClick}
                  className={`group flex flex-col justify-between rounded-2xl border bg-gradient-to-br p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md ${act.accent}`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-primary)] shadow-xs">
                        <Icon className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {act.badge}
                      </span>
                      <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition group-hover:translate-x-1 group-hover:text-[var(--accent)]" />
                    </div>
                    <h3 className="mt-3 text-base font-bold text-[var(--text-primary)]">{act.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {act.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Recent Novels & Recent Media */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="ew-card rounded-2xl p-5">
            <div className="mb-3.5 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <BookOpen className="h-4 w-4 text-orange-500" />
                最近连载小说
              </h2>
              <button
                onClick={() => setNav('novel')}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                进入小说工坊 →
              </button>
            </div>
            <div className="space-y-2.5">
              {novels.slice(0, 4).map((novel) => {
                const words = novel.chapters.reduce((s, c) => s + (c.wordCount || 0), 0);
                return (
                  <button
                    key={novel.id}
                    onClick={() => {
                      setActiveNovel(novel.id);
                      setNav('novel');
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-left transition hover:border-[var(--accent)]/40"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold">《{novel.title}》</span>
                        <span className="rounded bg-orange-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-orange-600">
                          {novel.targetPlatform === 'fanqie' ? '番茄' : novel.targetPlatform === 'qidian' ? '起点' : '通用'}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-xs text-[var(--text-muted)]">
                        {novel.worldRules.length} 条世界观 · {novel.characters.length} 角色 · {novel.chapters.length} 章 · {words.toLocaleString()} 字
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ew-card rounded-2xl p-5">
            <div className="mb-3.5 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <Sparkles className="h-4 w-4 text-indigo-500" />
                最近自媒体多平台稿件
              </h2>
              <button
                onClick={() => setNav('media')}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                进入自媒体工坊 →
              </button>
            </div>
            <div className="space-y-2.5">
              {articles.slice(0, 4).map((art) => {
                const variantKeys = Object.keys(art.variants);
                return (
                  <button
                    key={art.id}
                    onClick={() => {
                      setActiveArticle(art.id);
                      setNav('media');
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-left transition hover:border-[var(--accent)]/40"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="truncate text-sm font-semibold">{art.title}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <span>{variantKeys.length} 个平台版本</span>
                        <span>·</span>
                        <span>{art.screenshots.length} 张项目配图</span>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 8-Platform Status Strip */}
        <div className="ew-card rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold">8 大目标平台草稿箱连接状态</h2>
            <button
              onClick={() => setNav('hub')}
              className="text-xs font-medium text-[var(--accent)] hover:underline"
            >
              管理授权与 CLI →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
            {PLATFORM_LIST.map((p) => {
              const acc = accounts.find((a) => a.platform === p.id);
              const connected = acc?.status === 'connected' || acc?.status === 'api_configured';
              return (
                <button
                  key={p.id}
                  onClick={() => setNav('hub')}
                  className="flex flex-col items-start rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-left transition hover:border-[var(--accent)]/40"
                >
                  <div className="flex w-full items-center justify-between">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: p.accentColor }}
                    />
                    {connected ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-[var(--border-subtle)]" />
                    )}
                  </div>
                  <div className="mt-2 text-xs font-bold">{p.shortName}</div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                    {connected ? '已就绪' : '点击授权'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
