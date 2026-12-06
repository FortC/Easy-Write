import fs from 'node:fs';
import path from 'node:path';
import { callLLM, getActiveAIConfig, isAIConfigured, type AICompletionResult, type ChatMessage } from '../ai.js';
import type { AppSettings } from '../types.js';
import { auditGeoMarkdown } from './audit.js';
import {
  GeoError,
  type GeoAuditCheck,
  type GeoOptimizeChange,
  type GeoOptimizeChangeStatus,
  type GeoOptimizeResult,
} from './types.js';

export type GeoOptimizeLlmCaller = (
  settings: AppSettings,
  messages: ChatMessage[],
  options?: { temperature?: number; maxTokens?: number }
) => Promise<AICompletionResult>;

export function resolveDefaultGeoOutPath(inputFile: string): string {
  if (inputFile.toLowerCase().endsWith('.md')) {
    return `${inputFile.slice(0, -3)}.geo.md`;
  }
  return `${inputFile}.geo.md`;
}

interface CodeBlockAnchor {
  token: string;
  original: string;
  prevHeading: string | null;
  nextHeading: string | null;
  relativeRatio: number;
}

interface MaskedCodeBlocks {
  masked: string;
  blocks: CodeBlockAnchor[];
}

function normalizeHeadingForMatch(text: string): string {
  return text
    .replace(/^#+\s*/, '')
    .replace(/\s*#+$/, '')
    .replace(/^(?:\d+(?:\.\d+)*|[一二三四五六七八九十]+)[.\s、）):-]+/, '')
    .replace(/[？?！!：:]+$/, '')
    .trim()
    .toLowerCase();
}

function headingsMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const na = normalizeHeadingForMatch(a);
  const nb = normalizeHeadingForMatch(b);
  if (!na || !nb) return false;
  return na === nb || (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na)));
}

/**
 * 保护所有围栏代码块不被 LLM 改动，同时记录每个代码块在原文中的前后标题锚点与相对位置
 */
