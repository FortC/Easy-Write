import { BrowserWindow, webContents, type WebContents } from 'electron';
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
 * 严格拒绝日期（2026-12-03 / 12月3日）或超长手机号/ID 噪音
 */
export function parseMetricNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw < 0 || raw > 1_000_000_000) return 0;
    return Math.round(raw);
  }
  if (typeof raw !== 'string') return 0;
  const s = raw.trim();
  if (!s) return 0;
  // Reject ISO dates, Chinese dates, clock times, percentages
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(s) || /^\d{1,2}[:：]\d{2}/.test(s) || /%$/.test(s)) {
    return 0;
  }
  const cleaned = s.replace(/[\s,，+]/g, '');
  const yiMatch = cleaned.match(/^(\d+(?:\.\d+)?)亿$/);
  if (yiMatch) return Math.round(parseFloat(yiMatch[1]) * 100_000_000);
  const wanMatch = cleaned.match(/^(\d+(?:\.\d+)?)(?:万|w|W)$/);
  if (wanMatch) return Math.round(parseFloat(wanMatch[1]) * 10_000);
  const pureMatch = cleaned.match(/^(\d+(?:\.\d+)?)$/);
  if (pureMatch) {
    const val = Math.round(parseFloat(pureMatch[1]));
    return val > 1_000_000_000 ? 0 : val;
  }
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
  followersDeltaToday?: number;
  totalViews?: number;
  likes?: number;
  postsCount?: number;
  sourceDetail?: string;
}

/**
 * 递归从拦截到的创作者后台 JSON 接口响应中提取精准指标（小红书 / 公众号 / 抖音 / 知乎 / CSDN）
 */
function extractFromCapturedJson(
  platform: PlatformId,
  payloads: Array<{ url: string; data: unknown }>
): ExtractedRawStats {
  const result: ExtractedRawStats = {};

  const walk = (obj: unknown, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 6) return;
    if (Array.isArray(obj)) {
      for (const item of obj.slice(0, 20)) walk(item, depth + 1);
      return;
    }
    const rec = obj as Record<string, unknown>;
    for (const [k, v] of Object.entries(rec)) {
      const key = k.toLowerCase();
      if (typeof v === 'number' || (typeof v === 'string' && /^[\d,.万wW]+$/.test(v.trim()))) {
        const n = parseMetricNumber(v);
        if (n <= 0) continue;

        if (
          !result.followers &&
          [
            'fans_count',
            'fanscount',
            'follower_count',
            'followercount',
            'total_user',
            'cumulate_user',
            'fans',
            'fans_num',
            'total_fans',
          ].includes(key)
        ) {
          result.followers = n;
        }
        if (
          !result.followersDeltaToday &&
          ['inc_fans_count', 'new_user', 'fans_inc', 'today_fans', 'new_fans'].includes(key)
        ) {
          result.followersDeltaToday = n;
        }
        if (
          !result.totalViews &&
          [
            'view_count',
            'viewcount',
            'read_count',
            'readcount',
            'imp_count',
            'play_count',
            'int_page_read_count',
            'total_view',
            'total_read',
            'total_play',
            'pv',
          ].includes(key)
        ) {
          result.totalViews = n;
        }
        if (
          !result.likes &&
          [
            'liked_count',
            'like_count',
            'likecount',
            'digg_count',
            'diggcount',
            'voteup_count',
            'faved_count',
            'collect_count',
            'total_like',
          ].includes(key)
        ) {
          result.likes = n;
        }
        if (
          !result.postsCount &&
          ['note_count', 'article_count', 'articlecount', 'articles_count', 'item_count', 'works_count'].includes(
            key
          )
        ) {
          result.postsCount = n;
        }
      } else if (typeof v === 'string' && !result.accountName) {
        if (['nick_name', 'nickname', 'user_name', 'username', 'author_name'].includes(key) && v.trim()) {
          result.accountName = v.trim();
        }
      } else if (v && typeof v === 'object') {
        walk(v, depth + 1);
      }
    }
  };

  for (const p of payloads) {
    walk(p.data);
  }
  if (result.followers || result.totalViews || result.likes) {
    result.sourceDetail = `${platform}:cdp-xhr`;
  }
  return result;
}

