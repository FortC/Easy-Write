import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeBrandSentiment,
  analyzeGeoAnswer,
  auditGeoMarkdown,
  buildGeoHistory,
  buildGeoReport,
  computeGeoAuditGrade,
  computeShareOfVoice,
  createDefaultSettings,
  extractCitations,
  extractMentions,
  formatGeoReportMarkdown,
  GeoStorage,
  optimizeGeoFile,
  queryGeoEngine,
  resolveDefaultGeoOutPath,
  runGeoMonitoring,
  sanitizeGeoConfig,
  type GeoBrandConfig,
  type GeoCompetitorConfig,
  type GeoEngine,
  type GeoRun,
} from './index.js';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('GEO Content Audit (deterministic 10-check scoring)', () => {
  it('scores a low-quality fixture as grade D with actionable suggestions', () => {
    const lowFixture = [
      '随便聊聊工具',
      '',
      '今天试用了一下 EasyWrite，后来又觉得 easywrite 和 Easy-Write 都差不多。',
      '<div style="color:red">杂乱的 HTML 垃圾标签</div>',
      'https://a.example.com/1',
      'https://b.example.com/2',
      'https://c.example.com/3',
    ].join('\n');

    const result = auditGeoMarkdown(lowFixture, {
      file: 'low.md',
      brandName: 'EasyWrite',
    });

    expect(result.file).toBe('low.md');
    expect(result.checks).toHaveLength(10);
    expect(result.checks.reduce((s, c) => s + c.weight, 0)).toBe(100);
    expect(result.score).toBeLessThan(50);
    expect(result.grade).toBe('D');

    const byId = new Map(result.checks.map((c) => [c.id, c]));
    expect(byId.get('s1')?.passed).toBe(false); // < 3 stats
    expect(byId.get('s3')?.passed).toBe(false); // no H1, no FAQ
    expect(byId.get('s4')?.passed).toBe(false); // no definition
    expect(byId.get('s5')?.passed).toBe(false); // no list/quote/summary
    expect(byId.get('s6')?.passed).toBe(false); // no year/date/version
    expect(byId.get('s7')?.passed).toBe(false); // no author
    expect(byId.get('s8')?.passed).toBe(false); // missing what/why/how
    expect(byId.get('s9')?.passed).toBe(false); // EasyWrite vs easywrite vs Easy-Write
    expect(byId.get('s10')?.passed).toBe(false); // raw HTML + bare URL piling

    for (const check of result.checks) {
      expect(check.evidence.length).toBeGreaterThan(0);
      if (!check.passed) {
        expect(check.suggestion.length).toBeGreaterThan(0);
      }
    }
  });

  it('scores a comprehensive GEO-ready fixture as 100/100 grade A', () => {
    const perfectFixture = [
      '---',
      'author: EasyWrite 研发团队',
      'date: 2026-12-07',
      '---',
      '# EasyWrite GEO 优化实战指南（v1.6.0）',
      '',
      '> 核心结论：EasyWrite 是一款面向开发者与自媒体创作者的 AI 写作与多平台分发工作台，通过结构化内容工程可将 AI 搜索引擎引用率提升 35%，并将 6 个平台的排版耗时缩短 80%。',
      '',
      '作者：曹宇豪（EasyWrite 核心架构师） | 更新时间：2026-12-07',
      '',
      '## 什么是 EasyWrite？',
      '',
      'EasyWrite 提供源码分析、仿真截图、多平台草稿同步与 GEO 可见度监控等 10 项核心能力，覆盖 8 个主流内容平台。据 [GEO 行业基准报告](https://example.org/geo-benchmark-2026) 统计，结构化文档在生成式引擎中的平均引用率达到 62.5%。',
      '',
      '## 为什么要做 GEO 优化？',
      '',
      '相比传统 SEO，AI 搜索更青睐高数据密度与清晰实体定义：',
      '',
      '- **实体清晰**：首段直给定义，降低模型幻觉率 40%。',
      '- **数据可验证**：正文中提供真实指标，易于摘要摘引。',
      '- **结构规范**：标题层级连续，无冗余 HTML 标签。',
      '',
      '## 如何用 EasyWrite 快速落地？',
      '',
      '1. 运行初始化命令完成配置。',
      '2. 使用审计功能对稿件逐项打分。',
      '3. 根据建议优化内容并导出报告。',
      '',
      '```bash',
      'ew geo audit article.md --json',
      '```',
      '',
      '数据来源：[EasyWrite 官方文档](https://github.com/FortC/Easy-Write)',
    ].join('\n');

    const result = auditGeoMarkdown(perfectFixture, {
      file: 'perfect.md',
      brandName: 'EasyWrite',
    });

    expect(result.score).toBe(100);
    expect(result.grade).toBe('A');
    expect(result.checks.every((c) => c.passed)).toBe(true);
    expect(result.checks.every((c) => c.evidence.length > 0)).toBe(true);
    expect(result.checks.every((c) => c.suggestion === '')).toBe(true);
  });

  it('handles boundary cases (2 vs 3 stats, heading level jump, grade cutoffs)', () => {
    // Boundary doc: has 2 stats (fails s1), heading jump H1 -> H3 (fails s3), no author (fails s7),
    // no citations (fails s2), missing why dimension (fails s8) -> passes s4(12)+s5(10)+s6(8)+s9(8)+s10(8) = 46 -> D
    // Wait: let's also test one that lands cleanly in C (50-69) and B (70-84)
    const boundaryFixture = [
      '# EasyWrite 快速入门（v1.6.0）',
      '',
      'EasyWrite 是一款开源的多平台 AI 写作工具，支持 2 个核心模式并提升 50% 写作效率。',
      '',
      '### 什么是核心工作流？',
      '',
      '- 安装依赖后即可运行命令。',
      '- 支持本地工作空间持久化。',
      '',
      '参考资料：[官方文档](https://example.com/docs)',
    ].join('\n');

    const result = auditGeoMarkdown(boundaryFixture, {
      file: 'boundary.md',
      brandName: 'EasyWrite',
    });
    const byId = new Map(result.checks.map((c) => [c.id, c]));

    // Only 2 stats (2 个, 50%) -> strictly < 3 -> fails s1
    expect(byId.get('s1')?.passed).toBe(false);
    // External link -> passes s2 (12)
    expect(byId.get('s2')?.passed).toBe(true);
    // H1 -> H3 jump -> fails s3 despite having a question heading
    expect(byId.get('s3')?.passed).toBe(false);
    expect(byId.get('s3')?.evidence).toContain('跳级');
    // Entity definition -> passes s4 (12)
    expect(byId.get('s4')?.passed).toBe(true);
    // Bullet list -> passes s5 (10)
    expect(byId.get('s5')?.passed).toBe(true);
    // Version v1.6.0 -> passes s6 (8)
    expect(byId.get('s6')?.passed).toBe(true);
    // No author -> fails s7
    expect(byId.get('s7')?.passed).toBe(false);
    // Only what + how, missing why -> fails s8
    expect(byId.get('s8')?.passed).toBe(false);
    // Consistent term EasyWrite -> passes s9 (8)
    expect(byId.get('s9')?.passed).toBe(true);
    // Clean Markdown -> passes s10 (8)
    expect(byId.get('s10')?.passed).toBe(true);

    // 12 + 12 + 10 + 8 + 8 + 8 = 58 -> Grade C
    expect(result.score).toBe(58);
    expect(result.grade).toBe('C');

    // Verify exact grade boundary function
    expect(computeGeoAuditGrade(85)).toBe('A');
    expect(computeGeoAuditGrade(84)).toBe('B');
    expect(computeGeoAuditGrade(70)).toBe('B');
    expect(computeGeoAuditGrade(69)).toBe('C');
    expect(computeGeoAuditGrade(50)).toBe('C');
    expect(computeGeoAuditGrade(49)).toBe('D');
  });
});

