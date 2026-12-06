import fs from 'node:fs';
import path from 'node:path';
import {
  GeoError,
  type GeoAuditCheck,
  type GeoAuditGrade,
  type GeoAuditResult,
} from './types.js';

export interface GeoAuditOptions {
  file?: string;
  brandName?: string;
  brandAliases?: string[];
}

interface ParsedHeading {
  level: number;
  text: string;
  line: number;
}

interface ParsedMarkdown {
  raw: string;
  frontmatter: string;
  body: string;
  proseWithoutCode: string;
  prosePlain: string;
  headings: ParsedHeading[];
  fenceCount: number;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseMarkdownStructure(raw: string): ParsedMarkdown {
  const normalized = raw.replace(/\r\n/g, '\n');

  let frontmatter = '';
  let body = normalized;
  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fmMatch) {
    frontmatter = fmMatch[1];
    body = normalized.slice(fmMatch[0].length);
  }

  const lines = body.split('\n');
  const proseLines: string[] = [];
  const headings: ParsedHeading[] = [];
  let inFence = false;
  let fenceMarker = '';
  let fenceCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fenceMatch[1][0];
        fenceCount += 1;
      } else if (fenceMatch[1][0] === fenceMarker) {
        inFence = false;
        fenceMarker = '';
        fenceCount += 1;
      }
      continue;
    }

    if (inFence) continue;

    proseLines.push(line);
    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      headings.push({
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
        line: i + 1,
      });
    }
  }

  const proseWithoutCode = proseLines.join('\n');
  // Plain prose removes inline code, markdown link URLs, and raw URLs for text/term analysis
  const prosePlain = proseWithoutCode
    .replace(/`[^`\n]+`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s<>()]+/gi, ' ');

  return {
    raw: normalized,
    frontmatter,
    body,
    proseWithoutCode,
    prosePlain,
    headings,
    fenceCount,
  };
}

export function computeGeoAuditGrade(score: number): GeoAuditGrade {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 50) return 'C';
  return 'D';
}

function checkS1DataDensity(parsed: ParsedMarkdown): GeoAuditCheck {
  // Strip heading numbers (## 1. Title), ordered list markers (1. item), inline code, URLs, and bare years
  const cleaned = parsed.prosePlain
    .replace(/^#{1,6}\s*\d+(?:\.\d+)*[.\s、）)]*/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/(?<!\d)(?:19|20)\d{2}(?:年|-\d{1,2}(?:-\d{1,2})?|\/\d{1,2}(?:\/\d{1,2})?)/g, ' ');

  const statRegex =
    /(?:[¥$€£]\s*\d+(?:,\d{3})*(?:\.\d+)?|\d+(?:,\d{3})*(?:\.\d+)?\s*%|(?<![A-Za-z0-9.])\d+(?:,\d{3})*(?:\.\d+)?\s*(?:倍|万|亿|千|百|个|项|条|篇|字|次|家|种|类|层|款|名|人|元|美元|小时|分钟|秒|天|周|个月|年(?![\d])|ms|s\b|kb\b|mb\b|gb\b|tb\b|px\b|x\b|k\b|m\b|b\b|\+|余|以上|以下|左右)|(?:≥|<=|>=|超过|达到|提升|降低|增长|减少|约|近|高达|覆盖|满分|打分)\s*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*[-–~]\s*\d+(?:\.\d+)?)?)/gi;

  const matches: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = statRegex.exec(cleaned)) !== null) {
    const token = m[0].trim();
    if (token) matches.push(token);
  }

  const passed = matches.length >= 3;
  return {
    id: 's1',
    title: '数据与统计密度',
    passed,
    weight: 12,
    evidence:
      matches.length > 0
        ? `检测到 ${matches.length} 处量化数据：${matches.slice(0, 6).join('、')}`
        : '正文中未检测到具体统计数字、百分比或量化指标',
    suggestion: passed
      ? ''
      : '建议在正文中补充至少 3 处可验证的量化数据（如百分比、性能倍数、实测耗时或调研统计），提升 AI 引擎引用概率。',
  };
}

function checkS2Citations(parsed: ParsedMarkdown): GeoAuditCheck {
  const hits: string[] = [];

  // Markdown external links
  const mdLinkRe = /\[([^\]]+)\]\((https?:\/\/(?!localhost\b|127\.0\.0\.1\b)[^)\s]+)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = mdLinkRe.exec(parsed.proseWithoutCode)) !== null) {
    hits.push(m[0].slice(0, 80));
  }

  // Bare external URLs
  if (hits.length === 0) {
    const urlRe = /https?:\/\/(?!localhost\b|127\.0\.0\.1\b)[^\s<>()[\]"'`，。！？；：）】》]+/gi;
    while ((m = urlRe.exec(parsed.proseWithoutCode)) !== null) {
      hits.push(m[0].slice(0, 80));
    }
  }

  // Explicit attribution / reference markers (require colon for label-style attributions)
  const attrRe =
    /(?:(?:数据来源|资料来源|参考资料|参考文献|出处|来源|Source|References?|Citation)\s*[:：]\s*[^\n|]{2,60}|(?:引用自|Cited from|According to)\s+[^\n，。|]{2,40}|据[^\n，。|]{2,20}(?:报告|统计|研究|白皮书|数据)|^\[\^[^\]]+\]:\s+.+$)/gim;
  while ((m = attrRe.exec(parsed.proseWithoutCode)) !== null) {
    hits.push(m[0].trim().slice(0, 80));
  }

  const passed = hits.length >= 1;
  return {
    id: 's2',
    title: '引用与来源',
    passed,
    weight: 12,
    evidence: passed
      ? `命中出处/外链（共 ${hits.length} 处）：${hits.slice(0, 3).join('；')}`
      : '未检测到外部参考链接或明确的出处/来源标注',
    suggestion: passed
      ? ''
      : '建议添加至少 1 个权威外部参考链接（如官方文档、研究报告）或明确标注「来源/参考资料」。',
  };
}

