import { BrowserWindow } from 'electron';
import {
  PLATFORMS,
  type PlatformId,
  type PlatformMetricsSyncResult,
  type PlatformSnapshotMetric,
  type WorkspaceStorage,
} from '@easywrite/core';
import { getPlatformPartition, type PlatformConnectorManager } from './platform-connector';

export interface MetricsSyncProgressEvent {
  platform: PlatformId;
  stage: 'checking' | 'loading' | 'parsing' | 'done' | 'skipped' | 'error';
  message: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 解析中文运营数字：如 "1.2万" -> 12000，"3,842" -> 3842，"2.5w" -> 25000
 */
export function parseMetricNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.replace(/[\s,，+]/g, '').trim();
  if (!cleaned) return 0;
  const wanMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:万|w|W)/);
  if (wanMatch) return Math.round(parseFloat(wanMatch[1]) * 10000);
  const yiMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*亿/);
  if (yiMatch) return Math.round(parseFloat(yiMatch[1]) * 100000000);
  const numMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (numMatch) return Math.round(parseFloat(numMatch[1]));
  return 0;
}

const CREATOR_OVERVIEW_URLS: Record<PlatformId, string> = {
  csdn: 'https://mp.csdn.net/mp_blog/creation/statistics',
  zhihu: 'https://www.zhihu.com/creator',
  oschina: 'https://my.oschina.net/blog/drafts',
  wechat: 'https://mp.weixin.qq.com/',
  xiaohongshu: 'https://creator.xiaohongshu.com/new/home',
  douyin: 'https://creator.douyin.com/creator-micro/home',
  fanqie: 'https://fanqienovel.com/main/writer/book-manage',
  qidian: 'https://write.qq.com/portal/dashboard',
};

interface ExtractedRawStats {
  loginRequired?: boolean;
  captchaBlocked?: boolean;
  accountName?: string;
  followers?: number;
  totalViews?: number;
  likes?: number;
  postsCount?: number;
  rawSummary?: string;
}