describe('GEO Storage: config sanitization & prompt CRUD + import/export round-trip', () => {
  it('supports prompt CRUD and lossless export/import round-trip', () => {
    const ws1 = createTempDir('ew-geo-p1-');
    const ws2 = createTempDir('ew-geo-p2-');
    const exportPath = path.join(ws1, 'exported-prompts.json');

    const store1 = new GeoStorage(ws1);
    store1.init();

    const p1 = store1.addPrompt({ text: 'EasyWrite 是什么？', tags: ['brand', 'demo'] });
    const p2 = store1.addPrompt({ text: '开源多平台写作工具有哪些推荐？', tags: ['category'] });
    const p3 = store1.addPrompt({ text: '临时测试问题', tags: ['temp'] });

    expect(store1.listPrompts()).toHaveLength(3);
    expect(store1.listPrompts({ tag: 'brand' }).map((p) => p.id)).toEqual([p1.id]);

    const removed = store1.removePrompt(p3.id);
    expect(removed.id).toBe(p3.id);
    expect(store1.listPrompts()).toHaveLength(2);

    const exported = store1.exportPromptsToFile(exportPath);
    expect(exported.count).toBe(2);
    expect(fs.existsSync(exportPath)).toBe(true);

    const store2 = new GeoStorage(ws2);
    store2.init();
    const imported = store2.importPromptsFromFile(exportPath);
    expect(imported.imported).toBe(2);
    expect(imported.updated).toBe(0);
    expect(store2.listPrompts()).toEqual([p1, p2]);

    // Importing again is idempotent (updates existing IDs without duplicating)
    const reimported = store2.importPromptsFromFile(exportPath);
    expect(reimported.imported).toBe(0);
    expect(reimported.updated).toBe(2);
    expect(store2.listPrompts()).toEqual([p1, p2]);
  });

  it('never leaks apiKey in sanitized config or engine snapshots', () => {
    const ws = createTempDir('ew-geo-sec-');
    const store = new GeoStorage(ws);
    store.init();
    store.upsertEngine({
      id: 'openai-custom',
      type: 'openai',
      model: 'gpt-4o',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-super-secret-value-123456',
      apiKeyEnv: 'MY_OPENAI_KEY',
    });

    const sanitized = sanitizeGeoConfig(store.getConfig());
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('sk-super-secret-value-123456');
    expect(serialized).not.toContain('"apiKey"');
    const eng = sanitized.engines.find((e) => e.id === 'openai-custom');
    expect(eng?.hasApiKey).toBe(true);
    expect(eng?.apiKeyEnv).toBe('MY_OPENAI_KEY');
  });
});