function checkS3StructuredHeadings(parsed: ParsedMarkdown): GeoAuditCheck {
  const { headings } = parsed;
  const h1s = headings.filter((h) => h.level === 1);
  const hasUniqueH1 = h1s.length === 1;

  const jumps: string[] = [];
  for (let i = 1; i < headings.length; i += 1) {
    const prev = headings[i - 1];
    const curr = headings[i];
    if (curr.level > prev.level + 1) {
      jumps.push(`H${prev.level}(${prev.text}) → H${curr.level}(${curr.text})`);
    }
  }
  const noJumps = jumps.length === 0;

  const faqPattern =
    /(?:[？?]\s*$|什么是|为什么|为何|如何|怎么|怎样|哪些|是否|多少|常见问题|常见疑问|\bFAQ\b|\bfrequently\s+asked\s+questions\b|\b(?:what\s+(?:is|are)|why\s+(?:use|choose|is|are|do|does|should)|how\s+(?:to|do|does|it\s+works?))\b)/i;
  const faqHeadings = headings.filter((h) => h.level >= 2 && faqPattern.test(h.text));
  const hasFaqHeading = faqHeadings.length >= 1;

  const passed = hasUniqueH1 && noJumps && hasFaqHeading;

  const problems: string[] = [];
  if (!hasUniqueH1) {
    problems.push(h1s.length === 0 ? '缺少 H1 主标题' : `存在 ${h1s.length} 个 H1 标题（应唯一）`);
  }
  if (!noJumps) {
    problems.push(`标题层级跳级（${jumps.slice(0, 2).join('；')}）`);
  }
  if (!hasFaqHeading) {
    problems.push('缺少疑问式/FAQ 小标题');
  }

  return {
    id: 's3',
    title: '结构化标题',
    passed,
    weight: 10,
    evidence: passed
      ? `唯一 H1「${h1s[0].text}」，层级连续（共 ${headings.length} 个标题），含疑问式小标题「${faqHeadings[0].text}」`
      : `共 ${headings.length} 个标题，未满足项：${problems.join('；')}`,
    suggestion: passed
      ? ''
      : `请修正标题结构：${problems.join('；')}。建议保留唯一 H1、严格按 H1→H2→H3 递进，并增加至少 1 个疑问式小标题（如「## 什么是…？」或「## 常见问题 FAQ」）。`,
  };
}

