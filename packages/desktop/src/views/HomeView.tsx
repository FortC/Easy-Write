import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Camera,
  CheckCircle2,
  FolderGit2,
  KeyRound,
  Layers,
  Loader2,
  Send,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { PLATFORM_LIST, type MediaArticle, type MediaPlatformVariant, type PlatformId } from '@easywrite/core/shared';
import { useAppStore } from '../store/useAppStore';

export function HomeView() {
  const overview = useAppStore((s) => s.overview);
  const settings = useAppStore((s) => s.settings);
  const novels = useAppStore((s) => s.novels);
  const articles = useAppStore((s) => s.articles);
  const accounts = useAppStore((s) => s.accounts);
  const bridgeInfo = useAppStore((s) => s.bridgeInfo);
  const setNav = useAppStore((s) => s.setNav);
  const setActiveNovel = useAppStore((s) => s.setActiveNovel);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const saveArticle = useAppStore((s) => s.saveArticle);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const notify = useAppStore((s) => s.notify);

  const [quickInput, setQuickInput] = useState('');
  const [quickBusy, setQuickBusy] = useState<'media' | 'novel' | null>(null);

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

  const handleQuickCreateMedia = async () => {
    const raw = quickInput.trim();
    if (!raw) {
      setNav('media');
      return;
    }
    setQuickBusy('media');
    try {
      const isGithubOrPath = /^(https?:\/\/github\.com\/|[a-zA-Z]:\\|\/)/.test(raw);
      let projectId: string | undefined;
      if (isGithubOrPath) {
        const snap = await window.easywrite.analyzeProject(raw);
        await refreshAll();
        projectId = snap.id;
      }
      const platforms: PlatformId[] = ['csdn', 'zhihu', 'oschina', 'wechat', 'xiaohongshu', 'douyin'];
      const variants: Partial<Record<PlatformId, MediaPlatformVariant>> = {};
      let firstContent = '';
      let mainTitle = raw.slice(0, 36);
      for (const p of platforms) {
        const res = await window.easywrite.aiGenerateVariant({
          platform: p,
          prompt: isGithubOrPath ? '结合源码架构与实战亮点生成高质量图文博客与自媒体稿件' : raw,
          projectId,
          baseContent: firstContent || undefined,
        });
        variants[p] = res.variant;
        if (!firstContent) {
          firstContent = res.variant.content;
          mainTitle = res.variant.title;
        }
      }
      const now = new Date().toISOString();
      const article: MediaArticle = {
        id: `art_${Date.now().toString(36)}`,
        title: mainTitle,
        sourceType: isGithubOrPath ? 'github' : 'prompt',
        sourceRef: raw,
        prompt: raw,
        projectSnapshotId: projectId,
        screenshots: [],
        baseContent: firstContent,
        variants,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await saveArticle(article);
      setActiveArticle(saved.id);
      setQuickInput('');
      setNav('media');
      notify('已一次性生成 6 大自媒体平台草稿并归档，可直接微调并一键推送！', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '快速创建失败', 'error');
    } finally {
      setQuickBusy(null);
    }
  };

  const handleQuickCreateNovel = async () => {
    const raw = quickInput.trim();
    if (!raw) {
      setNav('novel');
      return;
    }
    setQuickBusy('novel');
    try {
      const res = await window.easywrite.aiGenerateNovelBlueprint({
        genre: '东方玄幻 · 智斗升级',
        targetPlatform: settings?.defaultNovelPlatform || 'fanqie',
        premise: raw,
      });
      await refreshAll();
      setActiveNovel(res.novel.id, res.novel.chapters[0]?.id);
      setQuickInput('');
      setNav('novel');
      notify(`已构建《${res.novel.title}》世界观、角色库与开篇大纲！`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '快速开书失败', 'error');
    } finally {
      setQuickBusy(null);
    }
  };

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
      value: `${connectedCount} / 8`,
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
      desc: '支持快捷键排版与 Ctrl+V 直接粘贴截图，CSDN/知乎同步自动传官方图床。',
      badge: '自媒体矩阵',
      accent: 'from-indigo-500/15 to-violet-500/5 border-indigo-500/20',
      icon: Sparkles,
      onClick: () => setNav('media'),
    },
    {
      title: '本地存档一键多发 & Agent CLI',
      desc: '所有草稿永久归档本地，一键推送至已选平台草稿箱，支持外部 Agent 调用。',
      badge: '草稿箱与 CLI',
      accent: 'from-sky-500/15 to-blue-500/5 border-sky-500/20',
      icon: Terminal,
      onClick: () => setNav('hub'),
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Hero Header + Instant 1-Line Creation Input */}
        <div className="ew-card relative overflow-hidden rounded-2xl p-6">
          <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-emerald-500/10 blur-3xl" />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                EasyWrite 易写 · 综合 AI 创作与多平台草稿工作台
              </div>
              <h1 className="text-2xl font-bold tracking-tight">输入一句话灵感或 GitHub 地址，立即开始创作</h1>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs">
              <div className="text-[var(--text-muted)]">本地 Agent Bridge</div>
              <div className="mt-0.5 flex items-center gap-1.5 font-mono font-semibold text-emerald-600">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                127.0.0.1:{bridgeInfo?.port || 18932}
              </div>
            </div>
          </div>

          {/* Instant 1-Line Creator Bar */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <input
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !quickBusy) void handleQuickCreateMedia();
              }}
              placeholder="输入文章主题、小说脑洞，或直接粘贴 GitHub 仓库地址（如 https://github.com/owner/repo）..."
              className="ew-input min-w-[280px] flex-1 rounded-xl px-4 py-3 text-sm"
            />
            <button
              disabled={quickBusy !== null}
              onClick={() => void handleQuickCreateMedia()}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-3 text-xs font-semibold"
            >
              {quickBusy === 'media' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {quickBusy === 'media' ? '正在生成 6 平台...' : '秒写 6 平台自媒体'}
            </button>
            <button
              disabled={quickBusy !== null}
              onClick={() => void handleQuickCreateNovel()}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-4 py-3 text-xs font-semibold"
            >
              {quickBusy === 'novel' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <BookOpen className="h-4 w-4 text-orange-500" />
              )}
              {quickBusy === 'novel' ? '正在构建世界观...' : '秒开网文架构'}
            </button>
          </div>
        </div>

        {/* 3-Step Readiness Checklist (Guides First-Time Users Effortlessly) */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <button
            onClick={() => setNav('settings')}
            className={`ew-card flex items-center justify-between rounded-2xl px-4 py-3.5 text-left transition hover:border-[var(--accent)]/40 ${
              !aiReady ? 'border-amber-500/35' : ''
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  aiReady ? 'bg-emerald-500/12 text-emerald-600' : 'bg-amber-500/15 text-amber-600'
                }`}
              >
                {aiReady ? <CheckCircle2 className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold">第 1 步：AI 大模型配置</div>
                <div className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                  {aiReady
                    ? `已就绪：${activeAiCfg?.name} (${activeAiCfg?.model})`
                    : '未填 Key（当前离线模板），点此填入即可满血写作'}
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            onClick={() => setNav('hub')}
            className="ew-card flex items-center justify-between rounded-2xl px-4 py-3.5 text-left transition hover:border-[var(--accent)]/40"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  connectedCount > 0
                    ? 'bg-emerald-500/12 text-emerald-600'
                    : 'bg-sky-500/12 text-sky-600'
                }`}
              >
                {connectedCount > 0 ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold">第 2 步：平台草稿箱授权</div>
                <div className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                  {connectedCount > 0
                    ? `已连接 ${connectedCount} / 8 个平台，随时一键存草稿`
                    : '安全扫码登录 CSDN / 知乎 / 公众号 / 番茄等'}
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            onClick={() => setNav('hub')}
            className="ew-card flex items-center justify-between rounded-2xl px-4 py-3.5 text-left transition hover:border-[var(--accent)]/40"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600">
                <Send className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold">第 3 步：本地存档 & 一键多发</div>
                <div className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                  现有 {articles.length} 篇稿件 + {overview?.chaptersCount ?? 0} 章小说，一键同步
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>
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
            <h2 className="text-sm font-semibold text-[var(--text-secondary)]">核心创作工坊</h2>
            <span className="text-xs text-[var(--text-muted)]">
              快捷键：Ctrl + K 命令面板 · Ctrl + S 即时存档 · 编辑器支持 Ctrl + V 直接粘贴截图
            </span>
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
                最近自媒体多平台存档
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
                const syncedCount = Object.values(art.variants).filter(
                  (v) => v?.status === 'synced' || Boolean(v?.lastSyncedAt)
                ).length;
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
                        <span>{art.screenshots.length} 张配图</span>
                        {syncedCount > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-emerald-600">✓ 已同步 {syncedCount} 平台草稿</span>
                          </>
                        )}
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
              管理授权与一键多发 →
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
