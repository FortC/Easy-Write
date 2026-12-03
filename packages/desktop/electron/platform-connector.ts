import fs from 'node:fs';
import { BrowserWindow, clipboard, nativeImage, session, webContents, type WebContents } from 'electron';
import {
  adaptContentForPlatform,
  extractLocalImageRefs,
  generateId,
  PLATFORMS,
  pushToWeChatOfficialDraft,
  renderMarkdownToCleanHtml,
  replaceLocalImageRefs,
  splitMarkdownByLocalImages,
  type DraftPushRecord,
  type PlatformAccountState,
  type PlatformId,
  type WorkspaceStorage,
} from '@easywrite/core';

/**
 * 抽象统一渲染宿主：既可直接复用「发布工作台」内嵌多页签 <webview> 的 WebContents，
 * 也可在后台静默任务（CLI / 多子代理）时创建隐藏 BrowserWindow，彻底避免弹窗轰炸！
 */
interface TargetSurface {
  webContents: WebContents;
  isDestroyed: () => boolean;
  loadURL: (url: string) => Promise<void>;
  focus?: () => void;
}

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

export interface DraftProgressEvent {
  platform: PlatformId;
  stage: string;
  message: string;
}

export function getPlatformPartition(platform: PlatformId): string {
  return `persist:easywrite-${platform}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForAnySelector(
  win: TargetSurface,
  selectors: string[],
  timeoutMs = 12_000
): Promise<string | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (win.isDestroyed()) return null;
    try {
      const found = (await win.webContents.executeJavaScript(`
        (() => {
          const sels = ${JSON.stringify(selectors)};
          for (const s of sels) {
            const el = document.querySelector(s);
            if (el) {
              const r = el.getBoundingClientRect();
              if (r.width > 5 && r.height > 5) return s;
            }
          }
          return null;
        })();
      `)) as string | null;
      if (found) return found;
    } catch {
      // page may still be navigating
    }
    await sleep(350);
  }
  return null;
}

/**
 * 通过真实 Electron 鼠标点击聚焦编辑器，确保 Draft.js / Cledit / ProseMirror / React 正确初始化选区
 */
async function focusElementByRealClick(
  win: TargetSurface,
  selectors: string[],
  offset?: { x?: number; y?: number }
): Promise<{ ok: boolean; selector?: string }> {
  try {
    const rect = (await win.webContents.executeJavaScript(`
      (() => {
        const sels = ${JSON.stringify(selectors)};
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el) continue;
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          const r = el.getBoundingClientRect();
          if (r.width > 5 && r.height > 5) {
            el.focus();
            return { selector: s, left: r.left, top: r.top, width: r.width, height: r.height };
          }
        }
        return null;
      })();
    `)) as { selector: string; left: number; top: number; width: number; height: number } | null;

    if (!rect) return { ok: false };

    const clickX = Math.max(
      2,
      Math.round(rect.left + (offset?.x ?? Math.min(80, rect.width / 2)))
    );
    const clickY = Math.max(
      2,
      Math.round(rect.top + (offset?.y ?? Math.min(36, rect.height / 2)))
    );

    win.webContents.sendInputEvent({ type: 'mouseMove', x: clickX, y: clickY });
    win.webContents.sendInputEvent({
      type: 'mouseDown',
      x: clickX,
      y: clickY,
      button: 'left',
      clickCount: 1,
    });
    win.webContents.sendInputEvent({
      type: 'mouseUp',
      x: clickX,
      y: clickY,
      button: 'left',
      clickCount: 1,
    });
    await sleep(220);
    return { ok: true, selector: rect.selector };
  } catch {
    return { ok: false };
  }
}

async function pressKey(win: TargetSurface, keyCode: string): Promise<void> {
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
  await sleep(140);
}

async function clearFocusedEditor(win: TargetSurface): Promise<void> {
  win.webContents.selectAll();
  await sleep(100);
  await pressKey(win, 'Backspace');
  await sleep(160);
}

async function fillTitleInput(
  win: TargetSurface,
  selectors: string[],
  titleText: string
): Promise<boolean> {
  try {
    return (await win.webContents.executeJavaScript(`
      (() => {
        const titleText = ${JSON.stringify(titleText)};
        const sels = ${JSON.stringify(selectors)};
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
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 5 && r.height > 5) {
            el.focus();
            setNativeValue(el, titleText);
            return true;
          }
        }
        return false;
      })();
    `)) as boolean;
  } catch {
    return false;
  }
}

async function uploadFileViaCDP(
  win: TargetSurface,
  fileInputSelectors: string[],
  filePath: string
): Promise<boolean> {
  if (!fs.existsSync(filePath)) return false;
  let attachedHere = false;
  try {
    if (!win.webContents.debugger.isAttached()) {
      win.webContents.debugger.attach('1.3');
      attachedHere = true;
    }
    const { root } = (await win.webContents.debugger.sendCommand('DOM.getDocument', {
      depth: -1,
    })) as { root: { nodeId: number } };

    for (const sel of fileInputSelectors) {
      const { nodeId } = (await win.webContents.debugger.sendCommand('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: sel,
      })) as { nodeId: number };
      if (nodeId) {
        await win.webContents.debugger.sendCommand('DOM.setFileInputFiles', {
          nodeId,
          files: [filePath],
        });
        return true;
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    if (attachedHere && !win.isDestroyed() && win.webContents.debugger.isAttached()) {
      try {
        win.webContents.debugger.detach();
      } catch {
        // ignore
      }
    }
  }
}

async function getElementTextLength(win: TargetSurface, selectors: string[]): Promise<number> {
  try {
    return (await win.webContents.executeJavaScript(`
      (() => {
        const sels = ${JSON.stringify(selectors)};
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el) continue;
          const txt = el.tagName === 'TEXTAREA' ? (el.value || '') : (el.innerText || el.textContent || '');
          if (txt.trim().length > 0) return txt.trim().length;
        }
        return 0;
      })();
    `)) as number;
  } catch {
    return 0;
  }
}

export interface OpenEmbeddedTabEvent {
  platform: PlatformId;
  url: string;
  mode: 'login' | 'draft' | 'editor';
  focus?: boolean;
}

export class PlatformConnectorManager {
  private loginWindows = new Map<PlatformId, BrowserWindow>();
  private onWorkspaceChanged?: () => void;
  private onProgress?: (ev: DraftProgressEvent) => void;
  private onOpenEmbeddedTab?: (ev: OpenEmbeddedTabEvent) => void;

  constructor(
    private storage: WorkspaceStorage,
    callbacks?: {
      onWorkspaceChanged?: () => void;
      onProgress?: (ev: DraftProgressEvent) => void;
      onOpenEmbeddedTab?: (ev: OpenEmbeddedTabEvent) => void;
    }
  ) {
    this.onWorkspaceChanged = callbacks?.onWorkspaceChanged;
    this.onProgress = callbacks?.onProgress;
    this.onOpenEmbeddedTab = callbacks?.onOpenEmbeddedTab;
  }

  private emitProgress(platform: PlatformId, stage: string, message: string): void {
    this.onProgress?.({ platform, stage, message });
  }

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

  public openLoginWindow(
    platform: PlatformId,
    onStatusUpdated?: (accounts: PlatformAccountState[]) => void,
    forceExternalWindow = false
  ): { opened: boolean; url: string } {
    const meta = PLATFORMS[platform];

    // Prefer built-in multi-tab workspace instead of popping separate OS windows!
    if (!forceExternalWindow && this.onOpenEmbeddedTab) {
      this.onOpenEmbeddedTab({ platform, url: meta.loginUrl, mode: 'login', focus: true });
      return { opened: true, url: meta.loginUrl };
    }

    const existing = this.loginWindows.get(platform);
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

  public openDraftBoxWindow(
    platform: PlatformId,
    customUrl?: string,
    forceExternalWindow = false
  ): { opened: boolean; url: string } {
    const meta = PLATFORMS[platform];
    const targetUrl = customUrl && /^https?:\/\//i.test(customUrl) ? customUrl : meta.draftBoxUrl;

    if (!forceExternalWindow && this.onOpenEmbeddedTab) {
      this.onOpenEmbeddedTab({ platform, url: targetUrl, mode: 'draft', focus: true });
      return { opened: true, url: targetUrl };
    }

    const win = new BrowserWindow({
      width: 1240,
      height: 840,
      title: `EasyWrite — ${meta.name} 草稿箱`,
      autoHideMenuBar: true,
      webPreferences: {
        partition: getPlatformPartition(platform),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    void win.loadURL(targetUrl);
    return { opened: true, url: targetUrl };
  }

  /**
   * CSDN 专属投递器：
   * 1. 先自动将正文引用的本地截图通过剪贴板粘贴/文件框上传到 CSDN 官方图床（csdnimg.cn），获取真实 HTTPS 链接；
   * 2. 回填真实 CDN 链接后，以原生剪贴板粘贴方式写入 CSDN Markdown 编辑器并校验长度；
   * 3. 填入标题并触发「保存草稿」。
   */
  private async pushToCSDN(
    win: TargetSurface,
    title: string,
    markdown: string
  ): Promise<{
    status: DraftPushRecord['status'];
    draftUrl: string;
    message: string;
    finalContent: string;
  }> {
    const editorSelectors = [
      '.editor__inner[contenteditable="true"]',
      '.cledit-section',
      'div[contenteditable="true"]',
    ];
    const titleSelectors = [
      '.article-bar__title input',
      'input[placeholder*="输入文章标题"]',
      'input[placeholder*="标题"]',
    ];

    this.emitProgress('csdn', 'wait_editor', '等待 CSDN Markdown 编辑器加载...');
    await waitForAnySelector(win, editorSelectors, 12_000);
    await sleep(600);

    // Step 1: Upload all local images to CSDN official CDN
    const localImgs = extractLocalImageRefs(markdown).filter((ref) =>
      fs.existsSync(ref.normalizedPath)
    );
    const uploadedMap: Record<string, string> = {};
    let uploadedCount = 0;
    let failedImages = 0;

    if (localImgs.length > 0) {
      for (let i = 0; i < localImgs.length; i++) {
        const ref = localImgs[i];
        this.emitProgress(
          'csdn',
          'upload_image',
          `CSDN：正在上传第 ${i + 1}/${localImgs.length} 张本地配图至 CSDN 官方图床...`
        );

        await focusElementByRealClick(win, editorSelectors);
        await clearFocusedEditor(win);

        const img = nativeImage.createFromPath(ref.normalizedPath);
        if (img.isEmpty()) {
          failedImages++;
          continue;
        }
        clipboard.writeImage(img);
        win.webContents.paste();

        let uploadedUrl = '';
        let triedCdp = false;
        const waitStart = Date.now();
        while (Date.now() - waitStart < 14_000) {
          await sleep(450);
          const editorText = (await win.webContents
            .executeJavaScript(`
              (() => {
                const el = document.querySelector('.editor__inner[contenteditable="true"]') || document.querySelector('div[contenteditable="true"]');
                return el ? (el.innerText || el.textContent || '') : '';
              })();
            `)
            .catch(() => '')) as string;

          const urlMatch = editorText.match(
            /https?:\/\/[^\s)"'\]]+?(?:csdnimg\.cn|img-blog|i-blog)[^\s)"'\]]+/i
          ) || editorText.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i);

          if (urlMatch) {
            uploadedUrl = (urlMatch[1] || urlMatch[0]).trim();
            break;
          }

          // Fallback at 5s: try CDP file input upload
          if (!triedCdp && Date.now() - waitStart > 5000) {
            triedCdp = true;
            await uploadFileViaCDP(
              win,
              [
                'input[type="file"][accept*="image"]',
                '.upload-image input[type="file"]',
                'input[type="file"]',
              ],
              ref.normalizedPath
            );
          }
        }

        if (uploadedUrl) {
          uploadedMap[ref.rawSrc] = uploadedUrl;
          uploadedCount++;
        } else {
          failedImages++;
        }
      }
    }

    const finalMarkdown = replaceLocalImageRefs(markdown, uploadedMap);

    // Step 2: Inject final Markdown into CSDN editor via real click + native paste
    this.emitProgress('csdn', 'inject_body', '正在写入 CSDN 文章正文与图床链接...');
    await focusElementByRealClick(win, editorSelectors);
    await clearFocusedEditor(win);
    clipboard.writeText(finalMarkdown);
    win.webContents.paste();
    await sleep(1000);

    let bodyLen = await getElementTextLength(win, editorSelectors);
    if (bodyLen < Math.min(20, finalMarkdown.length / 4)) {
      await focusElementByRealClick(win, editorSelectors);
      await win.webContents
        .executeJavaScript(`
          (() => {
            const el = document.querySelector('.editor__inner[contenteditable="true"]') || document.querySelector('div[contenteditable="true"]');
            if (!el) return;
            el.focus();
            document.execCommand('selectAll', false, null);
            document.execCommand('insertText', false, ${JSON.stringify(finalMarkdown)});
          })();
        `)
        .catch(() => {});
      await sleep(700);
      bodyLen = await getElementTextLength(win, editorSelectors);
    }

    // Step 3: Fill Title
    const titleFilled = await fillTitleInput(win, titleSelectors, title);
    await sleep(500);

    // Step 4: Click ONLY "保存草稿"
    this.emitProgress('csdn', 'save_draft', '正在触发 CSDN 保存草稿...');
    const savedBtn = (await win.webContents
      .executeJavaScript(`
        (() => {
          const btns = Array.from(document.querySelectorAll('button, a, span[role="button"]'));
          for (const b of btns) {
            const t = (b.innerText || b.textContent || '').trim();
            if (/^(保存草稿|存草稿)$/.test(t)) {
              const r = b.getBoundingClientRect();
              if (r.width > 5 && r.height > 5) { b.click(); return true; }
            }
          }
          const saveByClass = document.querySelector('.btn-save');
          if (saveByClass) { saveByClass.click(); return true; }
          return false;
        })();
      `)
      .catch(() => false)) as boolean;

    await sleep(1600);
    const currentUrl = win.webContents.getURL();
    const imgSummary =
      localImgs.length > 0
        ? `；配图上传 CSDN 图床 ${uploadedCount}/${localImgs.length} 张${
            failedImages > 0 ? `（${failedImages} 张需手动检查）` : '（全部正常显示）'
          }`
        : '';

    const ok = titleFilled && bodyLen > 10;
    return {
      status: ok ? 'success' : 'needs_user_action',
      draftUrl: currentUrl || PLATFORMS.csdn.draftBoxUrl,
      finalContent: finalMarkdown,
      message: ok
        ? `CSDN 草稿写入成功（标题已填，正文 ${bodyLen} 字${imgSummary}，${
            savedBtn ? '已触发保存草稿' : '请在窗口确认保存草稿'
          }），并已同步更新本地存档。`
        : `CSDN 编辑器内容写入不完整（正文长度 ${bodyLen}），最终 Markdown 已复制至剪贴板，请在已打开窗口按 Ctrl+V 粘贴后保存草稿。`,
    };
  }

  /**
   * 知乎专栏（zhuanlan.zhihu.com/write）专属投递器：
   * 彻底解决 Draft.js 忽略 execCommand('insertText') 导致正文为空的问题：
   * 1. 真实鼠标点击聚焦 Draft.js 编辑器；
   * 2. 按本地图片分段，依次以干净语义化 HTML 粘贴文本 + 原生剪贴板图片直传知乎图床（zhimg.com）；
   * 3. 写入后校验真实 innerText 长度，若异常自动重试；等待知乎自动保存并捕获草稿 URL。
   */
  private async pushToZhihu(
    win: TargetSurface,
    title: string,
    markdown: string
  ): Promise<{
    status: DraftPushRecord['status'];
    draftUrl: string;
    message: string;
    finalContent: string;
  }> {
    const titleSelectors = [
      'textarea[placeholder*="请输入标题"]',
      '.WriteIndex-titleInput textarea',
      'textarea[placeholder*="标题"]',
      'input[placeholder*="标题"]',
    ];
    const editorSelectors = [
      '.public-DraftEditor-content[contenteditable="true"]',
      '.DraftEditor-root [contenteditable="true"]',
      '.RichText[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"]',
    ];

    this.emitProgress('zhihu', 'wait_editor', '等待知乎专栏 Draft.js 编辑器就绪...');
    await waitForAnySelector(win, editorSelectors, 14_000);
    await sleep(900);

    // Step 1: Fill Zhihu title
    const titleFilled = await fillTitleInput(win, titleSelectors, title);
    await sleep(400);

    // Step 2: Focus Draft.js body via real mouse click inside editor
    this.emitProgress('zhihu', 'focus_body', '正在聚焦知乎专栏正文编辑区...');
    await focusElementByRealClick(win, editorSelectors, { x: 48, y: 28 });
    await sleep(300);
    await clearFocusedEditor(win);

    // Step 3: Paste segments (clean semantic HTML + native local image uploads)
    const segments = splitMarkdownByLocalImages(markdown);
    let uploadedImages = 0;
    const totalImages = segments.filter((s) => s.type === 'image' && fs.existsSync(s.normalizedPath)).length;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.type === 'markdown') {
        this.emitProgress('zhihu', 'inject_body', '正在向知乎专栏写入排版正文...');
        const cleanHtml = renderMarkdownToCleanHtml(seg.text);
        clipboard.write({ html: cleanHtml, text: seg.text });
        await sleep(120);
        win.webContents.paste();
        await sleep(950);
        await pressKey(win, 'Enter');
      } else if (seg.type === 'image' && fs.existsSync(seg.normalizedPath)) {
        uploadedImages++;
        this.emitProgress(
          'zhihu',
          'upload_image',
          `知乎：正在上传第 ${uploadedImages}/${totalImages} 张配图至知乎图床...`
        );
        const beforeImgs = (await win.webContents
          .executeJavaScript(
            `document.querySelectorAll('.public-DraftEditor-content img, [contenteditable="true"] img').length`
          )
          .catch(() => 0)) as number;

        const img = nativeImage.createFromPath(seg.normalizedPath);
        if (!img.isEmpty()) {
          clipboard.writeImage(img);
          await sleep(150);
          win.webContents.paste();

          let imgInserted = false;
          const t0 = Date.now();
          while (Date.now() - t0 < 12_000) {
            await sleep(500);
            const state = (await win.webContents
              .executeJavaScript(`
                (() => {
                  const imgs = Array.from(document.querySelectorAll('.public-DraftEditor-content img, [contenteditable="true"] img'));
                  const ready = imgs.filter((im) => im.src && /^https?:/.test(im.src)).length;
                  return { count: imgs.length, ready };
                })();
              `)
              .catch(() => ({ count: 0, ready: 0 }))) as { count: number; ready: number };
            if (state.count > beforeImgs && state.ready > beforeImgs) {
              imgInserted = true;
              break;
            }
            if (Date.now() - t0 > 5000 && state.count <= beforeImgs) {
              await uploadFileViaCDP(
                win,
                ['input[type="file"][accept*="image"]', 'input[type="file"]'],
                seg.normalizedPath
              );
            }
          }
          if (imgInserted) {
            await sleep(400);
            await pressKey(win, 'Enter');
          }
        }
      }
    }

    // Step 4: Verify Draft.js actually received the body — retry once if empty!
    let bodyLen = await getElementTextLength(win, editorSelectors);
    if (bodyLen < 12) {
      this.emitProgress('zhihu', 'retry_body', '检测到 Draft.js 首次粘贴未生效，正在自动重试写入正文...');
      const fullCleanHtml = renderMarkdownToCleanHtml(markdown);
      clipboard.write({ html: fullCleanHtml, text: markdown });
      await focusElementByRealClick(win, editorSelectors, { x: 60, y: 40 });
      await sleep(350);
      win.webContents.paste();
      await sleep(1200);
      bodyLen = await getElementTextLength(win, editorSelectors);

      if (bodyLen < 12) {
        // Synthetic ClipboardEvent fallback directly on Draft.js contenteditable node
        await win.webContents
          .executeJavaScript(`
            (() => {
              const el = document.querySelector('.public-DraftEditor-content[contenteditable="true"]') || document.querySelector('div[contenteditable="true"]');
              if (!el) return;
              el.focus();
              const dt = new DataTransfer();
              dt.setData('text/html', ${JSON.stringify(fullCleanHtml)});
              dt.setData('text/plain', ${JSON.stringify(markdown)});
              el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
            })();
          `)
          .catch(() => {});
        await sleep(1000);
        bodyLen = await getElementTextLength(win, editorSelectors);
      }
    }

    // Step 5: Wait for Zhihu auto-save to persist draft & update URL to /p/<id>/edit
    this.emitProgress('zhihu', 'wait_autosave', '等待知乎自动保存草稿...');
    await sleep(2400);
    const currentUrl = win.webContents.getURL();

    // Put clean rich HTML back in clipboard as a handy fallback
    clipboard.write({ html: renderMarkdownToCleanHtml(markdown), text: markdown });

    const ok = titleFilled && bodyLen >= 12;
    return {
      status: ok ? 'success' : 'needs_user_action',
      draftUrl: currentUrl || PLATFORMS.zhihu.draftBoxUrl,
      finalContent: markdown,
      message: ok
        ? `知乎专栏草稿写入成功（标题已填，正文 ${bodyLen} 字${
            totalImages > 0 ? `，已同步上传 ${uploadedImages} 张配图` : ''
          }，已触发自动保存草稿），并已归档至软件草稿库。`
        : `知乎标题${titleFilled ? '已填' : '待填'}，但 Draft.js 正文区暂未检测到内容（${bodyLen} 字）。已为您保留官方编辑窗口并将富文本写入剪贴板，点击正文区按 Ctrl+V 即可完成粘贴。`,
    };
  }

  /**
   * 通用平台安全投递器（开源中国 / 番茄小说 / 起点 / 公众号后台 / 小红书 / 抖音）
   */
  private async pushToGenericPlatform(
    win: TargetSurface,
    platform: PlatformId,
    title: string,
    formattedBody: string,
    htmlContent?: string
  ): Promise<{
    status: DraftPushRecord['status'];
    draftUrl: string;
    message: string;
    finalContent: string;
  }> {
    const meta = PLATFORMS[platform];
    const titleSelectors = [
      'input[placeholder*="标题"]',
      'textarea[placeholder*="标题"]',
      'input[name="title"]',
      '[data-testid*="title"] input',
    ];
    const editorSelectors = [
      '.CodeMirror',
      '.editor__inner[contenteditable="true"]',
      '.ProseMirror[contenteditable="true"]',
      '.public-DraftEditor-content[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"]',
      'textarea[placeholder*="正文"]',
      'textarea[placeholder*="内容"]',
      'textarea',
    ];

    this.emitProgress(platform, 'wait_editor', `等待 ${meta.name} 编辑器加载...`);
    await waitForAnySelector(win, editorSelectors, 10_000);
    await sleep(600);

    const titleFilled = await fillTitleInput(win, titleSelectors, title);

    // Prepare clipboard with HTML for WeChat, plain/Markdown for others
    if (platform === 'wechat' && htmlContent) {
      clipboard.write({ html: htmlContent, text: formattedBody });
    } else {
      clipboard.writeText(formattedBody);
    }

    // Try CodeMirror API first (e.g. OSChina)
    let bodyFilled = (await win.webContents
      .executeJavaScript(`
        (() => {
          const cm = document.querySelector('.CodeMirror');
          if (cm && cm.CodeMirror) {
            cm.CodeMirror.setValue(${JSON.stringify(formattedBody)});
            return true;
          }
          return false;
        })();
      `)
      .catch(() => false)) as boolean;

    if (!bodyFilled) {
      const clicked = await focusElementByRealClick(win, editorSelectors);
      if (clicked.ok) {
        await clearFocusedEditor(win);
        win.webContents.paste();
        await sleep(900);
        const len = await getElementTextLength(win, editorSelectors);
        bodyFilled = len >= Math.min(12, formattedBody.length);
      }
    }

    const draftButtonClicked = (await win.webContents
      .executeJavaScript(`
        (() => {
          const btns = Array.from(document.querySelectorAll('button, a, span[role="button"]'));
          for (const btn of btns) {
            const txt = (btn.innerText || btn.textContent || '').trim();
            if (/^(保存草稿|存草稿|存为草稿|保存至草稿箱)$/.test(txt)) {
              const r = btn.getBoundingClientRect();
              if (r.width > 5 && r.height > 5) { btn.click(); return true; }
            }
          }
          return false;
        })();
      `)
      .catch(() => false)) as boolean;

    await sleep(1400);
    const currentUrl = win.webContents.getURL();
    const ok = titleFilled || bodyFilled;

    return {
      status: ok && bodyFilled ? 'success' : 'needs_user_action',
      draftUrl: currentUrl || meta.draftBoxUrl,
      finalContent: formattedBody,
      message:
        ok && bodyFilled
          ? `已写入 ${meta.name} 草稿（标题：${titleFilled ? '已填' : '待确认'}，正文已校验写入，${
              draftButtonClicked ? '已触发存草稿' : '请在窗口确认保存草稿'
            }），并同步存档至软件草稿库。`
          : `已携带授权会话打开 ${meta.name} 创作页，适配格式内容已写入剪贴板（按 Ctrl+V 即可粘贴保存草稿）。`,
    };
  }

  /**
   * 统一草稿安全投递入口：
   * - 无论成功与否，均自动归档至软件本地草稿库并触发 UI 刷新；
   * - 严守合规边界：仅存草稿、绝不自动发布、绝不绕过验证码。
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
    webContentsId?: number;
  }): Promise<DraftPushRecord> {
    const meta = PLATFORMS[options.platform];
    const settings = this.storage.getSettings();
    const recordId = generateId('push');
    const createdAt = new Date().toISOString();

    const finalize = (
      patch: Partial<DraftPushRecord>,
      finalContent?: string
    ): DraftPushRecord => {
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
      this.storage.appendPushRecord(rec);

      // Always archive/update the software's own draft library when finished!
      if (rec.status !== 'running' && rec.status !== 'pending') {
        const archived = this.storage.recordDraftSync({
          targetType: options.targetType,
          targetId: options.targetId,
          subId: options.subId,
          platform: options.platform,
          title: options.title,
          content: finalContent || options.content,
          htmlContent: options.htmlContent,
          summary: options.summary,
          tags: options.tags,
          coverImagePath: options.coverImagePath,
          status: rec.status,
          draftUrl: rec.draftUrl,
          message: rec.message,
        });
        rec.targetId = archived.archivedId;
        this.storage.appendPushRecord(rec);
        this.onWorkspaceChanged?.();
      }
      return rec;
    };

    finalize({ status: 'running', message: `正在连接 ${meta.name} 草稿箱...` });
    this.emitProgress(options.platform, 'start', `正在启动 ${meta.name} 草稿同步...`);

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
        return finalize({
          status: 'success',
          draftUrl: meta.draftBoxUrl,
          message: `已通过微信公众号官方 API 写入草稿箱（media_id: ${result.mediaId}，已自动上传 ${result.uploadedImages} 张正文配图）并更新软件存档。`,
          finishedAt: new Date().toISOString(),
        });
      } catch (err) {
        return finalize({
          status: 'failed',
          message: err instanceof Error ? err.message : String(err),
          finishedAt: new Date().toISOString(),
        });
      }
    }

    // Channel 2: Optional Custom Webhook mirror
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
        // non-blocking
      }
    }

    // Channel 3: Built-in Multi-Tab WebContents (Zero Popups!) or Silent Hidden Background Surface
    const adapted = adaptContentForPlatform(options.content, options.platform, {
      title: options.title,
      tags: options.tags,
    });

    let ownedHiddenWin: BrowserWindow | null = null;
    let surface: TargetSurface;
    const embeddedWc =
      typeof options.webContentsId === 'number' ? webContents.fromId(options.webContentsId) : null;

    if (embeddedWc && !embeddedWc.isDestroyed()) {
      surface = {
        webContents: embeddedWc,
        isDestroyed: () => embeddedWc.isDestroyed(),
        loadURL: (u: string) => embeddedWc.loadURL(u),
      };
    } else {
      ownedHiddenWin = new BrowserWindow({
        width: 1280,
        height: 860,
        show: false,
        paintWhenInitiallyHidden: true,
        autoHideMenuBar: true,
        webPreferences: {
          partition: getPlatformPartition(options.platform),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      surface = ownedHiddenWin;
    }

    try {
      await surface.loadURL(meta.editorUrl);
      await sleep(2200);

      const currentUrl = surface.webContents.getURL();
      const needsLogin = /login|signin|passport|captcha|verify/i.test(currentUrl);
      if (needsLogin) {
        clipboard.writeText(adapted.formatted);
        if (ownedHiddenWin && this.onOpenEmbeddedTab) {
          this.onOpenEmbeddedTab({
            platform: options.platform,
            url: currentUrl || meta.loginUrl,
            mode: 'login',
            focus: true,
          });
        }
        return finalize({
          status: 'needs_user_action',
          draftUrl: currentUrl,
          message: `检测到 ${meta.name} 需要登录或安全验证，已在「发布工作台」内置页签打开官方页面并归档本地草稿；登录后请再次一键同步。`,
          finishedAt: new Date().toISOString(),
        });
      }

      let outcome: {
        status: DraftPushRecord['status'];
        draftUrl: string;
        message: string;
        finalContent: string;
      };

      if (options.platform === 'csdn') {
        outcome = await this.pushToCSDN(surface, options.title, adapted.formatted);
      } else if (options.platform === 'zhihu') {
        outcome = await this.pushToZhihu(surface, options.title, adapted.formatted);
      } else {
        outcome = await this.pushToGenericPlatform(
          surface,
          options.platform,
          options.title,
          adapted.formatted,
          options.htmlContent || adapted.html
        );
      }

      // If pushed in hidden background and user wants to inspect/publish, open inside built-in tab (never popup!)
      if (ownedHiddenWin && options.keepWindowOpen !== false && this.onOpenEmbeddedTab) {
        this.onOpenEmbeddedTab({
          platform: options.platform,
          url: outcome.draftUrl || meta.draftBoxUrl,
          mode: 'draft',
          focus: false,
        });
      }

      return finalize(
        {
          status: outcome.status,
          draftUrl: outcome.draftUrl,
          message: outcome.message,
          finishedAt: new Date().toISOString(),
        },
        outcome.finalContent
      );
    } catch (err) {
      clipboard.writeText(adapted.formatted);
      return finalize({
        status: 'failed',
        message: `草稿同步异常：${err instanceof Error ? err.message : String(err)}（已自动存档至软件草稿库并复制正文至剪贴板）`,
        finishedAt: new Date().toISOString(),
      });
    } finally {
      if (ownedHiddenWin && !ownedHiddenWin.isDestroyed()) {
        ownedHiddenWin.destroy();
      }
    }
  }
}