async function fetchWeChatApiFollowers(appId: string, appSecret: string): Promise<ExtractedRawStats | null> {
  try {
    const tokenRes = await fetch(
      `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
        appId
      )}&secret=${encodeURIComponent(appSecret)}`
    );
    const tokenJson = (await tokenRes.json()) as { access_token?: string; errmsg?: string };
    if (!tokenJson.access_token) return null;
    const userRes = await fetch(
      `https://api.weixin.qq.com/cgi-bin/user/get?access_token=${encodeURIComponent(tokenJson.access_token)}`
    );
    const userJson = (await userRes.json()) as { total?: number };
    if (typeof userJson.total === 'number') {
      return { followers: userJson.total, rawSummary: 'WeChat Official API' };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 复用 EasyWrite 独立持久化登录会话（persist:easywrite-*）采集真实平台运营数据：
 * - 绝不对未登录平台造假或强行访问；
 * - 遇到登录失效或验证码立即停止并诚实提示用户人工处理，绝不绕过人机校验。
 */
export class PlatformMetricsCollector {
  private onProgress?: (ev: MetricsSyncProgressEvent) => void;
  private onWorkspaceChanged?: () => void;

  constructor(
    private storage: WorkspaceStorage,
    private connector: PlatformConnectorManager,
    callbacks?: {
      onProgress?: (ev: MetricsSyncProgressEvent) => void;
      onWorkspaceChanged?: () => void;
    }
  ) {
    this.onProgress = callbacks?.onProgress;
    this.onWorkspaceChanged = callbacks?.onWorkspaceChanged;
  }

  private emit(platform: PlatformId, stage: MetricsSyncProgressEvent['stage'], message: string) {
    this.onProgress?.({ platform, stage, message });
  }

  public async syncAllConnectedPlatforms(): Promise<PlatformMetricsSyncResult[]> {
    const accounts = await this.connector.checkAllAccounts();
    const results: PlatformMetricsSyncResult[] = [];
    for (const acc of accounts) {
      if (acc.status !== 'connected' && acc.status !== 'api_configured') {
        const msg = `${PLATFORMS[acc.platform].shortName} 尚未登录授权，已跳过`;
        this.emit(acc.platform, 'skipped', msg);
        results.push({ platform: acc.platform, ok: false, skipped: true, message: msg });
        continue;
      }
      const res = await this.syncSinglePlatform(acc.platform, acc.status);
      results.push(res);
    }
    this.onWorkspaceChanged?.();
    return results;
  }

  public async syncSinglePlatform(
    platform: PlatformId,
    knownStatus?: string
  ): Promise<PlatformMetricsSyncResult> {
    const meta = PLATFORMS[platform];
    this.emit(platform, 'checking', `正在检查 ${meta.name} 登录态...`);

    const accounts = await this.connector.checkAllAccounts();
    const acc = accounts.find((a) => a.platform === platform);
    const status = knownStatus || acc?.status || 'disconnected';

    if (status !== 'connected' && status !== 'api_configured') {
      const msg = `${meta.name} 尚未登录授权，请先前往「草稿箱」扫码登录后再采集真实数据`;
      this.emit(platform, 'skipped', msg);
      return { platform, ok: false, skipped: true, message: msg };
    }

    // Fast path for WeChat Official API if configured
    if (platform === 'wechat') {
      const wx = this.storage.getSettings().wechatApi;
      if (wx.appId && wx.appSecret) {
        this.emit(platform, 'loading', '正在通过微信公众号官方 API 拉取关注者总数...');
        const apiData = await fetchWeChatApiFollowers(wx.appId, wx.appSecret);
        if (apiData && typeof apiData.followers === 'number') {
          const updatedList = this.storage.updatePlatformStats(platform, {
            followers: apiData.followers,
            dataSource: 'synced',
            lastSyncError: undefined,
          });
          const snap = updatedList.find((s) => s.platform === platform);
          const msg = `微信公众号 API 同步成功：粉丝 ${apiData.followers.toLocaleString()}`;
          this.emit(platform, 'done', msg);
          this.onWorkspaceChanged?.();
          return { platform, ok: true, message: msg, snapshot: snap };
        }
      }
    }

    const url = CREATOR_OVERVIEW_URLS[platform];
    let win: BrowserWindow | null = null;
    try {
      this.emit(platform, 'loading', `正在后台读取 ${meta.name} 创作者中心真实数据...`);
      win = new BrowserWindow({
        width: 1280,
        height: 860,
        show: false,
        webPreferences: {
          partition: getPlatformPartition(platform),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      await win.loadURL(url, { userAgent: win.webContents.getUserAgent() });
      await sleep(3600);

      this.emit(platform, 'parsing', `正在解析 ${meta.name} 粉丝与曝光指标...`);
      const extracted = await this.extractStatsFromPage(win, platform);

      if (extracted.captchaBlocked) {
        const msg = `${meta.name} 触发安全人机验证，已自动停止采集，请人工打开平台页面完成验证`;
        this.storage.updatePlatformStats(platform, {
          lastSyncError: msg,
          dataSource: this.storage.listPlatformStats().find((s) => s.platform === platform)?.dataSource || 'none',
        });
        this.emit(platform, 'error', msg);
        return { platform, ok: false, message: msg };
      }

      if (extracted.loginRequired) {
        const msg = `${meta.name} 登录会话已失效，请前往「草稿箱」重新扫码登录`;
        this.storage.updatePlatformStats(platform, {
          lastSyncError: msg,
          dataSource: this.storage.listPlatformStats().find((s) => s.platform === platform)?.dataSource || 'none',
        });
        this.emit(platform, 'error', msg);
        return { platform, ok: false, message: msg };
      }

      const followers = parseMetricNumber(extracted.followers);
      const totalViews = parseMetricNumber(extracted.totalViews);
      const likes = parseMetricNumber(extracted.likes);
      const engagementRatePct =
        totalViews > 0 && likes > 0
          ? Number(Math.min(99, (likes / totalViews) * 100).toFixed(1))
          : 0;

      if (followers === 0 && totalViews === 0 && likes === 0) {
        const msg = `${meta.name} 页面已打开但未识别到公开指标字段（可能是页面改版或新号暂无数据），您也可点击卡片手动录入`;
        this.emit(platform, 'error', msg);
        return { platform, ok: false, message: msg };
      }

      const updatedList = this.storage.updatePlatformStats(platform, {
        followers,
        totalViews,
        engagementRatePct,
        accountName: extracted.accountName,
        postsCount: extracted.postsCount,
        dataSource: 'synced',
        lastSyncError: undefined,
      });
      const snap = updatedList.find((s) => s.platform === platform);
      const msg = `${meta.name} 真实数据同步成功（粉丝 ${followers.toLocaleString()} · 累计曝光 ${totalViews.toLocaleString()}）`;
      this.emit(platform, 'done', msg);
      this.onWorkspaceChanged?.();
      return { platform, ok: true, message: msg, snapshot: snap };
    } catch (err) {
      const msg = `${meta.name} 数据采集失败：${err instanceof Error ? err.message : String(err)}`;
      this.emit(platform, 'error', msg);
      return { platform, ok: false, message: msg };
    } finally {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
    }
  }

  private async extractStatsFromPage(win: BrowserWindow, platform: PlatformId): Promise<ExtractedRawStats> {
    const script = `
      (async () => {
        const href = location.href.toLowerCase();
        const bodyText = (document.body?.innerText || '').trim();
        const captchaWords = ['安全验证', '滑动验证', '人机验证', 'captcha', '请完成验证'];
        if (captchaWords.some((w) => bodyText.toLowerCase().includes(w)) && bodyText.length < 600) {
          return { captchaBlocked: true };
        }
        if (/login|signin|passport/.test(href) && !href.includes('mp_blog') && !href.includes('creator')) {
          return { loginRequired: true };
        }

        const parseNum = (s) => {
          if (typeof s === 'number') return s;
          if (!s) return 0;
          const str = String(s).replace(/[\\s,，+]/g, '');
          const w = str.match(/(\\d+(?:\\.\\d+)?)(?:万|w|W)/);
          if (w) return Math.round(parseFloat(w[1]) * 10000);
          const m = str.match(/(\\d+(?:\\.\\d+)?)/);
          return m ? Math.round(parseFloat(m[1])) : 0;
        };

        // Generic label-proximity extractor working across Chinese creator dashboards
        const pickByLabels = (labels) => {
          const lines = bodyText.split(/[\\r\\n]+/).map((l) => l.trim()).filter(Boolean);
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            for (const lb of labels) {
              if (!line.includes(lb)) continue;
              // Case 1: number on same line e.g. "粉丝数 1,234" or "1,234 粉丝"
              const inline = line.replace(lb, '').match(/\\d[\\d,.]*\\s*(?:万|w|W)?/);
              if (inline) {
                const v = parseNum(inline[0]);
                if (v > 0) return v;
              }
              // Case 2: number on previous or next line (typical KPI card)
              for (const offset of [1, -1, 2]) {
                const adj = lines[i + offset];
                if (adj && /^[\\d,.]+(?:万|w|W)?$/.test(adj.replace(/\\s/g, ''))) {
                  const v = parseNum(adj);
                  if (v > 0) return v;
                }
              }
            }
          }
          return 0;
        };

        const plat = ${JSON.stringify(platform)};
        let followers = 0;
        let totalViews = 0;
        let likes = 0;
        let postsCount = 0;
        let accountName = '';

        // Platform-specific authenticated JSON API probes (fast & exact!)
        if (plat === 'zhihu') {
          try {
            const res = await fetch('https://www.zhihu.com/api/v4/me?include=follower_count,voteup_count,thanked_count,articles_count', { credentials: 'include' });
            if (res.ok) {
              const j = await res.json();
              if (j && typeof j.follower_count === 'number') {
                followers = j.follower_count || 0;
                likes = (j.voteup_count || 0) + (j.thanked_count || 0);
                postsCount = j.articles_count || 0;
                accountName = j.name || '';
              }
            }
          } catch {}
        }

        if (plat === 'csdn') {
          try {
            const res = await fetch('https://blog-console-api.csdn.net/v1/user/info', { credentials: 'include' });
            if (res.ok) {
              const j = await res.json();
              const d = j?.data || {};
              if (d.fansCount !== undefined || d.viewCount !== undefined) {
                followers = parseNum(d.fansCount || d.fans);
                totalViews = parseNum(d.viewCount || d.readCount);
                likes = parseNum(d.diggCount || d.likeCount);
                postsCount = parseNum(d.articleCount || d.originalCount);
                accountName = d.nickName || d.username || '';
              }
            }
          } catch {}
        }

        // DOM fallback for any missing metrics across all 8 platforms
        if (!followers) followers = pickByLabels(['总粉丝', '粉丝数', '粉丝总量', '总用户数', '关注者', '粉丝']);
        if (!totalViews) totalViews = pickByLabels(['总阅读量', '累计阅读', '总访问量', '总播放量', '作品播放', '阅读量', '浏览量', '在读人数', '总曝光', '播放量', '访问']);
        if (!likes) likes = pickByLabels(['获赞与收藏', '总获赞', '获得赞同', '总赞同', '获赞数', '点赞', '收藏']);
        if (!postsCount) postsCount = pickByLabels(['原创', '文章数', '笔记数', '作品数']);

        return { followers, totalViews, likes, postsCount, accountName };
      })();
    `;

    try {
      return (await win.webContents.executeJavaScript(script)) as ExtractedRawStats;
    } catch {
      return {};
    }
  }
}