function inferEntityCandidates(
  parsed: ParsedMarkdown,
  options?: GeoAuditOptions
): string[] {
  const candidates: string[] = [];
  if (options?.brandName?.trim()) {
    candidates.push(options.brandName.trim());
  }
  for (const alias of options?.brandAliases || []) {
    if (alias.trim()) candidates.push(alias.trim());
  }

  const h1 = parsed.headings.find((h) => h.level === 1)?.text || '';
  if (h1) {
    // Extract leading brand/product token from H1 (before colon/dash/paren)
    const leading = h1
      .split(/[：:—–\-（(]/)[0]
      .replace(/[*_`]/g, '')
      .trim();
    if (leading && leading.length >= 2 && leading.length <= 28) {
      candidates.push(leading);
    }
    // Extract English/PascalCase brand terms from H1
    const latinTerms = h1.match(/\b[A-Z][A-Za-z0-9.+-]{1,24}\b/g) || [];
    for (const t of latinTerms) {
      candidates.push(t);
    }
  }

  return Array.from(new Set(candidates.filter(Boolean)));
}

function checkS4EntityDefinition(
  parsed: ParsedMarkdown,
  options?: GeoAuditOptions
): GeoAuditCheck {
  const candidates = inferEntityCandidates(parsed, options);
  // Look primarily at body after the first H1 line so H1 itself doesn't bypass a prose definition
  const bodyAfterH1 = parsed.prosePlain.replace(/^\s*#\s+[^\n]*\n?/, '').trim();
  const searchSpace = bodyAfterH1 || parsed.prosePlain;

  const defPattern =
    /(?:是一款|是一个|是一种|是一套|是一类|是指|指的是|定义为|旨在|专注于|面向.{0,20}提供|提供.{1,36}(?:能力|功能|服务|工具|方案|平台|支持|体验)|用于.{1,24}|定位为|目标[:：]|核心是|就是|是[^，。；\n]{2,36}|\b(?:is an?|is the|refers to|defined as|provides?|offers?|enables?|designed to|built for)\b)/i;

  const sentences = searchSpace
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  for (const entity of candidates) {
    const isAscii = /^[A-Za-z0-9._+-]+$/.test(entity);
    const entityRe = isAscii
      ? new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(entity)}(?![A-Za-z0-9_])`, 'i')
      : new RegExp(escapeRegExp(entity), 'i');

    const firstSentenceIdx = sentences.findIndex((s) => entityRe.test(s));
    if (firstSentenceIdx === -1) continue;

    // Inspect the sentence of first occurrence and the immediate next sentence
    const windowText = [sentences[firstSentenceIdx], sentences[firstSentenceIdx + 1] || '']
      .filter(Boolean)
      .join('。');
    const entityMatch = entityRe.exec(windowText);
    const afterEntity = entityMatch
      ? windowText.slice(entityMatch.index, entityMatch.index + entityMatch[0].length + 140)
      : windowText;

    if (defPattern.test(afterEntity) || defPattern.test(sentences[firstSentenceIdx])) {
      return {
        id: 's4',
        title: '实体定义清晰',
        passed: true,
        weight: 12,
        evidence: `实体「${entity}」首次出现处包含定义句式：「${sentences[firstSentenceIdx].slice(0, 90)}」`,
        suggestion: '',
      };
    }

    return {
      id: 's4',
      title: '实体定义清晰',
      passed: false,
      weight: 12,
      evidence: `实体「${entity}」首次出现于「${sentences[firstSentenceIdx].slice(0, 80)}」，但缺少清晰定义句式`,
      suggestion: `建议在「${entity}」首次出现附近补充清晰的一句话定义（使用「${entity} 是一款…… / 指…… / 提供……」句式），便于 AI 准确抽取实体简介。`,
    };
  }

  // Fallback: check opening 2 sentences for generic definitional pattern when no brand/H1 entity could be matched
  const leadWindow = sentences.slice(0, 2).join('。');
  if (leadWindow && defPattern.test(leadWindow)) {
    return {
      id: 's4',
      title: '实体定义清晰',
      passed: true,
      weight: 12,
      evidence: `开篇包含清晰定义描述：「${sentences[0].slice(0, 90)}」`,
      suggestion: '',
    };
  }

  return {
    id: 's4',
    title: '实体定义清晰',
    passed: false,
    weight: 12,
    evidence: '正文开篇未检测到核心品牌/产品实体的清晰定义句式',
    suggestion:
      '建议在正文开头核心品牌或产品首次出现处，用「X 是一款/指/提供……」句式明确定义其定位与核心价值。',
  };
}

function checkS5Quotability(parsed: ParsedMarkdown): GeoAuditCheck {
  const lines = parsed.proseWithoutCode.split('\n');

  const listItems = lines.filter((l) => /^\s*(?:[-*+]|\d+\.)\s+\S+/.test(l));
  const blockquotes = lines.filter((l) => /^\s*>\s+\S{8,}/.test(l));
  const hasTable =
    /^\s*\|.+\|\s*$/m.test(parsed.proseWithoutCode) &&
    /^\s*\|[\s:|-]+\|\s*$/m.test(parsed.proseWithoutCode);
  const summaryMatch = parsed.prosePlain.match(
    /(?:核心结论|一句话总结|总结|结论|要点|核心亮点|摘要|TL;DR|Summary|Key Takeaways|Conclusion)[:：\s]+[^\n]{6,160}/i
  );

  const evidences: string[] = [];
  if (summaryMatch) evidences.push(`结论句「${summaryMatch[0].trim().slice(0, 60)}」`);
  if (blockquotes.length > 0) evidences.push(`摘要引用块「${blockquotes[0].trim().slice(0, 60)}」`);
  if (listItems.length >= 2) evidences.push(`要点列表（${listItems.length} 条）`);
  if (hasTable) evidences.push('结构化对比表格');

  const passed = evidences.length > 0;
  return {
    id: 's5',
    title: '可引用性',
    passed,
    weight: 10,
    evidence: passed
      ? `具备 AI 摘引友好结构：${evidences.join('、')}`
      : '未检测到简洁结论句、摘要引用块或要点列表',
    suggestion: passed
      ? ''
      : '建议在文首或小节末尾增加简洁的「核心结论 / TL;DR」引用块或 3–5 条要点列表，方便生成式引擎直接摘录。',
  };
}

function checkS6Freshness(parsed: ParsedMarkdown): GeoAuditCheck {
  const combined = `${parsed.frontmatter}\n${parsed.proseWithoutCode}`;
  const signals: string[] = [];

  const updateRe =
    /(?:更新于|更新时间|最后更新|发布于|发布时间|修订日期|Updated|Last updated|Published|Date)\s*[:：]\s*[^\n|]{4,32}/gi;
  let m: RegExpExecArray | null;
  while ((m = updateRe.exec(combined)) !== null) {
    signals.push(m[0].trim());
  }

  const versionRe = /(?<![A-Za-z0-9.])v\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.]+)?(?![A-Za-z0-9.])/gi;
  while ((m = versionRe.exec(combined)) !== null) {
    signals.push(m[0].trim());
  }

  const yearRe =
    /(?<!\d)(?:19|20)\d{2}(?:年|-\d{1,2}(?:-\d{1,2})?|\/\d{1,2}(?:\/\d{1,2})?)?(?!\d)/g;
  while ((m = yearRe.exec(combined)) !== null) {
    signals.push(m[0].trim());
  }

  const unique = Array.from(new Set(signals));
  const passed = unique.length >= 1;
  return {
    id: 's6',
    title: '时效信号',
    passed,
    weight: 8,
    evidence: passed
      ? `检测到时效信号：${unique.slice(0, 4).join('、')}`
      : '未检测到年份、更新日期或版本号等时效信息',
    suggestion: passed
      ? ''
      : '建议在标题、文首元信息或正文中补充明确的年份、更新时间（如「更新于 2026-12」）或适用版本号（如 v1.6.0）。',
  };
}

