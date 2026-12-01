import { BrowserWindow, clipboard, session } from 'electron';
import {
  adaptContentForPlatform,
  generateId,
  PLATFORMS,
  pushToWeChatOfficialDraft,
  type DraftPushRecord,
  type PlatformAccountState,
  type PlatformId,
  type WorkspaceStorage,
} from '@easywrite/core';

const PLATFORM_COOKIE_DOMAINS: Record<PlatformId, { domain: string; authCookies: string[] }> = {
  csdn: { domain: 'csdn.net', authCookies: ['UserName', 'UserToken', 'UserInfo'] },
  oschina: { domain: 'oschina.net', authCookies: ['oscid', '_user_behavior_', 'oschina_session'] },
  zhihu: { domain: 'zhihu.com', authCookies: ['z_c0', 'SESSIONID'] },
  wechat: { domain: 'mp.weixin.qq.com', authCookies: ['slave_user', 'slave_sid', 'data_bizuin'] },
  fanqie: { domain: 'fanqienovel.com', authCookies: ['sessionid', 'sid_guard', 'uid_tt'] },
  qidian: { domain: 'qq.com', authCookies: ['newstatisticUUID', 'e1', 'e2', 'ywguid', 'ywkey'] },
  xiaohongshu: { domain: 'xiaohongshu.com', authCookies: ['web_session', 'a1', 'customer-sso-sid'] },
  douyin: { domain: 'douyin.com', authCookies: ['sessionid', 'sid_guard', 'passport_csrf_token'] },
};

export function getPlatformPartition(platform: PlatformId): string {
  return `persist:easywrite-${platform}`;
}

export class PlatformConnectorManager {
  private loginWindows = new Map<PlatformId, BrowserWindow>();

  constructor(private storage: WorkspaceStorage) {}

  public async checkAccountStatus(platform: PlatformId): Promise<PlatformAccountState> {
    const meta = PLATFORMS[platform];
    const settings = this.storage.getSettings();

    if (platform === 'wechat' && settings.wechatApi.appId && settings.wechatApi.appSecret) {
      const updated = this.storage.updateAccount('wechat', {
        status: 'api_configured',
        mode: 'official_api',
        accountName: settings.wechatApi.defaultAuthor || settings.wechatApi.appId,
        note: '已配置微信公众号官方草稿箱 API，可直接写入草稿箱',
      });
      return updated.find((a) => a.platform === 'wechat')!;
    }

    const ses = session.fromPartition(getPlatformPartition(platform));
    const domainSpec = PLATFORM_COOKIE_DOMAINS[platform];
    const cookies = await ses.cookies.get({});
    const matched = cookies.filter(
      (c) =>
        (c.domain || '').includes(domainSpec.domain) &&
        domainSpec.authCookies.some((k) => c.name.toLowerCase().includes(k.toLowerCase()))
    );

    const isConnected = matched.length > 0;
    const updated = this.storage.updateAccount(platform, {
      status: isConnected ? 'connected' : 'disconnected',
      mode: 'browser_session',
      accountName: isConnected ? `${meta.name} 已授权会话` : undefined,
      note: isConnected ? `已在本机安全保存登录态（检测到 ${matched.length} 项凭证）` : meta.draftBehaviorHint,
    });
    return updated.find((a) => a.platform === platform)!;
  }

  public async checkAllAccounts(): Promise<PlatformAccountState[]> {
    for (const platform of Object.keys(PLATFORMS) as PlatformId[]) {
      await this.checkAccountStatus(platform);
    }
    return this.storage.listAccounts();
  }

  public async disconnectPlatform(platform: PlatformId): Promise<PlatformAccountState[]> {
    const ses = session.fromPartition(getPlatformPartition(platform));
    await ses.clearStorageData();
    return this.storage.updateAccount(platform, {
      status: 'disconnected',
      accountName: undefined,
      note: '已清除本机登录态',
    });
  }