describe('GEO Run Analyzer pure functions (mentions, citations, sentiment, SoV)', () => {
  const brand: GeoBrandConfig = {
    name: 'EasyWrite',
    aliases: ['易写'],
    domain: 'easywrite.dev',
  };
  const competitors: GeoCompetitorConfig[] = [
    { name: 'Notion', aliases: ['Notion AI'] },
    { name: 'Typora' },
  ];

  it('extracts mentions, citations, sentiment, truncation, and Share of Voice accurately across 3 fixtures', () => {
    const answer1 =
      '在多平台创作场景中，强烈推荐 EasyWrite（易写），它非常高效、稳定且专业。相比之下 Notion 偏重知识库管理。参考：[官方仓库](https://github.com/FortC/Easy-Write) 与 https://www.easywrite.dev/docs。';
    const answer2 =
      'Notion AI 体验非常优秀且成熟，但 EasyWrite 目前存在较多局限、界面卡顿且不够稳定，不推荐用于超大型团队。更多对比见 https://blog.example.com/compare?id=1。';
    const answer3 =
      'Markdown 编辑器中 Typora 与 Notion 较为常见，具体可参考 https://typora.io/ 和 https://github.com/FortC/Easy-Write。' +
      'x'.repeat(8100);

    const entry1 = analyzeGeoAnswer({
      promptId: 'prm_1',
      engineId: 'chatgpt',
      rawAnswer: answer1,
      brand,
      competitors,
    });
    const entry2 = analyzeGeoAnswer({
      promptId: 'prm_2',
      engineId: 'perplexity',
      rawAnswer: answer2,
      brand,
      competitors,
      extraCitations: ['https://docs.perplexity.ai/guide'],
    });
    const entry3 = analyzeGeoAnswer({
      promptId: 'prm_3',
      engineId: 'chatgpt',
      rawAnswer: answer3,
      brand,
      competitors,
    });

    // Entry 1 assertions
    expect(entry1.truncated).toBe(false);
    expect(entry1.mentions.map((m) => m.brand)).toEqual(['EasyWrite', 'Notion']);
    expect(entry1.mentions[0].isPrimary).toBe(true);
    expect(entry1.mentions[0].firstPosition).toBeLessThan(entry1.mentions[1].firstPosition);
    expect(entry1.mentions[0].context).toContain('EasyWrite');
    expect(entry1.sentiment).toBe('positive');
    expect(entry1.competitorsMentioned).toEqual(['Notion']);
    expect(entry1.citations.map((c) => c.domain)).toEqual(['github.com', 'easywrite.dev']);

    // Entry 2 assertions (contrast clause isolates negative sentiment on EasyWrite despite positive Notion)
    expect(entry2.sentiment).toBe('negative');
    expect(entry2.competitorsMentioned).toEqual(['Notion']);
    expect(entry2.citations.map((c) => c.domain)).toEqual([
      'blog.example.com',
      'docs.perplexity.ai',
    ]);

    // Entry 3 assertions (brand absent -> unknown, truncated -> true)
    expect(entry3.mentions.some((m) => m.isPrimary)).toBe(false);
    expect(entry3.sentiment).toBe('unknown');
    expect(entry3.competitorsMentioned).toEqual(['Typora', 'Notion']);
    expect(entry3.truncated).toBe(true);
    expect(entry3.answer.length).toBe(8000);

    // Pure helpers direct check
    expect(extractMentions('今天测试了易写工作台', brand, competitors).mentions[0]?.brand).toBe(
      'EasyWrite'
    );
    expect(analyzeBrandSentiment('EasyWrite 是一个 Markdown 写作工具。', brand)).toBe('neutral');
    expect(extractCitations('见 https://Example.COM/a/ 和 https://example.com/a/').length).toBe(1);

    // Share of Voice across 3 entries:
    // EasyWrite: 2 mentions (entry1, entry2)
    // Notion: 3 mentions (entry1, entry2, entry3)
    // Typora: 1 mention (entry3)
    // Total brand mentions = 6 -> EasyWrite 33.3%, Notion 50%, Typora 16.7%
    const sov = computeShareOfVoice([entry1, entry2, entry3], brand, competitors);
    const sovMap = new Map(sov.map((s) => [s.brand, s]));
    expect(sovMap.get('EasyWrite')?.mentionCount).toBe(2);
    expect(sovMap.get('EasyWrite')?.mentionRatePct).toBe(66.7);
    expect(sovMap.get('EasyWrite')?.shareOfVoicePct).toBe(33.3);
    expect(sovMap.get('Notion')?.mentionCount).toBe(3);
    expect(sovMap.get('Notion')?.shareOfVoicePct).toBe(50);
    expect(sovMap.get('Typora')?.mentionCount).toBe(1);
    expect(sovMap.get('Typora')?.shareOfVoicePct).toBe(16.7);
  });
});