function checkS7AuthorAuthority(parsed: ParsedMarkdown): GeoAuditCheck {
  const fmAuthor = parsed.frontmatter.match(/^\s*(?:author|by|maintainer)\s*:\s*(.+)$/im);
  if (fmAuthor && fmAuthor[1].trim()) {
    return {
      id: 's7',
      title: '作者与权威（E-E-A-T）',
      passed: true,
      weight: 8,
      evidence: `Frontmatter 作者元信息：「${fmAuthor[0].trim()}」`,
      suggestion: '',
    };
  }

  const bylineRe =
    /(?:^|\n)\s*(?:>\s*)?(?:[-*]\s+)?(?:\*\*)?(?:(?:作者|撰写|撰稿|编辑|出品|审校|维护者|关于作者|作者简介|作者信息|来源团队|官方团队|Author|About the Author)(?:\*\*)?\s*[:：]\s*[^\n]{1,80}|(?:Written by|Maintained by|Reviewed by)(?:\*\*)?\s*[:：\s]\s*[^\n]{1,80})/i;
  const bylineMatch = parsed.proseWithoutCode.match(bylineRe);
  if (bylineMatch) {
    return {
      id: 's7',
      title: '作者与权威（E-E-A-T）',
      passed: true,
      weight: 8,
      evidence: `检测到作者/权威署名：「${bylineMatch[0].trim().slice(0, 80)}」`,
      suggestion: '',
    };
  }

  const aboutHeading = parsed.headings.find((h) =>
    /(?:关于作者|作者简介|作者信息|关于我们|团队介绍|About the Author|About Us)/i.test(h.text)
  );
  if (aboutHeading) {
    return {
      id: 's7',
      title: '作者与权威（E-E-A-T）',
      passed: true,
      weight: 8,
      evidence: `包含权威性小节：「${aboutHeading.text}」`,
      suggestion: '',
    };
  }

  return {
    id: 's7',
    title: '作者与权威（E-E-A-T）',
    passed: false,
    weight: 8,
    evidence: '未检测到作者署名、作者简介或明确的出品/来源主体信息',
    suggestion:
      '建议在文首增加作者署名（如「作者：XXX」）或在文末补充「关于作者 / 出品团队」说明，提升 E-E-A-T 可信度。',
  };
}

