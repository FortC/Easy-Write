# EasyWrite（易写）— PC 端全能 AI 创作、项目仿真截图与多平台草稿分发平台

EasyWrite 是一款面向 **长篇网文作者（番茄小说 / 起点中文网）**、**技术博主（CSDN / 开源中国 / 知乎）** 与 **全平台自媒体创作者（微信公众号 / 小红书 / 抖音）** 打造的 PC 桌面端综合创作工作台，同时内置 **面向外部 AI Agent 友好的独立 CLI 工具（`easywrite` / `ew`）**。

---

## 核心特性

1. **精简 5 大工作区 + 多子代理云端二次审稿 + 内置多页签发布浏览器**
   - **精简易上手架构**：浓缩为 `总览`（含 3 步快速上手引导）、`创作工坊`（自媒体 / 多 Agent 派单 / 仿真截图 / 网文小说）、`发布工作台`（草稿库 + 内置多页签浏览器）、`排期复盘`、`设置` 5 大模块。
   - **多子代理并发写稿 + 云端 AI 二次审稿**：原生支持派出多个 **PicoClaw**、**Claude Code**、**OpenClaw**、**Codex CLI** 或内置并发 AI 1–6 路并行写稿；完稿自动触发云端 AI 二次审稿与静态安全清洗（自动清除 `C:\xxx`/`C://` 本地路径泄露与错误发布地址），出具审稿评分与修复清单。
   - **内置多页签发布 & 精准后台数据采集**：所有平台登录、草稿写入与点发布均在应用内置多页签 `<webview>` 完成，零外部弹窗；专项适配微信公众号（`token` 后台接口）与小红书（CDP XHR 拦截 + 创作者中心 API），支持一键采集或从当前可见页签直接抓取 100% 真实粉丝与阅读数据。

2. **网文小说工坊（番茄小说 / 起点中文网）**
   - AI 一键构建完整长篇架构：**世界观设定集（World Bible）**、**角色档案库**、**伏笔与回收追踪表**、**分卷与章节大纲**、**黄金三章蓝图**。
   - 按章节推进写作时自动注入「核心铁律 + 角色档案 + 前序章节摘要 + 待回收伏笔」，防止长篇吃设定与人物 OOC。
   - 实时平台节奏体检（字数进度、段均字数、对话占比、章末悬念钩子检测）、手机端网文阅读仿真预览、Zen 专注禅模式、整书 TXT 导出与作家草稿箱同步。

3. **自媒体矩阵工坊（6 大平台一稿多态）**
   - 支持 **读取 GitHub / 本地项目源码** 或 **输入一段灵感描述**，同步生成 **CSDN、开源中国（OSChina）、知乎、微信公众号、小红书、抖音** 专属风格内容。
   - **微信公众号**：内置 5 套精致 inline-CSS 排版主题，仿手机壳实时预览，一键复制带样式富文本或直连微信官方草稿箱 API（`cgi-bin/draft/add`）。
   - **小红书**：自动拆解 3:4 轮播图文卡片并一键渲染导出高清 PNG 套图。
   - **抖音**：结构化分镜脚本（黄金前 3 秒钩子、画面/项目演示指引、口播逐字稿、字幕、BGM 与总时长估算）。

4. **项目一键运行 & Chromium 仿真截图美化室**
   - 自动克隆 GitHub 仓库或扫描本地项目，识别技术栈（Vite / Next.js / React / Vue / Python / 静态 HTML 等）、启动命令、端口与推荐路由。
   - 内置沙箱运行器与 Chromium 无头捕手，支持桌面 / 笔电 / 手机多视口批量巡航截图，自动套用 **macOS 精致窗口边框、渐变背景与步骤编号**，并一键嵌入文章图文解说。

5. **8 大平台安全授权与草稿箱同步**
   - 每个平台使用独立持久化 Electron 会话分区（`persist:easywrite-*`），凭证仅存本机。
   - 严格遵循合规边界：**仅写入草稿箱、绝不自动公开发布、绝不绕过验证码或平台人机校验**。

6. **外部 Agent 友好型 CLI（`easywrite` / `ew`）**
   - 全命令支持 `--json` 标准信封与 `easywrite capabilities --json` 能力自发现；支持 `metrics summary/record`、`schedule list/add`、`notify feishu`、`geo` 全家桶以及通过本机 Bridge（`127.0.0.1:18932`）无缝调用桌面端截图与草稿箱能力。
   - Windows 安装包自带独立 `resources/cli/easywrite.cmd` 与 `ew.cmd`，无需额外安装 Node.js 即可供外部 AI Agent 直接调用。详见 [docs/AGENT_CLI_GUIDE.md](docs/AGENT_CLI_GUIDE.md)。