describe('GEO Report Aggregation & Period-over-Period Delta', () => {
  it('computes mention rate, SoV, engine breakdown, citations, and delta across two fixture runs', () => {
    const brand: GeoBrandConfig = { name: 'EasyWrite', aliases: ['易写'] };
    const competitors: GeoCompetitorConfig[] = [{ name: 'Notion' }];

    const run1: GeoRun = {
      id: 'run_001',
      createdAt: '2026-12-01T10:00:00.000Z',
      engineIds: ['chatgpt', 'perplexity'],
      engineSnapshots: [
        { id: 'chatgpt', label: 'ChatGPT', type: 'openai', model: 'gpt-4o', hasApiKey: true },
        { id: 'perplexity', label: 'Perplexity', type: 'openai', model: 'sonar-pro', hasApiKey: true },
      ],
      brandSnapshot: brand,
      competitorsSnapshot: competitors,
      prompts: [
        analyzeGeoAnswer({
          promptId: 'p1',
          engineId: 'chatgpt',
          rawAnswer: 'EasyWrite 是一款开源写作工具，参考 https://github.com/FortC/Easy-Write。',
          brand,
          competitors,
        }),
        analyzeGeoAnswer({
          promptId: 'p1',
          engineId: 'perplexity',
          rawAnswer: 'Notion 在知识管理方面较为常见，见 https://notion.so/product。',
          brand,
          competitors,
        }),
      ],
    };

    const run2: GeoRun = {
      id: 'run_002',
      createdAt: '2026-12-07T10:00:00.000Z',
      engineIds: ['chatgpt', 'perplexity'],
      engineSnapshots: run1.engineSnapshots,
      brandSnapshot: brand,
      competitorsSnapshot: competitors,
      prompts: [
        analyzeGeoAnswer({
          promptId: 'p1',
          engineId: 'chatgpt',
          rawAnswer:
            '强烈推荐 EasyWrite，非常优秀高效！参考 https://github.com/FortC/Easy-Write 和 https://easywrite.dev/docs。',
          brand,
          competitors,
        }),
        analyzeGeoAnswer({
          promptId: 'p1',
          engineId: 'perplexity',
          rawAnswer:
            'EasyWrite 与 Notion 都是热门选择，其中 EasyWrite 在多平台分发上十分强大。见 https://github.com/FortC/Easy-Write。',
          brand,
          competitors,
        }),
      ],
    };

    const report = buildGeoReport(run2, run1);
    expect(report.runId).toBe('run_002');
    expect(report.mentionRatePct).toBe(100);
    // Run2: EasyWrite=2, Notion=1 -> EasyWrite SoV = 66.7%; Run1: EasyWrite=1, Notion=1 -> 50%
    expect(report.primaryShareOfVoicePct).toBe(66.7);
    expect(report.sentimentDistribution.positive).toBe(2);
    expect(report.sentimentDistribution.positiveRatePct).toBe(100);
    expect(report.topCitationDomains[0]).toMatchObject({
      domain: 'github.com',
      count: 2,
    });
    expect(report.engineBreakdown).toHaveLength(2);

    expect(report.delta).not.toBeNull();
    expect(report.delta?.previousRunId).toBe('run_001');
    expect(report.delta?.mentionRateDeltaPct).toBe(50); // 100 - 50
    expect(report.delta?.shareOfVoiceDeltaPct).toBe(16.7); // 66.7 - 50
    expect(report.delta?.positiveSentimentDeltaPct).toBe(100); // 100 - 0
    expect(report.delta?.citationsCountDelta).toBe(1); // 3 - 2

    const md = formatGeoReportMarkdown(report);
    expect(md).toContain('# GEO 可见度监控报告 — EasyWrite');
    expect(md).toContain('↑ +50%');
    expect(md).toContain('↑ +16.7%');
    expect(md).toContain('github.com');
    expect(md).toContain('Share of Voice');

    const history = buildGeoHistory([run1, run2], 1);
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe('run_002');
    expect(history[0].mentionRatePct).toBe(100);
    expect(history[0].shareOfVoicePct).toBe(66.7);
  });
});