function checkS8SemanticDimensions(parsed: ParsedMarkdown): GeoAuditCheck {
  const fullProse = `${parsed.headings.map((h) => h.text).join('\n')}\n${parsed.prosePlain}`;

  const dimensions: Array<{ key: 'what' | 'why' | 'how'; label: string; pattern: RegExp }> = [
    {
      key: 'what',
      label: 'What(是什么/概念)',
      pattern:
        /(?:什么是|是什么|是一款|是一个|是一种|是一套|简介|概述|定义|概念|定位|核心能力|能力矩阵|功能矩阵|数据模型|架构|范围|组成|\bwhat\s+is\b|\boverview\b|\bdefinition\b|\bfeatures\b|\barchitecture\b)/i,
    },
    {
      key: 'why',
      label: 'Why(为什么/价值)',
      pattern:
        /(?:为什么|为何|背景|痛点|价值|意义|优势|好处|原因|必要性|挑战|对标|对比|比较|相比|\bwhy\b|\bbenefits?\b|\bvalue\b|\bcomparison\b|\bversus\b|\bvs\.?\b)/i,
    },
    {
      key: 'how',
      label: 'How(如何做/实操)',
      pattern:
        /(?:如何|怎么|怎样|步骤|教程|指南|使用方法|快速开始|安装|配置|实现|实战|操作|示例|演示|命令|最佳实践|工作流|\bhow\s+to\b|\bsteps?\b|\bguide\b|\busage\b|\btutorial\b|\bimplementation\b|\bworkflow\b|\bexample\b)/i,
    },
  ];

  const covered: Array<{ key: string; label: string; hit: string }> = [];
  const missing: string[] = [];

  for (const dim of dimensions) {
    const match = fullProse.match(dim.pattern);
    if (match) {
      covered.push({ key: dim.key, label: dim.label, hit: match[0] });
    } else {
      missing.push(dim.label);
    }
  }

  const passed = covered.length >= 3;
  return {
    id: 's8',
    title: '语义维度覆盖',
    passed,
    weight: 12,
    evidence:
      covered.length > 0
        ? `已覆盖 ${covered.length}/3 个维度：${covered.map((c) => `${c.key}(「${c.hit}」)`).join('、')}`
        : '未覆盖 what / why / how 任一核心语义维度',
    suggestion: passed
      ? ''
      : `缺少 ${missing.join('、')} 维度，建议补充对应小节以完整覆盖 what（是什么）、why（为什么/优势）与 how（如何使用/实践）。`,
  };
}

