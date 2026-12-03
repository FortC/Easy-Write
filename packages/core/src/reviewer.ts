import { callLLM, getActiveAIConfig, isAIConfigured } from './ai.js';
import {
  buildDouyinScriptFromMarkdown,
  buildXhsSlidesFromMarkdown,
  renderMarkdownToWeChatHtml,
} from './formatters.js';
import { PLATFORMS } from './platforms.js';
import type {
  AppSettings,
  ArticleReviewIssue,
  ArticleReviewReport,
  DouyinScene,
  PlatformId,
  XhsSlide,
} from './types.js';

interface MaskedMarkdown {
  masked: string;
  tokens: Array<{ token: string; original: string }>;
}

/**
 * 保护文章内合法的 Markdown 配图标签 ![alt](path)，避免被当作泄露的本机路径误删
 */
function maskMarkdownImages(text: string): MaskedMarkdown {
  const tokens: Array<{ token: string; original: string }> = [];
  const masked = text.replace(/!\[[^\]]*\]\([^)]+\)/g, (match) => {
    const token = `[[EW_IMG_${tokens.length}]]`;
    tokens.push({ token, original: match });
    return token;
  });
  return { masked, tokens };
}

function unmaskMarkdownImages(text: string, tokens: Array<{ token: string; original: string }>): string {
  let out = text;
  for (const t of tokens) {
    out = out.split(t.token).join(t.original);
  }
  return out;
}