7. **GEO 生成式引擎优化（对标主流 GEO 平台的 AI 搜索可见度）**
   - **多引擎可见度监控**：`ew geo run` 按「追踪 Prompt × 引擎」采集 AI 回答，自动分析品牌提及（提及率 / 首次位置 / 上下文）、竞品 Share of Voice、情感倾向与引用来源域名，逐轮快照落盘可回溯（`ew geo history` / `ew geo show`）。
   - **10 项确定性 GEO 内容审计**：`ew geo audit` 对 Markdown 文档按数据密度、引用来源、结构化标题、实体定义、可引用性、时效信号、E-E-A-T 权威、语义覆盖、术语一致性、机器可读性打 0–100 分并给出逐项证据与改进建议；`ew geo optimize` 调用 AI 按未通过项定向改写并保留原文结构。
   - **可见度报告**：`ew geo report` 输出提及率、竞品 SoV、分引擎明细、情感分布、引用域名 Top 与环比变化，支持 Markdown / JSON 双格式。
   - **LLM 一等公民**：全部子命令支持 `--json` 稳定输出，引擎 API Key 通过 `--api-key-env` 环境变量绑定（绝不明文落盘），错误信息自带修复建议，外部大模型可全流程自助操作。详见 [docs/GEO.md](docs/GEO.md)。

---

## 安装

### 方式一：直接下载 Windows 安装包（推荐）

前往 [个人主页作品集](https://www.clblog.online/works/) 或 GitHub / Gitee Releases 下载最新 `EasyWrite-Setup-x.y.z.exe` 双击安装即可使用。

### 方式二：源码构建运行

需要 Node.js 20+ 与 pnpm 10+：

```bash
git clone https://github.com/FortC/Easy-Write.git
cd Easy-Write
pnpm install
pnpm build
```

---

## 使用说明

### 启动 PC 桌面端

```bash
# 直接启动编译后的桌面端
pnpm --filter @easywrite/desktop start

# 开发热重载模式
pnpm dev

# 打包 Windows NSIS 安装包与 win-unpacked 目录版
pnpm package:win
```

首次进入后，点击左侧 **「设置」** 填入任意主流模型 API Key（DeepSeek / OpenAI / 通义千问 / Kimi / 智谱 GLM / Claude / Ollama / 自定义 OpenAI 兼容网关）即可开启完整流式 AI 创作；未配置 Key 时也可使用内置离线模板体验全流程。

### CLI 与外部 Agent 接入

```bash
# 查看关于信息与版本
easywrite --about

# 输出机器可读的完整能力清单（推荐外部 Agent 首次调用）
easywrite capabilities --json

# 解析项目并生成多平台图文草稿
easywrite project analyze https://github.com/FortC/Easy-Write --json
easywrite generate article --project ./my-app --platforms csdn,zhihu,wechat,xiaohongshu --json

# 自动运行项目并截取 macOS 美化图（需桌面端在线）
easywrite project capture ./my-app --routes /,/dashboard --device desktop --frame macos --json

# 推送草稿至指定平台草稿箱（仅存草稿）
easywrite draft push <article-id> --to csdn,zhihu,oschina,wechat --json

# GEO：AI 搜索可见度监控、内容审计与报告（详见 docs/GEO.md）
easywrite geo init --json
easywrite geo prompt add "你的品牌是什么？" --tag demo --json
easywrite geo run --json
easywrite geo audit ./article.md --json
easywrite geo report --format json
```

---

## 许可证

本项目基于 [MIT License](LICENSE) 开源。

---

## 联系作者 / Contact

- **作者**：Caoyuhao
- **邮箱**：[1245507952@qq.com](mailto:1245507952@qq.com)
- **个人主页**：[https://www.clblog.online](https://www.clblog.online)
- **GitHub 仓库**：[https://github.com/FortC/Easy-Write](https://github.com/FortC/Easy-Write)
- **Gitee 镜像**：[https://gitee.com/caoyuhao97/Easy-Write](https://gitee.com/caoyuhao97/Easy-Write)
- **问题反馈**：[提交 GitHub Issue](https://github.com/FortC/Easy-Write/issues)