function checkS9TermConsistency(
  parsed: ParsedMarkdown,
  options?: GeoAuditOptions
): GeoAuditCheck {
  const text = parsed.prosePlain;
  if (text.trim().length < 20) {
    return {
      id: 's9',
      title: '术语一致性',
      passed: false,
      weight: 8,
      evidence: '正文内容过短，无法确认核心术语使用一致性',
      suggestion: '请充实正文内容并保持核心品牌与技术术语拼写前后一致。',
    };
  }

  // Group Latin/brand tokens by normalized key (lowercase without separators)
  const formMap = new Map<string, Map<string, number>>();

  // Match words including optional hyphenated forms like Easy-Write, Open-AI, Chat-GPT
  const tokenRe = /\b[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z][A-Za-z0-9]*)?\b/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    const rawToken = m[0];
    if (rawToken.length < 4) continue;
    const key = rawToken.toLowerCase().replace(/-/g, '');
    if (!formMap.has(key)) formMap.set(key, new Map());
    const forms = formMap.get(key)!;
    forms.set(rawToken, (forms.get(rawToken) || 0) + 1);
  }

  // Also detect space-separated forms of configured brandName (e.g. "Easy Write" vs "EasyWrite")
  const explicitBrand = options?.brandName?.trim();
  const explicitKeys = new Set<string>();
  if (explicitBrand && /[A-Za-z]/.test(explicitBrand)) {
    const normBrand = explicitBrand.toLowerCase().replace(/[\s_-]+/g, '');
    explicitKeys.add(normBrand);
    // Check space-separated CamelCase variant (e.g. "EasyWrite" -> "Easy Write")
    const spacedBrand = explicitBrand.replace(/([a-z])([A-Z])/g, '$1 $2');
    if (spacedBrand !== explicitBrand) {
      const spacedRe = new RegExp(`(?<![A-Za-z])${escapeRegExp(spacedBrand)}(?![A-Za-z])`, 'gi');
      let sm: RegExpExecArray | null;
      while ((sm = spacedRe.exec(text)) !== null) {
        if (!formMap.has(normBrand)) formMap.set(normBrand, new Map());
        const forms = formMap.get(normBrand)!;
        forms.set(sm[0], (forms.get(sm[0]) || 0) + 1);
      }
    }
  }

  const drifted: Array<{ key: string; variants: string[] }> = [];
  let topConsistentTerm: { term: string; count: number } | null = null;

  for (const [key, forms] of formMap.entries()) {
    const entries = Array.from(forms.entries());
    const totalCount = entries.reduce((sum, [, c]) => sum + c, 0);

    // Focus on explicit brand OR CamelCase / PascalCase-with-internal-caps / hyphenated proper nouns
    const hasDistinctBrandCasing = entries.some(
      ([tok]) => /[a-z][A-Z]/.test(tok) || (tok.includes('-') && /[A-Z]/.test(tok))
    );
    const isTrackedBrand = explicitKeys.has(key) || hasDistinctBrandCasing;

    if (!isTrackedBrand) continue;

    if (entries.length >= 2) {
      drifted.push({
        key,
        variants: entries
          .sort((a, b) => b[1] - a[1])
          .map(([tok, cnt]) => `${tok}(${cnt}次)`),
      });
    } else if (
      entries.length === 1 &&
      (!topConsistentTerm || totalCount > topConsistentTerm.count)
    ) {
      topConsistentTerm = { term: entries[0][0], count: totalCount };
    }
  }

  if (drifted.length > 0) {
    const summary = drifted
      .slice(0, 3)
      .map((d) => d.variants.join(' / '))
      .join('；');
    return {
      id: 's9',
      title: '术语一致性',
      passed: false,
      weight: 8,
      evidence: `检测到核心实体/术语拼写漂移：${summary}`,
      suggestion: `请全文统一核心品牌与专有名词的标准拼写（避免大小写、空格或连字符混用），消除歧义。`,
    };
  }

  // Also check if Chinese brand name appears cleanly when no Latin brand term is present
  if (!topConsistentTerm && explicitBrand) {
    const count = (text.match(new RegExp(escapeRegExp(explicitBrand), 'g')) || []).length;
    if (count > 0) {
      topConsistentTerm = { term: explicitBrand, count };
    }
  }

  return {
    id: 's9',
    title: '术语一致性',
    passed: true,
    weight: 8,
    evidence: topConsistentTerm
      ? `核心术语「${topConsistentTerm.term}」在正文中出现 ${topConsistentTerm.count} 次，拼写前后一致`
      : '正文中未检测到核心术语拼写不一致或同义漂移',
    suggestion: '',
  };
}

