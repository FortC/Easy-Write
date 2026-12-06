# GEO（Generative Engine Optimization）功能规格 — v1.6.0

> 目标：在 EasyWrite 现有能力基础上，新增对标主流 GEO 平台（Peec AI / Otterly / Profound / Scrunch / Rankscale 等）的
> 「AI 搜索可见度」功能，且 **CLI 一等公民**，让大模型可以方便地全程操作。

## 1. 对标能力矩阵（本规格必须覆盖）

| 主流平台能力 | 本功能对应 |
|---|---|
| Prompt 追踪管理（Prompt tracking） | `ew geo prompt add/list/remove/import/export` |
| 多引擎可见度监控（Multi-engine monitoring） | `ew geo run` — 对每个 prompt × engine 发问，采集原始回答 |
| 品牌提及检测（Brand mentions） | 从回答中提取品牌提及：是否出现、首次位置、上下文片段 |
| 引用/来源分析（Citation tracking） | 提取回答中引用的 URL/域名，统计 citation domains |
| 份额分析（Share of Voice） | 品牌 vs 配置的竞品在全部 prompt×engine 中的提及份额 |
| 情感分析（Sentiment） | 每条回答对品牌的情感：positive / neutral / negative |
| GEO 内容审计（GEO Content Audit） | `ew geo audit <file>` — 按检查清单打分 0-100 + 逐项建议 |
| 内容优化（Content Optimization） | `ew geo optimize <file>` — AI 按审计建议改写，输出新文件 + 变更说明 |
| 历史与趋势（Prompt history / trends） | `ew geo history` / `ew geo report` — run 累积、对比上一轮 |
| 报告（Brand reports） | `ew geo report --format md\|json` |
| API/LLM 友好 | 所有子命令 `--json`；稳定字段；`--help` 完整；错误信息含修复建议 |

## 2. 范围

**做（v1.6.0）：**
- `packages/core/src/geo.ts`（或 `packages/core/src/geo/` 目录，按复杂度自选）— 全部业务逻辑
- `packages/cli/src/index.ts` 新增 `geo` 子命令组（遵循现有 commander 风格）
- 数据落盘：workspace 下 `geo/` 目录（`config.json`、`prompts.json`、`runs/*.json`、`reports/`）
- vitest 单元测试 + `docs/GEO.md` 使用文档（含 JSON 输出 schema 样例）

**不做（明确出范围）：**
- 桌面端 UI（后续版本）
- 对 ChatGPT/Perplexity 官网的爬取（引擎通过用户配置的 API 访问，合法可控）
- MCP server

## 3. 引擎适配器（Engine Adapter）

主流平台靠官方 API/爬取；本功能通过**用户配置的模型 API** 实现多引擎覆盖：

```ts
interface GeoEngine {
  id: string;            // 如 "chatgpt" / "perplexity" / "gemini" / "grok" / "builtin"
  label: string;         // 展示名
  type: 'openai' | 'anthropic' | 'gemini' | 'builtin';
  baseUrl?: string;      // openai 兼容端点可自定义（Perplexity/OpenAI/Grok/xAI 等都是 openai 兼容）
  model: string;
  apiKey?: string;       // 只存 config，不打印；builtin 类型走 EW 现有 callLLM
}
```

- `type: 'builtin'` = 复用 EW 已配置的 AI（`getActiveAIConfig` + `callLLM`），开箱即用的默认引擎
- `openai` 类型用内置 `fetch` 调 `/chat/completions`；`anthropic` / `gemini` 各自对应官方端点
- 每次 run 把引擎配置快照进 run 结果，保证历史可复现
- **任何输出（含 --json）不得打印 apiKey**

## 4. 数据模型（TypeScript 接口，放 core）

```ts
GeoConfig = {
  brand: { name: string; aliases: string[]; domain?: string };
  competitors: Array<{ name: string; aliases?: string[] }>;
  engines: GeoEngine[];
  settings?: { language?: string };
}
GeoPrompt = { id: string; text: string; tags: string[]; enabled: boolean; createdAt: string }
GeoRun = {
  id: string; createdAt: string; engineIds: string[];
  prompts: Array<{
    promptId: string; engineId: string;
    answer: string;                       // 原始回答（截断到合理上限，如 8000 字符，标注 truncated）
    mentions: Array<{ brand: string; isPrimary: boolean; firstPosition: number; context: string }>;
    sentiment: 'positive'|'neutral'|'negative'|'unknown';
    citations: Array<{ url: string; domain: string }>;
    competitorsMentioned: string[];
    error?: string;                       // 单条失败不中断整轮
  }>;
}
GeoAuditResult = {
  file: string; score: number;            // 0-100
  grade: 'A'|'B'|'C'|'D';
  checks: Array<{ id: string; title: string; passed: boolean; weight: number;
                  evidence: string; suggestion: string }>;
}
```

## 5. CLI 命令规格

```
ew geo init                               # 初始化 geo/ 目录与默认配置（含 builtin 引擎）
ew geo config get [--json]
ew geo config set --brand <name> [--alias <a>]... [--competitor <name>]... [--domain <d>]
ew geo config engine add --id <id> --type <t> --base-url <u> --model <m> [--api-key-env <ENV名>]
ew geo config engine list [--json]
ew geo prompt add <text> [--tag <t>]... [--json]
ew geo prompt list [--json]
ew geo prompt remove <id> [--json]
ew geo prompt import <file.json> | export <file.json>
ew geo run [--engine <id,id>] [--tag <t>] [--json]     # 执行一轮监控，打印 runId + 汇总
ew geo audit <file.md> [--json]                        # GEO 内容审计
ew geo optimize <file.md> [--out <file>] [--json]      # AI 改写 + 输出逐条变更说明
ew geo report [--run <runId>] [--format md|json]       # 单轮报告；无 --run 则最新一轮 + 环比上轮
ew geo history [--limit <n>] [--json]                  # run 列表（id/时间/提及率/SoV）
ew geo show <runId> [--json]                           # 单轮完整结果
```

