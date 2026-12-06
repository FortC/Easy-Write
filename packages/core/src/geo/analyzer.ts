import type {
  GeoBrandConfig,
  GeoCitation,
  GeoCompetitorConfig,
  GeoMention,
  GeoRunPromptEntry,
  GeoSentiment,
  GeoSovItem,
} from './types.js';

export const MAX_GEO_ANSWER_CHARS = 8000;

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTermRegex(term: string): RegExp {
  const escaped = escapeRegExp(term.trim());
  const isPureAsciiWord = /^[A-Za-z0-9._-]+$/.test(term.trim());
  if (isPureAsciiWord) {
    return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'i');
  }
  return new RegExp(escaped, 'i');
}

function findEarliestMatch(
  text: string,
  terms: string[]
): { position: number; matched: string } | null {
  let bestPos = -1;
  let bestMatched = '';

  for (const rawTerm of terms) {
    const term = rawTerm.trim();
    if (!term) continue;
    const re = buildTermRegex(term);
    const match = re.exec(text);
    if (match && match.index >= 0) {
      if (bestPos === -1 || match.index < bestPos) {
        bestPos = match.index;
        bestMatched = match[0];
      }
    }
  }

  return bestPos >= 0 ? { position: bestPos, matched: bestMatched } : null;
}

function extractContextSnippet(text: string, position: number, matchLength: number): string {
  const radius = 56;
  const start = Math.max(0, position - radius);
  const end = Math.min(text.length, position + matchLength + radius);
  const raw = text.slice(start, end).replace(/\s+/g, ' ').trim();
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';
  return `${prefix}${raw}${suffix}`;
}

export function truncateGeoAnswer(
  raw: string,
  maxChars = MAX_GEO_ANSWER_CHARS
): { answer: string; truncated: boolean } {
  if (raw.length <= maxChars) {
    return { answer: raw, truncated: false };
  }
  return {
    answer: raw.slice(0, maxChars),
    truncated: true,
  };
}

function normalizeBrandKey(name: string): string {
  return name.trim().toLowerCase();
}

function getPrimaryTerms(brand: GeoBrandConfig): string[] {
  const rawDomain = brand.domain
    ? brand.domain.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim()
    : '';
  const bareDomain = rawDomain.replace(/^www\./i, '').trim();
  const seen = new Set<string>();
  const terms: string[] = [];

  for (const candidate of [brand.name, ...(brand.aliases || []), rawDomain, bareDomain]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(trimmed);
  }
  return terms;
}

interface ResolvedCompetitorTerms {
  name: string;
  key: string;
  terms: string[];
}

/**
 * 为竞品构造去重后的匹配词：
 * 1. 排除与主品牌 name/aliases/domain 大小写相同的词；
 * 2. 合并同一归一化名称的竞品；
 * 3. 竞品规范名优先保留，多竞品共享的别名仅分配一次，避免同一文本重复计分；
 * 4. 若某竞品去除冲突词后无剩余匹配词则跳过。
 */
function resolveCompetitorTerms(
  brand: GeoBrandConfig,
  competitors: GeoCompetitorConfig[]
): ResolvedCompetitorTerms[] {
  const primaryTermSet = new Set(getPrimaryTerms(brand).map((t) => t.toLowerCase()));
  const primaryBrandKey = normalizeBrandKey(brand.name);

  // Merge duplicate competitor entries by normalized canonical name
  const mergedMap = new Map<string, { name: string; aliases: string[] }>();
  for (const comp of competitors || []) {
    const name = comp.name?.trim();
    if (!name) continue;
    const key = normalizeBrandKey(name);
    if (key === primaryBrandKey) continue;

    const existing = mergedMap.get(key);
    if (existing) {
      for (const a of comp.aliases || []) {
        const trimmed = a?.trim();
        if (trimmed) existing.aliases.push(trimmed);
      }
    } else {
      mergedMap.set(key, {
        name,
        aliases: (comp.aliases || []).map((a) => a?.trim()).filter(Boolean),
      });
    }
  }

  // Reserve primary terms + every non-conflicting competitor canonical name before allocating aliases
  const claimedTerms = new Set<string>(primaryTermSet);
  for (const [key] of mergedMap) {
    if (!primaryTermSet.has(key)) {
      claimedTerms.add(key);
    }
  }

  const resolved: ResolvedCompetitorTerms[] = [];
  for (const [key, comp] of mergedMap) {
    const terms: string[] = [];
    if (!primaryTermSet.has(key)) {
      terms.push(comp.name);
    }

    for (const alias of comp.aliases) {
      const aliasKey = alias.toLowerCase();
      if (aliasKey === key) continue;
      if (claimedTerms.has(aliasKey)) continue;
      claimedTerms.add(aliasKey);
      terms.push(alias);
    }

    if (terms.length > 0) {
      resolved.push({ name: comp.name, key, terms });
    }
  }

  return resolved;
}

