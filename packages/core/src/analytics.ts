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
 * 100% 真实数据规则计算引擎（绝不编造未授权平台数据）：
 * 基于工作空间真实作品、真实字数、真实平台授权、草稿同步记录、排期与采集到的真实运营快照生成洞察。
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
  const todayRow = sortedDays.find((d) => d.date === todayStr);

  // Real total words across all novels & all generated media article variants
  const totalArticleWords = articles.reduce((sum, a) => {
    const varWords = Object.values(a.variants).reduce(
      (vs, v) => vs + (v?.content?.length || 0),
      0
    );
    return sum + (varWords > 0 ? varWords : (a.baseContent || '').length);
  }, 0);

  const totalWords = overview.totalNovelWords + totalArticleWords;
  const wordsToday = sumRecordValues(todayRow?.wordsByPlatform);
  const words7d = last7.reduce((s, d) => s + sumRecordValues(d.wordsByPlatform), 0);
  const words30d = last30.reduce((s, d) => s + sumRecordValues(d.wordsByPlatform), 0);

  // Normalize all 8 platform snapshots
  const snapMap = new Map(platformSnapshots.map((p) => [p.platform, p]));
  const fullSnapshots: PlatformSnapshotMetric[] = PLATFORM_LIST.map((p) => {
    const found = snapMap.get(p.id);
    if (found) {
      return {
        ...found,
        dataSource: found.dataSource || (found.followers > 0 || found.totalViews > 0 ? 'manual' : 'none'),
      };
    }
    return {
      platform: p.id,
      followers: 0,
      followersDeltaToday: 0,
      followersDelta7d: 0,
      totalViews: 0,
      engagementRatePct: 0,
      updatedAt: '',
      dataSource: 'none',
    };
  });

  const realSnaps = fullSnapshots.filter((p) => p.dataSource && p.dataSource !== 'none');
  const hasRealPlatformData = realSnaps.length > 0;
  const syncedPlatformsCount = realSnaps.length;

  const totalFollowers = realSnaps.reduce((s, p) => s + (p.followers || 0), 0);
  const followersToday = realSnaps.reduce((s, p) => s + (p.followersDeltaToday || 0), 0);
  const followers7d = realSnaps.reduce((s, p) => s + (p.followersDelta7d || 0), 0);
  const totalViews = realSnaps.reduce((s, p) => s + (p.totalViews || 0), 0);

  const nonZeroEng = realSnaps.filter((p) => p.engagementRatePct > 0);
  const avgEngagementPct =
    nonZeroEng.length > 0
      ? Number((nonZeroEng.reduce((s, p) => s + p.engagementRatePct, 0) / nonZeroEng.length).toFixed(1))
      : 0;

  const connectedCount = accounts.filter(
    (a) => a.status === 'connected' || a.status === 'api_configured'
  ).length;
  const successPushes = pushRecords.filter((r) => r.status === 'success').length;

  // Honest rule-based insights
  const insights: DashboardInsight[] = [];

  // Insight 1: Real follower growth if collected, otherwise real local writing volume
  const topFollowerPlat = [...realSnaps].sort((a, b) => b.followersDelta7d - a.followersDelta7d)[0];
  if (topFollowerPlat && topFollowerPlat.followersDelta7d > 0) {
    const share =
      followers7d > 0 ? Math.round((topFollowerPlat.followersDelta7d / followers7d) * 100) : 100;
    insights.push({
      id: 'ins-growth',
      tag: '涨粉',
      tone: 'good',
      text: `已采集平台中近 7 天增长最快的是 ${PLATFORMS[topFollowerPlat.platform].name}（+${topFollowerPlat.followersDelta7d}），占净增 +${followers7d} 的 ${share}%。`,
      highlight: `${PLATFORMS[topFollowerPlat.platform].name} +${topFollowerPlat.followersDelta7d}`,
    });
  } else {
    insights.push({
      id: 'ins-output',
      tag: '产出',
      tone: 'good',
      text: `本机工作区累计沉淀 ${totalWords.toLocaleString()} 字真实内容（${overview.novelsCount} 部小说、${overview.articlesCount} 篇自媒体稿件），今日新增 ${wordsToday.toLocaleString()} 字。`,
    });
  }

  // Insight 2: Real platform auth & data sync status
  if (connectedCount === 0) {
    insights.push({
      id: 'ins-sync',
      tag: '授权',
      tone: 'info',
      text: `当前尚未连接任何外部平台账号（0/8），所有平台粉丝与阅读均保持真实 0 值。前往「草稿箱」登录授权后，可一键自动采集后台真实数据。`,
    });
  } else if (!hasRealPlatformData) {
    insights.push({
      id: 'ins-sync',
      tag: '采集',
      tone: 'info',
      text: `已连接 ${connectedCount}/8 个平台，但尚未拉取后台运营数据；点击大屏「采集真实数据」即可自动读取已授权平台的粉丝与阅读量。`,
    });
  } else {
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
        text: `已同步 ${syncedPlatformsCount} 个平台真实数据；最新稿件「${latestArticle.title.slice(0, 14)}${latestArticle.title.length > 14 ? '…' : ''}」已备好 ${varCount} 平台版本，其中 ${syncedCount} 个已落入草稿箱。`,
      });
    } else {
      insights.push({
        id: 'ins-sync',
        tag: '分发',
        tone: 'info',
        text: `已授权 ${connectedCount}/8 个平台，累计成功推送草稿箱 ${successPushes} 次。`,
      });
    }
  }

  // Insight 3: Real schedule status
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
      text: `日历中有 ${upcoming.length} 期真实排期待发布，最近一期「${nextItem.title.slice(0, 14)}${nextItem.title.length > 14 ? '…' : ''}」计划于 ${dateLabel} 分发至 ${nextItem.platforms.length} 个平台。`,
    });
  } else {
    insights.push({
      id: 'ins-schedule',
      tag: '派单',
      tone: 'warn',
      text: `暂无待发排期。你可以直接在「Agent 派单」派出多个 PicoClaw / AI 子代理并行写稿并自动存入草稿箱，写完直接点发布。`,
    });
  }

  // Insight 4: Real engagement comparison or active novel memory status
  const sortedEng = [...realSnaps]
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
      text: `已采集平台中互动率最高的是 ${PLATFORMS[best.platform].name}（${best.engagementRatePct}%），最低的是 ${PLATFORMS[low.platform].name}（${low.engagementRatePct}%），相差 ${ratio} 倍。`,
    });
  } else if (novels[0]) {
    const n = novels[0];
    insights.push({
      id: 'ins-novel',
      tag: '连载',
      tone: 'purple',
      text: `《${n.title}》已建立 ${n.worldRules.length} 条世界观设定、${n.characters.length} 位角色档案与 ${n.foreshadowings.filter((f) => f.status === 'open').length} 条待回收伏笔，续写自动注入记忆。`,
    });
  } else {
    insights.push({
      id: 'ins-ready',
      tag: '数据',
      tone: 'purple',
      text: `大屏所有数字严格来自本机真实统计与已授权平台采集结果，绝不虚构未接入平台数据。`,
    });
  }

  return {
    overview,
    dailyMetrics: sortedDays,
    platformSnapshots: fullSnapshots,
    schedules: [...schedules].sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt)),
    insights,
    hasRealPlatformData,
    syncedPlatformsCount,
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
