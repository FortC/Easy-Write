import { marked } from 'marked';
import { WECHAT_THEMES } from './platforms.js';
import type {
  ArticleScreenshot,
  DouyinScene,
  NovelChapter,
  NovelChapterMetrics,
  NovelPlatformStyle,
  PlatformId,
  XhsSlide,
} from './types.js';

export function countChineseWords(text: string): number {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*`~\-\[\]()]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  const cjk = cleaned.match(/[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/g)?.length ?? 0;
  const latinWords = cleaned
    .replace(/[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return cjk + latinWords;
}

export function evaluateNovelChapterMetrics(
  chapter: Pick<NovelChapter, 'content' | 'targetWords' | 'order'>,
  platformStyle: NovelPlatformStyle
): NovelChapterMetrics {
  const content = chapter.content || '';
  const wordCount = countChineseWords(content);
  const targetWords = chapter.targetWords || (platformStyle === 'qidian' ? 3200 : 2200);
  const paragraphs = content
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const paragraphCount = paragraphs.length;
  const avgParagraphLength = paragraphCount > 0 ? Math.round(wordCount / paragraphCount) : 0;

  const dialogueChars = (content.match(/[“"][^”"]+[”"]/g) ?? []).reduce(
    (sum, m) => sum + countChineseWords(m),
    0
  );
  const dialogueRatioPct = wordCount > 0 ? Math.min(100, Math.round((dialogueChars / wordCount) * 100)) : 0;

  const lastPara = paragraphs[paragraphs.length - 1] ?? '';
  const hasEndingHook = /[？?！!……—]|竟然|忽然|就在这时|刹那间|没想到|下一秒/.test(lastPara);

  const platformTips: string[] = [];
  if (platformStyle === 'fanqie') {
    if (avgParagraphLength > 85) {
      platformTips.push('番茄移动端阅读建议单段控制在 40–75 字，当前段落略长，建议拆短提升滑屏爽感');
    }
    if (chapter.order <= 3 && wordCount < 1800) {
      platformTips.push('黄金前三章建议单章保持在 2000–2500 字，并在前 500 字抛出核心冲突或金手指');
    }
    if (!hasEndingHook && wordCount > 300) {
      platformTips.push('章末建议增加悬念钩子或反转句式，有助于提高番茄次章留存率');
    }
    if (dialogueRatioPct < 18 && wordCount > 500) {
      platformTips.push('对话占比偏低，适当增加角色交锋与情绪反应能让节奏更紧凑');
    }
  } else if (platformStyle === 'qidian') {
    if (wordCount < 2800 && wordCount > 0) {
      platformTips.push('起点读者偏好扎实的信息量，单章推荐 3000–4000 字');
    }
    if (!hasEndingHook && wordCount > 500) {
      platformTips.push('可在章尾留出世界观线索或博弈余味，增强追读期待');
    }
  }

  if (platformTips.length === 0 && wordCount >= Math.round(targetWords * 0.85)) {
    platformTips.push('字数、段落节奏与结尾悬念均符合当前平台高完读标准');
  }

  return {
    wordCount,
    targetWords,
    completionPct: Math.min(100, Math.round((wordCount / Math.max(1, targetWords)) * 100)),
    paragraphCount,
    avgParagraphLength,
    dialogueRatioPct,
    hasEndingHook,
    platformTips,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 将 Markdown 渲染为微信公众号可直接粘贴或通过官方草稿箱 API 投递的 inline-CSS 富文本 HTML。
 */
export function renderMarkdownToWeChatHtml(
  markdown: string,
  themeId = 'editorial-indigo',
  options?: { title?: string; resolveImageSrc?: (src: string) => string }
): string {
  const theme = WECHAT_THEMES.find((t) => t.id === themeId) ?? WECHAT_THEMES[0];
  const renderer = new marked.Renderer();

  renderer.heading = ({ tokens, depth }) => {
    const text = renderer.parser.parseInline(tokens);
    if (depth === 1) {
      return `<h1 style="margin:26px 0 16px;font-size:21px;font-weight:700;line-height:1.4;color:${theme.text};border-bottom:2px solid ${theme.accent};padding-bottom:8px;">${text}</h1>`;
    }
    if (depth === 2) {
      return `<h2 style="margin:24px 0 12px;font-size:18px;font-weight:700;line-height:1.4;color:${theme.text};padding-left:10px;border-left:4px solid ${theme.accent};">${text}</h2>`;
    }
    return `<h3 style="margin:18px 0 10px;font-size:16px;font-weight:700;line-height:1.45;color:${theme.accent};">${text}</h3>`;
  };

  renderer.paragraph = ({ tokens }) => {
    const text = renderer.parser.parseInline(tokens);
    return `<p style="margin:0 0 15px;font-size:15px;line-height:1.85;color:${theme.text};letter-spacing:0.3px;text-align:justify;">${text}</p>`;
  };

  renderer.blockquote = ({ tokens }) => {
    const body = renderer.parser.parse(tokens);
    return `<blockquote style="margin:18px 0;padding:12px 16px;background:${theme.quoteBg};border-left:3px solid ${theme.accent};border-radius:0 8px 8px 0;color:${theme.muted};font-size:14px;line-height:1.75;">${body}</blockquote>`;
  };

  renderer.code = ({ text, lang }) => {
    const langLabel = lang ? escapeHtml(lang.toUpperCase()) : 'CODE';
    return `<section style="margin:18px 0;border-radius:10px;overflow:hidden;background:${theme.codeBg};box-shadow:0 4px 14px rgba(0,0,0,0.08);">
      <section style="display:flex;align-items:center;justify-content:space-between;padding:8px 14px;background:rgba(255,255,255,0.06);font-size:11px;color:#94A3B8;font-family:Consolas,Menlo,monospace;">
        <span>● ● ●</span><span>${langLabel}</span>
      </section>
      <pre style="margin:0;padding:14px 16px;overflow-x:auto;font-size:13px;line-height:1.65;color:#E2E8F0;font-family:Consolas,Menlo,Monaco,monospace;"><code>${escapeHtml(text)}</code></pre>
    </section>`;
  };

  renderer.codespan = ({ text }) => {
    return `<code style="padding:2px 6px;margin:0 2px;border-radius:4px;background:${theme.quoteBg};color:${theme.accent};font-size:13px;font-family:Consolas,Menlo,monospace;">${escapeHtml(text)}</code>`;
  };

  renderer.list = (token) => {
    const tag = token.ordered ? 'ol' : 'ul';
    const items = token.items
      .map((item) => {
        const inner = renderer.parser.parse(item.tokens);
        return `<li style="margin:6px 0;font-size:15px;line-height:1.8;color:${theme.text};">${inner.replace(/^<p[^>]*>|<\/p>$/g, '')}</li>`;
      })
      .join('');
    return `<${tag} style="margin:12px 0 16px;padding-left:22px;">${items}</${tag}>`;
  };

  renderer.image = ({ href, text }) => {
    const finalHref = options?.resolveImageSrc ? options.resolveImageSrc(href) : href;
    const caption = text
      ? `<figcaption style="margin-top:8px;font-size:12px;color:${theme.muted};text-align:center;">▲ ${escapeHtml(text)}</figcaption>`
      : '';
    return `<figure style="margin:20px 0;text-align:center;">
      <img src="${escapeHtml(finalHref)}" alt="${escapeHtml(text || '')}" style="max-width:100%;border-radius:10px;box-shadow:0 8px 24px rgba(15,23,42,0.12);border:1px solid rgba(15,23,42,0.06);" />
      ${caption}
    </figure>`;
  };

  renderer.table = (token) => {
    const headerCells = token.header
      .map(
        (h) =>
          `<th style="padding:10px 12px;background:${theme.quoteBg};color:${theme.text};font-weight:700;text-align:left;border:1px solid #E5E7EB;font-size:13px;">${renderer.parser.parseInline(h.tokens)}</th>`
      )
      .join('');
    const rows = token.rows
      .map(
        (row) =>
          `<tr>${row
            .map(
              (cell) =>
                `<td style="padding:9px 12px;border:1px solid #E5E7EB;font-size:13px;color:${theme.text};">${renderer.parser.parseInline(cell.tokens)}</td>`
            )
            .join('')}</tr>`
      )
      .join('');
    return `<table style="width:100%;border-collapse:collapse;margin:18px 0;border-radius:8px;overflow:hidden;"><thead><tr>${headerCells}</tr></thead><tbody>${rows}</tbody></table>`;
  };

  renderer.hr = () =>
    `<hr style="border:none;height:1px;background:linear-gradient(90deg,transparent,${theme.accent}44,transparent);margin:24px 0;" />`;

  const bodyHtml = marked.parse(markdown || '', { renderer, async: false }) as string;

  return `<section data-easywrite-theme="${theme.id}" style="background:${theme.bg};padding:18px 16px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;word-break:break-word;">
  ${bodyHtml}
</section>`;
}

/**
 * 将文章内容和项目截图自动拆解为小红书 3:4 图文轮播卡片结构
 */
export function buildXhsSlidesFromMarkdown(
  title: string,
  markdown: string,
  screenshots: ArticleScreenshot[] = []
): XhsSlide[] {
  const palette = ['#4F46E5', '#EC4899', '#059669', '#D97706', '#0EA5E9'];
  const slides: XhsSlide[] = [];

  const cleanTitle = title.replace(/^#+\s*/, '').trim() || '实用干货分享';
  const sections = markdown
    .split(/\n(?=##\s+)/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Slide 1: Cover
  slides.push({
    id: 'xhs-slide-cover',
    index: 1,
    layout: 'cover',
    badge: '干货收藏 · 图文拆解',
    title: cleanTitle,
    subtitle: '一图看懂核心架构与实操效果，建议先点赞收藏',
    bullets: sections
      .slice(0, 3)
      .map((sec) => sec.split('\n')[0].replace(/^#+\s*/, '').trim())
      .filter(Boolean),
    screenshotPath: screenshots[0]?.styledPath || screenshots[0]?.rawPath,
    themeColor: palette[0],
  });

  // Content slides
  let shotCursor = screenshots.length > 1 ? 1 : 0;
  for (const sec of sections.slice(0, 5)) {
    const lines = sec.split('\n').map((l) => l.trim()).filter(Boolean);
    const heading = (lines[0] || '').replace(/^#+\s*/, '').trim();
    if (!heading || heading === cleanTitle) continue;

    const bullets = lines
      .slice(1)
      .filter((l) => !l.startsWith('```') && !l.startsWith('!['))
      .map((l) => l.replace(/^[-*•\d.)]+\s*/, '').replace(/\*\*/g, '').trim())
      .filter((l) => l.length > 4)
      .slice(0, 4);

    const shot = screenshots[shotCursor];
    if (shot) shotCursor++;

    slides.push({
      id: `xhs-slide-${slides.length + 1}`,
      index: slides.length + 1,
      layout: shot ? 'screenshot' : 'points',
      badge: `STEP 0${slides.length}`,
      title: heading.slice(0, 26),
      bullets: bullets.length > 0 ? bullets : ['核心要点已提炼，欢迎结合实测界面体验'],
      screenshotPath: shot?.styledPath || shot?.rawPath,
      themeColor: palette[slides.length % palette.length],
    });
  }

  // Ending summary card
  slides.push({
    id: `xhs-slide-end`,
    index: slides.length + 1,
    layout: 'summary',
    badge: '总结 & 互动',
    title: '你最想先试哪个功能？',
    subtitle: '评论区告诉我，持续更新更多实战教程',
    bullets: ['收藏不迷路，实战随时翻看', '需要源码或配置清单评论区扣 1'],
    themeColor: palette[slides.length % palette.length],
  });

  return slides;
}

