import { useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  Loader2,
  LogIn,
  LogOut,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  MEDIA_PLATFORMS,
  PLATFORM_LIST,
  PLATFORMS,
  renderMarkdownToWeChatHtml,
  type MediaArticle,
  type PlatformId,
} from '@easywrite/core/shared';
import { useAppStore } from '../store/useAppStore';

const CLI_PRESETS = [
  { label: '能力清单 (Agent Schema)', args: ['capabilities', '--json'] },
  { label: '平台授权状态', args: ['auth', 'status', '--json'] },
  { label: 'Bridge 连通性', args: ['bridge', 'status', '--json'] },
  { label: '列出小说项目', args: ['novel', 'list', '--json'] },
  { label: '列出草稿列表', args: ['draft', 'list', '--json'] },
];

export function DistributionHubView() {
  const articles = useAppStore((s) => s.articles);
  const novels = useAppStore((s) => s.novels);
  const accounts = useAppStore((s) => s.accounts);
  const pushRecords = useAppStore((s) => s.pushRecords);
  const bridgeInfo = useAppStore((s) => s.bridgeInfo);
  const setAccounts = useAppStore((s) => s.setAccounts);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const setActiveNovel = useAppStore((s) => s.setActiveNovel);
  const setNav = useAppStore((s) => s.setNav);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const notify = useAppStore((s) => s.notify);

  const [checking, setChecking] = useState(false);
  const [archiveFilter, setArchiveFilter] = useState<'all' | 'article' | 'novel'>('all');
  const [archiveQuery, setArchiveQuery] = useState('');
  const [selectedTargetsMap, setSelectedTargetsMap] = useState<Record<string, PlatformId[]>>({});
  const [batchPushingId, setBatchPushingId] = useState<string | null>(null);

  const [cliCommandInput, setCliCommandInput] = useState('capabilities --json');
  const [cliOutput, setCliOutput] = useState('');
  const [cliRunning, setCliRunning] = useState(false);

  const getSelectedTargets = (article: MediaArticle): PlatformId[] => {
    if (selectedTargetsMap[article.id]) return selectedTargetsMap[article.id];
    const existing = Object.keys(article.variants) as PlatformId[];
    const preferred = existing.filter((p) => p === 'csdn' || p === 'zhihu' || p === 'oschina' || p === 'wechat');
    return preferred.length > 0 ? preferred : existing.slice(0, 3);
  };

  const toggleTarget = (article: MediaArticle, platform: PlatformId) => {
    const cur = getSelectedTargets(article);
    const next = cur.includes(platform) ? cur.filter((p) => p !== platform) : [...cur, platform];
    setSelectedTargetsMap((prev) => ({ ...prev, [article.id]: next }));
  };

  const filteredArticles = useMemo(() => {
    if (archiveFilter === 'novel') return [];
    const q = archiveQuery.trim().toLowerCase();
    return articles.filter((a) => !q || a.title.toLowerCase().includes(q) || a.prompt.toLowerCase().includes(q));
  }, [articles, archiveFilter, archiveQuery]);

  const archivedNovelChapters = useMemo(() => {
    if (archiveFilter === 'article') return [];
    const q = archiveQuery.trim().toLowerCase();
    return novels.flatMap((n) =>
      n.chapters
        .filter((c) => c.content.trim().length > 0)
        .filter(
          (c) =>
            !q ||
            n.title.toLowerCase().includes(q) ||
            c.title.toLowerCase().includes(q)
        )
        .map((c) => ({ novel: n, chapter: c }))
    );
  }, [novels, archiveFilter, archiveQuery]);

  const handleBatchPushArticle = async (article: MediaArticle) => {
    const targets = getSelectedTargets(article);
    if (targets.length === 0) {
      notify('请先勾选至少一个要同步草稿的目标平台', 'warning');
      return;
    }
    setBatchPushingId(article.id);
    let okCount = 0;
    let warnCount = 0;
    try {
      for (const p of targets) {
        const variant = article.variants[p];
        const title = variant?.title || article.title;
        const content = variant?.content || article.baseContent;
        const rec = await window.easywrite.pushDraft({
          targetType: 'media_article',
          targetId: article.id,
          subId: p,
          platform: p,
          title,
          content,
          htmlContent:
            p === 'wechat'
              ? variant?.htmlContent || renderMarkdownToWeChatHtml(content, variant?.wechatThemeId)
              : undefined,
          summary: variant?.summary || article.title,
          tags: variant?.tags || [],
          coverImagePath:
            variant?.coverImagePath ||
            article.screenshots[0]?.styledPath ||
            article.screenshots[0]?.rawPath,
          keepWindowOpen: true,
        });
        if (rec.status === 'success') okCount++;
        else warnCount++;
      }
      await refreshAll();
      notify(
        `批量同步完成：${okCount} 个平台已写入草稿箱${warnCount > 0 ? `，${warnCount} 个需窗口人工确认` : ''}，软件本地存档已全部更新！`,
        okCount > 0 ? 'success' : 'warning'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : '批量同步草稿失败', 'error');
    } finally {
      setBatchPushingId(null);
    }
  };

  const handlePushNovelChapter = async (
    novelId: string,
    chapterId: string,
    title: string,
    content: string,
    platform: 'fanqie' | 'qidian'
  ) => {
    const key = `${novelId}_${chapterId}_${platform}`;
    setBatchPushingId(key);
    try {
      const rec = await window.easywrite.pushDraft({
        targetType: 'novel_chapter',
        targetId: novelId,
        subId: chapterId,
        platform,
        title,
        content,
        keepWindowOpen: true,
      });
      await refreshAll();
      notify(rec.message, rec.status === 'success' ? 'success' : 'warning');
    } catch (err) {
      notify(err instanceof Error ? err.message : '章节同步失败', 'error');
    } finally {
      setBatchPushingId(null);
    }
  };

  const handleCheckAll = async () => {
    setChecking(true);
    try {
      const updated = await window.easywrite.checkAllAccounts();
      setAccounts(updated);
      notify('已刷新全部 8 个平台的本机授权状态', 'success');
    } finally {
      setChecking(false);
    }
  };

  const handleLogin = async (platform: PlatformId) => {
    await window.easywrite.openPlatformLogin(platform);
    notify(
      `已打开 ${PLATFORMS[platform].name} 官方安全登录窗口，登录完成后关闭窗口即自动同步状态。`,
      'info'
    );
  };

  const handleDisconnect = async (platform: PlatformId) => {
    const updated = await window.easywrite.disconnectPlatform(platform);
    setAccounts(updated);
    notify(`已清除 ${PLATFORMS[platform].name} 的本机登录会话`, 'info');
  };

  const runCli = async (args: string[]) => {
    setCliRunning(true);
    setCliCommandInput(args.join(' '));
    try {
      const res = await window.easywrite.runCliCommand(args);
      setCliOutput(
        `$ easywrite ${args.join(' ')}\n[exit ${res.exitCode}]\n\n${res.stdout || res.stderr || '(无输出)'}`
      );
    } catch (err) {
      setCliOutput(`执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCliRunning(false);
    }
  };

  const agentPromptSnippet = `你可以使用本机已安装的 EasyWrite CLI 来完成长篇小说续写、GitHub 项目源码分析、仿真截图与多平台草稿箱同步（自动存档且仅存草稿）：
1. 查看完整 JSON 能力清单：node "${bridgeInfo?.cliPath || 'packages/cli/dist/index.cjs'}" capabilities --json
2. 分析项目并生成多平台草稿：easywrite generate article --project <path-or-github-url> --platforms csdn,zhihu,wechat,xiaohongshu --json
3. 运行项目并自动截图美化：easywrite project capture <url-or-path> --routes /,/demo --frame macos --json
4. 将草稿推送至目标平台草稿箱（CSDN/知乎自动上传本地配图）：easywrite draft push <article-id> --to csdn,zhihu,oschina,wechat --json`;

  return (
    <div className="h-full overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Section 1: Software Draft Archive & One-Click Multi-Platform Publish Center */}
        <div className="ew-card rounded-2xl p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Archive className="h-5 w-5 text-[var(--accent)]" />
                软件本地草稿存档 & 一键多平台发布中心
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                所有桌面端与 CLI 生成或同步的稿件均永久存档于软件本地；支持勾选多平台一键推送草稿（CSDN / 知乎本地配图自动上传至平台图床），并随时点击直达各平台草稿箱发布。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] p-1 text-xs">
                {(
                  [
                    ['all', `全部 (${articles.length + archivedNovelChapters.length})`],
                    ['article', `自媒体 (${articles.length})`],
                    ['novel', `小说章节 (${archivedNovelChapters.length})`],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setArchiveFilter(k)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      archiveFilter === k
                        ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  value={archiveQuery}
                  onChange={(e) => setArchiveQuery(e.target.value)}
                  placeholder="搜索本地存档..."
                  className="ew-input w-44 rounded-xl py-1.5 pr-3 pl-8 text-xs"
                />
              </div>
              <button
                onClick={() => void refreshAll().then(() => notify('已刷新本地草稿存档', 'info'))}
                className="ew-btn-subtle rounded-xl p-2"
                title="刷新存档列表"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {filteredArticles.map((art) => {
              const selected = getSelectedTargets(art);
              const isBusy = batchPushingId === art.id;
              return (
                <div
                  key={art.id}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/12 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                          <FileText className="h-3 w-3" /> 自媒体存档
                        </span>
                        <h3 className="truncate text-sm font-bold">{art.title}</h3>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                        <span>ID: {art.id}</span>
                        <span>·</span>
                        <span>{Object.keys(art.variants).length} 平台版本</span>
                        <span>·</span>
                        <span>{art.screenshots.length} 张本地配图</span>
                        <span>·</span>
                        <span>更新于 {new Date(art.updatedAt).toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          setActiveArticle(art.id);
                          setNav('media');
                        }}
                        className="ew-btn-subtle inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> 打开编辑
                      </button>
                      <button
                        disabled={isBusy || selected.length === 0}
                        onClick={() => void handleBatchPushArticle(art)}
                        className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {isBusy ? '正在批量写入草稿...' : `一键同步已选 (${selected.length})`}
                      </button>
                    </div>
                  </div>

                  {/* Per-platform toggle & live sync status pills */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                    {MEDIA_PLATFORMS.map((p) => {
                      const variant = art.variants[p.id];
                      const isSynced = variant?.status === 'synced' || Boolean(variant?.lastSyncedAt);
                      const isChecked = selected.includes(p.id);
                      return (
                        <div
                          key={p.id}
                          className={`inline-flex items-center rounded-xl border text-xs transition ${
                            isChecked
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                          }`}
                        >
                          <button
                            onClick={() => toggleTarget(art, p.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-semibold"
                            title="点击勾选/取消一键同步该平台"
                          >
                            <span
                              className={`flex h-3.5 w-3.5 items-center justify-center rounded border text-[9px] ${
                                isChecked
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                  : 'border-[var(--border-subtle)]'
                              }`}
                            >
                              {isChecked && <Check className="h-2.5 w-2.5" />}
                            </span>
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: p.accentColor }}
                            />
                            <span>{p.shortName}</span>
                            {isSynced && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                已存草稿
                              </span>
                            )}
                          </button>
                          {isSynced && (
                            <button
                              onClick={() =>
                                void window.easywrite.openPlatformDraftBox(p.id, variant?.lastSyncUrl)
                              }
                              className="border-l border-[var(--border-subtle)] px-2 py-1.5 text-[11px] text-[var(--accent)] hover:bg-[var(--bg-subtle)]"
                              title={`打开 ${p.name} 已保存草稿去发布`}
                            >
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {archivedNovelChapters.map(({ novel, chapter }) => {
              const fanqieSynced = Boolean(chapter.syncedPlatforms?.fanqie);
              const qidianSynced = Boolean(chapter.syncedPlatforms?.qidian);
              return (
                <div
                  key={`${novel.id}_${chapter.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md bg-orange-500/12 px-2 py-0.5 text-[10px] font-bold text-orange-600">
                        <BookOpen className="h-3 w-3" /> 小说章节存档
                      </span>
                      <span className="truncate text-sm font-bold">
                        《{novel.title}》 {chapter.title}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                      <span>{chapter.wordCount.toLocaleString()} 字</span>
                      {fanqieSynced && <span className="text-emerald-600">✓ 已同步番茄草稿</span>}
                      {qidianSynced && <span className="text-emerald-600">✓ 已同步起点草稿</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setActiveNovel(novel.id, chapter.id);
                        setNav('novel');
                      }}
                      className="ew-btn-subtle rounded-xl px-3 py-1.5 text-xs font-semibold"
                    >
                      打开写作
                    </button>
                    <button
                      disabled={batchPushingId !== null}
                      onClick={() =>
                        void handlePushNovelChapter(
                          novel.id,
                          chapter.id,
                          chapter.title,
                          chapter.content,
                          'fanqie'
                        )
                      }
                      className="rounded-xl bg-[#FF5E3A] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      同步番茄草稿
                    </button>
                    <button
                      disabled={batchPushingId !== null}
                      onClick={() =>
                        void handlePushNovelChapter(
                          novel.id,
                          chapter.id,
                          chapter.title,
                          chapter.content,
                          'qidian'
                        )
                      }
                      className="rounded-xl bg-[#C8252C] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      同步起点草稿
                    </button>
                  </div>
                </div>
              );
            })}

            {filteredArticles.length === 0 && archivedNovelChapters.length === 0 && (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] py-10 text-center text-xs text-[var(--text-muted)]">
                暂无匹配的本地草稿存档，前往「自媒体」或「小说」创作后将自动归档至此。
              </div>
            )}
          </div>
        </div>

        {/* Section 2: 8-Platform Connection Matrix */}
        <div className="ew-card rounded-2xl p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                8 大平台安全授权与草稿箱连接中心
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                每个平台使用独立隔离持久化会话（persist partition），登录凭证仅存于本机；同步时<strong>仅存草稿、绝不自动发布、绝不绕过平台安全校验</strong>。
              </p>
            </div>
            <button
              disabled={checking}
              onClick={() => void handleCheckAll()}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              刷新全部连接状态
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORM_LIST.map((p) => {
              const acc = accounts.find((a) => a.platform === p.id);
              const isConnected = acc?.status === 'connected' || acc?.status === 'api_configured';
              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 text-sm font-bold">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: p.accentColor }}
                        />
                        {p.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isConnected
                            ? 'bg-emerald-500/15 text-emerald-600'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {acc?.status === 'api_configured'
                          ? '官方 API 就绪'
                          : isConnected
                            ? '已授权'
                            : '未连接'}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {acc?.note || p.draftBehaviorHint}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center gap-1.5">
                    <button
                      onClick={() => void handleLogin(p.id)}
                      className="ew-btn-primary flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold"
                    >
                      <LogIn className="h-3 w-3" /> {isConnected ? '重新登录' : '安全登录'}
                    </button>
                    <button
                      onClick={() => void window.easywrite.openPlatformDraftBox(p.id)}
                      className="ew-btn-subtle rounded-lg p-1.5"
                      title="打开该平台草稿箱"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    {isConnected && acc?.status === 'connected' && (
                      <button
                        onClick={() => void handleDisconnect(p.id)}
                        className="ew-btn-subtle rounded-lg p-1.5 text-red-500"
                        title="清除本机登录态"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 3: Recent Push History */}
        <div className="ew-card rounded-2xl p-6">
          <h2 className="mb-3 text-base font-bold">最近平台同步流水 ({pushRecords.length})</h2>
          {pushRecords.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] py-8 text-center text-xs text-[var(--text-muted)]">
              暂无同步记录，点击上方任意本地存档的「一键同步」后将在此追踪每次推送结果与草稿直达链接。
            </div>
          ) : (
            <div className="space-y-2">
              {pushRecords.slice(0, 15).map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="rounded px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: PLATFORMS[rec.platform]?.accentColor || '#4F46E5' }}
                      >
                        {PLATFORMS[rec.platform]?.name || rec.platform}
                      </span>
                      <span className="truncate font-bold">{rec.title}</span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {new Date(rec.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-secondary)]">{rec.message}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        rec.status === 'success'
                          ? 'bg-emerald-500/15 text-emerald-600'
                          : rec.status === 'needs_user_action'
                            ? 'bg-amber-500/15 text-amber-600'
                            : 'bg-red-500/15 text-red-600'
                      }`}
                    >
                      {rec.status === 'success' && <CheckCircle2 className="h-3 w-3" />}
                      {rec.status === 'success'
                        ? '已入草稿箱'
                        : rec.status === 'needs_user_action'
                          ? '待人工确认'
                          : '失败'}
                    </span>
                    <button
                      onClick={() =>
                        void window.easywrite.openPlatformDraftBox(rec.platform, rec.draftUrl)
                      }
                      className="ew-btn-subtle rounded-lg px-2.5 py-1 text-[11px]"
                    >
                      直达草稿去发布
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 4: Agent-Friendly CLI Console */}
        <div className="ew-card rounded-2xl p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Terminal className="h-5 w-5 text-[var(--accent)]" />
                EasyWrite CLI & 外部 AI Agent 接入控制台
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                全部子命令均支持 <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">--json</code> 机器可读协议，并自动通过本地 Bridge（127.0.0.1:{bridgeInfo?.port || 18932}）复用桌面端已授权会话、自动图床上传与 Chromium 截图引擎。
              </p>
            </div>
            <button
              onClick={async () => {
                await window.easywrite.copyRichText({ text: agentPromptSnippet });
                notify('已复制外部 Agent 接入指令模板，可直接粘贴给 Claude Code / Cursor / Antigravity！', 'success');
              }}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              <Copy className="h-3.5 w-3.5" /> 复制外部 Agent 接入提示词
            </button>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {CLI_PRESETS.map((preset) => (
              <button
                key={preset.label}
                disabled={cliRunning}
                onClick={() => void runCli(preset.args)}
                className="ew-btn-subtle rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs">
              <span className="font-bold text-[var(--accent)]">easywrite</span>
              <input
                value={cliCommandInput}
                onChange={(e) => setCliCommandInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const args = cliCommandInput.trim().split(/\s+/).filter(Boolean);
                    void runCli(args);
                  }
                }}
                className="w-full bg-transparent outline-none"
                placeholder="输入任意 CLI 参数，如：draft list --json"
              />
            </div>
            <button
              disabled={cliRunning}
              onClick={() => {
                const args = cliCommandInput.trim().split(/\s+/).filter(Boolean);
                void runCli(args);
              }}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              {cliRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              执行
            </button>
          </div>

          <pre className="mt-3 max-h-72 overflow-auto rounded-xl bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-emerald-300">
            {cliOutput || '# 点击上方快捷预设或输入命令体验 easywrite CLI 实时输出（完整支持 --json 给外部 Agent 解析）'}
          </pre>
        </div>
      </div>
    </div>
  );
}