const LOCAL_PATH_PATTERNS: RegExp[] = [
  // C:\xxx, C:/xxx, C://xxx, D:\foo\bar, E:/clb-pjs/xxx
  /(?<![a-zA-Z0-9])([A-Za-z]:(?:[/\\]{1,2})[^\s"'`<>()\]）}，。,;；]+)/g,
  // file:///C:/...
  /file:\/\/\/[^\s"'`<>()\]）}，。]+/gi,
  // Malformed "发布地址：C/xxx" or "目录：C/xxx"
  /(?:发布地址|项目地址|源码地址|下载地址|项目目录|本地目录)[:：\s]*([A-Za-z]\/[^\s"'`<>()\]）}，。,;；]+)/g,
  // Unix absolute home/user dirs leaked in prose
  /(?<![a-zA-Z0-9])(\/(?:Users|home|root)\/[a-zA-Z0-9._-]+(?:\/[^\s"'`<>()\]）}，。,;；]+)+)/g,
];

const LOCALHOST_PUBLIC_LINK_RE =
  /(?:发布地址|线上地址|体验地址|访问地址|官网地址|在线演示|项目地址)[:：\s]*(https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?[^\s"'`<>()\]）}，。]*)/gi;

const AI_CHATTER_LINE_RE =
  /^\s*(?:(?:好的|当然|没问题|明白了)[，,！!。\s].*|(?:好的|当然|没问题)[，,！!。]?|以下是(?:为您|为你|根据|按照).*|根据(?:您的|你的)(?:大纲|要求|提示).*|这篇文章已(?:为您|为你).*|希望这篇文章对(?:您|你)有所帮助.*|注[:：]\s*请(?:自行|手动)替换.*)$/;

const PLACEHOLDER_RE = /\[(?:此处插入|待补充|请替换|填入|你的链接|项目地址|TODO)[^\]]{0,30}\]/gi;

const SECRET_RE =
  /(?:sk-[a-zA-Z0-9]{16,}|ghp_[a-zA-Z0-9]{20,}|gho_[a-zA-Z0-9]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|[^\s"'`]+\.pem\b)/g;

/**
 * 第一层：零延迟静态体检，精准揪出本地路径泄露（C:\ / C:// / file:///）、AI 客套话、凭据泄露与格式缺陷
 */
export function detectArticleIssues(title: string, content: string): ArticleReviewIssue[] {
  const issues: ArticleReviewIssue[] = [];
  const seen = new Set<string>();
  const { masked } = maskMarkdownImages(`${title}\n${content}`);

  const pushUnique = (issue: ArticleReviewIssue) => {
    const key = `${issue.category}:${issue.snippet}`;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push(issue);
  };

  for (const re of LOCAL_PATH_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(masked)) !== null) {
      pushUnique({
        severity: 'critical',
        category: 'local_path',
        snippet: m[0].slice(0, 80),
        suggestion: '文章正文不应暴露本机磁盘路径或将其误写为发布地址，应改为公开仓库链接或通用目录说明',
      });
    }
  }

  LOCALHOST_PUBLIC_LINK_RE.lastIndex = 0;
  let lm: RegExpExecArray | null;
  while ((lm = LOCALHOST_PUBLIC_LINK_RE.exec(masked)) !== null) {
    pushUnique({
      severity: 'critical',
      category: 'localhost_url',
      snippet: lm[0].slice(0, 80),
      suggestion: '不能把 localhost / 127.0.0.1 写成公开发布/体验地址，应注明为本地启动预览地址或替换为真实线上地址',
    });
  }

  SECRET_RE.lastIndex = 0;
  let sm: RegExpExecArray | null;
  while ((sm = SECRET_RE.exec(masked)) !== null) {
    pushUnique({
      severity: 'critical',
      category: 'secret_leak',
      snippet: sm[0].slice(0, 28) + '***',
      suggestion: '检测到疑似密钥/Token/私钥路径，发布前必须脱敏清除',
    });
  }

  PLACEHOLDER_RE.lastIndex = 0;
  let pm: RegExpExecArray | null;
  while ((pm = PLACEHOLDER_RE.exec(masked)) !== null) {
    pushUnique({
      severity: 'warning',
      category: 'placeholder',
      snippet: pm[0],
      suggestion: '存在未替换的占位符文本，建议删除或补全为自然表达',
    });
  }

  const lines = masked.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if ((i < 4 || i >= lines.length - 4) && AI_CHATTER_LINE_RE.test(trimmed)) {
      pushUnique({
        severity: 'warning',
        category: 'ai_chatter',
        snippet: trimmed.slice(0, 70),
        suggestion: '检测到 AI 对话式客套话/元指令残留，建议直接切除',
      });
    }
  }

  const fenceCount = (masked.match(/```/g) || []).length;
  if (fenceCount % 2 !== 0) {
    pushUnique({
      severity: 'warning',
      category: 'format',
      snippet: '代码块 ``` 未成对闭合',
      suggestion: '自动补齐缺失的代码块闭合标记',
    });
  }

  if (title.trim().length > 65) {
    pushUnique({
      severity: 'warning',
      category: 'format',
      snippet: `标题过长（${title.trim().length} 字）`,
      suggestion: '主流平台标题建议控制在 40 字以内，避免被截断',
    });
  }

  if (content.trim().length < 150) {
    pushUnique({
      severity: 'warning',
      category: 'format',
      snippet: `正文偏短（${content.trim().length} 字）`,
      suggestion: '内容过于简略，建议由云端 AI 扩充细节与结构',
    });
  }

  return issues;
}

/**
 * 确定性静态清洗兜底：无论是否配置云端 AI，都能 100% 清除泄露的本机路径（C:\ / C://）、密钥与 AI 客套话
 */
export function sanitizeArticleDeterministically(
  title: string,
  content: string,
  options?: { publicRepoUrl?: string }
): { title: string; content: string; fixedIssues: string[] } {
  const fixedIssues: string[] = [];
  const { masked: maskedTitle, tokens: titleTokens } = maskMarkdownImages(title);
  const { masked: maskedBody, tokens: bodyTokens } = maskMarkdownImages(content);

  let nextTitle = maskedTitle.trim();
  let nextBody = maskedBody;

  // 1. Clean "发布地址：C://xxx" / "项目地址：C:\xxx" style broken publish URL lines first
  const publishAddrWithLocalRe =
    /^([ \t>*-]*(?:\*\*)?(?:发布地址|项目地址|源码地址|下载地址|线上地址|访问地址|体验地址)(?:\*\*)?[:：\s]*)(?:(?:[A-Za-z]:[/\\]{1,2}|[A-Za-z]\/|file:\/\/\/|\/(?:Users|home|root)\/)[^\s\r\n]+|https?:\/\/(?:localhost|127\.0\.0\.1)[^\s\r\n]*).*$/gim;
  if (publishAddrWithLocalRe.test(nextBody)) {
    publishAddrWithLocalRe.lastIndex = 0;
    nextBody = nextBody.replace(publishAddrWithLocalRe, (_match, prefix: string) => {
      if (options?.publicRepoUrl) {
        return `${prefix}${options.publicRepoUrl}`;
      }
      return '';
    });
    fixedIssues.push(
      options?.publicRepoUrl
        ? `将误写的本地发布/项目地址替换为公开地址 ${options.publicRepoUrl}`
        : '移除误将本机目录/localhost 写为发布地址的错误行'
    );
  }

  // 2. Clean remaining leaked Windows/Unix/file:/// local paths in prose or markdown links
  const cleanLocalPaths = (str: string): { out: string; count: number } => {
    let count = 0;
    let cur = str;
    // Markdown link pointing to local path: [文字](C:/xxx) -> 文字
    cur = cur.replace(
      /\[([^\]]+)\]\((?:[A-Za-z]:[/\\]{1,2}|file:\/\/\/|\/(?:Users|home|root)\/)[^)]+\)/gi,
      (_m, label: string) => {
        count++;
        return options?.publicRepoUrl ? `[${label}](${options.publicRepoUrl})` : label;
      }
    );
    // Standalone Windows drive paths C:\xxx or C://xxx or E:/xxx
    cur = cur.replace(
      /(?<![a-zA-Z0-9])[A-Za-z]:(?:[/\\]{1,2})[^\s"'`<>()\]）}，。,;；]+/g,
      () => {
        count++;
        return options?.publicRepoUrl ? options.publicRepoUrl : '项目根目录';
      }
    );
    // file:/// URLs
    cur = cur.replace(/file:\/\/\/[^\s"'`<>()\]）}，。]+/gi, () => {
      count++;
      return options?.publicRepoUrl ? options.publicRepoUrl : '项目根目录';
    });
    // /Users/xxx/... or /home/xxx/...
    cur = cur.replace(
      /(?<![a-zA-Z0-9])\/(?:Users|home|root)\/[a-zA-Z0-9._-]+(?:\/[^\s"'`<>()\]）}，。,;；]+)+/g,
      () => {
        count++;
        return '项目根目录';
      }
    );
    return { out: cur, count };
  };

  const titleClean = cleanLocalPaths(nextTitle);
  const bodyClean = cleanLocalPaths(nextBody);
  nextTitle = titleClean.out;
  nextBody = bodyClean.out;
  if (titleClean.count + bodyClean.count > 0) {
    fixedIssues.push(`清理正文/标题中泄露的本机磁盘路径 ${titleClean.count + bodyClean.count} 处`);
  }

  // 3. Redact leaked secrets
  let secretHits = 0;
  nextBody = nextBody.replace(SECRET_RE, () => {
    secretHits++;
    return '[已脱敏凭据]';
  });
  if (secretHits > 0) {
    fixedIssues.push(`脱敏清除疑似密钥/私钥泄露 ${secretHits} 处`);
  }

  // 4. Strip leading/trailing AI meta chatter lines
  const rawLines = nextBody.split(/\r?\n/);
  let chatterRemoved = 0;
  while (rawLines.length > 0 && (!rawLines[0].trim() || AI_CHATTER_LINE_RE.test(rawLines[0].trim()))) {
    if (AI_CHATTER_LINE_RE.test(rawLines[0].trim())) chatterRemoved++;
    rawLines.shift();
  }
  while (
    rawLines.length > 0 &&
    (!rawLines[rawLines.length - 1].trim() ||
      AI_CHATTER_LINE_RE.test(rawLines[rawLines.length - 1].trim()))
  ) {
    if (AI_CHATTER_LINE_RE.test(rawLines[rawLines.length - 1].trim())) chatterRemoved++;
    rawLines.pop();
  }
  nextBody = rawLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (chatterRemoved > 0) {
    fixedIssues.push(`切除首尾 AI 客套话/元指令残留 ${chatterRemoved} 行`);
  }

  // 5. Remove placeholder tags
  let phHits = 0;
  nextBody = nextBody.replace(PLACEHOLDER_RE, () => {
    phHits++;
    return '';
  });
  if (phHits > 0) {
    fixedIssues.push(`移除未替换占位符 ${phHits} 处`);
  }

  // 6. Auto-close unclosed markdown code fence
  if ((nextBody.match(/```/g) || []).length % 2 !== 0) {
    nextBody += '\n```';
    fixedIssues.push('自动闭合缺失的 Markdown 代码块标记 ```');
  }

  return {
    title: unmaskMarkdownImages(nextTitle, titleTokens),
    content: unmaskMarkdownImages(nextBody, bodyTokens),
    fixedIssues,
  };
}

function tryExtractJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface CloudReviewResult {
  title: string;
  content: string;
  htmlContent?: string;
  xhsSlides?: XhsSlide[];
  douyinScript?: DouyinScene[];
  report: ArticleReviewReport;
}

/**
 * 第二层：云端 AI 总编二次审稿（结合静态体检结果 + 平台规范深度复核改写）
 * 专门规避本地子代理（如 PicoClaw）写出 C:\xxx / C:// 发布地址、错误链接、AI 腔、逻辑矛盾等问题。
 */
export async function reviewArticleWithCloudAI(
  settings: AppSettings,
  input: {
    platform: PlatformId;
    title: string;
    content: string;
    topic?: string;
    publicRepoUrl?: string;
    wechatThemeId?: string;
  }
): Promise<CloudReviewResult> {
  const meta = PLATFORMS[input.platform];
  const initialIssues = detectArticleIssues(input.title, input.content);
  const baseline = sanitizeArticleDeterministically(input.title, input.content, {
    publicRepoUrl: input.publicRepoUrl,
  });

  const cfg = getActiveAIConfig(settings);
  const canUseCloud = isAIConfigured(cfg);
  const now = new Date().toISOString();

  let finalTitle = baseline.title;
  let finalContent = baseline.content;
  const fixedIssues = [...baseline.fixedIssues];
  let remainingWarnings: string[] = [];
  let score = Math.max(60, 95 - initialIssues.length * 6 + baseline.fixedIssues.length * 4);
  let summary = '';
  let usedCloudAi = false;
  let reviewerModel = 'local-sanitizer-v1';

  if (canUseCloud) {
    const { masked: maskedBody, tokens } = maskMarkdownImages(baseline.content);
    const issueDesc =
      initialIssues.length > 0
        ? initialIssues.map((i, idx) => `${idx + 1}. [${i.severity}] ${i.snippet} -> ${i.suggestion}`).join('\n')
        : '静态预检未发现硬性路径泄露，请重点核查逻辑事实、发布地址真实性、可读性与平台适配度。';

    const systemPrompt = [
      `你是 EasyWrite 平台首席内容审稿总编，负责对外部子代理（如 PicoClaw）产出的【${meta.name}】草稿进行严格的二次复核与润色。`,
      '你的硬性红线（必须严格执行）：',
      '1. 绝对禁止文章中出现任何本机磁盘路径（如 C:\\xxx、C://xxx、D:/xxx、/Users/xxx、file:///）或把本机目录/localhost 误写为「发布地址/项目地址/下载链接」。若提供了公开仓库地址则使用公开地址，否则改为通用描述（如“项目根目录”）。',
      '2. 彻底清除所有 AI 对话客套话（如“好的我为你写了…”）、未替换占位符、泄露的 API Key/Token 与明显编造的虚假链接。',
      '3. 完整原样保留正文中的所有图片占位标记（如 [[EW_IMG_0]]、[[EW_IMG_1]]），不要删除也不要改名！',
      `4. 严格契合【${meta.name}】平台调性：${meta.description}。`,
      '5. 只输出一个合法 JSON 对象，字段如下：',
      '{ "score": 0-100整数, "summary": "一句话审稿结论", "fixedIssues": ["修复点1", "修复点2"], "remainingWarnings": ["仍需作者人工确认的点（没有则空数组）"], "revisedTitle": "优化后的最终标题", "revisedContent": "优化后的完整Markdown正文（保留[[EW_IMG_x]]）" }',
    ].join('\n');

    const userPrompt = [
      input.topic ? `【原始写作任务/大纲】\n${input.topic}\n` : '',
      input.publicRepoUrl ? `【真实公开项目地址】${input.publicRepoUrl}\n` : '',
      `【静态预检发现的问题】\n${issueDesc}\n`,
      `【待复核标题】\n${baseline.title}\n`,
      `【待复核正文】\n${maskedBody.slice(0, 12000)}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const llmRes = await callLLM(
        settings,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { temperature: 0.35, maxTokens: Math.max(4096, cfg.maxTokens || 4096) }
      );
      usedCloudAi = !llmRes.usedFallback;
      reviewerModel = `${llmRes.provider} / ${llmRes.model}`;

      const parsed = tryExtractJson(llmRes.content);
      if (parsed && typeof parsed.revisedContent === 'string' && parsed.revisedContent.trim().length > 80) {
        const restored = unmaskMarkdownImages(parsed.revisedContent.trim(), tokens);
        const postGuard = sanitizeArticleDeterministically(
          typeof parsed.revisedTitle === 'string' && parsed.revisedTitle.trim()
            ? parsed.revisedTitle.trim()
            : baseline.title,
          restored,
          { publicRepoUrl: input.publicRepoUrl }
        );
        finalTitle = postGuard.title;
        finalContent = postGuard.content;
        if (Array.isArray(parsed.fixedIssues)) {
          for (const item of parsed.fixedIssues) {
            const s = String(item || '').trim();
            if (s && !fixedIssues.includes(s)) fixedIssues.push(s);
          }
        }
        if (postGuard.fixedIssues.length > 0) {
          fixedIssues.push(...postGuard.fixedIssues);
        }
        if (Array.isArray(parsed.remainingWarnings)) {
          remainingWarnings = parsed.remainingWarnings.map((w) => String(w || '').trim()).filter(Boolean);
        }
        score =
          typeof parsed.score === 'number' && parsed.score >= 0 && parsed.score <= 100
            ? Math.round(parsed.score)
            : 92;
        summary =
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : '云端 AI 二次审稿完成，已规避路径泄露与格式问题并优化表达。';
      } else {
        summary = '云端 AI 已复核（返回非标准 JSON，已采用静态安全清洗结果）。';
      }
    } catch (err) {
      remainingWarnings.push(
        `云端 AI 审稿调用失败（已保留本地静态清洗结果）：${err instanceof Error ? err.message : String(err)}`
      );
      summary = '云端 AI 暂时不可用，已完成本地规则路径与安全清洗。';
    }
  } else {
    summary =
      fixedIssues.length > 0
        ? `已完成本地安全规则清洗（修复 ${fixedIssues.length} 项）；在「设置」填入云端大模型 API Key 后将启用深度语义二次审稿。`
        : '本地安全预检通过；在「设置」配置云端大模型 API Key 后可开启云端 AI 深度润色复核。';
  }

  const finalIssues = detectArticleIssues(finalTitle, finalContent);
  const criticalLeft = finalIssues.filter((i) => i.severity === 'critical');
  for (const c of criticalLeft) {
    if (!remainingWarnings.some((w) => w.includes(c.snippet))) {
      remainingWarnings.push(`仍检测到风险项：${c.snippet}`);
    }
  }

  const report: ArticleReviewReport = {
    score: criticalLeft.length > 0 ? Math.min(score, 68) : Math.min(100, Math.max(score, 75)),
    passed: criticalLeft.length === 0,
    usedCloudAi,
    reviewerModel,
    summary,
    issuesDetected: initialIssues,
    fixedIssues,
    remainingWarnings,
    reviewedAt: now,
  };

  const result: CloudReviewResult = {
    title: finalTitle,
    content: finalContent,
    report,
  };

  if (input.platform === 'wechat') {
    result.htmlContent = renderMarkdownToWeChatHtml(finalContent, input.wechatThemeId || 'editorial-indigo');
  } else if (input.platform === 'xiaohongshu') {
    result.xhsSlides = buildXhsSlidesFromMarkdown(finalTitle, finalContent, []);
  } else if (input.platform === 'douyin') {
    result.douyinScript = buildDouyinScriptFromMarkdown(finalTitle, finalContent, []);
  }

  return result;
}