export function extractMentions(
  answer: string,
  brand: GeoBrandConfig,
  competitors: GeoCompetitorConfig[]
): { mentions: GeoMention[]; competitorsMentioned: string[] } {
  if (!answer.trim()) {
    return { mentions: [], competitorsMentioned: [] };
  }

  const mentions: GeoMention[] = [];
  const seenBrands = new Set<string>();

  const primaryTerms = getPrimaryTerms(brand);
  const primaryHit = findEarliestMatch(answer, primaryTerms);
  if (primaryHit) {
    seenBrands.add(normalizeBrandKey(brand.name));
    mentions.push({
      brand: brand.name,
      isPrimary: true,
      firstPosition: primaryHit.position,
      context: extractContextSnippet(answer, primaryHit.position, primaryHit.matched.length),
    });
  }

  const resolvedCompetitors = resolveCompetitorTerms(brand, competitors);
  for (const comp of resolvedCompetitors) {
    if (seenBrands.has(comp.key)) continue;
    const hit = findEarliestMatch(answer, comp.terms);
    if (hit) {
      seenBrands.add(comp.key);
      mentions.push({
        brand: comp.name,
        isPrimary: false,
        firstPosition: hit.position,
        context: extractContextSnippet(answer, hit.position, hit.matched.length),
      });
    }
  }

  mentions.sort((a, b) => a.firstPosition - b.firstPosition);
  const competitorsMentioned = mentions.filter((m) => !m.isPrimary).map((m) => m.brand);
  return { mentions, competitorsMentioned };
}

function cleanTrailingUrlPunctuation(rawUrl: string): string {
  let url = rawUrl.trim();
  while (url.length > 0 && /[.,;:!?'"`)\]}>。，；：！？）】》]$/.test(url)) {
    // Keep balanced closing parenthesis inside Wikipedia-style URLs if matching '(' exists
    if (url.endsWith(')')) {
      const opens = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      if (opens >= closes) break;
    }
    url = url.slice(0, -1);
  }
  return url;
}

function stripTrailingTruncatedUrl(answer: string, rawAnswer: string): string {
  if (rawAnswer.length <= answer.length) return answer;
  const nextChar = rawAnswer[answer.length];
  if (!nextChar || /[\s<>()[\]"'`，。！？；：、》）】]/.test(nextChar)) {
    return answer;
  }
  return answer.replace(
    /(?:\[[^\]]*\]\()?https?:\/\/[^\s<>()[\]"'`，。！？；：、》）】]*$/i,
    ''
  );
}

export function extractCitations(
  answer: string,
  extraCitations: string[] = []
): GeoCitation[] {
  const candidates: string[] = [];

  // 1. Markdown links [text](https://...)
  const mdLinkRe = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = mdLinkRe.exec(answer)) !== null) {
    candidates.push(m[1]);
  }

  // 2. Bare URLs
  const bareUrlRe = /https?:\/\/[^\s<>()[\]"'`，。！？；：、》）】]+/gi;
  while ((m = bareUrlRe.exec(answer)) !== null) {
    candidates.push(m[0]);
  }

  // 3. Engine-supplied citations (e.g., Perplexity / Gemini grounding)
  for (const extra of extraCitations) {
    if (typeof extra === 'string' && /^https?:\/\//i.test(extra.trim())) {
      candidates.push(extra.trim());
    }
  }

  const seenUrls = new Set<string>();
  const citations: GeoCitation[] = [];

  for (const raw of candidates) {
    const cleaned = cleanTrailingUrlPunctuation(raw);
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const domain = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) continue;
      const normalizedUrl = parsed.href.replace(/\/$/, parsed.pathname === '/' ? '' : '/');
      if (seenUrls.has(normalizedUrl)) continue;
      seenUrls.add(normalizedUrl);
      citations.push({ url: cleaned, domain });
    } catch {
      // Ignore malformed URLs
    }
  }

  return citations;
}