async function fetchWeChatApiFollowers(appId: string, appSecret: string): Promise<ExtractedRawStats | null> {
  try {
    const tokenRes = await fetch(
      `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
        appId
      )}&secret=${encodeURIComponent(appSecret)}`
    );
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) return null;
    const userRes = await fetch(
      `https://api.weixin.qq.com/cgi-bin/user/get?access_token=${encodeURIComponent(tokenJson.access_token)}`
    );
    const userJson = (await userRes.json()) as { total?: number };
    if (typeof userJson.total === 'number') {
      return { followers: userJson.total, sourceDetail: 'wechat-official-api' };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 精准平台真实数据采集引擎（v1.5 重构版）：
 * 1. 针对微信公众号（自动提取重定向 token + 后台 JSON 接口 + 结构化卡片）与小红书（CDP 拦截创作者中心 galaxy XHR 接口 + personal_info / datacenter 直调）专项适配；
 * 2. 支持直接从「发布工作台」内置多页签 <webview> 采集当前可见页面数据，所见即所得；
 * 3. 严格拒绝日期/广告文案噪音，未登录平台绝不造假，遇人机验证立即停止不绕过。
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

  /**
   * 直接从「发布工作台」已打开的内置 <webview> 页签采集实时数据（无需另开隐藏页，100% 与屏幕所见一致）
   */
  public async syncFromWebContents(
    platform: PlatformId,
    webContentsId: number
  ): Promise<PlatformMetricsSyncResult> {
    const meta = PLATFORMS[platform];
    const wc = webContents.fromId(webContentsId);
    if (!wc || wc.isDestroyed()) {
      return { platform, ok: false, message: '当前内置页签未就绪，请稍后重试' };
    }
    this.emit(platform, 'parsing', `正在从当前内置 ${meta.name} 页签提取真实运营数据...`);
    try {
      const extracted = await this.extractStatsFromWebContents(wc, platform);
      return this.commitExtractedStats(platform, extracted);
    } catch (err) {
      const msg = `${meta.name} 当前页采集失败：${err instanceof Error ? err.message : String(err)}`;
      this.emit(platform, 'error', msg);
      return { platform, ok: false, message: msg };
    }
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
      const msg = `${meta.name} 尚未登录授权，请先在「发布工作台」内置页签扫码登录后再采集`;
      this.emit(platform, 'skipped', msg);
      return { platform, ok: false, skipped: true, message: msg };
    }

    // WeChat Official API fast path if AppID/AppSecret configured
    if (platform === 'wechat') {
      const wx = this.storage.getSettings().wechatApi;
      if (wx.appId && wx.appSecret) {
        this.emit(platform, 'loading', '正在通过微信公众号官方 API 拉取真实关注者数据...');
        const apiData = await fetchWeChatApiFollowers(wx.appId, wx.appSecret);
        if (apiData && typeof apiData.followers === 'number' && apiData.followers > 0) {
          return this.commitExtractedStats(platform, apiData);
        }
      }
    }

    const url = CREATOR_OVERVIEW_URLS[platform];
    let win: BrowserWindow | null = null;
    const capturedPayloads: Array<{ url: string; data: unknown }> = [];
    let debuggerAttached = false;

    try {
      this.emit(platform, 'loading', `正在后台静默读取 ${meta.name} 创作者后台数据...`);
      win = new BrowserWindow({
        width: 1360,
        height: 900,
        show: false,
        webPreferences: {
          partition: getPlatformPartition(platform),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      const wc = win.webContents;

      // Attach CDP Network interceptor to capture authentic creator JSON API responses (especially Xiaohongshu / Douyin / WeChat / Zhihu)
      try {
        wc.debugger.attach('1.3');
        debuggerAttached = true;
        await wc.debugger.sendCommand('Network.enable');

        const apiUrlKeywords = [
          'galaxy/creator',
          'personal_info',
          'datacenter',
          'user/info',
          'api/v4/me',
          'creators/analytics',
          'get_home_data',
          'useranalysis',
          'appmsganalysis',
          'creator/data',
          'media/user/info',
        ];
        const pendingRequests = new Map<string, string>();

        wc.debugger.on('message', (_e, method, params: Record<string, unknown>) => {
          if (method === 'Network.responseReceived') {
            const resp = params.response as { url?: string; mimeType?: string; status?: number } | undefined;
            const reqId = String(params.requestId || '');
            const rUrl = resp?.url || '';
            const mime = resp?.mimeType || '';
            if (
              reqId &&
              resp?.status === 200 &&
              (mime.includes('json') || mime.includes('javascript') || mime.includes('text/plain')) &&
              apiUrlKeywords.some((k) => rUrl.includes(k))
            ) {
              pendingRequests.set(reqId, rUrl);
            }
          } else if (method === 'Network.loadingFinished') {
            const reqId = String(params.requestId || '');
            const rUrl = pendingRequests.get(reqId);
            if (rUrl && !wc.isDestroyed()) {
              pendingRequests.delete(reqId);
              wc.debugger
                .sendCommand('Network.getResponseBody', { requestId: reqId })
                .then((bodyRes: { body?: string }) => {
                  if (!bodyRes?.body) return;
                  try {
                    const parsed = JSON.parse(bodyRes.body);
                    capturedPayloads.push({ url: rUrl, data: parsed });
                  } catch {
                    // ignore non-json
                  }
                })
                .catch(() => {
                  // ignore
                });
            }
          }
        });
      } catch {
        debuggerAttached = false;
      }

      await win.loadURL(url, { userAgent: wc.getUserAgent() });

      // Intelligent wait: poll up to 9s for SPA data / WeChat token redirect / XHR capture
      const maxWaitMs = platform === 'xiaohongshu' || platform === 'wechat' || platform === 'douyin' ? 9500 : 6500;
      const start = Date.now();
      while (Date.now() - start < maxWaitMs) {
        await sleep(800);
        if (win.isDestroyed()) break;
        const curUrl = wc.getURL();
        // If redirected straight to login page, stop early instead of waiting
        if (/passport|signin|\/login\b/i.test(curUrl) && !curUrl.includes('token=')) {
          break;
        }
        // For WeChat, wait until redirect URL contains token= and page body is populated
        if (platform === 'wechat' && curUrl.includes('token=')) {
          await sleep(1600);
          break;
        }
        // If CDP already intercepted rich JSON data, give SPA 1s to settle then proceed
        if (capturedPayloads.length >= 2) {
          await sleep(1000);
          break;
        }
      }

      this.emit(platform, 'parsing', `正在核验并解析 ${meta.name} 粉丝与阅读指标...`);
      const domAndApi = await this.extractStatsFromWebContents(wc, platform);
      const xhrStats = extractFromCapturedJson(platform, capturedPayloads);

      // Merge prioritizing authenticated API / CDP XHR over DOM
      const merged: ExtractedRawStats = {
        loginRequired: domAndApi.loginRequired,
        captchaBlocked: domAndApi.captchaBlocked,
        accountName: domAndApi.accountName || xhrStats.accountName,
        followers: domAndApi.followers || xhrStats.followers || 0,
        followersDeltaToday: domAndApi.followersDeltaToday ?? xhrStats.followersDeltaToday,
        totalViews: domAndApi.totalViews || xhrStats.totalViews || 0,
        likes: domAndApi.likes || xhrStats.likes || 0,
        postsCount: domAndApi.postsCount || xhrStats.postsCount || 0,
        sourceDetail: domAndApi.sourceDetail || xhrStats.sourceDetail,
      };

      return this.commitExtractedStats(platform, merged);
    } catch (err) {
      const msg = `${meta.name} 数据采集失败：${err instanceof Error ? err.message : String(err)}`;
      this.emit(platform, 'error', msg);
      return { platform, ok: false, message: msg };
    } finally {
      if (win && !win.isDestroyed()) {
        if (debuggerAttached && win.webContents.debugger.isAttached()) {
          try {
            win.webContents.debugger.detach();
          } catch {
            // ignore
          }
        }
        win.destroy();
      }
    }
  }

  private commitExtractedStats(
    platform: PlatformId,
    extracted: ExtractedRawStats
  ): PlatformMetricsSyncResult {
    const meta = PLATFORMS[platform];

    if (extracted.captchaBlocked) {
      const msg = `${meta.name} 触发安全人机验证，已自动停止采集，请在「发布工作台」页签人工完成验证后再点采集`;
      this.storage.updatePlatformStats(platform, {
        lastSyncError: msg,
        dataSource: this.storage.listPlatformStats().find((s) => s.platform === platform)?.dataSource || 'none',
      });
      this.emit(platform, 'error', msg);
      return { platform, ok: false, message: msg };
    }

    if (extracted.loginRequired) {
      const msg = `${meta.name} 登录会话已过期，请在「发布工作台」内置页签重新扫码登录`;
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
    const postsCount = parseMetricNumber(extracted.postsCount);
    const engagementRatePct =
      totalViews > 0 && likes > 0
        ? Number(Math.min(99, (likes / totalViews) * 100).toFixed(1))
        : 0;

    if (followers === 0 && totalViews === 0 && likes === 0 && postsCount === 0) {
      const msg = `${meta.name} 未读取到有效后台指标（建议在「发布工作台」打开该平台页签确认已进入创作者首页后点击「采集当前页数据」）`;
      this.storage.updatePlatformStats(platform, {
        lastSyncError: msg,
        dataSource: this.storage.listPlatformStats().find((s) => s.platform === platform)?.dataSource || 'none',
      });
      this.emit(platform, 'error', msg);
      return { platform, ok: false, message: msg };
    }

    const patch: Partial<Omit<PlatformSnapshotMetric, 'platform'>> = {
      followers,
      totalViews,
      engagementRatePct,
      accountName: extracted.accountName,
      postsCount,
      dataSource: 'synced',
      lastSyncError: undefined,
    };
    if (typeof extracted.followersDeltaToday === 'number' && extracted.followersDeltaToday >= 0) {
      patch.followersDeltaToday = extracted.followersDeltaToday;
    }

    const updatedList = this.storage.updatePlatformStats(platform, patch);
    const snap = updatedList.find((s) => s.platform === platform);
    const labelWho = extracted.accountName ? `（${extracted.accountName}）` : '';
    const msg = `${meta.name}${labelWho} 真实数据同步成功：粉丝 ${followers.toLocaleString()} · 累计曝光 ${totalViews.toLocaleString()}`;
    this.emit(platform, 'done', msg);
    this.onWorkspaceChanged?.();
    return { platform, ok: true, message: msg, snapshot: snap };
  }

  private async extractStatsFromWebContents(
    wc: WebContents,
    platform: PlatformId
  ): Promise<ExtractedRawStats> {
    const script = `
      (async () => {
        const href = location.href;
        const lowerHref = href.toLowerCase();
        const bodyText = (document.body?.innerText || '').trim();

        const captchaWords = ['安全验证', '滑动验证', '人机验证', 'captcha', '请完成安全验证'];
        if (captchaWords.some((w) => bodyText.toLowerCase().includes(w)) && bodyText.length < 700) {
          return { captchaBlocked: true };
        }
        if (
          (/login|signin|passport/.test(lowerHref) && !lowerHref.includes('token=') && !lowerHref.includes('mp_blog') && !lowerHref.includes('/new/home')) ||
          (lowerHref.includes('mp.weixin.qq.com') && !lowerHref.includes('token=') && bodyText.includes('扫码登录'))
        ) {
          return { loginRequired: true };
        }

        const parseNum = (raw) => {
          if (typeof raw === 'number' && Number.isFinite(raw)) return raw >= 0 && raw < 1e9 ? Math.round(raw) : 0;
          if (!raw) return 0;
          const s = String(raw).trim();
          if (/^\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}/.test(s) || /^\\d{1,2}[:：]\\d{2}/.test(s) || s.endsWith('%')) return 0;
          const cleaned = s.replace(/[\\s,，+]/g, '');
          const yi = cleaned.match(/^(\\d+(?:\\.\\d+)?)亿$/);
          if (yi) return Math.round(parseFloat(yi[1]) * 1e8);
          const wan = cleaned.match(/^(\\d+(?:\\.\\d+)?)(?:万|w|W)$/);
          if (wan) return Math.round(parseFloat(wan[1]) * 1e4);
          const pure = cleaned.match(/^(\\d+(?:\\.\\d+)?)$/);
          if (pure) {
            const v = Math.round(parseFloat(pure[1]));
            return v < 1e9 ? v : 0;
          }
          return 0;
        };

        // Strict KPI-card extractor: ONLY reads compact card containers (< 140 chars) to avoid banner/article noise
        const pickFromStatCards = (exactLabels) => {
          const nodes = Array.from(document.querySelectorAll('div, li, a, section, dl, td'));
          for (const el of nodes) {
            const txt = (el.innerText || '').trim();
            if (!txt || txt.length > 120) continue;
            const lines = txt.split(/[\\r\\n]+/).map((l) => l.trim()).filter(Boolean);
            if (lines.length === 0 || lines.length > 5) continue;
            for (const lb of exactLabels) {
              const lbIdx = lines.findIndex((l) => l === lb || l.startsWith(lb) || l.endsWith(lb));
              if (lbIdx === -1) continue;
              // Check same line first (e.g. "粉丝 1,240")
              const rest = lines[lbIdx].replace(lb, '').trim();
              if (rest) {
                const v = parseNum(rest);
                if (v > 0) return v;
              }
              // Check adjacent sibling lines in same KPI card
              for (const offset of [1, -1, 2]) {
                const adj = lines[lbIdx + offset];
                if (adj) {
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
        let followersDeltaToday = undefined;
        let totalViews = 0;
        let likes = 0;
        let postsCount = 0;
        let accountName = '';
        let sourceDetail = '';

        // ===== 1. 微信公众号专属精确提取 =====
        if (plat === 'wechat') {
          const urlToken = new URL(href).searchParams.get('token') || window.wx?.commonData?.data?.t || '';
          const cgi = window.wx?.cgiData || {};
          if (cgi.nick_name) accountName = String(cgi.nick_name);
          if (cgi.total_user) followers = parseNum(cgi.total_user);
          if (cgi.new_user !== undefined) followersDeltaToday = parseNum(cgi.new_user);

          if (urlToken) {
            try {
              const r1 = await fetch('/cgi-bin/home?action=get_home_data&token=' + encodeURIComponent(urlToken) + '&lang=zh_CN&f=json&ajax=1', { credentials: 'include' });
              if (r1.ok) {
                const j1 = await r1.json();
                const d = j1?.data || j1;
                if (d?.total_user) { followers = parseNum(d.total_user); sourceDetail = 'wechat-home-api'; }
                if (d?.new_user !== undefined) followersDeltaToday = parseNum(d.new_user);
                if (d?.read_count || d?.int_page_read_count) totalViews = parseNum(d.read_count || d.int_page_read_count);
              }
            } catch {}

            try {
              const end = new Date();
              const start = new Date(Date.now() - 7 * 86400_000);
              const fmt = (d) => d.toISOString().slice(0, 10);
              const r2 = await fetch('/misc/appmsganalysis?action=all&begin_date=' + fmt(start) + '&end_date=' + fmt(end) + '&token=' + encodeURIComponent(urlToken) + '&lang=zh_CN&f=json&ajax=1', { credentials: 'include' });
              if (r2.ok) {
                const j2 = await r2.json();
                const list = j2?.total_article_data?.list || j2?.list || [];
                if (Array.isArray(list) && list.length > 0) {
                  let sumRead = 0;
                  let sumLike = 0;
                  for (const row of list) {
                    sumRead += parseNum(row.int_page_read_count || row.read_count);
                    sumLike += parseNum(row.like_num || row.share_count || row.add_to_fav_count);
                  }
                  if (sumRead > totalViews) { totalViews = sumRead; sourceDetail = 'wechat-analysis-api'; }
                  if (sumLike > likes) likes = sumLike;
                }
              }
            } catch {}
          }

          if (!followers) followers = pickFromStatCards(['总用户数', '总关注人数', '粉丝数', '已关注']);
          if (followersDeltaToday === undefined) {
            const inc = pickFromStatCards(['净增关注', '新增关注', '昨日新增', '净增人数']);
            if (inc > 0) followersDeltaToday = inc;
          }
          if (!totalViews) totalViews = pickFromStatCards(['阅读次数', '阅读人数', '昨日阅读', '文章阅读']);
          if (!likes) likes = pickFromStatCards(['赞和在看', '点赞', '在看', '分享次数']);
          if (!accountName) {
            const nickEl = document.querySelector('.weui-desktop-account__nickname, .account_name, .nickname');
            if (nickEl?.textContent) accountName = nickEl.textContent.trim();
          }
        }

        // ===== 2. 小红书创作者中心专属精确提取 =====
        if (plat === 'xiaohongshu') {
          try {
            const r1 = await fetch('https://creator.xiaohongshu.com/api/galaxy/creator/home/personal_info', { credentials: 'include' });
            if (r1.ok) {
              const j1 = await r1.json();
              const d = j1?.data || {};
              if (d.fans_count !== undefined || d.faved_count !== undefined || d.liked_count !== undefined) {
                followers = parseNum(d.fans_count ?? d.follower_count);
                likes = parseNum(d.liked_count) + parseNum(d.faved_count);
                postsCount = parseNum(d.note_count);
                accountName = d.nick_name || d.name || '';
                sourceDetail = 'xhs-personal-api';
              }
            }
          } catch {}

          try {
            const r2 = await fetch('https://creator.xiaohongshu.com/api/galaxy/creator/datacenter/account/base?type=1', { credentials: 'include' });
            if (r2.ok) {
              const j2 = await r2.json();
              const d = j2?.data || {};
              if (!followers && d.fans_count) followers = parseNum(d.fans_count);
              if (d.inc_fans_count !== undefined) followersDeltaToday = parseNum(d.inc_fans_count);
              const v = parseNum(d.view_count || d.imp_count || d.read_count || d.exposure_count);
              if (v > totalViews) totalViews = v;
              const lk = parseNum(d.like_count) + parseNum(d.collect_count) + parseNum(d.comment_count);
              if (lk > likes) likes = lk;
              if (!sourceDetail && (followers || totalViews)) sourceDetail = 'xhs-datacenter-api';
            }
          } catch {}

          try {
            const r3 = await fetch('https://creator.xiaohongshu.com/api/galaxy/creator/note/user/posted?tab=0&page=0', { credentials: 'include' });
            if (r3.ok) {
              const j3 = await r3.json();
              const notes = j3?.data?.notes || [];
              if (Array.isArray(notes) && notes.length > 0) {
                if (!postsCount) postsCount = notes.length;
                let sumViews = 0;
                let sumLikes = 0;
                for (const n of notes) {
                  sumViews += parseNum(n.view_count || n.read_count || n.imp_count);
                  sumLikes += parseNum(n.likes || n.like_count) + parseNum(n.collected_count || n.collect_count) + parseNum(n.comments_count || n.comment_count);
                }
                if (sumViews > totalViews) totalViews = sumViews;
                if (sumLikes > likes) likes = sumLikes;
              }
            }
          } catch {}

          if (!followers) followers = pickFromStatCards(['粉丝数', '总粉丝数', '粉丝']);
          if (!totalViews) totalViews = pickFromStatCards(['笔记观看数', '主页访客', '总曝光', '观看数', '曝光']);
          if (!likes) likes = pickFromStatCards(['获赞与收藏', '获赞与收藏数', '点赞与收藏']);
        }

        // ===== 3. 知乎创作者中心专属精确提取 =====
        if (plat === 'zhihu') {
          try {
            const res = await fetch('https://www.zhihu.com/api/v4/me?include=follower_count,voteup_count,thanked_count,articles_count,answer_count', { credentials: 'include' });
            if (res.ok) {
              const j = await res.json();
              if (j && typeof j.follower_count === 'number') {
                followers = parseNum(j.follower_count);
                likes = parseNum(j.voteup_count) + parseNum(j.thanked_count);
                postsCount = parseNum(j.articles_count) + parseNum(j.answer_count);
                accountName = j.name || '';
                sourceDetail = 'zhihu-me-api';
              }
            }
          } catch {}
          try {
            const r2 = await fetch('https://www.zhihu.com/api/v4/creators/analytics/overview', { credentials: 'include' });
            if (r2.ok) {
              const j2 = await r2.json();
              const readSum = parseNum(j2?.read_count || j2?.total_read_count || j2?.data?.read_count);
              if (readSum > totalViews) totalViews = readSum;
            }
          } catch {}
          if (!totalViews) totalViews = pickFromStatCards(['总阅读数', '累计阅读', '内容阅读', '总阅读']);
        }

        // ===== 4. CSDN 专属精确提取 =====
        if (plat === 'csdn') {
          try {
            const res = await fetch('https://blog-console-api.csdn.net/v1/user/info', { credentials: 'include' });
            if (res.ok) {
              const j = await res.json();
              const d = j?.data || {};
              if (d.fansCount !== undefined || d.viewCount !== undefined) {
                followers = parseNum(d.fansCount || d.fans);
                totalViews = parseNum(d.viewCount || d.readCount);
                likes = parseNum(d.diggCount || d.likeCount) + parseNum(d.collectCount || 0);
                postsCount = parseNum(d.articleCount || d.originalCount);
                accountName = d.nickName || d.username || '';
                sourceDetail = 'csdn-console-api';
              }
            }
          } catch {}
          if (!followers) followers = pickFromStatCards(['粉丝数', '粉丝']);
          if (!totalViews) totalViews = pickFromStatCards(['总访问量', '总阅读量', '累计阅读']);
        }

        // ===== 5. 抖音 / 开源中国 / 番茄 / 起点 结构化卡片提取 =====
        if (!['wechat', 'xiaohongshu', 'zhihu', 'csdn'].includes(plat)) {
          followers = pickFromStatCards(['粉丝数', '总粉丝', '粉丝总量', '粉丝', '关注者', '收藏']);
          totalViews = pickFromStatCards(['作品播放', '总播放量', '播放量', '总阅读量', '累计阅读', '总访问量', '在读人数', '阅读量']);
          likes = pickFromStatCards(['获赞', '总获赞', '获赞数', '推荐票', '点赞']);
          postsCount = pickFromStatCards(['作品数', '原创', '文章数']);
        }

        return { followers, followersDeltaToday, totalViews, likes, postsCount, accountName, sourceDetail };
      })();
    `;

    try {
      return (await wc.executeJavaScript(script)) as ExtractedRawStats;
    } catch {
      return {};
    }
  }
}
