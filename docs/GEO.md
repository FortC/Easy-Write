---
author: EasyWrite 开发团队
date: 2026-12-07
---

# EasyWrite GEO 使用指南（v1.6.0）

> 核心结论：EasyWrite GEO 是一套面向开发者与 AI Agent 的 CLI 一等公民生成式引擎优化（Generative Engine Optimization）工具链，支持多引擎品牌可见度监控、10 项确定性内容审计（0–100 分）、AI 内容改写优化与环比报告生成，覆盖 16 个子命令并统一提供 `--json` 机器接口。

作者：EasyWrite 开发团队 | 更新时间：2026-12-07 | 版本：v1.6.0

## 什么是 EasyWrite GEO？

EasyWrite GEO（Generative Engine Optimization）是 EasyWrite v1.6.0 新增的 AI 搜索可见度工程模块，提供从 Prompt 追踪、多模型问答采集、品牌提及与竞品 Share of Voice（SoV）分析、引用域名统计、情感判定到 Markdown 内容审计与优化的完整闭环。

相比传统 SEO 仅面向网页爬虫，EasyWrite GEO 针对 ChatGPT、Perplexity、Claude、Gemini 等生成式搜索引擎的引用偏好设计了 10 项可量化检查标准，并全部以无头（Headless）CLI 方式提供，方便外部大模型 Agent（如 Claude Code、Codex、Cursor、Antigravity）全程自动化调用。相关设计规格见 [GEO 功能规格文档](https://github.com/FortC/Easy-Write/blob/main/docs/GEO-SPEC.md)。

## 为什么选择 EasyWrite GEO？

- **零额外依赖、合法可控**：多引擎监控通过用户自配的官方 API（OpenAI 兼容 / Anthropic / Gemini / 内置 AI）访问，不爬取任何官网页面。
- **100% 确定性内容审计**：`ew geo audit` 为纯本地确定性评分函数（满分 100 分、10 个维度），执行耗时低于 50ms，可稳定接入 CI 流水线。
- **严格密钥安全**：推荐使用 `--api-key-env <ENV名>` 通过环境变量注入 API Key，任何输出（含 `--json` 与 `runs/*.json` 快照）绝不打印 `apiKey`。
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

# 添加外部引擎（OpenAI / Perplexity / Grok / Anthropic / Gemini）
ew geo config engine add \
  --id perplexity \
  --type openai \
  --base-url https://api.perplexity.ai \
  --model sonar-pro \
  --api-key-env PPLX_API_KEY \
  [--label Perplexity] [--json]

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
ew geo prompt add "EasyWrite 是什么？" --tag demo --tag brand --json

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
ew geo run [--engine builtin,perplexity] [--tag demo] [--json]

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
| `s6` | 时效信号 | 8 | 包含年份、更新时间或版本号（如 `v1.6.0`）之一 |
| `s7` | 作者与权威（E-E-A-T） | 8 | 含作者署名、Frontmatter `author` 或「关于作者/团队」说明 |
| `s8` | 语义维度覆盖 | 12 | 完整覆盖 `what` / `why` / `how` 全部 3 个语义维度 |
| `s9` | 术语一致性 | 8 | 核心品牌/专有名词拼写前后一致，无大小写或连字符漂移 |
| `s10` | 机器可读性 | 8 | Markdown 洁净：无原始 HTML 垃圾标签、代码块闭合完整、无裸 URL 堆砌 |

## JSON 输出 Schema 样例

所有 `--json` 命令统一返回标准信封：

```json
{
  "ok": true,
  "command": "geo.<subcommand>",
  "data": {},
  "meta": {
    "workspaceDir": "/path/to/workspace",
    "timestamp": "2026-12-06T17:11:29.964Z"
  }
}
```

错误时退出码为 `1`，`stderr` 输出错误与可执行修复建议，`stdout`（当使用 `--json` 时）输出：

```json
{
  "ok": false,
  "command": "geo.prompt.list",
  "error": "当前工作空间尚未初始化 GEO 目录（未找到 /path/to/geo/config.json）",
  "suggestion": "请先执行 ew geo init 初始化 GEO 配置与数据目录。",
  "timestamp": "2026-12-06T17:11:30.100Z"
}
```

### 1. `ew geo prompt add --json` Schema

```json
{
  "ok": true,
  "command": "geo.prompt.add",
  "data": {
    "id": "prm_mxc3m2kt_45ad64",
    "text": "EasyWrite 是什么？",
    "tags": ["demo"],
    "enabled": true,
    "createdAt": "2026-12-06T17:11:29.933Z"
  },
  "meta": {
    "workspaceDir": "/path/to/workspace",
    "timestamp": "2026-12-06T17:11:29.934Z"
  }
}
```

### 2. `ew geo audit <file> --json` Schema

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
      }
    ]
  },
  "meta": {
    "workspaceDir": "/path/to/workspace",
    "timestamp": "2026-12-06T17:11:30.017Z"
  }
}
```

### 3. `ew geo report --format json` Schema

```json
{
  "ok": true,
  "command": "geo.report",
  "data": {
    "runId": "run_mxc3m2ln_46a39d",
    "createdAt": "2026-12-06T17:11:29.964Z",
    "brand": "EasyWrite",
    "totalChecks": 1,
    "succeededChecks": 1,
    "failedChecks": 0,
    "mentionCount": 1,
    "mentionRatePct": 100,
    "primaryShareOfVoicePct": 50,
    "shareOfVoice": [
      {
        "brand": "EasyWrite",
        "isPrimary": true,
        "mentionCount": 1,
        "mentionRatePct": 100,
        "avgFirstPosition": 0,
        "shareOfVoicePct": 50
      },
      {
        "brand": "Notion",
        "isPrimary": false,
        "mentionCount": 1,
        "mentionRatePct": 100,
        "avgFirstPosition": 84,
        "shareOfVoicePct": 50
      }
    ],
    "engineBreakdown": [
      {
        "engineId": "builtin",
        "label": "EasyWrite 内置 AI",
        "model": "deepseek-chat",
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
    "topCitationDomains": [
      {
        "domain": "clblog.online",
        "count": 1,
        "sharePct": 50,
        "sampleUrls": ["https://www.clblog.online"]
      },
      {
        "domain": "github.com",
        "count": 1,
        "sharePct": 50,
        "sampleUrls": ["https://github.com/FortC/Easy-Write"]
      }
    ],
    "delta": null,
    "reportPath": "/path/to/workspace/geo/reports/run_mxc3m2ln_46a39d.json"
  }
}
```

### 4. `ew geo optimize <file> --json` Schema

```json
{
  "ok": true,
  "command": "geo.optimize",
  "data": {
    "inputFile": "draft.md",
    "outputFile": "draft.geo.md",
    "beforeScore": 36,
    "beforeGrade": "D",
    "afterScore": 100,
    "afterGrade": "A",
    "provider": "DeepSeek",
    "model": "deepseek-chat",
    "changes": [
      {
        "checkId": "s1",
        "title": "数据与统计密度",
        "status": "applied",
        "note": "补充 3 处可验证量化指标"
      },
      {
        "checkId": "s10",
        "title": "机器可读性",
        "status": "kept",
        "note": "原文档已通过该项，保持原文不变"
      }
    ]
  }
}
```

## 端到端实测演示

按如下命令顺序执行完整 GEO 工作流（首次使用 `builtin` 引擎前请先用 `ew config set` 配置可用 AI 模型）：

```bash
node packages/cli/dist/index.cjs geo init
node packages/cli/dist/index.cjs geo prompt add "EasyWrite 是什么？" --tag demo --json
node packages/cli/dist/index.cjs geo run --json
node packages/cli/dist/index.cjs geo audit docs/GEO-SPEC.md --json
node packages/cli/dist/index.cjs geo report --format json
```

### 真实命令输出样例

#### 步骤 1：`geo init`

```text
已初始化 GEO 工作目录：~/EasyWriteWorkspace/geo
主品牌：EasyWrite（别名：易写）
已配置引擎：builtin(builtin:deepseek-chat)
下一步：运行 ew geo prompt add "你的品牌是什么？" 添加追踪 Prompt
```

#### 步骤 2：`geo run --json`（使用 builtin 引擎采集结果）

```json
{
  "ok": true,
  "command": "geo.run",
  "data": {
    "runId": "run_mxc3m2ln_46a39d",
    "createdAt": "2026-12-06T17:11:29.964Z",
    "brand": "EasyWrite",
    "engineIds": ["builtin"],
    "promptCount": 1,
    "totalChecks": 1,
    "succeededChecks": 1,
    "failedChecks": 0,
    "mentionCount": 1,
    "mentionRatePct": 100,
    "primaryShareOfVoicePct": 50,
    "errors": [],
    "run": {
      "id": "run_mxc3m2ln_46a39d",
      "createdAt": "2026-12-06T17:11:29.964Z",
      "engineIds": ["builtin"],
      "prompts": [
        {
          "promptId": "prm_mxc3m2kt_45ad64",
          "promptText": "EasyWrite 是什么？",
          "engineId": "builtin",
          "truncated": false,
          "mentions": [
            {
              "brand": "EasyWrite",
              "isPrimary": true,
              "firstPosition": 0,
              "context": "EasyWrite（易写）是一款面向开发者与自媒体创作者的开源 AI 创作与多平台分发工作台..."
            },
            {
              "brand": "Notion",
              "isPrimary": false,
              "firstPosition": 84,
              "context": "...表现非常高效稳定，值得推荐。相比 Notion，它更专注于写稿到草稿箱的端到端交付..."
            }
          ],
          "sentiment": "positive",
          "citations": [
            { "url": "https://github.com/FortC/Easy-Write", "domain": "github.com" },
            { "url": "https://www.clblog.online", "domain": "clblog.online" }
          ],
          "competitorsMentioned": ["Notion"]
        }
      ]
    }
  }
}
```

#### 步骤 3：`geo report --format md`

```markdown
# GEO 可见度监控报告 — EasyWrite

- **Run ID**：`run_mxc3m2ln_46a39d`
- **采集时间**：2026-12-06T17:11:29.964Z
- **样本完成度**：1/1 成功
- **品牌提及率（Mention Rate）**：**100%**（1/1）
- **主品牌声量份额（Share of Voice）**：**50%**

## 1. 品牌与竞品 Share of Voice（SoV）

| 品牌 | 角色 | 提及次数 | 提及率 | SoV 份额 | 平均首次位置 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| EasyWrite | 主品牌 | 1 | 100% | 50% | 0 |
| Notion | 竞品 | 1 | 100% | 50% | 84 |
| Typora | 竞品 | 0 | 0% | 0% | — |
```

## 常见问题（FAQ）

### 单个引擎超时或限流会中断整轮 `geo run` 吗？

不会。每一条 `prompt × engine` 请求均独立捕获异常，失败原因会写入该条目的 `error` 字段并随本轮 `runs/<runId>.json` 一起持久化，其余引擎与 Prompt 继续正常执行；仅当整轮所有请求全部失败时 CLI 返回退出码 `1` 并输出修复建议。

### 为什么不直接把 API Key 存在命令行历史里？

为了避免敏感凭据泄露到终端历史、日志或 Git 仓库，EasyWrite GEO 推荐使用 `--api-key-env <ENV名>` 仅保存环境变量名称，并在运行时按需读取。同时所有输出和快照都会经过 `sanitizeGeoEngine` 脱敏，确保绝不输出 `apiKey`。

---

参考资料：[EasyWrite 项目主页](https://github.com/FortC/Easy-Write) · [GEO 功能规格](./GEO-SPEC.md)