function maskFencedCodeBlocks(markdown: string): MaskedCodeBlocks {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const outLines: string[] = [];
  const rawBlocks: Array<{
    token: string;
    original: string;
    maskedLineIdx: number;
    prevHeading: string | null;
  }> = [];

  let inFence = false;
  let fenceChar = '';
  let currentBlock: string[] = [];
  let lastHeading: string | null = null;

  for (const line of lines) {
    const m = line.match(/^\s*(`{3,}|~{3,})/);
    if (m) {
      if (!inFence) {
        inFence = true;
        fenceChar = m[1][0];
        currentBlock = [line];
        continue;
      }
      if (m[1][0] === fenceChar) {
        currentBlock.push(line);
        const token = `[[GEO_CODE_BLOCK_${rawBlocks.length}]]`;
        rawBlocks.push({
          token,
          original: currentBlock.join('\n'),
          maskedLineIdx: outLines.length,
          prevHeading: lastHeading,
        });
        outLines.push(token);
        inFence = false;
        fenceChar = '';
        currentBlock = [];
        continue;
      }
    }
    if (inFence) {
      currentBlock.push(line);
    } else {
      const hm = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (hm) {
        lastHeading = hm[2].trim();
      }
      outLines.push(line);
    }
  }

  // Unclosed fence edge case: preserve verbatim
  if (inFence && currentBlock.length > 0) {
    outLines.push(...currentBlock);
  }

  // Resolve nextHeading and relativeRatio for each block
  const totalLines = Math.max(1, outLines.length);
  const blocks: CodeBlockAnchor[] = rawBlocks.map((rb) => {
    let nextHeading: string | null = null;
    for (let i = rb.maskedLineIdx + 1; i < outLines.length; i += 1) {
      const hm = outLines[i].match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (hm) {
        nextHeading = hm[2].trim();
        break;
      }
    }
    return {
      token: rb.token,
      original: rb.original,
      prevHeading: rb.prevHeading,
      nextHeading,
      relativeRatio: rb.maskedLineIdx / totalLines,
    };
  });

  return { masked: outLines.join('\n'), blocks };
}

function collectHeadingsWithLines(
  lines: string[]
): Array<{ lineIdx: number; text: string }> {
  const headings: Array<{ lineIdx: number; text: string }> = [];
  let inFence = false;
  let fenceChar = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fm = line.match(/^\s*(`{3,}|~{3,})/);
    if (fm) {
      if (!inFence) {
        inFence = true;
        fenceChar = fm[1][0];
      } else if (fm[1][0] === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      continue;
    }
    if (inFence) continue;

    const hm = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (hm) {
      headings.push({ lineIdx: i, text: hm[2].trim() });
    }
  }
  return headings;
}

function insertBlockAtLine(lines: string[], insertIdx: number, blockText: string): string[] {
  const idx = Math.max(0, Math.min(lines.length, insertIdx));
  const before = lines.slice(0, idx);
  const after = lines.slice(idx);

  // Trim excessive trailing blanks before insertion while leaving at most 1 blank separator
  while (before.length > 0 && before[before.length - 1].trim() === '') {
    before.pop();
  }
  while (after.length > 0 && after[0].trim() === '') {
    after.shift();
  }

  const blockLines = blockText.split('\n');
  const out: string[] = [...before];
  if (out.length > 0) out.push('');
  out.push(...blockLines);
  if (after.length > 0) out.push('');
  out.push(...after);
  return out;
}

function findSafeRelativeLineIndex(lines: string[], ratio: number): number {
  const target = Math.max(0, Math.min(lines.length, Math.round(ratio * lines.length)));
  // Mark which line indices are inside a fenced code block
  const insideFence = new Set<number>();
  let inFence = false;
  let fenceChar = '';
  for (let i = 0; i < lines.length; i += 1) {
    const fm = lines[i].match(/^\s*(`{3,}|~{3,})/);
    if (fm) {
      if (!inFence) {
        inFence = true;
        fenceChar = fm[1][0];
        insideFence.add(i);
      } else if (fm[1][0] === fenceChar) {
        insideFence.add(i);
        inFence = false;
        fenceChar = '';
      }
      continue;
    }
    if (inFence) insideFence.add(i);
  }

  // Prefer nearest blank-line boundary outside fences
  for (let offset = 0; offset <= lines.length; offset += 1) {
    const down = target + offset;
    if (down <= lines.length && !insideFence.has(down)) {
      if (down === lines.length || lines[down].trim() === '') return down;
    }
    const up = target - offset;
    if (up >= 0 && !insideFence.has(up)) {
      if (up === 0 || lines[up].trim() === '') return up;
    }
  }
  return lines.length;
}

function unmaskFencedCodeBlocks(text: string, blocks: CodeBlockAnchor[]): string {
  let out = text.replace(/\r\n/g, '\n');
  const missing: CodeBlockAnchor[] = [];

  for (const b of blocks) {
    if (out.includes(b.token)) {
      out = out.split(b.token).join(b.original);
    } else {
      missing.push(b);
    }
  }

  if (missing.length === 0) {
    return out;
  }

  let lines = out.split('\n');
  for (const b of missing) {
    const headings = collectHeadingsWithLines(lines);

    const prevMatch = b.prevHeading
      ? headings.find((h) => headingsMatch(h.text, b.prevHeading!))
      : undefined;
    const nextMatch = b.nextHeading
      ? headings.find(
          (h) =>
            headingsMatch(h.text, b.nextHeading!) &&
            (!prevMatch || h.lineIdx > prevMatch.lineIdx)
        )
      : undefined;

    let insertIdx: number;
    if (nextMatch) {
      // Directly before the original following heading (keeps block between prevHeading and nextHeading)
      insertIdx = nextMatch.lineIdx;
    } else if (prevMatch) {
      // Insert at the end of prevMatch's section (right before the next heading, or EOF if last section)
      const nextAfterPrev = headings.find((h) => h.lineIdx > prevMatch.lineIdx);
      insertIdx = nextAfterPrev ? nextAfterPrev.lineIdx : lines.length;
    } else {
      // Fallback: restore at original relative position in document
      insertIdx = findSafeRelativeLineIndex(lines, b.relativeRatio);
    }

    lines = insertBlockAtLine(lines, insertIdx, b.original);
  }

  return lines.join('\n') + (text.endsWith('\n') ? '\n' : '');
}

function extractOptimizeJson(
  raw: string
): {
  optimizedMarkdown?: string;
  changes?: Array<{ checkId?: string; status?: string; note?: string }>;
} | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as {
      optimizedMarkdown?: string;
      changes?: Array<{ checkId?: string; status?: string; note?: string }>;
    };
  } catch {
    return null;
  }
}

function normalizeChangeStatus(status?: string): GeoOptimizeChangeStatus {
  if (status === 'applied' || status === 'kept' || status === 'skipped') {
    return status;
  }
  return 'applied';
}

export async function optimizeGeoMarkdown(params: {
  markdown: string;
  inputFile: string;
  outputFile: string;
  settings: AppSettings;
  brandName?: string;
  brandAliases?: string[];
  llmCaller?: GeoOptimizeLlmCaller;
}): Promise<GeoOptimizeResult> {
  const beforeAudit = auditGeoMarkdown(params.markdown, {
    file: params.inputFile,
    brandName: params.brandName,
    brandAliases: params.brandAliases,
  });

  const failedChecks = beforeAudit.checks.filter((c) => !c.passed);

  if (failedChecks.length === 0) {
    const changes: GeoOptimizeChange[] = beforeAudit.checks.map((c) => ({
      checkId: c.id,
      title: c.title,
      status: 'kept',
      note: '原文档已通过该检查项，保持原文不变',
    }));
    return {
      inputFile: params.inputFile,
      outputFile: params.outputFile,
      beforeScore: beforeAudit.score,
      beforeGrade: beforeAudit.grade,
      afterScore: beforeAudit.score,
      afterGrade: beforeAudit.grade,
      changes,
      optimizedMarkdown: params.markdown,
      provider: 'none',
      model: 'none',
    };
  }

  const caller: GeoOptimizeLlmCaller = params.llmCaller ?? callLLM;
  if (!params.llmCaller) {
    const activeCfg = getActiveAIConfig(params.settings);
    if (!isAIConfigured(activeCfg)) {
      throw new GeoError(
        `未配置 AI 模型 API Key（当前提供商：${activeCfg.name}），无法执行 GEO 内容改写`,
        `请先执行 ew config set --provider ${activeCfg.preset} --api-key <KEY> 配置模型后再运行 ew geo optimize。`
      );
    }
  }

  const { masked, blocks } = maskFencedCodeBlocks(params.markdown);
  const failedPromptLines = failedChecks
    .map(
      (c: GeoAuditCheck) =>
        `- [${c.id}] ${c.title}（权重 ${c.weight}）\n  现状：${c.evidence}\n  建议：${c.suggestion}`
    )
    .join('\n');

  const systemPrompt = `你是专业的 GEO（Generative Engine Optimization）技术编辑。请根据审计未通过项对 Markdown 文档进行精准优化，提升内容在 AI 搜索引擎中的可引用度与实体清晰度。

硬性约束：
1. 必须保留原文整体结构、原有标题层级（除非专门修复跳级/重复 H1）以及所有 [[GEO_CODE_BLOCK_N]] 占位符原样不动；
2. 禁止编造虚假统计数字或不存在的 URL；如需补充量化数据或来源占位，请仅提炼原文事实或使用清晰客观的说明；
3. 只返回严格合法的 JSON（不要输出 JSON 外的解释文字），格式如下：
{
  "optimizedMarkdown": "优化后的完整 Markdown（保留全部 [[GEO_CODE_BLOCK_N]] 占位符）",
  "changes": [
    { "checkId": "s1", "status": "applied|kept|skipped", "note": "具体改动或保留说明" }
  ]
}`;

  const userPrompt = `${params.brandName ? `目标主品牌：${params.brandName}\n` : ''}当前 GEO 审计得分：${beforeAudit.score}/100（等级 ${beforeAudit.grade}）

【未通过检查项】
${failedPromptLines}

【待优化 Markdown 原文】
${masked}`;

  const llmRes = await caller(
    params.settings,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    {
      temperature: 0.3,
      maxTokens: 4096,
    }
  );

  const parsed = extractOptimizeJson(llmRes.content);
  let candidateMd = parsed?.optimizedMarkdown?.trim() || '';
  if (!candidateMd) {
    // Graceful fallback if LLM emitted plain Markdown instead of JSON wrapper
    const cleaned = llmRes.content
      .replace(/^```(?:markdown|md)?\n?/i, '')
      .replace(/\n?```$/i, '')
      .trim();
    candidateMd = cleaned || masked;
  }

  const optimizedMarkdown = unmaskFencedCodeBlocks(candidateMd, blocks);
  const afterAudit = auditGeoMarkdown(optimizedMarkdown, {
    file: params.outputFile,
    brandName: params.brandName,
    brandAliases: params.brandAliases,
  });

  const llmChangeMap = new Map(
    (parsed?.changes || [])
      .filter((c) => typeof c.checkId === 'string')
      .map((c) => [c.checkId!.trim().toLowerCase(), c])
  );
  const afterCheckMap = new Map(afterAudit.checks.map((c) => [c.id, c]));

  const changes: GeoOptimizeChange[] = beforeAudit.checks.map((beforeCheck) => {
    const llmEntry = llmChangeMap.get(beforeCheck.id.toLowerCase());
    const afterCheck = afterCheckMap.get(beforeCheck.id);

    if (beforeCheck.passed) {
      return {
        checkId: beforeCheck.id,
        title: beforeCheck.title,
        status: 'kept',
        note: llmEntry?.note?.trim() || '原文档已通过该项，保持不变',
      };
    }

    if (llmEntry) {
      return {
        checkId: beforeCheck.id,
        title: beforeCheck.title,
        status: normalizeChangeStatus(llmEntry.status),
        note: llmEntry.note?.trim() || (afterCheck?.passed ? '已按审计建议优化并通过校验' : '已尝试优化，建议人工复核'),
      };
    }

    if (afterCheck?.passed) {
      return {
        checkId: beforeCheck.id,
        title: beforeCheck.title,
        status: 'applied',
        note: `已按审计建议改写并通过复检（${afterCheck.evidence}）`,
      };
    }

    return {
      checkId: beforeCheck.id,
      title: beforeCheck.title,
      status: 'skipped',
      note: 'AI 未修改该项或复检仍未通过，建议结合原始事实人工补充',
    };
  });

  return {
    inputFile: params.inputFile,
    outputFile: params.outputFile,
    beforeScore: beforeAudit.score,
    beforeGrade: beforeAudit.grade,
    afterScore: afterAudit.score,
    afterGrade: afterAudit.grade,
    changes,
    optimizedMarkdown,
    provider: llmRes.provider,
    model: llmRes.model,
  };
}

export async function optimizeGeoFile(params: {
  inputFile: string;
  outFile?: string;
  settings: AppSettings;
  brandName?: string;
  brandAliases?: string[];
  llmCaller?: GeoOptimizeLlmCaller;
}): Promise<GeoOptimizeResult> {
  const resolvedInput = path.resolve(params.inputFile);
  if (!fs.existsSync(resolvedInput)) {
    throw new GeoError(
      `待优化文件不存在：${resolvedInput}`,
      '请检查 Markdown 文件路径是否正确，例如：ew geo optimize article.md --out article.geo.md'
    );
  }
  const stat = fs.statSync(resolvedInput);
  if (!stat.isFile()) {
    throw new GeoError(
      `目标路径不是普通文件：${resolvedInput}`,
      '请传入具体的 Markdown 文件路径（而非目录）。'
    );
  }

  const outFile = params.outFile || resolveDefaultGeoOutPath(params.inputFile);
  const resolvedOut = path.resolve(outFile);
  const original = fs.readFileSync(resolvedInput, 'utf8');

  const result = await optimizeGeoMarkdown({
    markdown: original,
    inputFile: params.inputFile,
    outputFile: outFile,
    settings: params.settings,
    brandName: params.brandName,
    brandAliases: params.brandAliases,
    llmCaller: params.llmCaller,
  });

  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, result.optimizedMarkdown, 'utf8');

  return {
    ...result,
    outputFile: outFile,
  };
}
