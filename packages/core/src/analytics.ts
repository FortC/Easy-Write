import { PLATFORM_LIST, PLATFORMS } from './platforms.js';
import type {
  ContentScheduleItem,
  DailyActivityMetric,
  DashboardBundle,
  DashboardInsight,
  DraftPushRecord,
  MediaArticle,
  NovelProject,
  PlatformAccountState,
  PlatformId,
  PlatformSnapshotMetric,
  WorkspaceOverview,
} from './types.js';

export function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sumRecordValues(rec?: Partial<Record<PlatformId, number>>): number {
  if (!rec) return 0;
  return Object.values(rec).reduce((sum, v) => sum + (Number(v) || 0), 0);
}

/**
 * 借鉴 mdldm-maitian「按规则自动算」理念：
 * 基于工作空间真实作品、字数、平台授权、草稿同步记录、排期与数据快照，生成高价值中文洞察卡片。
 */
export function computeDashboardBundle(params: {
  overview: WorkspaceOverview;
  novels: NovelProject[];
  articles: MediaArticle[];
  accounts: PlatformAccountState[];
  pushRecords: DraftPushRecord[];
  dailyMetrics: DailyActivityMetric[];
  platformSnapshots: PlatformSnapshotMetric[];
  schedules: ContentScheduleItem[];
}): DashboardBundle {
  const {
    overview,
    novels,
    articles,
    accounts,
    pushRecords,
    dailyMetrics,
    platformSnapshots,
    schedules,
  } = params;

  const sortedDays = [...dailyMetrics].sort((a, b) => a.date.localeCompare(b.date));
  const todayStr = formatDateYmd(new Date());
  const last7 = sortedDays.slice(-7);
  const last30 = sortedDays.slice(-30);
  const todayRow = sortedDays.find((d) => d.date === todayStr) || sortedDays[sortedDays.length - 1];

  const totalArticleWords = articles.reduce((sum, a) => {
    const baseLen = (a.baseContent || '').length;
    return sum + baseLen;
  }, 0);

  const totalWords = overview.totalNovelWords + totalArticleWords;
  const wordsToday = sumRecordValues(todayRow?.wordsByPlatform);
  const words7d = last7.reduce((s, d) => s + sumRecordValues(d.wordsByPlatform), 0);
  const words30d = last30.reduce((s, d) => s + sumRecordValues(d.wordsByPlatform), 0);

  const totalFollowers = platformSnapshots.reduce((s, p) => s + (p.followers || 0), 0);
  const followersToday = platformSnapshots.reduce((s, p) => s + (p.followersDeltaToday || 0), 0);
  const followers7d = platformSnapshots.reduce((s, p) => s + (p.followersDelta7d || 0), 0);
  const totalViews = platformSnapshots.reduce((s, p) => s + (p.totalViews || 0), 0);

  const nonZeroEng = platformSnapshots.filter((p) => p.engagementRatePct > 0);
  const avgEngagementPct =
    nonZeroEng.length > 0
      ? Number((nonZeroEng.reduce((s, p) => s + p.engagementRatePct, 0) / nonZeroEng.length).toFixed(1))
      : 0;

  // Rule-based automatic insights (Maitian style)
  const insights: DashboardInsight[] = [];

  // Insight 1: Top growth / active platform in last 7 days
  const topFollowerPlat = [...platformSnapshots].sort(
    (a, b) => b.followersDelta7d - a.followersDelta7d
  )[0];
  if (topFollowerPlat && topFollowerPlat.followersDelta7d > 0) {
    const share =
      followers7d > 0 ? Math.round((topFollowerPlat.followersDelta7d / followers7d) * 100) : 100;
    insights.push({
      id: 'ins-growth',
      tag: '涨粉',
      tone: 'good',
      text: `近 7 天增长最快的是 ${PLATFORMS[topFollowerPlat.platform].name}（+${topFollowerPlat.followersDelta7d}），占全平台净增 +${followers7d} 的 ${share}%。`,
      highlight: `${PLATFORMS[topFollowerPlat.platform].name} +${topFollowerPlat.followersDelta7d}`,
    });
  } else {
    insights.push({
      id: 'ins-output',
      tag: '产出',
      tone: 'good',
      text: `工作空间已累计沉淀 ${totalWords.toLocaleString()} 字内容（${overview.novelsCount} 部小说、${overview.articlesCount} 篇自媒体矩阵稿件），近 7 天活跃产出 +${words7d.toLocaleString()} 字。`,
    });
  }

  // Insight 2: Publishing / Sync Coverage
  const connectedCount = accounts.filter(
    (a) => a.status === 'connected' || a.status === 'api_configured'
  ).length;
  const successPushes = pushRecords.filter((r) => r.status === 'success').length;
  const latestArticle = articles[0];
  if (latestArticle) {
    const varCount = Object.keys(latestArticle.variants).length;
    const syncedCount = Object.values(latestArticle.variants).filter(
      (v) => v?.status === 'synced' || v?.status === 'published' || Boolean(v?.lastSyncedAt)
    ).length;
    insights.push({
      id: 'ins-sync',
      tag: '分发',
      tone: 'info',
      text: `最新稿件「${latestArticle.title.slice(0, 16)}${latestArticle.title.length > 16 ? '…' : ''}」已备好 ${varCount} 个平台版本，其中 ${syncedCount} 个已同步草稿箱；当前已授权 ${connectedCount}/8 个平台。`,
    });
  } else {
    insights.push({
      id: 'ins-sync',
      tag: '分发',
      tone: 'info',
      text: `已授权 ${connectedCount}/8 个平台，累计成功同步草稿箱 ${successPushes} 次。CSDN 与知乎均已支持自动上传本地截图至官方图床。`,
    });
  }

  // Insight 3: Schedule cadence
  const upcoming = schedules.filter(
    (s) => s.status === 'planned' || s.status === 'awaiting_publish'
  );
  if (upcoming.length > 0) {
    const nextItem = [...upcoming].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
    const dateLabel = nextItem.scheduledAt.slice(5, 16).replace('T', ' ');
    insights.push({
      id: 'ins-schedule',
      tag: '排期',
      tone: 'warn',
      text: `分发日历中还有 ${upcoming.length} 期内容待发，最近一期「${nextItem.title.slice(0, 14)}${nextItem.title.length > 14 ? '…' : ''}」计划于 ${dateLabel} 覆盖 ${nextItem.platforms.length} 个平台。`,
    });
  } else {
    insights.push({
      id: 'ins-schedule',
      tag: '排期',
      tone: 'warn',
      text: `未来两周暂无排期计划，建议在「日历」页为新作设定固定发布节奏（例如每周三/周六 18:00 同步多平台）。`,
    });
  }

  // Insight 4: Engagement / Novel pacing
  const sortedEng = [...platformSnapshots]
    .filter((p) => p.engagementRatePct > 0)
    .sort((a, b) => b.engagementRatePct - a.engagementRatePct);
  if (sortedEng.length >= 2) {
    const best = sortedEng[0];
    const low = sortedEng[sortedEng.length - 1];
    const ratio = low.engagementRatePct > 0 ? (best.engagementRatePct / low.engagementRatePct).toFixed(1) : '—';
    insights.push({
      id: 'ins-engage',
      tag: '互动',
      tone: 'purple',
      text: `互动率最高的是 ${PLATFORMS[best.platform].name}（${best.engagementRatePct}%），最低的是 ${PLATFORMS[low.platform].name}（${low.engagementRatePct}%），相差 ${ratio} 倍；建议重点复盘高互动标题与配图结构。`,
    });
  } else if (novels[0]) {
    const n = novels[0];
    insights.push({
      id: 'ins-novel',
      tag: '连载',
      tone: 'purple',
      text: `《${n.title}》已建立 ${n.worldRules.length} 条世界观铁律、${n.characters.length} 位角色档案与 ${n.foreshadowings.filter((f) => f.status === 'open').length} 条待回收伏笔，章节推进可直接复用上下文记忆。`,
    });
  }

  // Ensure every platform has a snapshot row
  const snapMap = new Map(platformSnapshots.map((p) => [p.platform, p]));
  const fullSnapshots: PlatformSnapshotMetric[] = PLATFORM_LIST.map(
    (p) =>
      snapMap.get(p.id) || {
        platform: p.id,
        followers: 0,
        followersDeltaToday: 0,
        followersDelta7d: 0,
        totalViews: 0,
        engagementRatePct: 0,
        updatedAt: new Date().toISOString(),
      }
  );

  return {
    overview,
    dailyMetrics: sortedDays,
    platformSnapshots: fullSnapshots,
    schedules: [...schedules].sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt)),
    insights,
    totals: {
      totalWords,
      wordsToday,
      words7d,
      words30d,
      totalFollowers,
      followersToday,
      followers7d,
      totalViews,
      avgEngagementPct,
    },
  };
}
