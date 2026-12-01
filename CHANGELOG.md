# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-01

### Added
- **网文小说工坊（番茄小说 / 起点中文网）**：支持 AI 一键构建完整世界观设定集（World Bible）、角色档案库、伏笔追踪表、分卷与章节大纲、黄金三章蓝图；写章节时自动注入设定与前情摘要，提供平台节奏体检、手机阅读仿真预览、Zen 禅模式、TXT 导出与作家后台草稿箱同步。
- **自媒体矩阵工坊（6 大主流平台一稿多态）**：支持按描述灵感或读取 GitHub / 本地项目源码同步生成 CSDN、开源中国（OSChina）、知乎、微信公众号、小红书、抖音专属稿件；内置 5 套微信 inline-CSS 主题手机预览、小红书 3:4 图文轮播卡片高清 PNG 导出与抖音分镜口播脚本。
- **项目沙箱运行与 Chromium 仿真截图美化室**：自动扫描目录树、技术栈、启动命令与路由，内置静态托管与进程运行器，支持桌面/笔电/手机多视口批量巡航截图，自动套用 macOS 精致窗口边框与渐变底纹并一键插入文章配图。
- **8 大平台安全授权与草稿箱同步**：独立持久化 Electron 会话分区（仅保存草稿、不自动发布、不绕过平台人机校验），同时支持微信公众号官方草稿箱 API（`cgi-bin/draft/add`）与自定义 Webhook。
- **外部 Agent 友好型 CLI（`easywrite` / `ew`）**：全命令支持 `--json` 机器可读信封与 `capabilities --json` 能力清单自发现，通过本机 `127.0.0.1:18932` Bridge 调用桌面端截图引擎与授权会话；安装包内置独立 `cli/easywrite.cmd` 与 `cli/ew.cmd`。
- **桌面端与 CLI「关于 / 联系作者」模块**：内置关于面板、运行期版本号读取及 `easywrite --about` 指令。