const POSITIVE_PATTERNS: RegExp[] = [
  /(?:推荐|强烈推荐|值得(?:一试|推荐|使用|选择)|首选|口碑(?:好|极佳|不错)|好评)/g,
  /(?:优秀|出色|卓越|强大|领先|高效|稳定|流畅|易用|好用|直观|便捷|全面|成熟|专业|可靠|突出|亮眼|惊艳|显著提升|高性价比)/g,
  /\b(?:excellent|great|best|recommended|powerful|reliable|leading|intuitive|fast|helpful|impressive|outstanding|popular|top|strong|seamless|efficient|versatile)\b/gi,
];

const NEGATIVE_PATTERNS: RegExp[] = [
  /(?:不推荐|不建议|谨慎选择|避坑|较差|很差|糟糕|难用|卡顿|崩溃|报错|不稳定|局限(?:性)?|不足|缺点|缺陷|短板|偏贵|昂贵|落后|滞后|风险|痛点|问题较多|不够成熟|体验不佳|逊色)/g,
  /\b(?:poor|bad|terrible|weak|slow|buggy|unstable|limited|expensive|unreliable|avoid|worse|worst|drawback|drawbacks|shortcoming|flaw|clunky|outdated|lacking)\b/gi,
];

const NEGATED_POSITIVE_PATTERNS: RegExp[] = [
  /(?:不(?:太|够|算|是很)?|并不|未必|难言|缺乏)(?:推荐|优秀|出色|强大|领先|高效|稳定|流畅|易用|好用|成熟|可靠|突出|理想)/g,
  /\b(?:not|no|never|hardly|rarely)\s+(?:recommended|good|great|excellent|reliable|stable|fast|easy|intuitive|ideal|strong|impressive)\b/gi,
];

function extractBrandClauses(
  answer: string,
  brand: GeoBrandConfig,
  competitors: GeoCompetitorConfig[]
): string {
  const brandTerms = getPrimaryTerms(brand);
  const compTerms = resolveCompetitorTerms(brand, competitors).flatMap((c) => c.terms);

  const sentences = answer
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const relevant: string[] = [];
  for (const sentence of sentences) {
    if (!findEarliestMatch(sentence, brandTerms)) continue;

    // If the same sentence mentions a competitor with a contrast pivot, isolate the primary brand's clause
    const hasCompetitor = compTerms.length > 0 && Boolean(findEarliestMatch(sentence, compTerms));
    if (hasCompetitor && /(?:但是|不过|然而|但|相比之下|而|\bbut\b|\bhowever\b|\bwhereas\b)/i.test(sentence)) {
      const clauses = sentence.split(/(?:但是|不过|然而|但|相比之下|；|;|\bbut\b|\bhowever\b|\bwhereas\b)/i);
      const brandClauses = clauses.filter((cl) => Boolean(findEarliestMatch(cl, brandTerms)));
      if (brandClauses.length > 0) {
        relevant.push(...brandClauses);
        continue;
      }
    }
    relevant.push(sentence);
  }

  return relevant.join('。');
}

function countRegexMatches(text: string, patterns: RegExp[]): number {
  let total = 0;
  for (const pattern of patterns) {
    const cloned = new RegExp(pattern.source, pattern.flags);
    const matches = text.match(cloned);
    if (matches) total += matches.length;
  }
  return total;
}

