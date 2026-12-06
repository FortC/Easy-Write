---
author: EasyWrite 开发团队
date: 2026-12-07
---

# EasyWrite GEO 使用指南（v1.6.0）

> 核心结论：EasyWrite GEO 是一套面向开发者与 AI Agent 的 CLI 一等公民生成式引擎优化（Generative Engine Optimization）工具链，支持多引擎品牌可见度监控、10 项确定性内容审计（0–100 分）、AI 内容改写优化与环比报告生成，覆盖 16 个子命令并统一提供 `--json` 机器接口。

作者：EasyWrite 开发团队 | 更新时间：2026-12-07 | 版本：v1.6.0

## 什么是 EasyWrite GEO？

EasyWrite GEO（Generative Engine Optimization）是 EasyWrite v1.6.0 新增的 AI 搜索可见度工程模块，提供从 Prompt 追踪、多模型问答采集、品牌提及与竞品 Share of Voice（SoV）分析、引用域名统计、情感判定到 Markdown 内容审计与优化的完整闭环。

相比传统 SEO 仅面向网页爬虫，EasyWrite GEO 针对 ChatGPT、Perplexity、Claude、Gemini 及 OpenAI 兼容模型等生成式搜索引擎的引用偏好设计了 10 项可量化检查标准，并全部以无头（Headless）CLI 方式提供，方便外部大模型 Agent（如 Claude Code、Codex、Cursor、Antigravity）全程自动化调用。相关设计规格见 [GEO 功能规格文档](https://github.com/FortC/Easy-Write/blob/main/docs/GEO-SPEC.md)。

## 为什么选择 EasyWrite GEO？

- **零额外依赖、合法可控**：多引擎监控通过用户自配的官方 API（OpenAI 兼容 / Anthropic / Gemini / 内置 AI）访问，不爬取任何官网页面。
- **100% 确定性内容审计**：`ew geo audit` 为纯本地确定性评分函数（满分 100 分、10 个维度），执行耗时低于 50ms，可稳定接入 CI 流水线。
- **严格密钥安全**：推荐使用 `--api-key-env <ENV名>` 通过环境变量注入 API Key，任何输出（含 `--json`、`stderr` 与 `runs/*.json` 快照）绝不打印 `apiKey`（上游异常回显密钥也会自动替换为 `***REDACTED***`）。
- **LLM 友好协议**：全组命令支持 `--json`（统一 camelCase 字段与 `{ ok, command, data, meta }` 标准信封），出错返回退出码 `1` 并在 `stderr` 给出可执行修复建议。

## 数据目录结构

执行 `ew geo init` 后，会在当前工作空间（默认 `~/EasyWriteWorkspace`，可通过 `--workspace <dir>` 或环境变量 `EASYWRITE_WORKSPACE` 覆盖）生成以下目录：

```text
<workspace>/geo/
├── config.json        # 品牌、别名、竞品与引擎配置
├── prompts.json       # 追踪 Prompt 列表
├── runs/
│   └── run_*.json     # 每次监控运行的完整快照（含引擎配置快照，不含 apiKey）
└── reports/
    ├── run_*.md       # 归档的 Markdown 可见度报告
    └── run_*.json     # 归档的 JSON 结构化报告
```

## 如何使用 CLI 命令？

### 1. 初始化与品牌/引擎配置

```bash
# 初始化 geo/ 目录与默认配置（开箱内置 builtin 引擎，复用 EasyWrite 已配置 AI）
ew geo init [--force] [--json]

# 查看当前配置（自动隐藏 apiKey）
ew geo config get [--json]

# 配置主品牌、别名、竞品与官方域名（--alias / --competitor 支持重复传入或逗号分隔）
ew geo config set \
  --brand EasyWrite \
  --alias 易写 --alias EW \
  --competitor Notion --competitor Typora \
  --domain clblog.online \
  [--language zh-CN] [--json]

# 添加外部引擎（OpenAI 兼容 / Anthropic / Gemini）
ew geo config engine add \
  --id mimo \
  --type openai \
  --base-url https://token-plan-cn.xiaomimimo.com/v1 \
  --model mimo-v2.6-flash \
  --label "小米 MiMo" \
  --api-key-env XIAOMI_API_KEY \
  --json

ew geo config engine add \
  --id claude \
  --type anthropic \
  --model claude-sonnet-4-20250514 \
  --api-key-env ANTHROPIC_API_KEY \
  --json

ew geo config engine add \
  --id gemini \
  --type gemini \
  --model gemini-2.5-flash \
  --api-key-env GEMINI_API_KEY \
  --json

# 列出全部已配置引擎
ew geo config engine list [--json]
```

### 2. Prompt 追踪管理

```bash
# 新增 Prompt（支持重复 --tag）
ew geo prompt add "EasyWrite 是什么？有什么功能？" --tag demo --json

# 列出 Prompt（支持按 --tag 过滤）
ew geo prompt list [--tag <t>] [--json]

# 删除 Prompt
ew geo prompt remove <promptId> [--json]

# 导入与导出（JSON 往返无损一致）
ew geo prompt export ./prompts-backup.json [--json]
ew geo prompt import ./prompts-backup.json [--json]
```

### 3. 多引擎可见度监控、历史与报告

```bash
# 执行一轮监控（单条 prompt×engine 失败记入 error 字段，不中断整轮）
ew geo run [--engine mimo] [--tag demo] [--json]

# 查看历史运行列表（ID / 时间 / 提及率 / SoV）
ew geo history [--limit 10] [--json]

# 查看单轮完整明细（原始回答、提及上下文、引用与情感）
ew geo show <runId> [--json]

# 生成单轮报告（省略 --run 默认取最新一轮并自动计算与上一轮的环比变化 ↑↓）
ew geo report [--run <runId>] [--format md|json] [--json]
```

### 4. GEO 内容审计与 AI 改写优化

```bash
# 对本地 Markdown 文档执行 10 项确定性 GEO 审计（0-100 分 + 逐项证据与建议）
ew geo audit docs/GEO-SPEC.md [--brand EasyWrite] [--json]

# 基于审计未通过项调用内置 AI 改写，保留原文标题层级与代码块
# 默认输出至 <file>.geo.md，也可通过 --out 自定义输出路径
ew geo optimize article.md [--out article.geo.md] [--brand EasyWrite] [--json]
```

## GEO 内容审计检查清单（10 项 / 满分 100 分）

评级标准：`≥85` 为 **A**，`≥70` 为 **B**，`≥50` 为 **C**，`<50` 为 **D**。

| ID | 检查项 | 权重 | 通过标准（本地确定性启发式） |
| :--- | :--- | :---: | :--- |
| `s1` | 数据与统计密度 | 12 | 正文中包含 ≥3 处具体数字、百分比或统计数据 |
| `s2` | 引用与来源 | 12 | 含 ≥1 个外部链接或明确的「来源/参考资料」出处标注 |
| `s3` | 结构化标题 | 10 | 唯一 H1、标题层级不跳级、含 ≥1 个疑问式/FAQ 小标题 |
| `s4` | 实体定义清晰 | 12 | 品牌或产品首次出现附近有清晰定义句式（"是/指/提供"等） |
| `s5` | 可引用性 | 10 | 包含简洁结论句、摘要引用块、要点列表或对比表格 |
| `s6` | 时效信号 | 8 | 包含年份（4 位年份）、更新时间或版本号（如 `v1.6.0`）之一 |
| `s7` | 作者与权威（E-E-A-T） | 8 | 含作者署名、Frontmatter `author` 或「关于作者/团队」说明 |
| `s8` | 语义维度覆盖 | 12 | 完整覆盖 `what` / `why` / `how` 全部 3 个语义维度 |
| `s9` | 术语一致性 | 8 | 核心品牌/专有名词拼写前后一致，无大小写或连字符漂移 |
| `s10` | 机器可读性 | 8 | Markdown 洁净：无原始 HTML 垃圾标签、代码块闭合完整、无裸 URL 堆砌 |

## JSON 输出 Schema 样例

所有 `--json` 命令统一返回标准信封 `{ ok, command, data, meta }`；失败时退出码为 `1`，`stderr` 输出错误原因与可执行修复建议，`stdout` 输出 `{ ok: false, command, error, suggestion, timestamp }`。

以下 Schema 样例中 `prompt`、`audit`、`report` 均直接取自本机工作空间真实落盘数据（`~/EasyWriteWorkspace/geo/`）；`optimize` 段落标注为字段结构参考。

### 1. `ew geo prompt list --json`（真实工作空间样例）

```json
{
  "ok": true,
  "command": "geo.prompt.list",
  "data": [
    {
      "id": "prm_mxc3pzdi_85dbb9",
      "text": "EasyWrite 是什么？有什么功能？",
      "tags": ["demo"],
      "enabled": true,
      "createdAt": "2026-12-06T17:14:32.406Z"
    }
  ],
  "meta": {
    "workspaceDir": "/Users/cyuhao/EasyWriteWorkspace",
    "timestamp": "2026-12-06T17:36:54.593Z"
  }
}
```

### 2. `ew geo audit docs/GEO-SPEC.md --json`（真实执行输出）

```json
{
  "ok": true,
  "command": "geo.audit",
  "data": {
    "file": "docs/GEO-SPEC.md",
    "score": 70,
    "grade": "B",
    "checks": [
      {
        "id": "s1",
        "title": "数据与统计密度",
        "passed": true,
        "weight": 12,
        "evidence": "检测到 11 处量化数据：打分 0-100、≥3、≥1、≥1、≥3、满分 100",
        "suggestion": ""
      },
      {
        "id": "s2",
        "title": "引用与来源",
        "passed": false,
        "weight": 12,
        "evidence": "未检测到外部参考链接或明确的出处/来源标注",
        "suggestion": "建议添加至少 1 个权威外部参考链接（如官方文档、研究报告）或明确标注「来源/参考资料」。"
      },
      {
        "id": "s3",
        "title": "结构化标题",
        "passed": false,
        "weight": 10,
        "evidence": "共 12 个标题，未满足项：缺少疑问式/FAQ 小标题",
        "suggestion": "请修正标题结构：缺少疑问式/FAQ 小标题。建议保留唯一 H1、严格按 H1→H2→H3 递进，并增加至少 1 个疑问式小标题（如「## 什么是…？」或「## 常见问题 FAQ」）。"
      },
      {
        "id": "s4",
        "title": "实体定义清晰",
        "passed": true,
        "weight": 12,
        "evidence": "实体「EasyWrite」首次出现处包含定义句式：「> 目标：在 EasyWrite 现有能力基础上，新增对标主流 GEO 平台（Peec AI / Otterly / Profound / Scrunch / Rankscale 」",
        "suggestion": ""
      },
      {
        "id": "s5",
        "title": "可引用性",
        "passed": true,
        "weight": 10,
        "evidence": "具备 AI 摘引友好结构：要点列表（37 条）、结构化对比表格",
        "suggestion": ""
      },
      {
        "id": "s6",
        "title": "时效信号",
        "passed": true,
        "weight": 8,
        "evidence": "检测到时效信号：v1.6.0",
        "suggestion": ""
      },
      {
        "id": "s7",
        "title": "作者与权威（E-E-A-T）",
        "passed": false,
        "weight": 8,
        "evidence": "未检测到作者署名、作者简介或明确的出品/来源主体信息",
        "suggestion": "建议在文首增加作者署名（如「作者：XXX」）或在文末补充「关于作者 / 出品团队」说明，提升 E-E-A-T 可信度。"
      },
      {
        "id": "s8",
        "title": "语义维度覆盖",
        "passed": true,
        "weight": 12,
        "evidence": "已覆盖 3/3 个维度：what(「能力矩阵」)、why(「对标」)、how(「命令」)",
        "suggestion": ""
      },
      {
        "id": "s9",
        "title": "术语一致性",
        "passed": true,
        "weight": 8,
        "evidence": "核心术语「EasyWrite」在正文中出现 1 次，拼写前后一致",
        "suggestion": ""
      },
      {
        "id": "s10",
        "title": "机器可读性",
        "passed": true,
        "weight": 8,
        "evidence": "Markdown 格式规范洁净：无 HTML 垃圾标签、代码块闭合完整、无裸 URL 堆砌",
        "suggestion": ""
      }
    ]
  },
  "meta": {
    "workspaceDir": "/Users/cyuhao/EasyWriteWorkspace",
    "timestamp": "2026-12-06T17:36:54.846Z"
  }
}
```

### 3. `ew geo report --run run_mxc3w1u2_321917 --format json`（真实归档报告）

对应磁盘真实归档文件 `geo/reports/run_mxc3w1u2_321917.json`（`mimo` 引擎采集，环比上一轮失败记录 `run_mxc3r2w0_8a5caf`）：

```json
{
  "ok": true,
  "command": "geo.report",
  "data": {
    "runId": "run_mxc3w1u2_321917",
    "createdAt": "2026-12-06T17:19:15.530Z",
    "brand": "EasyWrite",
    "totalChecks": 1,
    "succeededChecks": 1,
    "failedChecks": 0,
    "mentionCount": 1,
    "mentionRatePct": 100,
    "primaryShareOfVoicePct": 100,
    "shareOfVoice": [
      {
        "brand": "EasyWrite",
        "isPrimary": true,
        "mentionCount": 1,
        "mentionRatePct": 100,
        "avgFirstPosition": 2,
        "shareOfVoicePct": 100
      }
    ],
    "engineBreakdown": [
      {
        "engineId": "mimo",
        "label": "小米 MiMo",
        "model": "mimo-v2.6-flash",
        "totalPrompts": 1,
        "succeededPrompts": 1,
        "failedPrompts": 0,
        "mentionCount": 1,
        "mentionRatePct": 100,
        "positiveCount": 1,
        "neutralCount": 0,
        "negativeCount": 0,
        "unknownCount": 0
      }
    ],
    "sentimentDistribution": {
      "positive": 1,
      "neutral": 0,
      "negative": 0,
      "unknown": 0,
      "positiveRatePct": 100,
      "neutralRatePct": 0,
      "negativeRatePct": 0
    },
    "topCitationDomains": [],
    "delta": {
      "previousRunId": "run_mxc3r2w0_8a5caf",
      "previousCreatedAt": "2026-12-06T17:15:23.617Z",
      "mentionRateDeltaPct": 100,
      "shareOfVoiceDeltaPct": 100,
      "positiveSentimentDeltaPct": 100,
      "citationsCountDelta": 0
    },
    "reportPath": "/Users/cyuhao/EasyWriteWorkspace/geo/reports/run_mxc3w1u2_321917.json"
  },
  "meta": {
    "workspaceDir": "/Users/cyuhao/EasyWriteWorkspace",
    "timestamp": "2026-12-06T17:36:54.772Z"
  }
}
```

### 4. `ew geo optimize <file> --json` Schema 结构参考

> 注：以下为 `geo.optimize` 返回体的字段结构定义（非实盘运行输出，实际调用需先配置可用内置 AI Key）。

```json
{
  "ok": true,
  "command": "geo.optimize",
  "data": {
    "inputFile": "<input.md>",
    "outputFile": "<input.geo.md>",
    "beforeScore": 0,
    "beforeGrade": "D",
    "afterScore": 100,
    "afterGrade": "A",
    "provider": "<provider-name>",
    "model": "<model-id>",
    "changes": [
      {
        "checkId": "s1",
        "title": "数据与统计密度",
        "status": "applied",
        "note": "<说明具体修改或保留原因>"
      }
    ]
  }
}
```

## 端到端实测演示（基于本机真实工作空间数据）

以下全部输出直接采自本机工作空间 `/Users/cyuhao/EasyWriteWorkspace/geo/` 中的真实记录（Prompt `prm_mxc3pzdi_85dbb9`：「EasyWrite 是什么？有什么功能？」）：

- **关于 `builtin` 引擎失败记录的真实说明**：工作空间默认 `builtin` 引擎指向 DeepSeek（`deepseek-chat`），因当时未配置 DeepSeek API Key，前两次执行（`run_mxc3q5qe_34711a`、`run_mxc3r2w0_8a5caf`）均按预期失败并返回退出码 `1`，错误原因已持久化到对应 `runs/*.json` 的 `error` 字段中。
- **真实成功采集记录**：随后通过 `ew geo config engine add --id mimo --type openai --base-url https://token-plan-cn.xiaomimimo.com/v1 --model mimo-v2.6-flash --api-key-env XIAOMI_API_KEY` 添加了小米 MiMo 引擎并运行 `ew geo run --engine mimo`，成功采集到 `run_mxc3w1u2_321917`（提及率 100%、SoV 100%、情感 `positive`、引用列表为空 `[]`，环比上一轮失败记录 `run_mxc3r2w0_8a5caf`）。

### 真实命令输出样例

#### 样例 1：`node packages/cli/dist/index.cjs geo history`

```text
RUN ID                     时间                      提及率    SoV       成功/总计  引擎
run_mxc3w1u2_321917        2026-12-06T17:19:15      100%      100%      1/1        mimo
run_mxc3r2w0_8a5caf        2026-12-06T17:15:23      0%        0%        0/1        builtin
run_mxc3q5qe_34711a        2026-12-06T17:14:40      0%        0%        0/1        builtin
```

#### 样例 2：`node packages/cli/dist/index.cjs geo show run_mxc3r2w0_8a5caf --json`（builtin 未配置 Key 失败记录）

```json
{
  "ok": true,
  "command": "geo.show",
  "data": {
    "id": "run_mxc3r2w0_8a5caf",
    "createdAt": "2026-12-06T17:15:23.617Z",
    "engineIds": ["builtin"],
    "engineSnapshots": [
      {
        "id": "builtin",
        "label": "EasyWrite 内置 AI",
        "type": "builtin",
        "baseUrl": "https://api.deepseek.com/v1",
        "model": "deepseek-chat",
        "hasApiKey": false
      }
    ],
    "brandSnapshot": {
      "name": "EasyWrite",
      "aliases": ["易写"],
      "domain": ""
    },
    "competitorsSnapshot": [],
    "prompts": [
      {
        "promptId": "prm_mxc3pzdi_85dbb9",
        "promptText": "EasyWrite 是什么？有什么功能？",
        "engineId": "builtin",
        "answer": "",
        "truncated": false,
        "mentions": [],
        "sentiment": "unknown",
        "citations": [],
        "competitorsMentioned": [],
        "error": "内置引擎（DeepSeek）尚未配置 API Key（请运行 ew config set --provider deepseek --api-key <KEY> 配置内置 AI，或使用 ew geo config engine add 添加其他可用引擎。）"
      }
    ]
  },
  "meta": {
    "workspaceDir": "/Users/cyuhao/EasyWriteWorkspace",
    "timestamp": "2026-12-06T17:36:54.734Z"
  }
}
```

#### 样例 3：`node packages/cli/dist/index.cjs geo show run_mxc3w1u2_321917 --json`（`mimo` 真实成功记录）

```json
{
  "ok": true,
  "command": "geo.show",
  "data": {
    "id": "run_mxc3w1u2_321917",
    "createdAt": "2026-12-06T17:19:15.530Z",
    "engineIds": ["mimo"],
    "engineSnapshots": [
      {
        "id": "mimo",
        "label": "小米 MiMo",
        "type": "openai",
        "baseUrl": "https://token-plan-cn.xiaomimimo.com/v1",
        "model": "mimo-v2.6-flash",
        "apiKeyEnv": "XIAOMI_API_KEY",
        "hasApiKey": true
      }
    ],
    "brandSnapshot": {
      "name": "EasyWrite",
      "aliases": ["易写"],
      "domain": ""
    },
    "competitorsSnapshot": [],
    "prompts": [
      {
        "promptId": "prm_mxc3pzdi_85dbb9",
        "promptText": "EasyWrite 是什么？有什么功能？",
        "engineId": "mimo",
        "answer": "# EasyWrite\n\n**EasyWrite** 是一款以“**无干扰、简单易用**”为核心理念的在线写作与文档创作工具，主要面向写作者、学生、内容创作者和办公用户，强调让写作过程简单直接，减少繁琐排版和功能干扰。\n\n## 主要功能\n\n| 功能 | 说明 |\n|------|------|\n| **简洁编辑器** | 提供清爽的写作界面，隐藏复杂工具栏，让用户专注于内容本身 |\n| **Markdown / 富文本支持** | 支持多种格式编写，写作与排版同步进行 |\n| **云同步与多端访问** | 文档自动保存到云端，可在浏览器等多端继续编辑 |\n| **AI 辅助写作** | 集成 AI 能力，支持续写、改写、润色、生成摘要等 |\n| **模板与素材库** | 提供常用文档模板，快速搭建文章、报告、笔记等结构 |\n| **协作与分享** | 支持文档分享、多人协作编辑 |\n| **导出功能** | 可将文档导出为 Word、PDF、Markdown 等常见格式 |\n\n## 适用场景\n\n- 📝 **日常写作**：博客、随笔、公众号文章\n- 📚 **学习笔记**：课堂记录、读书笔记、论文草稿\n- 💼 **办公文档**：报告、方案、会议纪要\n- 🤖 **AI 辅助创作**：利用 AI 快速生成或优化文本\n\n---\n\n> ⚠️ **提示**：目前市面上存在多款名为 \"EasyWrite\" 的产品（例如面向中文用户的小程序、面向英文用户的编辑工具等）。如果你指的是某一个**特定的 EasyWrite 产品**，可以补充一下使用平台（如微信小程序、网页、App）或官网地址，我可以给出更精确的功能说明。",
        "truncated": false,
        "mentions": [
          {
            "brand": "EasyWrite",
            "isPrimary": true,
            "firstPosition": 2,
            "context": "# EasyWrite **EasyWrite** 是一款以“**无干扰、简单易用**”为核心理念的在线写作与文档创作工具，主要面向..."
          }
        ],
        "sentiment": "positive",
        "citations": [],
        "competitorsMentioned": []
      }
    ]
  },
  "meta": {
    "workspaceDir": "/Users/cyuhao/EasyWriteWorkspace",
    "timestamp": "2026-12-06T17:36:54.702Z"
  }
}
```

#### 样例 4：`node packages/cli/dist/index.cjs geo report --run run_mxc3w1u2_321917 --format md`

```markdown
# GEO 可见度监控报告 — EasyWrite

- **Run ID**：`run_mxc3w1u2_321917`
- **采集时间**：2026-12-06T17:19:15.530Z
- **样本完成度**：1/1 成功
- **品牌提及率（Mention Rate）**：**100%**（1/1） · 环比 ↑ +100%
- **主品牌声量份额（Share of Voice）**：**100%** · 环比 ↑ +100%

## 1. 环比变化（对比上一轮 `run_mxc3r2w0_8a5caf`）

| 指标 | 环比变化 |
| :--- | :--- |
| 品牌提及率 | ↑ +100% |
| 主品牌 Share of Voice | ↑ +100% |
| 正面情感占比 | ↑ +100% |
| 引用来源总数 | → 0 条 |

## 2. 品牌与竞品 Share of Voice（SoV）

| 品牌 | 角色 | 提及次数 | 提及率 | SoV 份额 | 平均首次位置 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| EasyWrite | 主品牌 | 1 | 100% | 100% | 2 |

## 3. 分引擎明细

| 引擎 | 模型 | 成功/总数 | 提及次数 | 提及率 | 情感分布（正/中/负/未知） |
| :--- | :--- | :---: | :---: | :---: | :---: |
| 小米 MiMo (`mimo`) | `mimo-v2.6-flash` | 1/1 | 1 | 100% | 1/0/0/0 |

## 4. 情感分布（Sentiment）

| 情感倾向 | 次数 | 占比（已提及样本） |
| :--- | :---: | :---: |
| 正面 (positive) | 1 | 100% |
| 中性 (neutral) | 0 | 0% |
| 负面 (negative) | 0 | 0% |
| 未提及/未知 (unknown) | 0 | — |

## 5. 引用来源域名 Top（Citations）

_本轮回答中未检测到外部引用链接_
```

## 常见问题（FAQ）

### 单个引擎超时或限流会中断整轮 `geo run` 吗？

不会。每一条 `prompt × engine` 请求均独立捕获异常，失败原因经密钥脱敏后写入该条目的 `error` 字段并随本轮 `runs/<runId>.json` 一起持久化，其余引擎与 Prompt 继续正常执行；仅当整轮所有请求全部失败时 CLI 返回退出码 `1` 并在 `stderr` 输出修复建议。

### 为什么不直接把 API Key 存在命令行历史里？

为了避免敏感凭据泄露到终端历史、日志或 Git 仓库，EasyWrite GEO 推荐使用 `--api-key-env <ENV名>` 仅保存环境变量名称，并在运行时按需读取。同时所有输出、异常信息与快照都会经过脱敏处理，确保绝不输出 `apiKey`。

---

参考资料：[EasyWrite 项目主页](https://github.com/FortC/Easy-Write) · [GEO 功能规格](./GEO-SPEC.md)
