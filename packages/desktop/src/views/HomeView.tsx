import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  Bot,
  CalendarDays,
  ChevronRight,
  Edit3,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Send,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  PLATFORM_LIST,
  PLATFORMS,
  sumRecordValues,
  type DailyActivityMetric,
  type MediaArticle,
  type MediaPlatformVariant,
  type NovelProject,
  type PlatformId,
  type PlatformSnapshotMetric,
} from '@easywrite/core/shared';
import {
  PlatformGlyph,
  SCHEDULE_STATUS_META,
  VARIANT_STATUS_META,
  formatCompactNum,
} from '../components/PlatformGlyph';
import { useAppStore } from '../store/useAppStore';

type HeroSlide =
  | { kind: 'article'; id: string; badge: string; statusTone: 'ok' | 'wait' | 'warn'; data: MediaArticle }
  | { kind: 'novel'; id: string; badge: string; statusTone: 'ok' | 'wait' | 'warn'; data: NovelProject };

const STACK_PLATFORMS: PlatformId[] = [
  'csdn',
  'zhihu',
  'wechat',
  'xiaohongshu',
  'douyin',
  'oschina',
  'fanqie',
  'qidian',
];

function getChartPlatformColor(p: PlatformId): string {
  return p === 'douyin' ? 'var(--plat-douyin)' : PLATFORMS[p].accentColor;
}

function buildRealSparklinePoints(
  platform: PlatformId,
  dailyMetrics: DailyActivityMetric[],
  snapshot: PlatformSnapshotMetric
): number[] {
  // Never draw a colored growth curve for platforms without real synced/manual metrics
  if (!snapshot.dataSource || snapshot.dataSource === 'none') return [];
  const recent = dailyMetrics.slice(-12);
  const series = recent.map(
    (d) =>
      (d.viewsByPlatform[platform] || 0) +
      (d.followersDeltaByPlatform[platform] || 0) * 15
  );
  if (series.some((v) => v > 0)) {
    return series.length >= 2 ? series : [0, series[0]];
  }
  if (snapshot.followers > 0 || snapshot.totalViews > 0) {
    const val = Math.max(1, snapshot.followers || snapshot.totalViews);
    const prev = Math.max(0, val - Math.max(0, snapshot.followersDelta7d));
    return [prev, Math.round((prev + val) / 2), val];
  }
  return [];
}

function AreaSparkline({ values, color, id }: { values: number[]; color: string; id: string }) {
  const w = 160;
  const h = 36;
  if (values.length < 2) {
    return (
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-9 w-full">
        <line
          x1={0}
          x2={w}
          y1={h - 6}
          y2={h - 6}
          stroke="var(--border-strong)"
          strokeDasharray="3 4"
          strokeWidth="1.2"
        />
      </svg>
    );
  }

  const padY = 4;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - padY - ((v - min) / span) * (h - padY * 2);
    return [x, y] as const;
  });

  let linePath = '';
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (i === 0) {
      linePath = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
    } else {
      const [px, py] = pts[i - 1];
      const cx = ((px + x) / 2).toFixed(1);
      linePath += ` C ${cx} ${py.toFixed(1)}, ${cx} ${y.toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
  }
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;
  const last = pts[pts.length - 1] || [w, h / 2];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-9 w-full overflow-visible">
      <defs>
        <linearGradient id={`sp-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.24" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#sp-${id})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last[0]} cy={last[1]} r="2.6" fill={color} />
    </svg>
  );
}