/**
 * 将文章内容自动转换为抖音短视频分镜 + 口播脚本
 */
export function buildDouyinScriptFromMarkdown(
  title: string,
  markdown: string,
  screenshots: ArticleScreenshot[] = []
): DouyinScene[] {
  const cleanTitle = title.replace(/^#+\s*/, '').trim() || '效率工具实战';
  const headings = markdown
    .split('\n')
    .filter((l) => /^#{2,3}\s+/.test(l.trim()))
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .slice(0, 4);

  const scenes: DouyinScene[] = [
    {
      id: 'dy-1',
      index: 1,
      durationSec: 4,
      shotType: '快切特写 + 醒目大字',
      visualCue: screenshots[0]
        ? `展示实测效果图「${screenshots[0].label}」，加放大推进动效`
        : '口播正脸近景 + 顶部弹出痛点标题弹幕',
      voiceover: `还在重复造轮子吗？今天花 60 秒带你看完「${cleanTitle}」，直接把效率拉满！`,
      subtitleText: `${cleanTitle}｜效率直接翻倍`,
      screenshotPath: screenshots[0]?.styledPath || screenshots[0]?.rawPath,
      bgmHint: '轻快科技感鼓点（BPM 118）',
    },
  ];

  headings.forEach((h, idx) => {
    const shot = screenshots[idx + 1] || screenshots[0];
    scenes.push({
      id: `dy-${idx + 2}`,
      index: idx + 2,
      durationSec: 12,
      shotType: shot ? '录屏画中画 + 箭头高亮' : '中景口播 + 关键词卡片',
      visualCue: shot
        ? `切入界面截图「${shot.label}」，圈出关键操作区域`
        : `屏幕左侧弹出要点卡片「${h}」`,
      voiceover: `第 ${idx + 1} 个核心亮点是「${h}」。很多同学平时卡在繁琐步骤里，这里直接一键打通，打开就能看到实时效果。`,
      subtitleText: `亮点 ${idx + 1}：${h}`,
      screenshotPath: shot?.styledPath || shot?.rawPath,
      bgmHint: '保持节奏推进，切屏配清脆 Whoosh 音效',
    });
  });

  scenes.push({
    id: `dy-${scenes.length + 1}`,
    index: scenes.length + 1,
    durationSec: 6,
    shotType: '成果全景 + 结尾引导',
    visualCue: '展示最终产出成品全景，弹出关注与评论关键词引导条',
    voiceover: '如果你也想上手试试，先点赞收藏防走丢，评论区扣“源码”或你的使用场景，我下期继续实测拆解！',
    subtitleText: '点赞收藏｜评论区扣“源码”',
    bgmHint: '音乐渐弱收尾',
  });

  return scenes;
}

/**
 * 为特定平台适配纯文本/Markdown 正文
 */
export function adaptContentForPlatform(
  content: string,
  platform: PlatformId,
  options?: { title?: string; tags?: string[]; wechatThemeId?: string }
): { formatted: string; html?: string } {
  const trimmed = (content || '').trim();
  if (platform === 'fanqie' || platform === 'qidian') {
    // 转为小说标准纯文本，去除 Markdown 符号，保证段落呼吸感
    const plain = trimmed
      .replace(/^#+\s*/gm, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\n{3,}/g, '\n\n');
    return { formatted: plain };
  }

  if (platform === 'wechat') {
    const html = renderMarkdownToWeChatHtml(trimmed, options?.wechatThemeId || 'editorial-indigo');
    return { formatted: trimmed, html };
  }

  if (platform === 'csdn' || platform === 'oschina') {
    const tocHeader = platform === 'csdn' ? '@[TOC](文章目录)\n\n' : '';
    const hasToc = trimmed.includes('@[TOC]');
    const tagsFooter =
      options?.tags && options.tags.length > 0
        ? `\n\n---\n> 关键词标签：${options.tags.map((t) => `\`${t}\``).join(' ')}`
        : '';
    return {
      formatted: `${hasToc ? '' : tocHeader}${trimmed}${tagsFooter}`,
    };
  }

  if (platform === 'zhihu') {
    const zhihuMd = trimmed.replace(/^@\[TOC\].*\n+/m, '');
    return { formatted: zhihuMd, html: renderMarkdownToCleanHtml(zhihuMd) };
  }

  return { formatted: trimmed };
}

export interface LocalImageRef {
  rawSrc: string;
  normalizedPath: string;
  alt: string;
}

export function normalizeLocalImagePath(src: string): string {
  const cleaned = src.trim().replace(/^file:\/\/\/?/i, '');
  try {
    return decodeURIComponent(cleaned);
  } catch {
    return cleaned;
  }
}

export function isRemoteOrDataUrl(src: string): boolean {
  return /^(https?:|data:|\/\/)/i.test(src.trim());
}

/**
 * 提取 Markdown 中引用的全部本地图片路径（排除 http/https/data URI）
 */
export function extractLocalImageRefs(markdown: string): LocalImageRef[] {
  const refs: LocalImageRef[] = [];
  const seen = new Set<string>();
  const regex = /!\[([^\]]*)\]\(([^)\n]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(markdown || '')) !== null) {
    const alt = (m[1] || '').trim();
    const rawSrc = (m[2] || '').trim().replace(/^<|>$/g, '');
    if (!rawSrc || isRemoteOrDataUrl(rawSrc)) continue;
    const normalizedPath = normalizeLocalImagePath(rawSrc);
    if (!seen.has(rawSrc)) {
      seen.add(rawSrc);
      refs.push({ rawSrc, normalizedPath, alt });
    }
  }
  return refs;
}

/**
 * 将 Markdown 中的本地图片路径替换为已上传至平台 CDN 的 HTTPS 链接
 */
export function replaceLocalImageRefs(markdown: string, urlMap: Record<string, string>): string {
  let out = markdown || '';
  for (const [rawSrc, remoteUrl] of Object.entries(urlMap)) {
    if (!remoteUrl) continue;
    out = out.split(`(${rawSrc})`).join(`(${remoteUrl})`);
    out = out.split(`(<${rawSrc}>)`).join(`(${remoteUrl})`);
    const norm = normalizeLocalImagePath(rawSrc);
    if (norm !== rawSrc) {
      out = out.split(`(${norm})`).join(`(${remoteUrl})`);
    }
  }
  return out;
}

export type MarkdownSegment =
  | { type: 'markdown'; text: string }
  | { type: 'image'; alt: string; rawSrc: string; normalizedPath: string };

/**
 * 按本地图片将 Markdown 拆分为有序片段，便于知乎 Draft.js 等富文本编辑器按段落粘贴 HTML 并原生上传本地配图
 */
export function splitMarkdownByLocalImages(markdown: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  const text = (markdown || '').replace(/^@\[TOC\].*\n+/m, '');
  const regex = /!\[([^\]]*)\]\(([^)\n]+)\)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    const rawSrc = (m[2] || '').trim().replace(/^<|>$/g, '');
    if (isRemoteOrDataUrl(rawSrc)) continue;

    const before = text.slice(lastIdx, m.index).trim();
    if (before) {
      segments.push({ type: 'markdown', text: before });
    }
    segments.push({
      type: 'image',
      alt: (m[1] || '').trim(),
      rawSrc,
      normalizedPath: normalizeLocalImagePath(rawSrc),
    });
    lastIdx = m.index + m[0].length;
  }

  const tail = text.slice(lastIdx).trim();
  if (tail) {
    segments.push({ type: 'markdown', text: tail });
  }
  return segments;
}

/**
 * 渲染适用于知乎 Draft.js / 开源中国 / 通用富文本编辑器的干净语义化 HTML（无复杂嵌套 section，粘贴保留标题/列表/引用/代码块）
 */
export function renderMarkdownToCleanHtml(markdown: string): string {
  const cleanMd = (markdown || '').replace(/^@\[TOC\].*\n+/m, '');
  return (marked.parse(cleanMd, { async: false }) as string).trim();
}