export function analyzeBrandSentiment(
  answer: string,
  brand: GeoBrandConfig,
  competitors: GeoCompetitorConfig[] = []
): GeoSentiment {
  if (!answer.trim()) return 'unknown';
  const brandTerms = getPrimaryTerms(brand);

  if (!findEarliestMatch(answer, brandTerms)) {
    return 'unknown';
  }

  const focusText = extractBrandClauses(answer, brand, competitors) || answer;

  // Count negated positives first and strip them so they don't also trigger POSITIVE_PATTERNS
  let cleanedText = focusText;
  let negatedPosCount = 0;
  for (const pattern of NEGATED_POSITIVE_PATTERNS) {
    const cloned = new RegExp(pattern.source, pattern.flags);
    cleanedText = cleanedText.replace(cloned, () => {
      negatedPosCount += 1;
      return ' ';
    });
  }

  // Strip explicit negative tokens like "不推荐" before counting positive "推荐"
  let negCount = negatedPosCount;
  for (const pattern of NEGATIVE_PATTERNS) {
    const cloned = new RegExp(pattern.source, pattern.flags);
    cleanedText = cleanedText.replace(cloned, () => {
      negCount += 1;
      return ' ';
    });
  }

  const posCount = countRegexMatches(cleanedText, POSITIVE_PATTERNS);

  if (posCount > negCount && posCount >= 1) return 'positive';
  if (negCount > posCount && negCount >= 1) return 'negative';
  return 'neutral';
}

export function analyzeGeoAnswer(params: {
  promptId: string;
  promptText?: string;
  engineId: string;
  rawAnswer: string;
  brand: GeoBrandConfig;
  competitors: GeoCompetitorConfig[];
  extraCitations?: string[];
  maxAnswerChars?: number;
}): GeoRunPromptEntry {
  // 先截断并标注 truncated，再仅针对截断后落盘文本进行分析，确保指标与存储回答严格一致
  const { answer, truncated } = truncateGeoAnswer(
    params.rawAnswer,
    params.maxAnswerChars ?? MAX_GEO_ANSWER_CHARS
  );
  const { mentions, competitorsMentioned } = extractMentions(
    answer,
    params.brand,
    params.competitors
  );
  const sentiment = analyzeBrandSentiment(answer, params.brand, params.competitors);
  const citationSourceText = truncated
    ? stripTrailingTruncatedUrl(answer, params.rawAnswer)
    : answer;
  const citations = extractCitations(citationSourceText, params.extraCitations || []);

  return {
    promptId: params.promptId,
    ...(params.promptText !== undefined ? { promptText: params.promptText } : {}),
    engineId: params.engineId,
    answer,
    truncated,
    mentions,
    sentiment,
    citations,
    competitorsMentioned,
  };
}

export function computeShareOfVoice(
  entries: GeoRunPromptEntry[],
  brand: GeoBrandConfig,
  competitors: GeoCompetitorConfig[]
): GeoSovItem[] {
  const validEntries = entries.filter((e) => !e.error);
  const denominator = validEntries.length;

  const brandNames: Array<{ name: string; isPrimary: boolean }> = [
    { name: brand.name, isPrimary: true },
  ];
  const seen = new Set<string>([brand.name.toLowerCase()]);

  for (const comp of competitors || []) {
    const key = comp.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    brandNames.push({ name: comp.name.trim(), isPrimary: false });
  }

  // Also include any competitors discovered in mentions even if later removed from config
  for (const entry of validEntries) {
    for (const m of entry.mentions) {
      const key = m.brand.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      brandNames.push({ name: m.brand.trim(), isPrimary: m.isPrimary });
    }
  }

  const stats = brandNames.map((item) => {
    let mentionCount = 0;
    const positions: number[] = [];

    for (const entry of validEntries) {
      const hit = entry.mentions.find(
        (m) => m.brand.toLowerCase() === item.name.toLowerCase() && m.isPrimary === item.isPrimary
      );
      if (hit) {
        mentionCount += 1;
        positions.push(hit.firstPosition);
      }
    }

    const avgFirstPosition =
      positions.length > 0
        ? round1(positions.reduce((acc, p) => acc + p, 0) / positions.length)
        : null;

    return {
      brand: item.name,
      isPrimary: item.isPrimary,
      mentionCount,
      mentionRatePct: denominator > 0 ? round1((mentionCount / denominator) * 100) : 0,
      avgFirstPosition,
    };
  });

  const totalMentions = stats.reduce((sum, s) => sum + s.mentionCount, 0);

  return stats
    .map((s) => ({
      ...s,
      shareOfVoicePct: totalMentions > 0 ? round1((s.mentionCount / totalMentions) * 100) : 0,
    }))
    .sort((a, b) => {
      if (b.mentionCount !== a.mentionCount) return b.mentionCount - a.mentionCount;
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return a.brand.localeCompare(b.brand);
    });
}