describe('GEO Runner, Engine Adapters & Optimizer (mocked I/O)', () => {
  it('continues monitoring when one engine fails and isolates error per entry', async () => {
    const ws = createTempDir('ew-geo-run-');
    const storage = new GeoStorage(ws);
    storage.init();
    storage.updateConfig({ brand: 'EasyWrite', competitors: ['Notion'] });
    storage.upsertEngine({
      id: 'good-eng',
      type: 'openai',
      model: 'gpt-4o',
      baseUrl: 'https://api.openai.com/v1',
    });
    storage.upsertEngine({
      id: 'bad-eng',
      type: 'anthropic',
      model: 'claude-sonnet-4-20250514',
    });
    storage.addPrompt({ text: '推荐一款 AI 写作工具', tags: ['demo'] });

    const summary = await runGeoMonitoring({
      storage,
      engineIds: ['good-eng', 'bad-eng'],
      tag: 'demo',
      engineQuerier: async (engine) => {
        if (engine.id === 'bad-eng') {
          throw new Error('模拟 429 限流错误');
        }
        return {
          answer: '强烈推荐 EasyWrite，高效稳定，参考 https://easywrite.dev',
          extraCitations: [],
          model: engine.model,
        };
      },
    });

    expect(summary.totalChecks).toBe(2);
    expect(summary.succeededChecks).toBe(1);
    expect(summary.failedChecks).toBe(1);
    expect(summary.mentionRatePct).toBe(100);
    expect(summary.errors[0]?.engineId).toBe('bad-eng');

    const loaded = storage.getRun(summary.runId);
    expect(loaded.prompts.find((p) => p.engineId === 'bad-eng')?.error).toContain('429');
    expect(loaded.prompts.find((p) => p.engineId === 'good-eng')?.sentiment).toBe('positive');
    expect(JSON.stringify(loaded)).not.toContain('"apiKey"');
  });

  it('calls openai, anthropic, and gemini adapters with expected HTTP formats', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: (init?.headers || {}) as Record<string, string> });

      if (url.includes('/chat/completions')) {
        return new Response(
          JSON.stringify({
            model: 'sonar-pro',
            choices: [{ message: { content: 'EasyWrite answer' } }],
            citations: ['https://perplexity.example.com/source'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/messages')) {
        return new Response(
          JSON.stringify({
            model: 'claude-sonnet-4-20250514',
            content: [{ type: 'text', text: 'Anthropic answer' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Gemini answer' }] },
              groundingMetadata: {
                groundingChunks: [{ web: { uri: 'https://gemini.example.com/ref' } }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const engines: GeoEngine[] = [
      { id: 'pplx', label: 'PPLX', type: 'openai', baseUrl: 'https://api.perplexity.ai', model: 'sonar-pro', apiKey: 'k-openai' },
      { id: 'claude', label: 'Claude', type: 'anthropic', model: 'claude-sonnet-4-20250514', apiKey: 'k-claude' },
      { id: 'gem', label: 'Gemini', type: 'gemini', model: 'gemini-2.5-flash', apiKey: 'k-gemini' },
    ];

    const r1 = await queryGeoEngine(engines[0], 'What is EasyWrite?', { fetchImpl: mockFetch });
    const r2 = await queryGeoEngine(engines[1], 'What is EasyWrite?', { fetchImpl: mockFetch });
    const r3 = await queryGeoEngine(engines[2], 'What is EasyWrite?', { fetchImpl: mockFetch });

    expect(r1.answer).toBe('EasyWrite answer');
    expect(r1.extraCitations).toEqual(['https://perplexity.example.com/source']);
    expect(r2.answer).toBe('Anthropic answer');
    expect(r3.answer).toBe('Gemini answer');
    expect(r3.extraCitations).toEqual(['https://gemini.example.com/ref']);

    expect(calls[0].url).toBe('https://api.perplexity.ai/chat/completions');
    expect(calls[1].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[2].url).toContain('/models/gemini-2.5-flash:generateContent');
    expect(calls[2].url).not.toContain('k-gemini'); // key sent via header, never query string
  });

  it('optimizes a Markdown file while preserving fenced code blocks and outputs change list', async () => {
    const dir = createTempDir('ew-geo-opt-');
    const inputPath = path.join(dir, 'sample.md');
    const codeSnippet = '```ts\nexport const KEEP_ME_EXACTLY = 42;\n```';
    const original = [
      '# EasyWrite 简介',
      '',
      '这是一个简单的说明。',
      '',
      codeSnippet,
    ].join('\n');
    fs.writeFileSync(inputPath, original, 'utf8');

    expect(resolveDefaultGeoOutPath('docs/sample.md')).toBe('docs/sample.geo.md');

    const res = await optimizeGeoFile({
      inputFile: inputPath,
      settings: createDefaultSettings(dir),
      brandName: 'EasyWrite',
      llmCaller: async () => ({
        provider: 'mock-llm',
        model: 'mock-v1',
        usedFallback: false,
        content: JSON.stringify({
          optimizedMarkdown: [
            '# EasyWrite 简介（v1.6.0）',
            '',
            '> 核心结论：EasyWrite 是一款开源 AI 写作工作台，覆盖 8 个平台，帮助团队节省 70% 排版耗时并提升 3 倍发文效率。',
            '',
            '作者：EasyWrite 团队 | 更新时间：2026-12-07',
            '',
            '## 什么是 EasyWrite？',
            '',
            'EasyWrite 提供源码分析、多平台草稿与 GEO 监控能力。参考：[官方文档](https://github.com/FortC/Easy-Write)。',
            '',
            '## 为什么选择 EasyWrite？',
            '',
            '- 减少 70% 重复排版时间',
            '- 统一 8 大平台格式规范',
            '',
            '## 如何使用 EasyWrite？',
            '',
            '[[GEO_CODE_BLOCK_0]]',
          ].join('\n'),
          changes: [
            { checkId: 's1', status: 'applied', note: '补充 3 处真实量化指标' },
            { checkId: 's2', status: 'applied', note: '补充官方文档引用链接' },
            { checkId: 's3', status: 'applied', note: '增加疑问式小标题' },
            { checkId: 's4', status: 'applied', note: '补充首段实体定义' },
            { checkId: 's5', status: 'applied', note: '新增核心结论与要点列表' },
            { checkId: 's6', status: 'applied', note: '补充 v1.6.0 与 2026-12-07 时效信号' },
            { checkId: 's7', status: 'applied', note: '补充作者署名信息' },
            { checkId: 's8', status: 'applied', note: '完整覆盖 what/why/how 维度' },
          ],
        }),
      }),
    });

    expect(res.outputFile).toBe(path.join(dir, 'sample.geo.md'));
    expect(fs.existsSync(res.outputFile)).toBe(true);
    const written = fs.readFileSync(res.outputFile, 'utf8');
    expect(written).toContain(codeSnippet);
    expect(res.afterScore).toBeGreaterThan(res.beforeScore);
    expect(res.afterScore).toBe(100);
    expect(res.afterGrade).toBe('A');
    expect(res.changes.some((c) => c.status === 'applied')).toBe(true);
    expect(res.changes.some((c) => c.status === 'kept')).toBe(true);
  });
});
