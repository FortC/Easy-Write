import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow } from 'electron';
import {
  generateId,
  type ArticleScreenshot,
  type CaptureRouteSpec,
  type XhsSlide,
} from '@easywrite/core';

const DEVICE_SPECS = {
  desktop: { width: 1280, height: 800, mobile: false },
  laptop: { width: 1180, height: 740, mobile: false },
  mobile: { width: 390, height: 844, mobile: true },
} as const;

function sanitizeSlug(str: string): string {
  return str.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'home';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 使用 Electron 内置 Chromium 离屏窗口，将原始截图合成精美的 macOS / 浏览器 / 极简窗口演示图
 */
async function composeBeautifiedFrame(options: {
  rawDataUrl: string;
  outPath: string;
  width: number;
  height: number;
  frameStyle: ArticleScreenshot['frameStyle'];
  routeUrl: string;
  label: string;
  badgeText?: string;
}): Promise<{ width: number; height: number }> {
  if (options.frameStyle === 'none') {
    const base64 = options.rawDataUrl.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(options.outPath, Buffer.from(base64, 'base64'));
    return { width: options.width, height: options.height };
  }

  const isMobile = options.width < options.height;
  const canvasW = isMobile ? 640 : 1200;
  const canvasH = isMobile ? 860 : 760;
  const titleBarH = options.frameStyle === 'minimal' ? 0 : 38;

  const bgGradient =
    options.frameStyle === 'macos'
      ? 'linear-gradient(135deg, #EEF2FF 0%, #E0E7FF 45%, #F5F3FF 100%)'
      : options.frameStyle === 'browser'
        ? 'linear-gradient(135deg, #ECFDF5 0%, #E0F2FE 55%, #EEF2FF 100%)'
        : 'linear-gradient(135deg, #F8FAFC 0%, #F1F5F9 100%)';

  const headerHtml =
    options.frameStyle === 'minimal'
      ? ''
      : `<div style="height:${titleBarH}px;background:#F8FAFC;border-bottom:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;padding:0 14px;flex-shrink:0;">
          <div style="display:flex;gap:7px;align-items:center;">
            <span style="width:11px;height:11px;border-radius:999px;background:#FF5F56;display:inline-block;"></span>
            <span style="width:11px;height:11px;border-radius:999px;background:#FFBD2E;display:inline-block;"></span>
            <span style="width:11px;height:11px;border-radius:999px;background:#27C93F;display:inline-block;"></span>
          </div>
          <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:999px;padding:3px 14px;font-size:11px;color:#475569;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            ${escapeHtml(options.routeUrl)}
          </div>
          <div style="font-size:10px;font-weight:700;color:#4F46E5;background:#EEF2FF;padding:3px 9px;border-radius:999px;">
            ${escapeHtml(options.badgeText || 'EasyWrite 实测')}
          </div>
        </div>`;

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  ::-webkit-scrollbar { display: none; }
</style>
</head>
<body style="background:${bgGradient};padding:34px 44px 26px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">
  <div style="width:100%;max-width:${isMobile ? '390px' : '1100px'};flex:1;min-height:0;display:flex;flex-direction:column;border-radius:16px;overflow:hidden;box-shadow:0 24px 56px rgba(15,23,42,0.18),0 4px 14px rgba(15,23,42,0.08);border:1px solid rgba(15,23,42,0.08);background:#FFFFFF;">
    ${headerHtml}
    <div style="flex:1;min-height:0;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#0F172A;">
      <img src="${options.rawDataUrl}" style="display:block;width:100%;height:100%;object-fit:cover;object-position:top center;" />
    </div>
  </div>
  <div style="margin-top:14px;font-size:13px;font-weight:600;color:#334155;letter-spacing:0.3px;flex-shrink:0;">
    ${escapeHtml(options.label)}
  </div>
</body>
</html>`;

  const compositor = new BrowserWindow({
    width: canvasW,
    height: canvasH,
    show: false,
    frame: false,
    useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
    },
  });

  try {
    compositor.setContentSize(canvasW, canvasH);
    await compositor.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 260));
    const image = await compositor.webContents.capturePage();
    fs.writeFileSync(options.outPath, image.toPNG());
    const size = image.getSize();
    return { width: size.width, height: size.height };
  } finally {
    if (!compositor.isDestroyed()) compositor.destroy();
  }
}

export async function captureProjectRoutes(options: {
  baseUrl: string;
  routes: CaptureRouteSpec[];
  outputDir: string;
  device: 'desktop' | 'laptop' | 'mobile';
  frameStyle: ArticleScreenshot['frameStyle'];
}): Promise<ArticleScreenshot[]> {
  fs.mkdirSync(options.outputDir, { recursive: true });
  const spec = DEVICE_SPECS[options.device] || DEVICE_SPECS.desktop;
  const cleanBase = options.baseUrl.replace(/\/+$/, '');

  const captureWin = new BrowserWindow({
    width: spec.width,
    height: spec.height,
    show: false,
    frame: false,
    useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  captureWin.setContentSize(spec.width, spec.height);

  if (spec.mobile) {
    captureWin.webContents.setUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
    );
  }

  const results: ArticleScreenshot[] = [];

  try {
    for (let i = 0; i < options.routes.length; i++) {
      const item = options.routes[i];
      const normalizedRoute = item.route.startsWith('http')
        ? item.route
        : `${cleanBase}${item.route.startsWith('/') ? '' : '/'}${item.route}`;

      await captureWin.loadURL(normalizedRoute);

      if (item.selector) {
        await captureWin.webContents
          .executeJavaScript(
            `new Promise((resolve) => {
              const start = Date.now();
              const check = () => {
                if (document.querySelector(${JSON.stringify(item.selector)}) || Date.now() - start > 6000) resolve(true);
                else setTimeout(check, 150);
              };
              check();
            })`
          )
          .catch(() => {});
      }

      await new Promise((r) => setTimeout(r, item.waitMs ?? 900));

      const pageTitle = await captureWin.webContents
        .executeJavaScript('document.title || ""')
        .catch(() => '');

      const rawImg = await captureWin.webContents.capturePage();
      const rawBuf = rawImg.toPNG();
      const slug = sanitizeSlug(item.label || item.route);
      const stamp = Date.now().toString(36);

      const rawPath = path.join(options.outputDir, `raw_${i + 1}_${slug}_${stamp}.png`);
      const styledPath = path.join(options.outputDir, `styled_${i + 1}_${slug}_${stamp}.png`);
      fs.writeFileSync(rawPath, rawBuf);

      const rawSize = rawImg.getSize();
      const dataUrl = `data:image/png;base64,${rawBuf.toString('base64')}`;
      const label = item.label || pageTitle || `页面 ${item.route}`;

      const styledSize = await composeBeautifiedFrame({
        rawDataUrl: dataUrl,
        outPath: styledPath,
        width: spec.width,
        height: spec.height,
        frameStyle: options.frameStyle,
        routeUrl: normalizedRoute,
        label,
        badgeText: `STEP 0${i + 1}`,
      });

      results.push({
        id: generateId('shot'),
        route: item.route,
        label,
        caption: `${label}（运行路由 ${item.route}，${options.device === 'mobile' ? '移动端' : '桌面端'}实测画面，分辨率 ${rawSize.width}×${rawSize.height}）`,
        device: options.device,
        frameStyle: options.frameStyle,
        rawPath,
        styledPath,
        width: styledSize.width,
        height: styledSize.height,
        createdAt: new Date().toISOString(),
      });
    }
  } finally {
    if (!captureWin.isDestroyed()) captureWin.destroy();
  }

  return results;
}

/**
 * 将小红书 3:4 轮播图文卡片渲染导出为无滚动条、完整构图的高清 3:4 PNG
 */
export async function renderXhsSlidesToPng(
  slides: XhsSlide[],
  outputDir: string
): Promise<string[]> {
  fs.mkdirSync(outputDir, { recursive: true });
  const width = 540;
  const height = 720;

  const win = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
    },
  });
  win.setContentSize(width, height);

  const paths: string[] = [];
  try {
    for (const slide of slides) {
      let imgDataUrl = '';
      if (slide.screenshotPath && fs.existsSync(slide.screenshotPath)) {
        const buf = fs.readFileSync(slide.screenshotPath);
        imgDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      }

      const bulletsHtml = slide.bullets
        .slice(0, imgDataUrl ? 3 : 4)
        .map(
          (b, idx) =>
            `<div style="display:flex;gap:10px;align-items:flex-start;background:rgba(255,255,255,0.92);padding:11px 14px;border-radius:12px;border:1px solid rgba(15,23,42,0.06);box-shadow:0 3px 10px rgba(15,23,42,0.04);">
              <span style="min-width:22px;height:22px;border-radius:7px;background:${slide.themeColor};color:#FFF;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;margin-top:1px;">${idx + 1}</span>
              <span style="font-size:14px;line-height:1.48;color:#1E293B;font-weight:600;">${escapeHtml(b)}</span>
            </div>`
        )
        .join('');

      const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  ::-webkit-scrollbar { display: none; }
</style>
</head>
<body style="background:linear-gradient(155deg,#FAF9F6 0%,${slide.themeColor}14 55%,${slide.themeColor}28 100%);padding:36px 34px 28px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">
  <div style="min-height:0;overflow:hidden;">
    <div style="display:inline-flex;align-items:center;padding:6px 14px;border-radius:999px;background:${slide.themeColor};color:#FFFFFF;font-size:12px;font-weight:700;letter-spacing:0.6px;">
      ${escapeHtml(slide.badge)}
    </div>
    <h1 style="margin:16px 0 8px;font-size:${slide.layout === 'cover' ? '28px' : '24px'};line-height:1.3;color:#0F172A;font-weight:800;">
      ${escapeHtml(slide.title)}
    </h1>
    ${
      slide.subtitle
        ? `<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#475569;">${escapeHtml(slide.subtitle)}</p>`
        : ''
    }
    ${
      imgDataUrl
        ? `<div style="margin:12px 0 14px;border-radius:14px;overflow:hidden;box-shadow:0 12px 28px rgba(15,23,42,0.14);border:3px solid #FFFFFF;background:#0F172A;">
            <img src="${imgDataUrl}" style="display:block;width:100%;height:230px;object-fit:cover;" />
          </div>`
        : ''
    }
    <div style="display:flex;flex-direction:column;gap:9px;margin-top:12px;">
      ${bulletsHtml}
    </div>
  </div>
  <div style="display:flex;justify-content:space-between;align-items:center;padding-top:14px;border-top:1.5px dashed rgba(15,23,42,0.14);font-size:12px;color:#64748B;flex-shrink:0;">
    <span>EasyWrite 创作工作台 · 图文卡片</span>
    <span style="font-weight:800;color:${slide.themeColor};">${String(slide.index).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}</span>
  </div>
</body>
</html>`;

      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await new Promise((r) => setTimeout(r, 220));
      const img = await win.webContents.capturePage();
      const outFile = path.join(outputDir, `xhs_slide_${String(slide.index).padStart(2, '0')}.png`);
      fs.writeFileSync(outFile, img.toPNG());
      paths.push(outFile);
    }
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
  return paths;
}