function StackedActivityChart({
  dailyMetrics,
  mode,
  onSyncReal,
  onOpenAgents,
}: {
  dailyMetrics: DailyActivityMetric[];
  mode: 'followers' | 'words';
  onSyncReal: () => void;
  onOpenAgents: () => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const days = dailyMetrics.slice(-14);

  const computed = useMemo(() => {
    return days.map((d) => {
      const segments = STACK_PLATFORMS.map((p) => {
        const val =
          mode === 'followers'
            ? (d.followersDeltaByPlatform[p] || 0) * 10 + Math.round((d.viewsByPlatform[p] || 0) / 40)
            : d.wordsByPlatform[p] || 0;
        return { platform: p, value: Math.max(0, val), color: getChartPlatformColor(p) };
      }).filter((s) => s.value > 0);
      const total = segments.reduce((acc, s) => acc + s.value, 0);
      const rawFollowers = sumRecordValues(d.followersDeltaByPlatform);
      const rawViews = sumRecordValues(d.viewsByPlatform);
      const rawWords = sumRecordValues(d.wordsByPlatform);
      return {
        date: d.date,
        shortDate: d.date.slice(5),
        milestone: d.milestoneLabel,
        segments,
        total,
        rawFollowers,
        rawViews,
        rawWords,
      };
    });
  }, [days, mode]);

  const hasAnyBars = computed.some((c) => c.total > 0);

  if (!hasAnyBars) {
    return (
      <div className="mt-3 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/60 px-4 py-6 text-center">
        <div className="text-xs font-semibold text-[var(--text-primary)]">
          {mode === 'followers'
            ? '暂无已采集的平台粉丝/曝光走势（绝不使用假数据）'
            : '暂无每日创作字数走势记录'}
        </div>
        <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-[var(--text-muted)]">
          {mode === 'followers'
            ? '前往「草稿箱」登录你使用的平台后，点击「采集真实数据」即可自动拉取真实粉丝与阅读趋势。'
            : '每次写作存档、推送草稿或派出子代理写完文章后，系统都会自动沉淀真实的每日产出柱状图。'}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {mode === 'followers' ? (
            <button
              onClick={onSyncReal}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11.5px] font-semibold"
            >
              <RefreshCw className="h-3 w-3" />
              采集已授权平台真实数据
            </button>
          ) : (
            <button
              onClick={onOpenAgents}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11.5px] font-semibold"
            >
              <Bot className="h-3.5 w-3.5" />
              派出子代理写第一篇
            </button>
          )}
        </div>
      </div>
    );
  }

  const maxTotal = Math.max(10, ...computed.map((c) => c.total));
  const chartW = 500;
  const chartH = 158;
  const topPad = 24;
  const bottomPad = 22;
  const plotH = chartH - topPad - bottomPad;
  const colW = chartW / Math.max(1, computed.length);
  const barW = Math.min(24, Math.max(12, colW * 0.48));
  const hovered = hoverIdx !== null ? computed[hoverIdx] : null;

  return (
    <div className="relative flex flex-1 flex-col justify-end">
      {hovered && (
        <div className="pointer-events-none absolute right-1 top-0 z-20 rounded-xl bg-[#1d1d1f]/92 px-3 py-2 text-[11px] text-white shadow-lg backdrop-blur-md">
          <div className="font-semibold">
            {hovered.date}
            {hovered.milestone ? ` · ${hovered.milestone}` : ''}
          </div>
          <div className="mt-0.5 text-white/80 ew-tabular">
            {mode === 'followers'
              ? `净增粉 +${hovered.rawFollowers} · 曝光 +${formatCompactNum(hovered.rawViews)}`
              : `当日真实创作 ${hovered.rawWords.toLocaleString()} 字`}
          </div>
        </div>
      )}

      <svg
        viewBox={`0 0 ${chartW} ${chartH}`}
        className="h-[164px] w-full select-none overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = topPad + plotH * (1 - ratio);
          return (
            <line
              key={ratio}
              x1={0}
              x2={chartW}
              y1={y}
              y2={y}
              stroke="var(--border-subtle)"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
          );
        })}

        {computed.map((day, i) => {
          const cx = i * colW + colW / 2;
          const x = cx - barW / 2;
          let yCursor = topPad + plotH;
          const isHovered = hoverIdx === i;

          return (
            <g key={day.date} onMouseEnter={() => setHoverIdx(i)} className="cursor-pointer">
              <rect
                x={i * colW}
                y={0}
                width={colW}
                height={chartH}
                fill={isHovered ? 'var(--accent-soft)' : 'transparent'}
                rx="6"
              />

              {day.milestone && (
                <g>
                  <line
                    x1={cx}
                    x2={cx}
                    y1={14}
                    y2={topPad + plotH}
                    stroke="var(--accent)"
                    strokeOpacity="0.35"
                    strokeDasharray="2.5 2.5"
                    strokeWidth="1"
                  />
                  <rect
                    x={Math.max(2, Math.min(chartW - 76, cx - 36))}
                    y={1}
                    width={72}
                    height={15}
                    rx={7.5}
                    fill="var(--info-bg)"
                  />
                  <text
                    x={Math.max(38, Math.min(chartW - 40, cx))}
                    y={11.5}
                    textAnchor="middle"
                    style={{ fontSize: '9px', fontWeight: 600, fill: 'var(--info)' }}
                  >
                    {day.milestone.slice(0, 7)}
                  </text>
                </g>
              )}

              {day.segments.map((seg, sIdx) => {
                const segH = Math.max(2.5, (seg.value / maxTotal) * plotH);
                yCursor -= segH;
                const isTop = sIdx === day.segments.length - 1;
                return (
                  <rect
                    key={seg.platform}
                    x={x}
                    y={yCursor}
                    width={barW}
                    height={Math.max(2, segH - 0.5)}
                    rx={isTop ? 3.5 : 1}
                    fill={seg.color}
                    fillOpacity={isHovered ? 1 : 0.9}
                    className="ew-svg-bar"
                    style={{ animationDelay: `${i * 15}ms` }}
                  />
                );
              })}

              {(i % 2 === 0 || i === computed.length - 1 || computed.length <= 7) && (
                <text
                  x={cx}
                  y={chartH - 5}
                  textAnchor="middle"
                  style={{
                    fontSize: '9.5px',
                    fill: isHovered ? 'var(--text-primary)' : 'var(--text-muted)',
                    fontWeight: isHovered ? 600 : 400,
                  }}
                >
                  {day.shortDate}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function HomeView() {
  const dashboard = useAppStore((s) => s.dashboard);
  const overview = useAppStore((s) => s.overview);
  const settings = useAppStore((s) => s.settings);
  const novels = useAppStore((s) => s.novels);
  const articles = useAppStore((s) => s.articles);
  const accounts = useAppStore((s) => s.accounts);
  const pushRecords = useAppStore((s) => s.pushRecords);
  const swarmMissions = useAppStore((s) => s.swarmMissions);
  const syncingMetrics = useAppStore((s) => s.syncingMetrics);
  const kioskMode = useAppStore((s) => s.kioskMode);
  const setKioskMode = useAppStore((s) => s.setKioskMode);
  const setNav = useAppStore((s) => s.setNav);
  const setActiveNovel = useAppStore((s) => s.setActiveNovel);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const saveArticle = useAppStore((s) => s.saveArticle);
  const updatePlatformStats = useAppStore((s) => s.updatePlatformStats);
  const syncAllPlatformMetrics = useAppStore((s) => s.syncAllPlatformMetrics);
  const syncPlatformMetrics = useAppStore((s) => s.syncPlatformMetrics);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const notify = useAppStore((s) => s.notify);

  const [heroIdx, setHeroIdx] = useState(0);
  const [heroCoverDataUrl, setHeroCoverDataUrl] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'followers' | 'words'>(() =>
    dashboard?.hasRealPlatformData ? 'followers' : 'words'
  );
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickInput, setQuickInput] = useState('');
  const [quickBusy, setQuickBusy] = useState<'media' | 'novel' | null>(null);
  const [sendingFeishu, setSendingFeishu] = useState(false);
  const [editingStat, setEditingStat] = useState<PlatformSnapshotMetric | null>(null);
  const [savingStat, setSavingStat] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);

  const heroSlides = useMemo<HeroSlide[]>(() => {
    const slides: HeroSlide[] = [];
    for (const art of articles.slice(0, 2)) {
      const variants = Object.values(art.variants).filter(Boolean);
      const synced = variants.filter((v) => v?.status === 'synced' || v?.status === 'published').length;
      slides.push({
        kind: 'article',
        id: art.id,
        badge: art.title.slice(0, 10),
        statusTone: synced >= 3 ? 'ok' : synced > 0 ? 'wait' : 'warn',
        data: art,
      });
    }
    if (novels[0]) {
      slides.push({
        kind: 'novel',
        id: novels[0].id,
        badge: `《${novels[0].title.slice(0, 8)}》`,
        statusTone: 'ok',
        data: novels[0],
      });
    }
    return slides;
  }, [articles, novels]);

  const currentHero = heroSlides[heroIdx % Math.max(1, heroSlides.length)] || null;

  useEffect(() => {
    let active = true;
    if (currentHero?.kind === 'article' && currentHero.data.screenshots.length > 0) {
      const shot = currentHero.data.screenshots[0];
      const imgPath = shot.styledPath || shot.rawPath;
      if (imgPath) {
        window.easywrite
          .readImageAsDataUrl(imgPath)
          .then((url) => {
            if (active && url) setHeroCoverDataUrl(url);
          })
          .catch(() => {
            if (active) setHeroCoverDataUrl(null);
          });
        return () => {
          active = false;
        };
      }
    }
    setHeroCoverDataUrl(null);
    return () => {
      active = false;
    };
  }, [currentHero?.id, currentHero?.kind]);

  const handleSyncAllReal = async () => {
    try {
      const results = await syncAllPlatformMetrics();
      const okList = results.filter((r) => r.ok);
      const errList = results.filter((r) => !r.ok && !r.skipped);
      if (okList.length > 0) {
        notify(`已成功采集 ${okList.length} 个已授权平台的真实数据！`, 'success');
        setChartMode('followers');
      } else if (errList.length > 0) {
        notify(errList[0].message, 'warning');
      } else {
        notify('当前尚未登录授权任何平台（0/8），请先前往「草稿箱」登录你需要接入的平台！', 'info');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '数据采集异常', 'error');
    }
  };

  const handleSyncOneReal = async (platform: PlatformId) => {
    try {
      const res = await syncPlatformMetrics(platform);
      notify(res.message, res.ok ? 'success' : res.skipped ? 'info' : 'warning');
      if (res.ok && res.snapshot) {
        setEditingStat({ ...res.snapshot });
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '采集失败', 'error');
    }
  };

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
      setQuickOpen(false);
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
      setQuickOpen(false);
      setNav('novel');
      notify(`已构建《${res.novel.title}》世界观、角色库与开篇大纲！`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '快速开书失败', 'error');
    } finally {
      setQuickBusy(null);
    }
  };

  const handlePushFeishu = async () => {
    setSendingFeishu(true);
    try {
      const res = await window.easywrite.sendFeishuDailyCard();
      notify(res.message, res.ok ? 'success' : 'warning');
      if (!res.ok && res.message.includes('Webhook')) {
        setNav('settings');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '飞书推送失败', 'error');
    } finally {
      setSendingFeishu(false);
    }
  };

  const handleSaveStatModal = async () => {
    if (!editingStat) return;
    setSavingStat(true);
    try {
      await updatePlatformStats(editingStat.platform, {
        followers: Number(editingStat.followers) || 0,
        followersDeltaToday: Number(editingStat.followersDeltaToday) || 0,
        followersDelta7d: Number(editingStat.followersDelta7d) || 0,
        totalViews: Number(editingStat.totalViews) || 0,
        engagementRatePct: Number(editingStat.engagementRatePct) || 0,
        dataSource: 'manual',
      });
      notify(`已保存 ${PLATFORMS[editingStat.platform].name} 真实数据快照`, 'success');
      setEditingStat(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSavingStat(false);
    }
  };

  const totals = dashboard?.totals ?? {
    totalWords: overview?.totalNovelWords ?? 0,
    wordsToday: 0,
    words7d: 0,
    words30d: 0,
    totalFollowers: 0,
    followersToday: 0,
    followers7d: 0,
    totalViews: 0,
    avgEngagementPct: 0,
  };
  const platformSnapshots = dashboard?.platformSnapshots ?? [];
  const dailyMetrics = dashboard?.dailyMetrics ?? [];
  const insights = dashboard?.insights ?? [];
  const schedules = dashboard?.schedules ?? [];
  const syncedPlatformsCount = dashboard?.syncedPlatformsCount ?? 0;

  const connectedCount = accounts.filter(
    (a) => a.status === 'connected' || a.status === 'api_configured'
  ).length;

  const composition = useMemo(() => {
    const sorted = [...platformSnapshots]
      .filter((s) => s.dataSource && s.dataSource !== 'none' && s.followers > 0)
      .sort((a, b) => b.followers - a.followers);
    const total = Math.max(1, sorted.reduce((acc, s) => acc + s.followers, 0));
    return sorted.map((s) => ({
      platform: s.platform,
      name: PLATFORMS[s.platform].shortName,
      color: getChartPlatformColor(s.platform),
      followers: s.followers,
      pct: Math.max(4, Math.round((s.followers / total) * 100)),
    }));
  }, [platformSnapshots]);

  const latestPush = pushRecords[0];
  const latestSwarm = swarmMissions[0];
  const nextSchedule = schedules.find(
    (s) => s.status === 'planned' || s.status === 'awaiting_publish' || s.status === 'draft_synced'
  );

  const heroArticleMetrics = useMemo(() => {
    if (!currentHero || currentHero.kind !== 'article') return null;
    const art = currentHero.data;
    const variants = Object.values(art.variants).filter(Boolean) as MediaPlatformVariant[];
    const totalWords =
      variants.reduce((acc, v) => acc + (v.content?.length || 0), 0) || art.baseContent.length;
    const syncedCount = variants.filter(
      (v) => v.status === 'synced' || v.status === 'published' || Boolean(v.lastSyncedAt)
    ).length;
    const views = variants.reduce((acc, v) => acc + (v.metrics?.views || 0), 0);
    const interactions = variants.reduce(
      (acc, v) =>
        acc +
        (v.metrics?.likes || 0) +
        (v.metrics?.comments || 0) +
        (v.metrics?.favorites || 0) +
        (v.metrics?.shares || 0),
      0
    );
    return { variants, totalWords, syncedCount, views, interactions };
  }, [currentHero]);

  const heroNovelMetrics = useMemo(() => {
    if (!currentHero || currentHero.kind !== 'novel') return null;
    const novel = currentHero.data;
    const words = novel.chapters.reduce((acc, c) => acc + (c.wordCount || 0), 0);
    const targetTotal = Math.max(10000, novel.chapters.length * 3000);
    const pct = Math.min(100, Math.round((words / targetTotal) * 100));
    return { novel, words, pct };
  }, [currentHero]);

  const insightTagStyle = (tone: 'info' | 'good' | 'purple' | 'warn') => {
    if (tone === 'good') return 'bg-[var(--good-bg)] text-[var(--good)]';
    if (tone === 'purple') return 'bg-[var(--purple-bg)] text-[var(--purple)]';
    if (tone === 'warn') return 'bg-[var(--warn-bg)] text-[var(--warn)]';
    return 'bg-[var(--info-bg)] text-[var(--info)]';
  };

  return (
    <div className="h-full overflow-y-auto px-5 pb-5 pt-2">
      <div className="mx-auto flex min-h-full max-w-[1680px] flex-col gap-4">
        {/* Compact Beginner 3-Step Quick-Start Strip (auto-hides once user is up & running or dismissed) */}
        {!kioskMode && !guideDismissed && (connectedCount === 0 || (overview?.syncedDraftsCount ?? 0) === 0) && (
          <div className="ew-panel flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                3 步快速上手
              </span>
              <button
                onClick={() => setNav('publish')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-3 py-1 font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)] text-[10px] font-bold text-white">
                  1
                </span>
                去「发布工作台」内置页签扫码登录平台
              </button>
              <span className="text-[var(--text-muted)]">→</span>
              <button
                onClick={() => setNav('agents')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-3 py-1 font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)] text-[10px] font-bold text-white">
                  2
                </span>
                去「创作工坊」自写或派 PicoClaw 写稿（自动云端 AI 二次审稿）
              </button>
              <span className="text-[var(--text-muted)]">→</span>
              <button
                onClick={() => setNav('publish')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-3 py-1 font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#30d158] text-[10px] font-bold text-white">
                  3
                </span>
                草稿自动写入页签，点发布即可（零弹窗）
              </button>
            </div>
            <button
              onClick={() => setGuideDismissed(true)}
              className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              title="收起新手引导"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Optional Collapsible Instant 1-Line Creator Drawer */}
        {quickOpen && (
          <div className="ew-panel flex flex-wrap items-center gap-2.5 px-5 py-3.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]">
              <Zap className="h-3.5 w-3.5" />
              一句话秒开创作
            </span>
            <input
              autoFocus
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !quickBusy) void handleQuickCreateMedia();
                if (e.key === 'Escape') setQuickOpen(false);
              }}
              placeholder="输入灵感主题、小说脑洞，或粘贴 GitHub 仓库地址（如 https://github.com/owner/repo）..."
              className="ew-input min-w-[260px] flex-1 rounded-xl px-3.5 py-2 text-xs"
            />
            <button
              disabled={quickBusy !== null}
              onClick={() => void handleQuickCreateMedia()}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
            >
              {quickBusy === 'media' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {quickBusy === 'media' ? '生成 6 平台中...' : '秒写 6 平台自媒体'}
            </button>
            <button
              disabled={quickBusy !== null}
              onClick={() => void handleQuickCreateNovel()}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
            >
              {quickBusy === 'novel' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BookOpen className="h-3.5 w-3.5 text-orange-500" />
              )}
              {quickBusy === 'novel' ? '构建世界观中...' : '秒开网文架构'}
            </button>
            <button
              onClick={() => setQuickOpen(false)}
              className="rounded-full p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ==================== ROW 1: HERO SPOTLIGHT + TREND STACKED CHART + AUTO INSIGHTS ==================== */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.48fr)_minmax(0,1.12fr)_minmax(0,0.88fr)]">
          {/* COL 1: HERO SPOTLIGHT CARD */}
          <section className="ew-panel relative flex flex-col overflow-hidden p-5 sm:flex-row sm:gap-5">
            <div
              className="pointer-events-none absolute -left-16 -top-16 h-64 w-64 rounded-full opacity-20 blur-3xl"
              style={{
                background:
                  currentHero?.kind === 'novel'
                    ? 'linear-gradient(135deg, #ff5e3a, #c8252c)'
                    : 'linear-gradient(135deg, #0071e3, #ff2442)',
              }}
            />

            {/* Left 3D Cover Stage */}
            <div className="relative flex shrink-0 items-center justify-center py-2 sm:w-[196px]">
              <div className="ew-hero-cover relative aspect-[3/4] w-[166px] overflow-hidden rounded-2xl shadow-2xl ring-1 ring-black/10 dark:ring-white/15">
                {heroCoverDataUrl ? (
                  <img
                    src={heroCoverDataUrl}
                    alt={currentHero?.data.title || 'cover'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div
                    className="flex h-full w-full flex-col justify-between p-4 text-white"
                    style={{
                      background:
                        currentHero?.kind === 'novel'
                          ? 'linear-gradient(155deg, #271a16 0%, #8c2d19 52%, #e05a2b 100%)'
                          : 'linear-gradient(155deg, #0f172a 0%, #1d4ed8 52%, #e11d48 100%)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-white/18 px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm">
                        {currentHero?.kind === 'novel' ? '长篇连载' : '多平台矩阵'}
                      </span>
                      <span className="text-[10px] font-mono opacity-75">EW</span>
                    </div>
                    <div>
                      <div className="line-clamp-3 text-sm font-bold leading-snug tracking-tight">
                        {currentHero?.data.title || 'EasyWrite 创作中控'}
                      </div>
                      <div className="mt-2 h-0.5 w-8 rounded-full bg-white/60" />
                    </div>
                    <div className="flex items-center gap-1">
                      {(currentHero?.kind === 'novel'
                        ? (['fanqie', 'qidian'] as PlatformId[])
                        : (['csdn', 'zhihu', 'wechat', 'xiaohongshu'] as PlatformId[])
                      ).map((pid) => (
                        <PlatformGlyph key={pid} platform={pid} size={16} />
                      ))}
                    </div>
                  </div>
                )}
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(115deg, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.04) 34%, transparent 54%)',
                  }}
                />
              </div>

              <div className="absolute left-1 top-6 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg">
                {currentHero?.kind === 'novel' ? '连载中' : '最新稿件'}
              </div>

              <div className="absolute bottom-6 right-1 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-[#1d1d1f] shadow-lg ring-1 ring-black/5 backdrop-blur-md dark:bg-[#1e222e]/95 dark:text-white dark:ring-white/15">
                <span className="h-2 w-2 rounded-full bg-[#30d158]" />
                {currentHero?.kind === 'article' && heroArticleMetrics
                  ? `${heroArticleMetrics.syncedCount}/${Math.max(1, heroArticleMetrics.variants.length)} 已同步`
                  : currentHero?.kind === 'novel'
                    ? `${currentHero.data.chapters.length} 章节`
                    : '就绪'}
              </div>
            </div>

            {/* Right Spotlight Info */}
            <div className="relative z-10 flex min-w-0 flex-1 flex-col">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-[var(--accent)]">
                  {currentHero?.kind === 'novel' ? '网文连载真实进度' : '本地稿件分发追踪'}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {heroSlides.map((s, idx) => {
                    const active = idx === heroIdx % Math.max(1, heroSlides.length);
                    return (
                      <button
                        key={s.id}
                        onClick={() => setHeroIdx(idx)}
                        className={`inline-flex max-w-[125px] items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-medium transition ${
                          active
                            ? 'bg-[var(--text-primary)] text-[var(--bg-surface)] shadow-xs'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            s.statusTone === 'ok'
                              ? 'bg-[#30d158]'
                              : s.statusTone === 'wait'
                                ? 'bg-[#0a84ff]'
                                : 'bg-[#ff9f0a]'
                          }`}
                        />
                        <span className="truncate">{s.badge}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-start justify-between gap-2">
                <h2 className="line-clamp-2 text-[20px] font-semibold leading-snug tracking-tight text-[var(--text-primary)]">
                  {currentHero?.data.title || '派出多子代理开始第一篇创作'}
                </h2>
                <button
                  onClick={() => {
                    if (currentHero?.kind === 'article') {
                      setActiveArticle(currentHero.data.id);
                      setNav('media');
                    } else if (currentHero?.kind === 'novel') {
                      setActiveNovel(currentHero.data.id);
                      setNav('novel');
                    } else {
                      setNav('agents');
                    }
                  }}
                  className="ew-btn-subtle inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                >
                  进入编辑
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              </div>

              <div className="mt-1.5 inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {currentHero?.kind === 'article' ? (
                  <>
                    <span>更新于 {currentHero.data.updatedAt.slice(5, 16).replace('T', ' ')}</span>
                    <span>·</span>
                    <span>{currentHero.data.screenshots.length} 张仿真配图</span>
                  </>
                ) : currentHero?.kind === 'novel' ? (
                  <>
                    <span>{currentHero.data.genre}</span>
                    <span>·</span>
                    <span>
                      {currentHero.data.worldRules.length} 条设定 · {currentHero.data.characters.length} 角色
                    </span>
                  </>
                ) : (
                  <span>点击右侧按钮即可派出多个子代理并行写稿</span>
                )}
              </div>

              {currentHero?.kind === 'article' && heroArticleMetrics && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {heroArticleMetrics.variants.slice(0, 6).map((v) => {
                    const st = VARIANT_STATUS_META[v.status] || VARIANT_STATUS_META.draft;
                    return (
                      <button
                        key={v.platform}
                        onClick={() => {
                          setActiveArticle(currentHero.data.id);
                          setNav('media');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] py-1 pl-1.5 pr-2.5 text-[11px] transition hover:bg-[var(--bg-hover)]"
                      >
                        <PlatformGlyph platform={v.platform} size={17} />
                        <span className="font-semibold text-[var(--text-primary)]">
                          {PLATFORMS[v.platform].shortName}
                        </span>
                        <span
                          className={
                            v.status === 'published'
                              ? 'text-[var(--good)]'
                              : v.status === 'synced'
                                ? 'text-[var(--info)]'
                                : 'text-[var(--warn)]'
                          }
                        >
                          {v.metrics?.views ? formatCompactNum(v.metrics.views) : st.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {currentHero?.kind === 'novel' && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(['fanqie', 'qidian'] as PlatformId[]).map((pid) => (
                    <button
                      key={pid}
                      onClick={() => {
                        setActiveNovel(currentHero.data.id);
                        setNav('novel');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] py-1 pl-1.5 pr-2.5 text-[11px] transition hover:bg-[var(--bg-hover)]"
                    >
                      <PlatformGlyph platform={pid} size={17} />
                      <span className="font-semibold">{PLATFORMS[pid].name}</span>
                      <span className="text-[var(--info)]">
                        {currentHero.data.targetPlatform === pid ? '主发平台' : '多发适配'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-auto grid grid-cols-3 gap-3 pt-4">
                {currentHero?.kind === 'article' && heroArticleMetrics ? (
                  <>
                    <div>
                      <div className="text-[26px] font-semibold leading-none tracking-tight ew-tabular">
                        {heroArticleMetrics.views > 0
                          ? formatCompactNum(heroArticleMetrics.views)
                          : formatCompactNum(heroArticleMetrics.totalWords)}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                        {heroArticleMetrics.views > 0 ? '已录累计阅读' : '全平台真实总字数'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[26px] font-semibold leading-none tracking-tight ew-tabular">
                        {heroArticleMetrics.interactions > 0
                          ? formatCompactNum(heroArticleMetrics.interactions)
                          : `${heroArticleMetrics.variants.length}`}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                        {heroArticleMetrics.interactions > 0 ? '赞评藏转合计' : '已备平台版本'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[26px] font-semibold leading-none tracking-tight ew-tabular">
                        {heroArticleMetrics.syncedCount}
                        <span className="text-sm font-normal text-[var(--text-muted)]">
                          /{Math.max(1, heroArticleMetrics.variants.length)}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-secondary)]">草稿箱已同步</div>
                    </div>
                  </>
                ) : heroNovelMetrics ? (
                  <>
                    <div>
                      <div className="text-[26px] font-semibold leading-none tracking-tight ew-tabular">
                        {formatCompactNum(heroNovelMetrics.words)}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-secondary)]">连载累计字数</div>
                    </div>
                    <div>
                      <div className="text-[26px] font-semibold leading-none tracking-tight ew-tabular">
                        {heroNovelMetrics.novel.chapters.length}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-secondary)]">已建章节数</div>
                    </div>
                    <div>
                      <div className="text-[26px] font-semibold leading-none tracking-tight ew-tabular">
                        {heroNovelMetrics.novel.foreshadowings.filter((f) => f.status === 'open').length}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-secondary)]">待回收伏笔</div>
                    </div>
                  </>
                ) : null}
              </div>

              <div className="mt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>
                    {currentHero?.kind === 'article' && heroArticleMetrics
                      ? `草稿分发进度 ${Math.round(
                          (heroArticleMetrics.syncedCount /
                            Math.max(1, heroArticleMetrics.variants.length)) *
                            100
                        )}%`
                      : heroNovelMetrics
                        ? `本卷字数推进 ${heroNovelMetrics.pct}%`
                        : '工作台就绪'}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setNav('agents')}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--good)] hover:underline"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      派子代理并行写稿
                    </button>
                    <button
                      onClick={() => setQuickOpen((v) => !v)}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                    >
                      <Zap className="h-3 w-3" />
                      一句话速写
                    </button>
                  </div>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
                    style={{
                      width: `${
                        currentHero?.kind === 'article' && heroArticleMetrics
                          ? Math.max(
                              6,
                              Math.round(
                                (heroArticleMetrics.syncedCount /
                                  Math.max(1, heroArticleMetrics.variants.length)) *
                                  100
                              )
                            )
                          : heroNovelMetrics
                            ? Math.max(8, heroNovelMetrics.pct)
                            : 10
                      }%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* COL 2: REAL METRIC + STACKED BAR CHART */}
          <section className="ew-panel flex flex-col p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-[15px] font-semibold">
                  {chartMode === 'followers' ? '已授权平台真实粉丝与曝光' : '本机真实创作字数产出'}
                </h3>
                <span className="rounded-full bg-[var(--good-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--good)]">
                  100% 真实统计
                </span>
              </div>
              <div className="ew-nav-track">
                <button
                  onClick={() => setChartMode('words')}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    chartMode === 'words'
                      ? 'bg-[var(--nav-active-bg)] font-semibold text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  创作字数
                </button>
                <button
                  onClick={() => setChartMode('followers')}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    chartMode === 'followers'
                      ? 'bg-[var(--nav-active-bg)] font-semibold text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  粉丝曝光
                </button>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-end gap-3">
              <div className="text-[42px] font-semibold leading-none tracking-tight text-[var(--text-primary)] ew-tabular">
                {chartMode === 'followers'
                  ? totals.totalFollowers.toLocaleString()
                  : totals.totalWords.toLocaleString()}
              </div>
              <div className="flex flex-wrap gap-1.5 pb-1">
                {chartMode === 'followers' ? (
                  <>
                    <span className="ew-gpill">
                      已采平台<b>{syncedPlatformsCount}/8</b>
                    </span>
                    <span className="ew-gpill">
                      今日<b>+{totals.followersToday}</b>
                    </span>
                    <span className="ew-gpill">
                      曝光<b>{formatCompactNum(totals.totalViews)}</b>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="ew-gpill">
                      今日<b>+{totals.wordsToday.toLocaleString()}</b>
                    </span>
                    <span className="ew-gpill">
                      近 7 天<b>+{formatCompactNum(totals.words7d)}</b>
                    </span>
                    <span className="ew-gpill">
                      稿件<b>{overview?.articlesCount ?? 0}</b>
                    </span>
                  </>
                )}
              </div>
            </div>

            {chartMode === 'followers' && composition.length > 0 && (
              <div className="mt-3">
                <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  {composition.map((c) => (
                    <div
                      key={c.platform}
                      title={`${c.name}: ${c.followers.toLocaleString()} (${c.pct}%)`}
                      style={{ width: `${c.pct}%`, backgroundColor: c.color }}
                      className="h-full first:rounded-l-full last:rounded-r-full"
                    />
                  ))}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                  {composition.slice(0, 6).map((c) => (
                    <span key={c.platform} className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-[3px]" style={{ backgroundColor: c.color }} />
                      <span>{c.name}</span>
                      <b className="font-semibold text-[var(--text-primary)] ew-tabular">
                        {formatCompactNum(c.followers)}
                      </b>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-2 flex flex-1 flex-col">
              <StackedActivityChart
                dailyMetrics={dailyMetrics}
                mode={chartMode}
                onSyncReal={() => void handleSyncAllReal()}
                onOpenAgents={() => setNav('agents')}
              />
            </div>
          </section>

          {/* COL 3: HONEST RULE-BASED AUTO INSIGHTS */}
          <section className="ew-panel flex flex-col p-5">
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-[15px] font-semibold">数据分析</h3>
              <span className="text-[11.5px] text-[var(--text-muted)]">基于真实数据实时算</span>
            </div>

            <div className="flex flex-1 flex-col gap-2.5">
              {insights.map((ins) => (
                <div
                  key={ins.id}
                  className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5 rounded-2xl bg-[var(--bg-subtle)] px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]"
                >
                  <span
                    className={`mt-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${insightTagStyle(
                      ins.tone
                    )}`}
                  >
                    {ins.tag}
                  </span>
                  <div className="min-w-0">
                    <span className="text-[var(--text-primary)]">{ins.text}</span>
                    {ins.highlight && (
                      <span className="ml-1.5 inline-block font-semibold text-[var(--accent)]">
                        · {ins.highlight}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px]">
              <button
                onClick={() => setNav('agents')}
                className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
              >
                <Bot className="h-3.5 w-3.5" />
                多子代理派单中心
              </button>
              <button
                onClick={() => setNav('calendar')}
                className="inline-flex items-center gap-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                排期日历
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
        </div>

        {/* ==================== ROW 2: 8-PLATFORM REAL-DATA SPARKLINE CARDS ==================== */}
        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)]">
                8 大平台真实数据矩阵
              </h3>
              <span className="text-[11px] text-[var(--text-muted)]">
                未登录平台绝不造假；登录后点击「采集真实数据」自动拉取后台粉丝与阅读量
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                disabled={syncingMetrics}
                onClick={() => void handleSyncAllReal()}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11.5px] font-semibold"
              >
                <RefreshCw className={`h-3 w-3 ${syncingMetrics ? 'animate-spin' : ''}`} />
                {syncingMetrics ? '正在采集真实数据...' : '采集已授权平台真实数据'}
              </button>
              <button
                onClick={() => setNav('hub')}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                管理平台授权 ({connectedCount}/8) ›
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 2xl:grid-cols-8">
            {PLATFORM_LIST.map((meta) => {
              const snap =
                platformSnapshots.find((s) => s.platform === meta.id) || {
                  platform: meta.id,
                  followers: 0,
                  followersDeltaToday: 0,
                  followersDelta7d: 0,
                  totalViews: 0,
                  engagementRatePct: 0,
                  updatedAt: '',
                  dataSource: 'none' as const,
                };
              const acc = accounts.find((a) => a.platform === meta.id);
              const connected = acc?.status === 'connected' || acc?.status === 'api_configured';
              const hasRealData = Boolean(snap.dataSource && snap.dataSource !== 'none');
              const spark = buildRealSparklinePoints(meta.id, dailyMetrics, snap);

              return (
                <button
                  key={meta.id}
                  onClick={() => setEditingStat({ ...snap })}
                  style={{ ['--plat-color' as string]: meta.accentColor }}
                  className={`ew-plat-card group flex flex-col p-3.5 text-left ${
                    !connected && !hasRealData ? 'opacity-85 hover:opacity-100' : ''
                  }`}
                >
                  <div className="relative z-10 flex items-center gap-2">
                    <PlatformGlyph platform={meta.id} size={23} />
                    <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {meta.shortName}
                    </span>
                    <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                      {hasRealData ? (
                        <span className="rounded-full bg-[var(--good-bg)] px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--good)]">
                          {snap.dataSource === 'synced' ? '实采' : snap.dataSource === 'cli' ? 'CLI' : '手动'}
                        </span>
                      ) : connected ? (
                        <span className="rounded-full bg-[var(--info-bg)] px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--info)]">
                          待采
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[9.5px] text-[var(--text-muted)]">
                          未连
                        </span>
                      )}
                      <Edit3 className="h-3 w-3 opacity-0 transition group-hover:opacity-80" />
                    </span>
                  </div>

                  {/* Hero Metric (honest — never fakes numbers!) */}
                  <div className="relative z-10 mt-2.5 text-[26px] font-semibold leading-none tracking-tight text-[var(--text-primary)] ew-tabular">
                    {hasRealData ? (
                      formatCompactNum(snap.followers)
                    ) : (
                      <span className="text-[20px] font-medium text-[var(--text-muted)]">
                        {connected ? '待采集' : '未授权'}
                      </span>
                    )}
                  </div>

                  {/* Growth Pills or Honest Action Hint */}
                  <div className="relative z-10 mt-1.5 flex flex-wrap gap-1">
                    {hasRealData ? (
                      <>
                        <span className="ew-gpill !px-2 !py-0.5 !text-[10.5px]">
                          今
                          <b className={snap.followersDeltaToday < 0 ? 'neg' : ''}>
                            {snap.followersDeltaToday >= 0
                              ? `+${snap.followersDeltaToday}`
                              : snap.followersDeltaToday}
                          </b>
                        </span>
                        <span className="ew-gpill !px-2 !py-0.5 !text-[10.5px]">
                          7天<b>+{snap.followersDelta7d}</b>
                        </span>
                      </>
                    ) : (
                      <span className="text-[10.5px] text-[var(--text-muted)]">
                        {connected ? '点击立即采集或录入' : '点击去授权或手动录入'}
                      </span>
                    )}
                  </div>

                  <div className="relative z-10 my-2">
                    <AreaSparkline
                      values={spark}
                      color={meta.id === 'douyin' ? '#0a84ff' : meta.accentColor}
                      id={meta.id}
                    />
                  </div>

                  <div className="relative z-10 mt-auto grid grid-cols-2 gap-1 border-t border-[var(--border-subtle)] pt-2 text-[10.5px] text-[var(--text-muted)]">
                    <div className="min-w-0">
                      <span className="block truncate">累计曝光</span>
                      <b className="block truncate text-[12.5px] font-semibold text-[var(--text-primary)] ew-tabular">
                        {hasRealData ? formatCompactNum(snap.totalViews) : '—'}
                      </b>
                    </div>
                    <div className="min-w-0">
                      <span className="block truncate">互动率</span>
                      <b className="block truncate text-[12.5px] font-semibold text-[var(--text-primary)] ew-tabular">
                        {hasRealData && snap.engagementRatePct > 0
                          ? `${snap.engagementRatePct.toFixed(1)}%`
                          : '—'}
                      </b>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* ==================== ROW 3: BOTTOM LIVE TICKER & ACTION STRIP ==================== */}
        <section className="ew-panel flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-[var(--text-primary)]">实时工作台</span>
            <span className="ew-tabular">
              稿件 <b className="text-sm font-semibold text-[var(--text-primary)]">{overview?.articlesCount ?? 0}</b>
            </span>
            <span className="ew-tabular">
              小说 <b className="text-sm font-semibold text-[var(--text-primary)]">{overview?.novelsCount ?? 0}</b>
            </span>
            <span className="ew-tabular">
              草稿同步{' '}
              <b className="text-sm font-semibold text-[var(--text-primary)]">
                {overview?.syncedDraftsCount ?? 0}
              </b>
            </span>
            <span className="ew-tabular">
              Agent 批次{' '}
              <b className="text-sm font-semibold text-[var(--text-primary)]">{swarmMissions.length}</b>
            </span>
          </div>

          <div className="min-w-0 flex-1 truncate text-right text-[11.5px] text-[var(--text-muted)]">
            {latestSwarm ? (
              <span>
                最近派单：{latestSwarm.topic.slice(0, 26)}（{latestSwarm.tasks.length} 个子代理 ·{' '}
                {latestSwarm.status === 'running'
                  ? '写作中'
                  : latestSwarm.status === 'awaiting_publish'
                    ? '草稿已就绪等你发布'
                    : '已完成'}
                ）
              </span>
            ) : latestPush ? (
              <span>
                最近同步：{PLATFORMS[latestPush.platform]?.shortName} 《{latestPush.title}》 ·{' '}
                {latestPush.message}
              </span>
            ) : nextSchedule ? (
              <span>
                下一排期：{nextSchedule.scheduledAt.slice(5, 16).replace('T', ' ')} 《{nextSchedule.title}》 (
                {SCHEDULE_STATUS_META[nextSchedule.status]?.label})
              </span>
            ) : (
              <span>支持派出多个 PicoClaw / Claude / 内置 AI 子代理并行写稿，写完直接点发布</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setNav('agents')}
              className="ew-btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-semibold"
            >
              <Bot className="h-3.5 w-3.5" />
              派子代理写稿
            </button>
            <button
              disabled={sendingFeishu}
              onClick={() => void handlePushFeishu()}
              className="ew-btn-subtle inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-semibold"
            >
              <Bell className="h-3.5 w-3.5 text-[var(--accent)]" />
              {sendingFeishu ? '推送中...' : '飞书日报'}
            </button>
            <button
              onClick={() => setKioskMode(!kioskMode)}
              className="ew-btn-subtle inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-semibold"
            >
              {kioskMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              {kioskMode ? '退出大屏' : '大屏展示'}
            </button>
            <button
              onClick={() => setNav('calendar')}
              className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent)] hover:underline"
            >
              发布日历 ›
            </button>
          </div>
        </section>
      </div>

      {/* Platform Real-Data Sync & Manual Snapshot Modal */}
      {editingStat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setEditingStat(null)}
        >
          <div className="ew-panel w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <PlatformGlyph platform={editingStat.platform} size={28} />
                <div>
                  <h3 className="text-sm font-bold">{PLATFORMS[editingStat.platform].name} 真实数据</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    支持一键自动采集已登录后台数据，或手动校对录入
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditingStat(null)}
                className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* One-Click Real Scrape Banner inside Modal */}
            <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs">
              <span className="text-[var(--text-secondary)]">
                {accounts.some(
                  (a) =>
                    a.platform === editingStat.platform &&
                    (a.status === 'connected' || a.status === 'api_configured')
                )
                  ? '✓ 该平台已授权登录，可直接后台采集'
                  : '该平台尚未登录授权'}
              </span>
              {accounts.some(
                (a) =>
                  a.platform === editingStat.platform &&
                  (a.status === 'connected' || a.status === 'api_configured')
              ) ? (
                <button
                  disabled={syncingMetrics}
                  onClick={() => void handleSyncOneReal(editingStat.platform)}
                  className="ew-btn-primary inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold"
                >
                  <RefreshCw className={`h-3 w-3 ${syncingMetrics ? 'animate-spin' : ''}`} />
                  立即采集
                </button>
              ) : (
                <button
                  onClick={() => {
                    setEditingStat(null);
                    setNav('hub');
                  }}
                  className="ew-btn-primary shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold"
                >
                  去登录授权
                </button>
              )}
            </div>

            {editingStat.lastSyncError && (
              <div className="mt-2.5 rounded-xl bg-[var(--warn-bg)] px-3 py-2 text-[11px] text-[var(--warn)]">
                上次采集提示：{editingStat.lastSyncError}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">粉丝 / 读者总数</label>
                <input
                  type="number"
                  value={editingStat.followers}
                  onChange={(e) =>
                    setEditingStat({ ...editingStat, followers: Number(e.target.value) })
                  }
                  className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">累计曝光 / 阅读</label>
                <input
                  type="number"
                  value={editingStat.totalViews}
                  onChange={(e) =>
                    setEditingStat({ ...editingStat, totalViews: Number(e.target.value) })
                  }
                  className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">今日净增粉丝</label>
                <input
                  type="number"
                  value={editingStat.followersDeltaToday}
                  onChange={(e) =>
                    setEditingStat({ ...editingStat, followersDeltaToday: Number(e.target.value) })
                  }
                  className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">近 7 天净增粉丝</label>
                <input
                  type="number"
                  value={editingStat.followersDelta7d}
                  onChange={(e) =>
                    setEditingStat({ ...editingStat, followersDelta7d: Number(e.target.value) })
                  }
                  className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">平均互动率 (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={editingStat.engagementRatePct}
                  onChange={(e) =>
                    setEditingStat({ ...editingStat, engagementRatePct: Number(e.target.value) })
                  }
                  className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between">
              <button
                onClick={() => {
                  setEditingStat(null);
                  setNav('hub');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
              >
                <Send className="h-3.5 w-3.5" />
                管理平台授权
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditingStat(null)}
                  className="ew-btn-subtle rounded-full px-4 py-1.5 text-xs font-semibold"
                >
                  取消
                </button>
                <button
                  disabled={savingStat}
                  onClick={() => void handleSaveStatModal()}
                  className="ew-btn-primary rounded-full px-4 py-1.5 text-xs font-semibold"
                >
                  {savingStat ? '保存中...' : '保存手动校对'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