function checkS10MachineReadability(parsed: ParsedMarkdown): GeoAuditCheck {
  const issues: string[] = [];

  // 1. Raw HTML layout/styling junk outside code fences
  const htmlJunkRe =
    /<(?:div|span|style|script|font|center|iframe|section|article|table|tr|td|th|p|h[1-6])\b[^>]*>|style\s*=\s*["'][^"']+["']/gi;
  const htmlMatches = parsed.proseWithoutCode.match(htmlJunkRe);
  const firstHtml = htmlMatches?.[0];
  if (firstHtml) {
    issues.push(`包含原始 HTML 标签/样式（如 ${firstHtml.slice(0, 36)}）`);
  }

  // 2. Unclosed fenced code blocks
  if (parsed.fenceCount % 2 !== 0) {
    issues.push('存在未闭合的 Markdown 代码块围栏（```）');
  }

  // 3. Malformed Markdown tables (header vs separator column count mismatch)
  const lines = parsed.proseWithoutCode.split('\n');
  for (let i = 0; i < lines.length - 1; i += 1) {
    const curr = lines[i].trim();
    const next = lines[i + 1].trim();
    if (curr.startsWith('|') && curr.endsWith('|') && /^\|[\s:|-]+\|$/.test(next)) {
      const headerCols = curr.split('|').slice(1, -1).length;
      const sepCols = next.split('|').slice(1, -1).length;
      if (headerCols !== sepCols) {
        issues.push(`表格第 ${i + 1} 行表头列数(${headerCols})与分隔行列数(${sepCols})不一致`);
        break;
      }
    }
  }

  // 4. Bare URL piling (strip inline code, markdown links, and autolinks <https://...>)
  const withoutMdLinks = parsed.proseWithoutCode
    .replace(/`[^`\n]+`/g, ' ')
    .replace(/!?\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/<https?:\/\/[^>]+>/gi, ' ');
  const bareUrls = withoutMdLinks.match(/https?:\/\/[^\s<>()[\]"'`，。！？；：）】》]+/gi) || [];
  const consecutiveBareUrlLines = lines.reduce(
    (acc, line) => {
      const trimmed = line.trim();
      if (/^https?:\/\/\S+$/.test(trimmed)) {
        const nextStreak = acc.streak + 1;
        return { streak: nextStreak, maxStreak: Math.max(acc.maxStreak, nextStreak) };
      }
      return { streak: 0, maxStreak: acc.maxStreak };
    },
    { streak: 0, maxStreak: 0 }
  );

  if (bareUrls.length >= 3 || consecutiveBareUrlLines.maxStreak >= 2) {
    issues.push(`存在裸 URL 堆砌（共 ${bareUrls.length} 处裸链接）`);
  }

  const passed = issues.length === 0;
  return {
    id: 's10',
    title: '机器可读性',
    passed,
    weight: 8,
    evidence: passed
      ? 'Markdown 格式规范洁净：无 HTML 垃圾标签、代码块闭合完整、无裸 URL 堆砌'
      : `检测到格式问题：${issues.join('；')}`,
    suggestion: passed
      ? ''
      : `请清理 Markdown 结构：${issues.join('；')}。建议移除原始 HTML 样式标签、确保代码块闭合，并将裸 URL 改写为 [链接标题](URL) 格式。`,
  };
}

/**
 * 确定性 GEO 内容审计纯函数（不调用 LLM，满分 100 分，共 10 项检查）
 */
export function auditGeoMarkdown(
  markdown: string,
  options?: GeoAuditOptions
): GeoAuditResult {
  const parsed = parseMarkdownStructure(markdown);
  const checks: GeoAuditCheck[] = [
    checkS1DataDensity(parsed),
    checkS2Citations(parsed),
    checkS3StructuredHeadings(parsed),
    checkS4EntityDefinition(parsed, options),
    checkS5Quotability(parsed),
    checkS6Freshness(parsed),
    checkS7AuthorAuthority(parsed),
    checkS8SemanticDimensions(parsed),
    checkS9TermConsistency(parsed, options),
    checkS10MachineReadability(parsed),
  ];

  const score = checks.reduce((sum, c) => sum + (c.passed ? c.weight : 0), 0);
  const grade = computeGeoAuditGrade(score);

  return {
    file: options?.file || '<inline>',
    score,
    grade,
    checks,
  };
}

export function auditGeoFile(
  filePath: string,
  options?: Omit<GeoAuditOptions, 'file'>
): GeoAuditResult {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new GeoError(
      `待审计文件不存在：${resolved}`,
      '请检查文件路径是否正确，例如：ew geo audit docs/GEO-SPEC.md --json'
    );
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new GeoError(
      `目标路径不是普通文件：${resolved}`,
      '请传入具体的 Markdown 文件路径（而非目录）。'
    );
  }
  const content = fs.readFileSync(resolved, 'utf8');
  return auditGeoMarkdown(content, { ...options, file: filePath });
}
