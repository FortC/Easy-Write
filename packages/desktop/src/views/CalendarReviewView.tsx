import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  MEDIA_PLATFORMS,
  PLATFORM_LIST,
  PLATFORMS,
  formatDateYmd,
  type ContentScheduleItem,
  type PlatformId,
  type ScheduleStatus,
  type VariantPerformanceMetrics,
} from '@easywrite/core/shared';
import {
  PlatformGlyph,
  SCHEDULE_STATUS_META,
  VARIANT_STATUS_META,
  formatCompactNum,
} from '../components/PlatformGlyph';
import { useAppStore } from '../store/useAppStore';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const ALL_STATUSES: ScheduleStatus[] = [
  'planned',
  'awaiting_publish',
  'draft_synced',
  'published',
  'failed',
];

function buildMonthCells(year: number, monthIdx: number): Array<{ dateYmd: string; day: number; inMonth: boolean }> {
  const first = new Date(year, monthIdx, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday = 0
  const gridStart = new Date(year, monthIdx, 1 - startOffset);
  const cells: Array<{ dateYmd: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 35; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    cells.push({
      dateYmd: formatDateYmd(d),
      day: d.getDate(),
      inMonth: d.getMonth() === monthIdx,
    });
  }
  return cells;
}

export function CalendarReviewView() {
  const schedules = useAppStore((s) => s.schedules);
  const articles = useAppStore((s) => s.articles);
  const novels = useAppStore((s) => s.novels);
  const activeArticleId = useAppStore((s) => s.activeArticleId);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const setNav = useAppStore((s) => s.setNav);
  const saveSchedule = useAppStore((s) => s.saveSchedule);
  const deleteSchedule = useAppStore((s) => s.deleteSchedule);
  const updateVariantMetrics = useAppStore((s) => s.updateVariantMetrics);
  const notify = useAppStore((s) => s.notify);

  const [tab, setTab] = useState<'calendar' | 'review'>('calendar');
  const todayYmd = formatDateYmd(new Date());
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [statusFilter, setStatusFilter] = useState<ScheduleStatus | 'all'>('all');

  // Schedule editor modal state
  const [editingSchedule, setEditingSchedule] = useState<ContentScheduleItem | null>(null);
  const [isNewSchedule, setIsNewSchedule] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Episode review state
  const [selectedArticleId, setSelectedArticleId] = useState<string>(
    activeArticleId || articles[0]?.id || ''
  );
  const [editingVariant, setEditingVariant] = useState<{
    articleId: string;
    platform: PlatformId;
    status: 'draft' | 'ready' | 'synced' | 'published';
    metrics: VariantPerformanceMetrics;
  } | null>(null);
  const [savingMetrics, setSavingMetrics] = useState(false);

  const selectedArticle = useMemo(
    () => articles.find((a) => a.id === selectedArticleId) || articles[0] || null,
    [articles, selectedArticleId]
  );

  const cells = useMemo(() => buildMonthCells(cursor.year, cursor.month), [cursor.year, cursor.month]);

  const schedulesByDate = useMemo(() => {
    const map = new Map<string, ContentScheduleItem[]>();
    for (const item of schedules) {
      if (statusFilter !== 'all' && item.status !== statusFilter) continue;
      const dayKey = item.scheduledAt.slice(0, 10);
      const list = map.get(dayKey) || [];
      list.push(item);
      map.set(dayKey, list);
    }
    return map;
  }, [schedules, statusFilter]);

  const openNewSchedule = (dateYmd: string) => {
    const now = new Date().toISOString();
    const defaultArt = articles[0];
    setIsNewSchedule(true);
    setEditingSchedule({
      id: `sch_${Date.now().toString(36)}`,
      title: defaultArt ? defaultArt.title : '新内容排期计划',
      targetType: defaultArt ? 'media_article' : 'novel_chapter',
      targetId: defaultArt?.id || novels[0]?.id || '',
      platforms: ['csdn', 'zhihu', 'wechat'],
      scheduledAt: `${dateYmd}T19:00:00`,
      status: 'planned',
      note: '',
      createdAt: now,
      updatedAt: now,
    });
  };

  const openEditSchedule = (item: ContentScheduleItem) => {
    setIsNewSchedule(false);
    setEditingSchedule({ ...item, platforms: [...item.platforms] });
  };

  const handleSaveSchedule = async () => {
    if (!editingSchedule || !editingSchedule.title.trim()) {
      notify('请输入排期标题', 'warning');
      return;
    }
    setSavingSchedule(true);
    try {
      await saveSchedule({
        ...editingSchedule,
        updatedAt: new Date().toISOString(),
      });
      notify(isNewSchedule ? '已添加到发布排期日历' : '排期计划已更新', 'success');
      setEditingSchedule(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存排期失败', 'error');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await deleteSchedule(id);
      notify('已删除该条排期', 'info');
      setEditingSchedule(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const toggleSchedulePlatform = (pid: PlatformId) => {
    if (!editingSchedule) return;
    const exists = editingSchedule.platforms.includes(pid);
    const next = exists
      ? editingSchedule.platforms.filter((p) => p !== pid)
      : [...editingSchedule.platforms, pid];
    setEditingSchedule({ ...editingSchedule, platforms: next.length > 0 ? next : [pid] });
  };

  const stepMonth = (delta: number) => {
    const d = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: d.getFullYear(), month: d.getMonth() });
  };

  // Single-Article Review aggregates
  const reviewRows = useMemo(() => {
    if (!selectedArticle) return [];
    return MEDIA_PLATFORMS.map((meta) => {
      const v = selectedArticle.variants[meta.id];
      const m: VariantPerformanceMetrics = v?.metrics || {
        views: 0,
        likes: 0,
        comments: 0,
        favorites: 0,
        shares: 0,
      };
      const interactions = m.likes + m.comments + m.favorites + m.shares;
      const rate = m.views > 0 ? Number(((interactions / m.views) * 100).toFixed(2)) : 0;
      return {
        meta,
        variant: v,
        status: v?.status || 'draft',
        metrics: m,
        interactions,
        rate,
        url: m.publishedUrl || v?.lastSyncUrl || meta.draftBoxUrl,
      };
    });
  }, [selectedArticle]);

  const reviewTotals = useMemo(() => {
    const views = reviewRows.reduce((s, r) => s + r.metrics.views, 0);
    const likesFavs = reviewRows.reduce((s, r) => s + r.metrics.likes + r.metrics.favorites, 0);
    const commentsShares = reviewRows.reduce((s, r) => s + r.metrics.comments + r.metrics.shares, 0);
    const interactions = likesFavs + commentsShares;
    const avgRate = views > 0 ? Number(((interactions / views) * 100).toFixed(2)) : 0;
    const maxViews = Math.max(1, ...reviewRows.map((r) => r.metrics.views));
    return { views, likesFavs, commentsShares, interactions, avgRate, maxViews };
  }, [reviewRows]);

  const handleSaveVariantMetrics = async () => {
    if (!editingVariant) return;
    setSavingMetrics(true);
    try {
      await updateVariantMetrics(
        editingVariant.articleId,
        editingVariant.platform,
        editingVariant.metrics,
        editingVariant.status
      );
      notify(`已保存 ${PLATFORMS[editingVariant.platform].name} 单篇复盘数据`, 'success');
      setEditingVariant(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存复盘数据失败', 'error');
    } finally {
      setSavingMetrics(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 pb-6 pt-2">
      <div className="mx-auto max-w-[1680px] space-y-4">
        {/* Top Page Header + Segmented View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
              {tab === 'calendar' ? '发布排期日历' : '单篇全平台复盘'}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {tab === 'calendar'
                ? '一屏掌握 8 大平台内容发布节奏，点击日历任意日期即可快速安排排期或更新草稿状态。'
                : '横向对比同一篇稿件在 CSDN / 知乎 / 开源中国 / 公众号 / 小红书 / 抖音的阅读与互动表现。'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="ew-nav-track">
              <button
                onClick={() => setTab('calendar')}
                className={`ew-nav-pill ${tab === 'calendar' ? 'active' : ''}`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                排期日历
              </button>
              <button
                onClick={() => setTab('review')}
                className={`ew-nav-pill ${tab === 'review' ? 'active' : ''}`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                单篇复盘
              </button>
            </div>

            {tab === 'calendar' && (
              <button
                onClick={() => openNewSchedule(todayYmd)}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                新建排期
              </button>
            )}
          </div>
        </div>

        {/* ==================== TAB 1: PUBLISHING CALENDAR ==================== */}
        {tab === 'calendar' && (
          <>
            {/* Calendar Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => stepMonth(-1)}
                  className="ew-btn-subtle rounded-full p-1.5"
                  title="上个月"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="min-w-[116px] text-center text-sm font-semibold ew-tabular">
                  {cursor.year} 年 {cursor.month + 1} 月
                </div>
                <button
                  onClick={() => stepMonth(1)}
                  className="ew-btn-subtle rounded-full p-1.5"
                  title="下个月"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  onClick={() => {
                    const now = new Date();
                    setCursor({ year: now.getFullYear(), month: now.getMonth() });
                  }}
                  className="ew-btn-subtle ml-1 rounded-full px-3 py-1 text-xs font-medium"
                >
                  回到今天
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setStatusFilter('all')}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    statusFilter === 'all'
                      ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)]'
                  }`}
                >
                  全部 ({schedules.length})
                </button>
                {ALL_STATUSES.map((st) => {
                  const meta = SCHEDULE_STATUS_META[st];
                  const count = schedules.filter((s) => s.status === st).length;
                  return (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(statusFilter === st ? 'all' : st)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                        statusFilter === st
                          ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={
                          st === 'planned'
                            ? { boxShadow: 'inset 0 0 0 1.5px #8e8e93' }
                            : { backgroundColor: meta.dotColor }
                        }
                      />
                      {meta.label} {count > 0 ? `(${count})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 7-Column Calendar Panel */}
            <div className="ew-panel overflow-hidden">
              <div className="grid grid-cols-7 border-b border-[var(--border-subtle)]">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className="px-3 py-2.5 text-xs font-medium text-[var(--text-muted)]"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7">
                {cells.map((cell) => {
                  const isToday = cell.dateYmd === todayYmd;
                  const isPast = cell.dateYmd < todayYmd;
                  const items = schedulesByDate.get(cell.dateYmd) || [];

                  return (
                    <div
                      key={cell.dateYmd}
                      onClick={() => openNewSchedule(cell.dateYmd)}
                      className={`group flex min-h-[122px] cursor-pointer flex-col gap-1.5 border-b border-r border-[var(--border-subtle)] p-2 transition last:border-r-0 [&:nth-child(7n)]:border-r-0 ${
                        isToday
                          ? 'bg-[var(--accent)]/[0.06]'
                          : isPast || !cell.inMonth
                            ? 'bg-black/[0.015] dark:bg-white/[0.015]'
                            : 'hover:bg-[var(--bg-subtle)]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs font-semibold ew-tabular ${
                              isToday
                                ? 'text-[var(--accent)]'
                                : !cell.inMonth
                                  ? 'text-[var(--text-muted)]/50'
                                  : isPast
                                    ? 'text-[var(--text-muted)]'
                                    : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {cell.day}
                          </span>
                          {isToday && (
                            <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                              今天
                            </span>
                          )}
                        </div>
                        <span className="rounded-full p-0.5 text-[var(--text-muted)] opacity-0 transition group-hover:opacity-100">
                          <Plus className="h-3 w-3" />
                        </span>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        {items.map((item) => {
                          const stMeta = SCHEDULE_STATUS_META[item.status] || SCHEDULE_STATUS_META.planned;
                          const timeStr = item.scheduledAt.slice(11, 16) || '19:00';
                          return (
                            <button
                              key={item.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditSchedule(item);
                              }}
                              className={`flex flex-col gap-1 rounded-xl px-2 py-1.5 text-left transition ${
                                item.status === 'planned'
                                  ? 'border border-dashed border-[var(--border-strong)] bg-transparent hover:bg-[var(--bg-surface)]'
                                  : 'bg-[var(--bg-surface)] shadow-xs ring-1 ring-[var(--border-subtle)] hover:shadow-md'
                              }`}
                            >
                              <div className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                                {item.title}
                              </div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="inline-flex items-center gap-1 truncate text-[10px] text-[var(--text-secondary)]">
                                  <span
                                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                                    style={
                                      item.status === 'planned'
                                        ? { boxShadow: 'inset 0 0 0 1.4px #8e8e93' }
                                        : { backgroundColor: stMeta.dotColor }
                                    }
                                  />
                                  {stMeta.label} · {timeStr}
                                </span>
                                <span className="flex shrink-0 items-center -space-x-1">
                                  {item.platforms.slice(0, 3).map((pid) => (
                                    <PlatformGlyph key={pid} platform={pid} size={13} />
                                  ))}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-[var(--text-secondary)]">
              <div className="flex flex-wrap items-center gap-4">
                {ALL_STATUSES.map((st) => {
                  const meta = SCHEDULE_STATUS_META[st];
                  return (
                    <span key={st} className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={
                          st === 'planned'
                            ? { boxShadow: 'inset 0 0 0 1.5px #8e8e93' }
                            : { backgroundColor: meta.dotColor }
                        }
                      />
                      {meta.label}
                    </span>
                  );
                })}
              </div>
              <span className="text-[11.5px] text-[var(--text-muted)]">
                提示：点击日历任意日期格子即可新增排期；亦可通过 CLI `ew schedule add` 自动排期
              </span>
            </div>
          </>
        )}

        {/* ==================== TAB 2: SINGLE-ARTICLE MULTI-PLATFORM REVIEW ==================== */}
        {tab === 'review' && (
          <>
            {/* Article Selector Bar */}
            <div className="ew-panel flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="shrink-0 text-xs font-semibold text-[var(--text-secondary)]">
                  选择复盘稿件
                </span>
                <select
                  value={selectedArticle?.id || ''}
                  onChange={(e) => setSelectedArticleId(e.target.value)}
                  className="ew-input max-w-xl flex-1 truncate rounded-xl py-2 pl-3 pr-8 text-xs font-medium"
                >
                  {articles.length === 0 ? (
                    <option value="">暂无自媒体稿件</option>
                  ) : (
                    articles.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title}（{Object.keys(a.variants).length} 平台 · 更新于 {a.updatedAt.slice(0, 10)}）
                      </option>
                    ))
                  )}
                </select>
              </div>
              {selectedArticle && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setActiveArticle(selectedArticle.id);
                      setNav('media');
                    }}
                    className="ew-btn-subtle inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                  >
                    打开稿件编辑
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setNav('hub')}
                    className="ew-btn-primary inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                  >
                    <Send className="h-3.5 w-3.5" />
                    一键推送草稿
                  </button>
                </div>
              )}
            </div>

            {selectedArticle ? (
              <>
                {/* 4 Summary KPI Tiles */}
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div className="ew-panel p-5">
                    <div className="text-xs text-[var(--text-secondary)]">全平台总阅读 / 播放</div>
                    <div className="mt-1.5 text-[32px] font-semibold leading-none tracking-tight ew-tabular">
                      {formatCompactNum(reviewTotals.views)}
                    </div>
                    <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                      覆盖 {Object.keys(selectedArticle.variants).length} 个自媒体平台
                    </div>
                  </div>
                  <div className="ew-panel p-5">
                    <div className="text-xs text-[var(--text-secondary)]">点赞 + 收藏</div>
                    <div className="mt-1.5 text-[32px] font-semibold leading-none tracking-tight ew-tabular">
                      {formatCompactNum(reviewTotals.likesFavs)}
                    </div>
                    <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                      体现内容干货留存价值
                    </div>
                  </div>
                  <div className="ew-panel p-5">
                    <div className="text-xs text-[var(--text-secondary)]">评论 + 转发</div>
                    <div className="mt-1.5 text-[32px] font-semibold leading-none tracking-tight ew-tabular">
                      {formatCompactNum(reviewTotals.commentsShares)}
                    </div>
                    <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                      体现话题讨论与传播势能
                    </div>
                  </div>
                  <div className="ew-panel p-5">
                    <div className="text-xs text-[var(--text-secondary)]">全平台综合互动率</div>
                    <div className="mt-1.5 text-[32px] font-semibold leading-none tracking-tight text-[var(--good)] ew-tabular">
                      {reviewTotals.avgRate.toFixed(2)}%
                    </div>
                    <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                      总互动 {reviewTotals.interactions.toLocaleString()} 次
                    </div>
                  </div>
                </div>

                {/* Multi-Platform Comparison Visual Bar Chart */}
                <div className="ew-panel p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold">各平台分发表现对比</h3>
                      <p className="text-[11.5px] text-[var(--text-muted)]">
                        按平台横向对比阅读/播放量与互动率，快速识别最适合本主题的高转化渠道
                      </p>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      点击下表「录入数据」即可实时刷新对比图
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {reviewRows.map((row) => {
                      const heightPct =
                        reviewTotals.views > 0
                          ? Math.max(8, Math.round((row.metrics.views / reviewTotals.maxViews) * 100))
                          : 8;
                      return (
                        <div
                          key={row.meta.id}
                          className="flex flex-col items-center rounded-2xl bg-[var(--bg-subtle)] p-3"
                        >
                          <div className="flex h-28 w-full items-end justify-center pb-1">
                            <div
                              className="ew-svg-bar w-9 rounded-t-xl transition-all duration-500"
                              style={{
                                height: `${heightPct}%`,
                                backgroundColor:
                                  row.meta.id === 'douyin' ? '#0a84ff' : row.meta.accentColor,
                                opacity: row.metrics.views > 0 ? 0.92 : 0.22,
                              }}
                            />
                          </div>
                          <div className="mt-2 text-sm font-semibold ew-tabular">
                            {formatCompactNum(row.metrics.views)}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                            <PlatformGlyph platform={row.meta.id} size={16} />
                            {row.meta.shortName}
                          </div>
                          <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)] ew-tabular">
                            互动率 {row.rate.toFixed(1)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Full-Platform Review Table (Maitian episode.jpg style) */}
                <div className="ew-panel overflow-hidden p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold">全平台明细复盘表</h3>
                    <span className="text-xs text-[var(--text-muted)]">
                      《{selectedArticle.title}》
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-[11.5px] text-[var(--text-muted)]">
                          <th className="py-2.5 pr-4 font-medium">平台</th>
                          <th className="px-3 py-2.5 font-medium">状态</th>
                          <th className="px-3 py-2.5 text-right font-medium">阅读 / 播放</th>
                          <th className="px-3 py-2.5 text-right font-medium">点赞</th>
                          <th className="px-3 py-2.5 text-right font-medium">评论</th>
                          <th className="px-3 py-2.5 text-right font-medium">收藏</th>
                          <th className="px-3 py-2.5 text-right font-medium">转发</th>
                          <th className="px-3 py-2.5 text-right font-medium">互动率</th>
                          <th className="py-2.5 pl-4 text-right font-medium">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reviewRows.map((row) => {
                          const st = VARIANT_STATUS_META[row.status] || VARIANT_STATUS_META.draft;
                          const barPct =
                            reviewTotals.views > 0
                              ? Math.min(100, Math.round((row.metrics.views / reviewTotals.maxViews) * 100))
                              : 0;
                          return (
                            <tr
                              key={row.meta.id}
                              className="border-b border-[var(--border-subtle)] last:border-b-0 hover:bg-black/[0.015] dark:hover:bg-white/[0.02]"
                            >
                              <td className="py-3 pr-4">
                                <div className="flex items-center gap-2.5">
                                  <PlatformGlyph platform={row.meta.id} size={22} />
                                  <div>
                                    <div className="font-semibold text-[var(--text-primary)]">
                                      {row.meta.name}
                                    </div>
                                    <div className="max-w-[200px] truncate text-[11px] text-[var(--text-muted)]">
                                      {row.variant?.title || '尚未生成该平台版本'}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <span className={`ew-st-chip ${st.chipClass}`}>
                                  <span className="dot" />
                                  {st.label}
                                </span>
                              </td>
                              <td className="px-3 py-3 text-right ew-tabular">
                                <div className="font-semibold">{row.metrics.views.toLocaleString()}</div>
                                <div className="ml-auto mt-1 h-1 w-20 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${barPct}%`,
                                      backgroundColor:
                                        row.meta.id === 'douyin' ? '#0a84ff' : row.meta.accentColor,
                                    }}
                                  />
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right ew-tabular">
                                {row.metrics.likes.toLocaleString()}
                              </td>
                              <td className="px-3 py-3 text-right ew-tabular">
                                {row.metrics.comments.toLocaleString()}
                              </td>
                              <td className="px-3 py-3 text-right ew-tabular">
                                {row.metrics.favorites.toLocaleString()}
                              </td>
                              <td className="px-3 py-3 text-right ew-tabular">
                                {row.metrics.shares.toLocaleString()}
                              </td>
                              <td className="px-3 py-3 text-right font-semibold text-[var(--good)] ew-tabular">
                                {row.rate.toFixed(1)}%
                              </td>
                              <td className="py-3 pl-4 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    onClick={() =>
                                      setEditingVariant({
                                        articleId: selectedArticle.id,
                                        platform: row.meta.id,
                                        status: row.status,
                                        metrics: { ...row.metrics },
                                      })
                                    }
                                    className="ew-btn-subtle inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    录入数据
                                  </button>
                                  <button
                                    onClick={() =>
                                      void window.easywrite.openPlatformDraftBox(row.meta.id, row.url)
                                    }
                                    className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--accent)] hover:underline"
                                  >
                                    打开
                                    <ExternalLink className="h-3 w-3" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="ew-panel flex flex-col items-center justify-center py-20 text-center">
                <p className="text-sm font-medium text-[var(--text-secondary)]">
                  还没有可复盘的自媒体稿件
                </p>
                <button
                  onClick={() => setNav('media')}
                  className="ew-btn-primary mt-4 rounded-full px-5 py-2 text-xs font-semibold"
                >
                  前往自媒体工坊创建第一篇稿件
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* ==================== MODAL: ADD / EDIT SCHEDULE ==================== */}
      {editingSchedule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setEditingSchedule(null)}
        >
          <div className="ew-panel w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {isNewSchedule ? '新建内容排期' : '编辑排期计划'}
              </h3>
              <button
                onClick={() => setEditingSchedule(null)}
                className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  关联已有稿件 / 小说（选填，选中后自动填充标题）
                </label>
                <select
                  value={editingSchedule.targetId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const art = articles.find((a) => a.id === id);
                    if (art) {
                      setEditingSchedule({
                        ...editingSchedule,
                        targetType: 'media_article',
                        targetId: art.id,
                        title: art.title,
                      });
                      return;
                    }
                    const nov = novels.find((n) => n.id === id);
                    if (nov) {
                      setEditingSchedule({
                        ...editingSchedule,
                        targetType: 'novel_chapter',
                        targetId: nov.id,
                        title: `《${nov.title}》最新章更新`,
                        platforms: [nov.targetPlatform === 'qidian' ? 'qidian' : 'fanqie'],
                      });
                    }
                  }}
                  className="ew-input w-full rounded-xl px-3 py-2"
                >
                  <option value="">自定义排期主题</option>
                  {articles.map((a) => (
                    <option key={a.id} value={a.id}>
                      [自媒体] {a.title}
                    </option>
                  ))}
                  {novels.map((n) => (
                    <option key={n.id} value={n.id}>
                      [小说] 《{n.title}》
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">排期标题</label>
                <input
                  value={editingSchedule.title}
                  onChange={(e) => setEditingSchedule({ ...editingSchedule, title: e.target.value })}
                  className="ew-input w-full rounded-xl px-3 py-2"
                  placeholder="例如：EasyWrite v1.3 架构实战拆解"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">计划日期</label>
                  <input
                    type="date"
                    value={editingSchedule.scheduledAt.slice(0, 10)}
                    onChange={(e) => {
                      const time = editingSchedule.scheduledAt.slice(11, 16) || '19:00';
                      setEditingSchedule({
                        ...editingSchedule,
                        scheduledAt: `${e.target.value}T${time}:00`,
                      });
                    }}
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">计划时间</label>
                  <input
                    type="time"
                    value={editingSchedule.scheduledAt.slice(11, 16) || '19:00'}
                    onChange={(e) => {
                      const date = editingSchedule.scheduledAt.slice(0, 10) || todayYmd;
                      setEditingSchedule({
                        ...editingSchedule,
                        scheduledAt: `${date}T${e.target.value}:00`,
                      });
                    }}
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">当前状态</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_STATUSES.map((st) => {
                    const meta = SCHEDULE_STATUS_META[st];
                    const active = editingSchedule.status === st;
                    return (
                      <button
                        key={st}
                        onClick={() => setEditingSchedule({ ...editingSchedule, status: st })}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition ${
                          active
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: active ? '#fff' : meta.dotColor }}
                        />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">分发目标平台</label>
                <div className="flex flex-wrap gap-1.5">
                  {PLATFORM_LIST.map((p) => {
                    const selected = editingSchedule.platforms.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        onClick={() => toggleSchedulePlatform(p.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <PlatformGlyph platform={p.id} size={15} />
                        {p.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">备注</label>
                <textarea
                  rows={2}
                  value={editingSchedule.note || ''}
                  onChange={(e) => setEditingSchedule({ ...editingSchedule, note: e.target.value })}
                  placeholder="记录配图要求、标题 A/B 测试点或发布提醒..."
                  className="ew-input w-full resize-none rounded-xl px-3 py-2"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {!isNewSchedule && (
                  <button
                    onClick={() => void handleDeleteSchedule(editingSchedule.id)}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--crit)] hover:bg-[var(--crit-bg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditingSchedule(null)}
                  className="ew-btn-subtle rounded-full px-4 py-1.5 text-xs font-semibold"
                >
                  取消
                </button>
                <button
                  disabled={savingSchedule}
                  onClick={() => void handleSaveSchedule()}
                  className="ew-btn-primary rounded-full px-5 py-1.5 text-xs font-semibold"
                >
                  {savingSchedule ? '保存中...' : '保存排期'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: EDIT VARIANT REVIEW METRICS ==================== */}
      {editingVariant && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setEditingVariant(null)}
        >
          <div className="ew-panel w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <PlatformGlyph platform={editingVariant.platform} size={26} />
                <div>
                  <h3 className="text-sm font-bold">
                    {PLATFORMS[editingVariant.platform].name} 单篇复盘数据
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    保存后将同步更新单篇复盘表与大屏统计
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditingVariant(null)}
                className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">发布状态</label>
                <div className="flex flex-wrap gap-1.5">
                  {(['draft', 'ready', 'synced', 'published'] as const).map((st) => (
                    <button
                      key={st}
                      onClick={() => setEditingVariant({ ...editingVariant, status: st })}
                      className={`rounded-full px-3 py-1 font-medium transition ${
                        editingVariant.status === st
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {VARIANT_STATUS_META[st].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">阅读 / 播放</label>
                  <input
                    type="number"
                    value={editingVariant.metrics.views}
                    onChange={(e) =>
                      setEditingVariant({
                        ...editingVariant,
                        metrics: { ...editingVariant.metrics, views: Number(e.target.value) || 0 },
                      })
                    }
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">点赞</label>
                  <input
                    type="number"
                    value={editingVariant.metrics.likes}
                    onChange={(e) =>
                      setEditingVariant({
                        ...editingVariant,
                        metrics: { ...editingVariant.metrics, likes: Number(e.target.value) || 0 },
                      })
                    }
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">评论</label>
                  <input
                    type="number"
                    value={editingVariant.metrics.comments}
                    onChange={(e) =>
                      setEditingVariant({
                        ...editingVariant,
                        metrics: { ...editingVariant.metrics, comments: Number(e.target.value) || 0 },
                      })
                    }
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">收藏</label>
                  <input
                    type="number"
                    value={editingVariant.metrics.favorites}
                    onChange={(e) =>
                      setEditingVariant({
                        ...editingVariant,
                        metrics: { ...editingVariant.metrics, favorites: Number(e.target.value) || 0 },
                      })
                    }
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">转发 / 分享</label>
                  <input
                    type="number"
                    value={editingVariant.metrics.shares}
                    onChange={(e) =>
                      setEditingVariant({
                        ...editingVariant,
                        metrics: { ...editingVariant.metrics, shares: Number(e.target.value) || 0 },
                      })
                    }
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                    已发布文章链接（选填）
                  </label>
                  <input
                    value={editingVariant.metrics.publishedUrl || ''}
                    onChange={(e) =>
                      setEditingVariant({
                        ...editingVariant,
                        metrics: { ...editingVariant.metrics, publishedUrl: e.target.value },
                      })
                    }
                    placeholder="https://..."
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setEditingVariant(null)}
                className="ew-btn-subtle rounded-full px-4 py-1.5 text-xs font-semibold"
              >
                取消
              </button>
              <button
                disabled={savingMetrics}
                onClick={() => void handleSaveVariantMetrics()}
                className="ew-btn-primary rounded-full px-5 py-1.5 text-xs font-semibold"
              >
                {savingMetrics ? '保存中...' : '保存数据'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
