# EasyWrite CLI & 外部 AI Agent 接入指南

`easywrite`（别名 `ew`）专为终端用户与外部 AI Agent（如 Claude Code、Cursor、Antigravity、Codex、OpenClaw 等自动化工作流）设计。

## 1. 机器可读协议约定

所有命令均可附加 `--json` 参数，统一输出标准信封：

```json
{
  "ok": true,
  "command": "generate.article",
  "data": { "...": "..." },
  "meta": {
    "workspaceDir": "C:\\Users\\YourName\\EasyWriteWorkspace",
    "timestamp": "2026-12-01T12:00:00.000Z"
  }
}
```

当需要调用桌面端 Chromium 仿真截图、小红书 3:4 套图渲染或浏览器会话草稿投递时，CLI 会自动通过本机 `http://127.0.0.1:18932` 连接运行中的 EasyWrite 桌面端 Bridge；纯本地工作空间读写、GitHub 项目分析、AI 文本生成、小说章节推进与微信公众号官方草稿箱 API 则支持完全无头（Headless）独立运行。

## 2. 常用 Agent 工作流命令

```bash
# 0. Agent 自动发现全部能力与支持平台
easywrite capabilities --json

# 1. 检查桌面 Bridge 与 8 大平台授权状态
easywrite bridge status --json
easywrite auth status --json

# 2. 解析 GitHub 项目或本地目录
easywrite project analyze https://github.com/owner/repo --json
easywrite project analyze E:\my-projects\demo-app --json

# 3. 启动项目并批量截取带 macOS 窗口美化框的高清图（需运行桌面端）
easywrite project capture E:\my-projects\demo-app --routes /,/dashboard --device desktop --frame macos --json

# 4. 带着截图与源码分析结果，一键生成 6 大平台专属草稿
easywrite generate article \
  --project E:\my-projects\demo-app \
  --screenshots "C:\path\to\styled_1.png,C:\path\to\styled_2.png" \
  --platforms csdn,oschina,zhihu,wechat,xiaohongshu,douyin \
  --json

# 5. 一键同步草稿至指定平台草稿箱（仅存草稿，不自动发布）
easywrite draft push <article-id> --to csdn,zhihu,oschina,wechat --json

# 6. 导出小红书 3:4 高清卡片 PNG
easywrite xhs export <article-id> --json

# 7. 网文小说长篇架构与章节推进
easywrite novel create --platform fanqie --genre 都市脑洞 --premise "你的核心脑洞" --json
easywrite novel write <novel-id> --chapter next --action draft --summarize --json
easywrite draft push <novel-id> --chapter <chapter-id> --to fanqie --json
```