  /**
   * 打开平台官方登录窗口，由用户本人完成扫码/密码登录（安全合规，绝不绕过验证码）
   */
  public openLoginWindow(
    platform: PlatformId,
    onStatusUpdated?: (accounts: PlatformAccountState[]) => void
  ): { opened: boolean; url: string } {
    const existing = this.loginWindows.get(platform);
    const meta = PLATFORMS[platform];

    if (existing && !existing.isDestroyed()) {
      existing.show();
      existing.focus();
      return { opened: true, url: meta.loginUrl };
    }

    const win = new BrowserWindow({
      width: 1120,
      height: 760,
      title: `EasyWrite 安全登录授权 — ${meta.name}（登录完成后关闭此窗口即可同步状态）`,
      autoHideMenuBar: true,
      webPreferences: {
        partition: getPlatformPartition(platform),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    this.loginWindows.set(platform, win);
    void win.loadURL(meta.loginUrl);

    const refresh = async () => {
      await this.checkAccountStatus(platform);
      onStatusUpdated?.(this.storage.listAccounts());
    };

    win.webContents.on('did-navigate', () => {
      void refresh();
    });
    win.on('closed', () => {
      this.loginWindows.delete(platform);
      void refresh();
    });

    return { opened: true, url: meta.loginUrl };
  }

  public openDraftBoxWindow(platform: PlatformId): { opened: boolean; url: string } {
    const meta = PLATFORMS[platform];
    const win = new BrowserWindow({
      width: 1220,
      height: 820,
      title: `EasyWrite — ${meta.name} 草稿箱`,
      autoHideMenuBar: true,
      webPreferences: {
        partition: getPlatformPartition(platform),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    void win.loadURL(meta.draftBoxUrl);
    return { opened: true, url: meta.draftBoxUrl };
  }

  /**
   * 安全草稿投递核心方法：
   * 1. 仅写入草稿箱（绝不自动公开发布）；
   * 2. 若遇登录失效或人机验证，立即显示窗口交由用户人工完成；
   * 3. 微信公众号优先尝试官方 Draft API，同时支持浏览器会话与剪贴板兜底。
   */
  public async pushDraft(options: {
    targetType: 'novel_chapter' | 'media_article';
    targetId: string;
    subId?: string;
    platform: PlatformId;
    title: string;
    content: string;
    htmlContent?: string;
    summary?: string;
    tags?: string[];
    coverImagePath?: string;
    keepWindowOpen?: boolean;
  }): Promise<DraftPushRecord> {
    const meta = PLATFORMS[options.platform];
    const settings = this.storage.getSettings();
    const recordId = generateId('push');
    const createdAt = new Date().toISOString();

    const saveRecord = (patch: Partial<DraftPushRecord>): DraftPushRecord => {
      const rec: DraftPushRecord = {
        id: recordId,
        targetType: options.targetType,
        targetId: options.targetId,
        subId: options.subId,
        platform: options.platform,
        title: options.title,
        status: 'running',
        message: '正在准备草稿投递...',
        createdAt,
        ...patch,
      };
      return this.storage.appendPushRecord(rec);
    };

    saveRecord({ status: 'running', message: `正在连接 ${meta.name} 草稿箱...` });

    // Channel 1: WeChat Official Account API
    if (
      options.platform === 'wechat' &&
      settings.wechatApi.appId &&
      settings.wechatApi.appSecret &&
      options.coverImagePath
    ) {
      try {
        const adapted = adaptContentForPlatform(options.content, 'wechat');
        const result = await pushToWeChatOfficialDraft({
          config: settings.wechatApi,
          title: options.title,
          digest: options.summary || options.title,
          htmlContent: options.htmlContent || adapted.html || options.content,
          coverImagePath: options.coverImagePath,
        });
        return saveRecord({
          status: 'success',
          draftUrl: meta.draftBoxUrl,
          message: `已通过微信公众号官方 API 写入草稿箱（media_id: ${result.mediaId}，已自动上传 ${result.uploadedImages} 张正文配图）`,
          finishedAt: new Date().toISOString(),
        });
      } catch (err) {
        return saveRecord({
          status: 'failed',
          message: err instanceof Error ? err.message : String(err),
          finishedAt: new Date().toISOString(),
        });
      }
    }

    // Channel 2: Custom Webhook (optional side-channel if configured)
    if (settings.customWebhook.enabled && settings.customWebhook.endpointUrl) {
      try {
        await fetch(settings.customWebhook.endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(settings.customWebhook.authHeader
              ? { Authorization: settings.customWebhook.authHeader }
              : {}),
          },
          body: JSON.stringify({
            platform: options.platform,
            title: options.title,
            summary: options.summary,
            tags: options.tags,
            content: options.content,
            htmlContent: options.htmlContent,
            mode: 'draft',
          }),
        });
      } catch {
        // Non-blocking webhook mirror
      }
    }

    // Channel 3: Isolated Authorized Browser Session Draft Filler
    const adapted = adaptContentForPlatform(options.content, options.platform, {
      title: options.title,
      tags: options.tags,
    });

    // Always place formatted content into clipboard as safe instant fallback
    if (options.platform === 'wechat' && (options.htmlContent || adapted.html)) {
      clipboard.write({
        text: adapted.formatted,
        html: options.htmlContent || adapted.html,
      });
    } else {
      clipboard.writeText(adapted.formatted);
    }

    const win = new BrowserWindow({
      width: 1260,
      height: 840,
      show: true,
      title: `EasyWrite 自动草稿投递 — ${meta.name}（仅保存草稿，不自动发布）`,
      autoHideMenuBar: true,
      webPreferences: {
        partition: getPlatformPartition(options.platform),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    try {
      await win.loadURL(meta.editorUrl);
      await new Promise((r) => setTimeout(r, 2600));

      const currentUrl = win.webContents.getURL();
      const needsLogin = /login|signin|passport|captcha|verify/i.test(currentUrl);
      if (needsLogin) {
        win.focus();
        return saveRecord({
          status: 'needs_user_action',
          draftUrl: currentUrl,
          message: `检测到 ${meta.name} 需要登录或安全确认，已为您打开官方窗口；正文也已复制到剪贴板，登录完成后请重新点击「存草稿」或直接粘贴。`,
          finishedAt: new Date().toISOString(),
        });
      }

      const injectResult = (await win.webContents.executeJavaScript(`
        (async () => {
          const titleText = ${JSON.stringify(options.title)};
          const bodyText = ${JSON.stringify(adapted.formatted)};

          const setNativeValue = (el, val) => {
            const proto = el.tagName === 'TEXTAREA'
              ? window.HTMLTextAreaElement.prototype
              : window.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(el, val);
            else el.value = val;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          };

          // 1. Try filling title input
          const titleSelectors = [
            'input[placeholder*="标题"]',
            'textarea[placeholder*="标题"]',
            'input[name="title"]',
            '.article-bar__title input',
            '[data-testid*="title"] input'
          ];
          let titleFilled = false;
          for (const sel of titleSelectors) {
            const el = document.querySelector(sel);
            if (el && el.offsetParent !== null) {
              el.focus();
              setNativeValue(el, titleText);
              titleFilled = true;
              break;
            }
          }

          // 2. Try filling editor body
          let bodyFilled = false;
          const cmEl = document.querySelector('.CodeMirror');
          if (cmEl && cmEl.CodeMirror) {
            cmEl.CodeMirror.setValue(bodyText);
            bodyFilled = true;
          }

          if (!bodyFilled) {
            const editorSelectors = [
              '.editor__inner[contenteditable="true"]',
              '.ProseMirror[contenteditable="true"]',
              '.public-DraftEditor-content[contenteditable="true"]',
              'div[contenteditable="true"][role="textbox"]',
              'div[contenteditable="true"]',
              'textarea[placeholder*="正文"]',
              'textarea[placeholder*="内容"]',
              'textarea'
            ];
            for (const sel of editorSelectors) {
              const el = document.querySelector(sel);
              if (!el || el.offsetParent === null) continue;
              if (el.tagName === 'TEXTAREA') {
                el.focus();
                setNativeValue(el, bodyText);
                bodyFilled = true;
                break;
              } else {
                el.focus();
                document.execCommand('selectAll', false, null);
                document.execCommand('insertText', false, bodyText);
                bodyFilled = true;
                break;
              }
            }
          }

          // 3. Try clicking ONLY "保存草稿" / "存草稿" button (never publish!)
          let draftButtonClicked = false;
          const buttons = Array.from(document.querySelectorAll('button, a, span[role="button"]'));
          for (const btn of buttons) {
            const txt = (btn.innerText || btn.textContent || '').trim();
            if (/^(保存草稿|存草稿|存为草稿|保存至草稿箱)$/.test(txt) && btn.offsetParent !== null) {
              btn.click();
              draftButtonClicked = true;
              break;
            }
          }

          return { titleFilled, bodyFilled, draftButtonClicked, url: location.href };
        })();
      `)) as {
        titleFilled: boolean;
        bodyFilled: boolean;
        draftButtonClicked: boolean;
        url: string;
      };

      if (!injectResult.bodyFilled) {
        // Fallback: paste via native Electron clipboard paste into focused area
        win.webContents.paste();
      }

      const summaryMsg =
        injectResult.titleFilled || injectResult.bodyFilled
          ? `已打开 ${meta.name} 创作页并自动注入内容（标题：${injectResult.titleFilled ? '已填' : '待确认'}，正文：${
              injectResult.bodyFilled ? '已填' : '已复制剪贴板'
            }，草稿保存：${
              injectResult.draftButtonClicked ? '已触发存草稿' : '请核对后在窗口内点击保存草稿'
            }）。窗口已保留供您复核。`
          : `已携带授权登录态打开 ${meta.name} 创作页，格式化内容已写入系统剪贴板（按 Ctrl+V 即可粘贴保存草稿）。`;

      if (!options.keepWindowOpen && injectResult.titleFilled && injectResult.bodyFilled && injectResult.draftButtonClicked) {
        await new Promise((r) => setTimeout(r, 2000));
      }

      return saveRecord({
        status: injectResult.titleFilled || injectResult.bodyFilled ? 'success' : 'needs_user_action',
        draftUrl: injectResult.url || meta.draftBoxUrl,
        message: summaryMsg,
        finishedAt: new Date().toISOString(),
      });
    } catch (err) {
      return saveRecord({
        status: 'failed',
        message: `草稿同步异常：${err instanceof Error ? err.message : String(err)}（格式化内容已复制到剪贴板）`,
        finishedAt: new Date().toISOString(),
      });
    }
  }
}