**LLM 操作约定（硬性）：**
1. 每个子命令都支持 `--json`，字段名稳定、snake_case 或 camelCase 二选一（全组统一）
2. 人类可读输出简洁（表格/关键指标），`--json` 才是机器接口
3. 退出码：`0` 成功；`1` 失败（配置缺失/文件不存在/引擎错误），stderr 给出可执行的修复建议
4. `ew geo --help` 与各级子命令 `--help` 完整
5. 单个 prompt×engine 失败不中断整轮，错误记录在该条目 `error` 字段

## 6. GEO 内容审计清单（`ew geo audit`，对标 Otterly/AirOps 的 GEO audit）

| id | 检查项 | 权重 | 通过标准（启发式，纯本地可测） |
|---|---|---|---|
| s1 | 数据与统计密度 | 12 | 正文中 ≥3 处具体数字/百分比/统计数据 |
| s2 | 引用与来源 | 12 | 含 ≥1 个外链或明确出处标注 |
| s3 | 结构化标题 | 10 | 唯一 H1、层级不跳级、含 ≥1 个疑问式小标题（FAQ 式） |
| s4 | 实体定义清晰 | 12 | 品牌/产品名首次出现附近有定义性描述（"是/指/提供"句式） |
| s5 | 可引用性 | 10 | 有简洁结论句或要点列表（AI 摘引友好） |
| s6 | 时效信号 | 8 | 含年份/更新时间/版本号之一 |
| s7 | 作者与权威（E-E-A-T） | 8 | 含作者署名或"关于作者/来源"信息 |
| s8 | 语义维度覆盖 | 12 | 覆盖 what/why/how 中 ≥3 个维度（可用小标题/关键词启发式） |
| s9 | 术语一致性 | 8 | 核心实体名拼写一致，无明显同义漂移 |
| s10 | 机器可读性 | 8 | Markdown 干净：无 HTML 垃圾、列表/表格规范、无裸 URL 堆砌 |

- score = Σ(通过项权重)，满分 100；grade：≥85 A，≥70 B，≥50 C，否则 D
- 每项必须给出 `evidence`（命中的原文片段）与 `suggestion`（未通过时如何改）
- **评分必须是确定性纯函数**（不调 LLM），便于单测；`optimize` 才调 LLM

## 7. `ew geo optimize`

- 输入：审计未通过项 + 原文 → 调 `callLLM` 生成优化后的 Markdown
- 输出：`--out` 写新文件（默认 `<file>.geo.md`），stdout/JSON 给出每条建议的处理结果（applied/kept/skipped + 说明）
- 必须保留原文结构（标题层级、代码块不动）

## 8. 报告（`ew geo report`）

md 格式含：提及率（mention rate）、竞品 SoV 表、分引擎明细、情感分布、citation 域名 Top、与上一轮的环比变化（↑↓）。
JSON 格式字段与 md 一一对应，供 LLM 消费。

## 9. 测试与验收（全部必须通过）

```bash
pnpm build       # core + cli + desktop 构建成功
pnpm typecheck   # 全绿
pnpm test        # vitest 全绿
```

新增测试至少覆盖：
1. 审计评分函数：构造 3 个 fixture（低分/满分/边界），断言 score/grade/checks
2. prompt CRUD + import/export 往返一致
3. run 分析纯函数：给定 3 条 fixture 回答（含品牌提及/竞品/URL/情感词），断言 mentions/citations/sentiment/SoV 计算正确
4. report 聚合：两轮 fixture run → 环比指标正确
5. CLI smoke：`ew geo init`、`ew geo prompt add/list --json`、`ew geo audit <fixture> --json` 真实执行断言 JSON 可解析且字段齐全（LLM 调用类命令 mock）

真实端到端演示（写进 docs/GEO.md）：
```bash
node packages/cli/dist/index.cjs geo init
node packages/cli/dist/index.cjs geo prompt add "EasyWrite 是什么？" --tag demo --json
node packages/cli/dist/index.cjs geo run --json          # builtin 引擎
node packages/cli/dist/index.cjs geo audit docs/GEO-SPEC.md --json
node packages/cli/dist/index.cjs geo report --format json
```

## 10. 实现约束

- **分层**：业务逻辑全在 core，CLI 只做参数解析 + 格式化（参照现有 `metrics`/`draft` 命令写法）
- 遵循现有代码风格：中文描述、commander 链式注册、`--json` 约定
- 不引入新运行时依赖（HTTP 用内置 fetch；不加 markdown 解析库，用轻量正则/手写解析）
- 不改动任何现有命令的行为
- git 分步提交（如 `feat(geo): ...`），**只 commit 不 push**（push/发布由后续发布流程执行）
- 版本号本次不动（发布流程统一处理）

## 11. 完成定义（DoD）

1. 上述 CLI 全部可用且 `--json` 符合约定
2. `pnpm build && pnpm typecheck && pnpm test` 全绿
3. `docs/GEO.md` 含使用文档 + JSON schema 样例 + 端到端演示输出
4. 已按功能分步 commit 到本地 main（未 push）
