#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import {
  adaptContentForPlatform,
  analyzeProject,
  generateId,
  generateNovelBlueprint,
  generateNovelChapterText,
  generatePlatformArticleVariant,
  PLATFORM_LIST,
  PLATFORMS,
  pushToWeChatOfficialDraft,
  renderMarkdownToWeChatHtml,
  sendFeishuCard,
  summarizeNovelChapter,
  WorkspaceStorage,
  type AIProviderPreset,
  type ArticleScreenshot,
  type ContentScheduleItem,
  type MediaArticle,
  type MediaPlatformVariant,
  type NovelPlatformStyle,
  type PlatformId,
  type ScheduleStatus,
} from '@easywrite/core';

interface GlobalOpts {
  json?: boolean;
  workspace?: string;
  bridgePort?: string;
}

function getStorage(opts: GlobalOpts): WorkspaceStorage {
  return new WorkspaceStorage(opts.workspace || process.env.EASYWRITE_WORKSPACE);
}

function getBridgeBaseUrl(storage: WorkspaceStorage, opts: GlobalOpts): string {
  const port = Number(opts.bridgePort || process.env.EASYWRITE_BRIDGE_PORT || storage.getSettings().bridgePort || 18932);
  return `http://127.0.0.1:${port}`;
}

async function callBridge<T>(
  storage: WorkspaceStorage,
  opts: GlobalOpts,
  endpoint: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown,
  timeoutMs?: number
): Promise<{ ok: boolean; data?: T; error?: string; offline?: boolean }> {
  const url = `${getBridgeBaseUrl(storage, opts)}${endpoint}`;
  const effectiveTimeout = timeoutMs ?? (endpoint === '/health' ? 1500 : 120_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);
  timer.unref?.();
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
    return json;
  } catch (err) {
    return {
      ok: false,
      offline: true,
      error: `无法连接 EasyWrite 桌面端本地 Bridge (${url})。请先启动 EasyWrite 桌面端以启用浏览器会话投递或 Chromium 仿真截图。（${
        err instanceof Error ? err.message : String(err)
      }）`,
    };
  } finally {
    clearTimeout(timer);
  }
}

function printResult(
  opts: GlobalOpts,
  command: string,
  storage: WorkspaceStorage,
  data: unknown,
  humanFormatter?: () => string
): void {
  if (opts.json) {
    process.stdout.write(
      JSON.stringify(
        {
          ok: true,
          command,
          data,
          meta: {
            workspaceDir: storage.workspaceDir,
            timestamp: new Date().toISOString(),
          },
        },
        null,
        2
      ) + '\n'
    );
  } else {
    process.stdout.write((humanFormatter ? humanFormatter() : JSON.stringify(data, null, 2)) + '\n');
  }
}

function printError(opts: GlobalOpts, command: string, error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (opts.json) {
    process.stdout.write(
      JSON.stringify(
        {
          ok: false,
          command,
          error: message,
          timestamp: new Date().toISOString(),
        },
        null,
        2
      ) + '\n'
    );
  } else {
    process.stderr.write(`Error [${command}]: ${message}\n`);
  }
  process.exit(1);
}

import pkg from '../package.json';

const CLI_VERSION = pkg.version || '1.0.0';

function getAboutInfo() {
  return {
    name: 'EasyWrite CLI (easywrite / ew)',
    version: CLI_VERSION,
    description: 'PC 端全能 AI 创作、项目仿真截图与多平台草稿分发 CLI（Agent 友好协议）',
    author: 'Caoyuhao',
    email: '1245507952@qq.com',
    homepage: 'https://www.clblog.online',
    github: 'https://github.com/FortC/Easy-Write',
    gitee: 'https://gitee.com/caoyuhao97/Easy-Write',
    issues: 'https://github.com/FortC/Easy-Write/issues',
    license: 'MIT',
  };
}

if (process.argv.includes('--about')) {
  const info = getAboutInfo();
  if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify({ ok: true, command: 'about', data: info }, null, 2) + '\n');
  } else {
    process.stdout.write(
      [
        `${info.name}  v${info.version}`,
        info.description,
        '',
        `作者：${info.author} <${info.email}>`,
        `主页：${info.homepage}`,
        `GitHub：${info.github}`,
        `Gitee：${info.gitee}`,
        `问题反馈：${info.issues}`,
        `许可证：${info.license}`,
      ].join('\n') + '\n'
    );
  }
  process.exit(0);
}

const program = new Command();

program
  .name('easywrite')
  .description('EasyWrite 易写 — 面向开发者与外部 AI Agent 的综合创作、项目仿真截图与多平台草稿箱 CLI')
  .version(CLI_VERSION)
  .option('--about', '输出关于 EasyWrite 与作者联系信息')
  .option('--json', '输出严格机器可读 JSON 信封（推荐外部 Agent 调用）', false)
  .option('--workspace <dir>', '指定工作空间目录（默认 ~/EasyWriteWorkspace）')
  .option('--bridge-port <port>', '指定桌面端本地 Bridge 端口（默认 18932）');

// ===== 1. Capabilities Manifest (Agent Self-Discovery) =====
program
  .command('capabilities')
  .description('输出供外部 AI Agent 自动发现的完整能力清单与命令协议')
  .action(async () => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const bridgeHealth = await callBridge(storage, opts, '/health', 'GET');
    const manifest = {
      name: 'easywrite',
      aliases: ['easywrite', 'ew'],
      version: CLI_VERSION,
      jsonFlag: '--json',
      bridge: {
        url: getBridgeBaseUrl(storage, opts),
        online: bridgeHealth.ok,
      },
      platforms: PLATFORM_LIST.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        contentFormat: p.contentFormat,
        supportsApi: p.supportsApi,
        supportsBrowserSession: p.supportsBrowserSession,
      })),
      commands: [
        'easywrite status --json',
        'easywrite bridge status --json',
        'easywrite auth status --json',
        'easywrite auth login <platform> --json',
        'easywrite project analyze <github-url-or-local-path> --json',
        'easywrite project list --json',
        'easywrite project capture <url-or-local-path> --routes /,/demo --device desktop --frame macos --json',
        'easywrite generate article --prompt <desc> [--project <id-or-path>] --platforms csdn,oschina,zhihu,wechat,xiaohongshu,douyin --json',
        'easywrite novel list --json',
        'easywrite novel create --genre <genre> --premise <desc> --platform fanqie|qidian --json',
        'easywrite novel show <novel-id> --json',
        'easywrite novel write <novel-id> --chapter <id|next> --action draft|continue|expand|polish|conflict_boost --json',
        'easywrite novel export <novel-id> --json',
        'easywrite draft list --json',
        'easywrite draft show <id> --platform <platform> --json',
        'easywrite draft push <id> --to csdn,zhihu,oschina,wechat,fanqie,qidian,xiaohongshu,douyin --json',
        'easywrite xhs export <article-id> --json',
        'easywrite metrics summary --json',
        'easywrite metrics sync [--platform <id>] --json',
        'easywrite metrics record --platform <id> --followers <n> --views <n> --engagement <pct> --json',
        'easywrite schedule list / add --title <t> --date <iso> --platforms csdn,zhihu --json',
        'easywrite swarm profiles / missions / dispatch --topic <t> --platforms csdn,zhihu,wechat [--engine picoclaw|claude|builtin_ai] --json',
        'easywrite notify feishu [--title <t>] --json',
      ],
      safetyPolicy: '草稿推送仅执行保存草稿动作，绝不自动公开发布，绝不绕过平台人机校验。',
    };
    printResult(opts, 'capabilities', storage, manifest, () => {
      return [
        `EasyWrite CLI v${manifest.version} (Bridge: ${manifest.bridge.online ? 'ONLINE' : 'OFFLINE'} @ ${manifest.bridge.url})`,
        `支持平台 (${manifest.platforms.length}): ${manifest.platforms.map((p) => `${p.id}(${p.name})`).join(', ')}`,
        '',
        '核心命令（均支持 --json）：',
        ...manifest.commands.map((c) => `  - ${c}`),
      ].join('\n');
    });
  });

// ===== 2. Workspace Status =====
program
  .command('status')
  .description('查看当前工作空间概览统计与桌面 Bridge 状态')
  .action(async () => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const overview = storage.getOverview();
    const bridge = await callBridge(storage, opts, '/health', 'GET');
    const data = { overview, bridgeOnline: bridge.ok, workspaceDir: storage.workspaceDir };
    printResult(opts, 'status', storage, data, () =>
      [
        `工作空间：${storage.workspaceDir}`,
        `桌面 Bridge：${bridge.ok ? '在线' : '未启动'}`,
        `网文作品：${overview.novelsCount} 部（${overview.chaptersCount} 章 / ${overview.totalNovelWords} 字）`,
        `自媒体稿件：${overview.articlesCount} 篇 | 已分析项目：${overview.projectsCount} 个 | 截图：${overview.screenshotsCount} 张`,
        `已连接平台：${overview.connectedPlatformsCount}/8 | 累计草稿同步：${overview.syncedDraftsCount} 次`,
      ].join('\n')
    );
  });

// ===== 3. Bridge =====
const bridgeCmd = program.command('bridge').description('检查桌面端本地 Agent Bridge 连接');
bridgeCmd
  .command('status')
  .description('检查桌面端 Bridge 是否在线')
  .action(async () => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const res = await callBridge(storage, opts, '/health', 'GET');
    printResult(
      opts,
      'bridge.status',
      storage,
      { online: res.ok, url: getBridgeBaseUrl(storage, opts), detail: res },
      () =>
        res.ok
          ? `EasyWrite Bridge 在线：${getBridgeBaseUrl(storage, opts)}`
          : `EasyWrite Bridge 未启动（${getBridgeBaseUrl(storage, opts)}）`
    );
  });

// ===== 4. Auth =====
const authCmd = program.command('auth').description('管理 8 大平台登录态授权');
authCmd
  .command('status')
  .description('查看全部平台的授权与草稿箱连接状态')
  .action(async () => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const bridge = await callBridge(storage, opts, '/api/accounts', 'GET');
    const accounts = bridge.ok && bridge.data ? bridge.data : storage.listAccounts();
    printResult(opts, 'auth.status', storage, accounts, () => {
      const list = accounts as ReturnType<WorkspaceStorage['listAccounts']>;
      return list
        .map((a) => `[${a.status.padEnd(14)}] ${a.platform.padEnd(12)} ${PLATFORMS[a.platform].name} — ${a.note || ''}`)
        .join('\n');
    });
  });

authCmd
  .command('login <platform>')
  .description('通过桌面端打开指定平台的官方安全登录窗口')
  .action(async (platform: string) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    if (!(platform in PLATFORMS)) {
      printError(opts, 'auth.login', `不支持的平台：${platform}，可选：${Object.keys(PLATFORMS).join(', ')}`);
    }
    const res = await callBridge(storage, opts, `/api/accounts/${platform}/login`, 'POST');
    if (!res.ok) printError(opts, 'auth.login', res.error);
    printResult(opts, 'auth.login', storage, res.data, () => `已打开 ${PLATFORMS[platform as PlatformId].name} 官方登录窗口`);
  });

// ===== 5. Project Analysis & Live Capture =====
const projectCmd = program.command('project').description('GitHub / 本地项目源码解析、沙箱运行与仿真截图');

projectCmd
  .command('analyze <input>')
  .description('克隆或扫描 GitHub 仓库/本地项目目录，提取技术栈、架构摘要与推荐路由')
  .action(async (input: string) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    try {
      const settings = storage.getSettings();
      const snapshot = await analyzeProject({
        input,
        reposBaseDir: storage.getReposDir(),
        githubToken: settings.githubToken || undefined,
      });
      storage.saveProject(snapshot);
      printResult(opts, 'project.analyze', storage, snapshot, () =>
        [
          `项目解析完成：${snapshot.name} (${snapshot.id})`,
          `框架类型：${snapshot.framework}`,
          `技术栈：${snapshot.techStack.join(', ') || '通用'}`,
          `启动命令：${snapshot.detectedRunCommand} (端口 ${snapshot.detectedPort})`,
          `推荐路由：${snapshot.suggestedRoutes.join(', ')}`,
          `本地路径：${snapshot.localPath}`,
        ].join('\n')
      );
    } catch (err) {
      printError(opts, 'project.analyze', err);
    }
  });

projectCmd
  .command('list')
  .description('列出已分析的项目快照')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const list = storage.listProjects();
    printResult(opts, 'project.list', storage, list, () =>
      list.length === 0
        ? '暂无已分析的项目'
        : list.map((p) => `${p.id}  ${p.name}  [${p.framework}]  ${p.repoUrl || p.localPath}`).join('\n')
    );
  });

projectCmd
  .command('capture <target>')
  .description('运行本地项目或访问 URL，通过桌面端 Chromium 截取并自动套用精美窗口框')
  .option('--routes <routes>', '逗号分隔的路由列表，如 /,/dashboard', '/')
  .option('--device <device>', '仿真视口：desktop | laptop | mobile', 'desktop')
  .option('--frame <frame>', '美化框风格：macos | browser | minimal | none', 'macos')
  .option('--command <cmd>', '若目标为本地目录，可覆盖启动命令')
  .option('--port <port>', '若目标为本地目录，可覆盖端口')
  .option('--bucket <name>', '截图保存子目录名称', 'cli-capture')
  .action(async (target: string, cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    try {
      let baseUrl = target;
      let startedRunner = false;
      if (!/^https?:\/\//i.test(target)) {
        const localDir = path.resolve(target);
        const snap = await analyzeProject({
          input: localDir,
          reposBaseDir: storage.getReposDir(),
          githubToken: storage.getSettings().githubToken || undefined,
        });
        const runRes = await callBridge<{ url: string }>(storage, opts, '/api/project/run', 'POST', {
          projectPath: snap.localPath,
          command: cmdOpts.command || snap.detectedRunCommand,
          port: cmdOpts.port ? Number(cmdOpts.port) : snap.detectedPort,
        });
        if (!runRes.ok || !runRes.data?.url) {
          printError(opts, 'project.capture', runRes.error || '启动项目失败');
        }
        baseUrl = runRes.data.url;
        startedRunner = true;
      }

      const routeSpecs = (cmdOpts.routes || '/')
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean)
        .map((route, idx) => ({ route, label: idx === 0 ? '主界面演示' : `路由 ${route}`, waitMs: 900 }));

      const capRes = await callBridge<ArticleScreenshot[]>(
        storage,
        opts,
        '/api/project/capture',
        'POST',
        {
          baseUrl,
          routes: routeSpecs,
          device: cmdOpts.device || 'desktop',
          frameStyle: cmdOpts.frame || 'macos',
          bucket: cmdOpts.bucket || 'cli-capture',
        }
      );

      if (startedRunner) {
        await callBridge(storage, opts, '/api/project/stop', 'POST');
      }

      if (!capRes.ok) printError(opts, 'project.capture', capRes.error);
      printResult(opts, 'project.capture', storage, capRes.data, () => {
        const shots = capRes.data || [];
        return shots.map((s) => `✓ [${s.route}] ${s.styledPath || s.rawPath} (${s.width}x${s.height})`).join('\n');
      });
    } catch (err) {
      printError(opts, 'project.capture', err);
    }
  });

// ===== 6. Multi-Platform Article Generation =====
const genCmd = program.command('generate').description('基于 GitHub/本地项目或描述生成多平台文章草稿');

genCmd
  .command('article')
  .description('生成多平台自媒体文章并写入本地工作空间')
  .option('--prompt <text>', '文章主题或描述', '')
  .option('--project <ref>', '项目快照 ID、本地目录或 GitHub URL')
  .option('--platforms <list>', '逗号分隔的目标平台', 'csdn,oschina,zhihu,wechat,xiaohongshu,douyin')
  .option('--screenshots <files>', '逗号分隔的本地截图路径，将自动嵌入图文说明')
  .option('--theme <themeId>', '微信公众号排版主题 ID', 'editorial-indigo')
  .action(async (cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    try {
      const settings = storage.getSettings();
      let projectSnap = null;
      if (cmdOpts.project) {
        projectSnap = storage.getProject(cmdOpts.project);
        if (!projectSnap) {
          projectSnap = await analyzeProject({
            input: cmdOpts.project,
            reposBaseDir: storage.getReposDir(),
            githubToken: settings.githubToken || undefined,
          });
          storage.saveProject(projectSnap);
        }
      }

      const screenshots: ArticleScreenshot[] = (cmdOpts.screenshots || '')
        .split(',')
        .map((f) => f.trim())
        .filter((f) => f && fs.existsSync(f))
        .map((filePath, idx) => ({
          id: generateId('shot'),
          route: '/',
          label: path.basename(filePath, path.extname(filePath)) || `演示画面 ${idx + 1}`,
          caption: `项目实测界面截图 ${idx + 1}`,
          device: 'desktop',
          frameStyle: 'macos',
          rawPath: path.resolve(filePath),
          styledPath: path.resolve(filePath),
          width: 1440,
          height: 900,
          createdAt: new Date().toISOString(),
        }));

      const platforms = (cmdOpts.platforms || 'csdn')
        .split(',')
        .map((p) => p.trim() as PlatformId)
        .filter((p) => p in PLATFORMS);

      if (platforms.length === 0) {
        printError(opts, 'generate.article', '未指定有效的目标平台');
      }

      const variants: Partial<Record<PlatformId, MediaPlatformVariant>> = {};
      let firstContent = '';
      let mainTitle = cmdOpts.prompt?.slice(0, 36) || projectSnap?.name || '新建文章';
      let usedFallback = false;

      for (const p of platforms) {
        const res = await generatePlatformArticleVariant(settings, {
          platform: p,
          prompt: cmdOpts.prompt || `深入解析 ${projectSnap?.name || '目标项目'} 的核心设计与实战效果`,
          project: projectSnap,
          screenshots,
          baseContent: firstContent || undefined,
          wechatThemeId: cmdOpts.theme || 'editorial-indigo',
        });
        variants[p] = res.variant;
        usedFallback = usedFallback || res.usedFallback;
        if (!firstContent) {
          firstContent = res.variant.content;
          mainTitle = res.variant.title;
        }
      }

      const now = new Date().toISOString();
      const article: MediaArticle = {
        id: generateId('art'),
        title: mainTitle,
        sourceType: projectSnap ? (projectSnap.sourceType === 'github' ? 'github' : 'local-project') : 'prompt',
        sourceRef: projectSnap?.repoUrl || projectSnap?.localPath || cmdOpts.prompt || 'cli',
        prompt: cmdOpts.prompt || '',
        projectSnapshotId: projectSnap?.id,
        screenshots,
        baseContent: firstContent,
        variants,
        createdAt: now,
        updatedAt: now,
      };
      const saved = storage.saveArticle(article);
      printResult(
        opts,
        'generate.article',
        storage,
        {
          articleId: saved.id,
          title: saved.title,
          platforms: Object.keys(saved.variants),
          screenshotsCount: saved.screenshots.length,
          usedFallback,
          variants: Object.fromEntries(
            Object.entries(saved.variants).map(([k, v]) => [k, { title: v?.title, tags: v?.tags }])
          ),
        },
        () =>
          [
            `已生成多平台稿件：${saved.id}`,
            `主标题：${saved.title}`,
            `包含平台：${Object.keys(saved.variants).join(', ')}`,
            `附带截图：${saved.screenshots.length} 张`,
            `下一步同步草稿：easywrite draft push ${saved.id} --to ${Object.keys(saved.variants).join(',')}`,
          ].join('\n')
      );
    } catch (err) {
      printError(opts, 'generate.article', err);
    }
  });

// ===== 7. Novel Studio Commands =====
const novelCmd = program.command('novel').description('网文小说架构管理与章节推进（番茄 / 起点）');

novelCmd
  .command('list')
  .description('列出全部小说作品')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const novels = storage.listNovels().map((n) => ({
      id: n.id,
      title: n.title,
      genre: n.genre,
      targetPlatform: n.targetPlatform,
      worldRulesCount: n.worldRules.length,
      charactersCount: n.characters.length,
      chaptersCount: n.chapters.length,
      totalWords: n.chapters.reduce((s, c) => s + (c.wordCount || 0), 0),
    }));
    printResult(opts, 'novel.list', storage, novels, () =>
      novels.map((n) => `${n.id}  《${n.title}》 [${n.targetPlatform}] ${n.chaptersCount}章 / ${n.totalWords}字`).join('\n')
    );
  });

novelCmd
  .command('create')
  .description('AI 一键构建完整小说世界观、角色库、伏笔与章节大纲')
  .requiredOption('--premise <text>', '一句话核心脑洞/故事主线')
  .option('--title <title>', '暂定书名')
  .option('--genre <genre>', '题材类型', '东方玄幻')
  .option('--platform <style>', '目标平台：fanqie | qidian | general', 'fanqie')
  .action(async (cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    try {
      const res = await generateNovelBlueprint(storage.getSettings(), {
        title: cmdOpts.title,
        genre: cmdOpts.genre,
        targetPlatform: (cmdOpts.platform as NovelPlatformStyle) || 'fanqie',
        premise: cmdOpts.premise,
      });
      const saved = storage.saveNovel(res.novel);
      printResult(opts, 'novel.create', storage, { novel: saved, usedFallback: res.usedFallback }, () =>
        `已创建小说《${saved.title}》(${saved.id})：${saved.worldRules.length}条世界观 / ${saved.characters.length}角色 / ${saved.chapters.length}章大纲`
      );
    } catch (err) {
      printError(opts, 'novel.create', err);
    }
  });

novelCmd
  .command('show <novelId>')
  .description('查看小说完整世界观、角色、伏笔与章节目录')
  .action((novelId: string) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const novel = storage.getNovel(novelId);
    if (!novel) printError(opts, 'novel.show', `未找到小说：${novelId}`);
    printResult(opts, 'novel.show', storage, novel, () =>
      [
        `《${novel.title}》 (${novel.targetPlatform} / ${novel.genre})`,
        `简介：${novel.blurb}`,
        `世界观规则 (${novel.worldRules.length})：${novel.worldRules.map((r) => r.title).join('、')}`,
        `角色档案 (${novel.characters.length})：${novel.characters.map((c) => `${c.name}(${c.role})`).join('、')}`,
        `章节列表：`,
        ...novel.chapters.map((c) => `  - ${c.id}  ${c.title} (${c.wordCount}字)`),
      ].join('\n')
    );
  });

novelCmd
  .command('write <novelId>')
  .description('按世界观与前情摘要上下文推进写作指定章节')
  .option('--chapter <idOrNext>', '章节 ID 或 next（自动选取下一未成稿章节）', 'next')
  .option('--action <action>', 'draft | continue | expand | polish | conflict_boost', 'draft')
  .option('--instruction <text>', '作者额外写作指令')
  .option('--summarize', '写作完成后自动提炼本章摘要与钩子', false)
  .action(async (novelId: string, cmdOpts: { chapter: string; action: string; instruction?: string; summarize?: boolean }) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const novel = storage.getNovel(novelId);
    if (!novel) printError(opts, 'novel.write', `未找到小说：${novelId}`);
    const chapter =
      cmdOpts.chapter === 'next'
        ? novel.chapters.find((c) => c.wordCount < 100) || novel.chapters[novel.chapters.length - 1]
        : novel.chapters.find((c) => c.id === cmdOpts.chapter);
    if (!chapter) printError(opts, 'novel.write', `未找到目标章节：${cmdOpts.chapter}`);

    try {
      const res = await generateNovelChapterText(
        storage.getSettings(),
        novel,
        chapter,
        cmdOpts.action as 'draft' | 'continue' | 'expand' | 'polish' | 'conflict_boost',
        cmdOpts.instruction
      );
      const nextContent =
        cmdOpts.action === 'continue' && chapter.content
          ? `${chapter.content}\n\n${res.content}`
          : res.content;

      let summary = chapter.summary;
      let hook = chapter.hook;
      if (cmdOpts.summarize) {
        const sumRes = await summarizeNovelChapter(storage.getSettings(), novel, {
          ...chapter,
          content: nextContent,
        });
        summary = sumRes.summary;
        hook = sumRes.hook;
      }

      const updatedNovel = storage.saveNovel({
        ...novel,
        chapters: novel.chapters.map((c) =>
          c.id === chapter.id
            ? { ...c, content: nextContent, summary, hook, status: 'draft', updatedAt: new Date().toISOString() }
            : c
        ),
      });
      const updatedChapter = updatedNovel.chapters.find((c) => c.id === chapter.id)!;

      printResult(
        opts,
        'novel.write',
        storage,
        {
          novelId: novel.id,
          chapterId: updatedChapter.id,
          title: updatedChapter.title,
          wordCount: updatedChapter.wordCount,
          summary: updatedChapter.summary,
          usedFallback: res.usedFallback,
        },
        () => `已更新《${novel.title}》${updatedChapter.title}（当前 ${updatedChapter.wordCount} 字）`
      );
    } catch (err) {
      printError(opts, 'novel.write', err);
    }
  });

novelCmd
  .command('export <novelId>')
  .description('导出整本小说为 TXT 文件')
  .action((novelId: string) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    try {
      const res = storage.exportNovelToTxt(novelId);
      printResult(opts, 'novel.export', storage, res, () => `导出成功：${res.filePath}（共 ${res.totalWords} 字）`);
    } catch (err) {
      printError(opts, 'novel.export', err);
    }
  });

// ===== 8. Drafts & Multi-Platform Push =====
const draftCmd = program.command('draft').description('管理本地草稿并一键推送至各大平台草稿箱');

draftCmd
  .command('list')
  .description('列出全部可推送的自媒体稿件与小说章节')
  .option('--type <type>', 'all | article | novel', 'all')
  .action((cmdOpts: { type: string }) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const articles =
      cmdOpts.type === 'novel'
        ? []
        : storage.listArticles().map((a) => ({
            type: 'media_article',
            id: a.id,
            title: a.title,
            platforms: Object.keys(a.variants),
            screenshotsCount: a.screenshots.length,
            updatedAt: a.updatedAt,
          }));
    const novels =
      cmdOpts.type === 'article'
        ? []
        : storage.listNovels().flatMap((n) =>
            n.chapters.map((c) => ({
              type: 'novel_chapter',
              id: n.id,
              chapterId: c.id,
              title: `《${n.title}》 ${c.title}`,
              platforms: [n.targetPlatform === 'qidian' ? 'qidian' : 'fanqie'],
              wordCount: c.wordCount,
              updatedAt: c.updatedAt,
            }))
          );
    const combined = [...articles, ...novels];
    printResult(opts, 'draft.list', storage, combined, () =>
      combined
        .map((item) =>
          item.type === 'media_article'
            ? `[文章] ${item.id}  ${item.title}  (${item.platforms.join(',')})`
            : `[小说] ${item.id}::${'chapterId' in item ? item.chapterId : ''}  ${item.title}`
        )
        .join('\n')
    );
  });

draftCmd
  .command('show <id>')
  .description('读取指定稿件的适配内容（Markdown / 微信 HTML / 小红书卡片 / 抖音分镜）')
  .option('--platform <platform>', '目标平台 ID', 'csdn')
  .action((id: string, cmdOpts: { platform: string }) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const article = storage.getArticle(id);
    if (!article) printError(opts, 'draft.show', `未找到文章：${id}`);
    const p = cmdOpts.platform as PlatformId;
    const variant = article.variants[p];
    if (!variant) printError(opts, 'draft.show', `该文章暂无 ${p} 平台版本`);
    const adapted = adaptContentForPlatform(variant.content, p, {
      title: variant.title,
      tags: variant.tags,
      wechatThemeId: variant.wechatThemeId,
    });
    printResult(opts, 'draft.show', storage, { ...variant, adapted }, () =>
      `# ${variant.title}\n\n${adapted.formatted}`
    );
  });

draftCmd
  .command('push <id>')
  .description('将文章或小说章节安全同步至指定平台草稿箱（仅存草稿，不自动发布）')
  .requiredOption('--to <platforms>', '逗号分隔的目标平台，如 csdn,zhihu,oschina,wechat')
  .option('--chapter <chapterId>', '推送小说时指定章节 ID')
  .action(async (id: string, cmdOpts: { to: string; chapter?: string }) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const platforms = cmdOpts.to
      .split(',')
      .map((s) => s.trim() as PlatformId)
      .filter((p) => p in PLATFORMS);

    if (platforms.length === 0) {
      printError(opts, 'draft.push', `无效的目标平台列表：${cmdOpts.to}`);
    }

    const article = storage.getArticle(id);
    const novel = article ? null : storage.getNovel(id);
    if (!article && !novel) {
      printError(opts, 'draft.push', `未找到文章或小说 ID：${id}`);
    }

    const results: unknown[] = [];
    const settings = storage.getSettings();

    for (const platform of platforms) {
      let title = '';
      let content = '';
      let htmlContent: string | undefined;
      let summary = '';
      let tags: string[] = [];
      let coverImagePath: string | undefined;
      let targetType: 'media_article' | 'novel_chapter' = 'media_article';
      let subId: string | undefined;

      if (article) {
        const variant = article.variants[platform];
        title = variant?.title || article.title;
        content = variant?.content || article.baseContent;
        summary = variant?.summary || article.title;
        tags = variant?.tags || [];
        coverImagePath =
          variant?.coverImagePath ||
          article.screenshots[0]?.styledPath ||
          article.screenshots[0]?.rawPath;
        htmlContent =
          platform === 'wechat'
            ? variant?.htmlContent || renderMarkdownToWeChatHtml(content, variant?.wechatThemeId)
            : undefined;
        subId = platform;
      } else if (novel) {
        targetType = 'novel_chapter';
        const ch = cmdOpts.chapter
          ? novel.chapters.find((c) => c.id === cmdOpts.chapter)
          : novel.chapters[novel.chapters.length - 1];
        if (!ch) {
          results.push({ platform, ok: false, error: '未找到指定章节' });
          continue;
        }
        title = ch.title;
        content = ch.content;
        subId = ch.id;
      }

      // Direct headless WeChat Official API if configured with cover image
      if (platform === 'wechat' && settings.wechatApi.appId && settings.wechatApi.appSecret && coverImagePath) {
        try {
          const wxRes = await pushToWeChatOfficialDraft({
            config: settings.wechatApi,
            title,
            digest: summary || title,
            htmlContent: htmlContent || renderMarkdownToWeChatHtml(content),
            coverImagePath,
          });
          const msg = `已通过微信公众号官方 API 存入草稿箱（media_id: ${wxRes.mediaId}）`;
          storage.recordDraftSync({
            targetType,
            targetId: id,
            subId,
            platform,
            title,
            content,
            htmlContent,
            summary,
            tags,
            coverImagePath,
            status: 'success',
            draftUrl: PLATFORMS.wechat.draftBoxUrl,
            message: msg,
          });
          results.push({
            platform,
            ok: true,
            mode: 'official_api',
            mediaId: wxRes.mediaId,
            message: msg,
          });
          continue;
        } catch (err) {
          results.push({
            platform,
            ok: false,
            mode: 'official_api',
            error: err instanceof Error ? err.message : String(err),
          });
          continue;
        }
      }

      // Route browser-session draft delivery via Desktop Bridge
      const bridgeRes = await callBridge(storage, opts, '/api/draft/push', 'POST', {
        targetType,
        targetId: id,
        subId,
        platform,
        title,
        content,
        htmlContent,
        summary,
        tags,
        coverImagePath,
        keepWindowOpen: true,
      });

      if (bridgeRes.ok) {
        results.push({ platform, ok: true, mode: 'desktop_bridge', record: bridgeRes.data });
      } else {
        results.push({ platform, ok: false, mode: 'desktop_bridge', error: bridgeRes.error });
      }
    }

    printResult(opts, 'draft.push', storage, results, () =>
      (results as Array<{ platform: string; ok: boolean; message?: string; error?: string; record?: { message?: string } }>)
        .map((r) => `[${r.ok ? 'OK' : 'ERR'}] ${r.platform}: ${r.record?.message || r.message || r.error}`)
        .join('\n')
    );
  });

// ===== 9. Xiaohongshu Card Export =====
const xhsCmd = program.command('xhs').description('小红书图文卡片工具');
xhsCmd
  .command('export <articleId>')
  .description('将文章的小红书 3:4 轮播卡片渲染导出为高清 PNG')
  .action(async (articleId: string) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const article = storage.getArticle(articleId);
    if (!article) printError(opts, 'xhs.export', `未找到文章：${articleId}`);
    const slides = article.variants.xiaohongshu?.xhsSlides || [];
    if (slides.length === 0) printError(opts, 'xhs.export', '该文章暂无小红书卡片数据');
    const res = await callBridge(storage, opts, '/api/xhs/export', 'POST', {
      slides,
      bucket: `xhs_${article.id}`,
    });
    if (!res.ok) printError(opts, 'xhs.export', res.error);
    printResult(opts, 'xhs.export', storage, res.data);
  });

// ===== 10. Config =====
const configCmd = program.command('config').description('读取或更新 AI 模型与工作空间配置');
configCmd
  .command('get')
  .description('查看当前生效配置（API Key 自动脱敏）')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const s = storage.getSettings();
    const masked = {
      ...s,
      githubToken: s.githubToken ? '***configured***' : '',
      wechatApi: { ...s.wechatApi, appSecret: s.wechatApi.appSecret ? '***configured***' : '' },
      providers: Object.fromEntries(
        Object.entries(s.providers).map(([k, v]) => [
          k,
          { ...v, apiKey: v.apiKey ? `${v.apiKey.slice(0, 4)}***` : '' },
        ])
      ),
    };
    printResult(opts, 'config.get', storage, masked);
  });

configCmd
  .command('set')
  .description('配置当前启用的 AI 模型提供商、API Key 或网关')
  .option('--provider <preset>', 'deepseek | openai | qwen | kimi | glm | anthropic | ollama | custom')
  .option('--api-key <key>', 'API Key')
  .option('--base-url <url>', 'API Base URL')
  .option('--model <model>', '模型名称')
  .action((cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const current = storage.getSettings();
    const preset = (cmdOpts.provider as AIProviderPreset) || current.activeProvider;
    const prevCfg = current.providers[preset];
    if (!prevCfg) printError(opts, 'config.set', `不支持的提供商：${preset}`);
    const updated = storage.saveSettings({
      activeProvider: preset,
      providers: {
        ...current.providers,
        [preset]: {
          ...prevCfg,
          ...(cmdOpts.apiKey !== undefined ? { apiKey: cmdOpts.apiKey } : {}),
          ...(cmdOpts.baseUrl !== undefined ? { apiBaseUrl: cmdOpts.baseUrl } : {}),
          ...(cmdOpts.model !== undefined ? { model: cmdOpts.model } : {}),
        },
      },
    });
    printResult(opts, 'config.set', storage, {
      activeProvider: updated.activeProvider,
      model: updated.providers[preset].model,
      apiBaseUrl: updated.providers[preset].apiBaseUrl,
    });
  });

// ===== 11. Metrics, Schedule & Feishu Notification (Maitian-inspired) =====
const metricsCmd = program.command('metrics').description('数据大屏指标查询与平台数据上报（支持外部 Agent 自动回填）');

metricsCmd
  .command('summary')
  .description('获取大屏完整统计、自动洞察与 8 平台快照')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const bundle = storage.getDashboardBundle();
    printResult(opts, 'metrics.summary', storage, bundle, () =>
      [
        `累计产出：${bundle.totals.totalWords.toLocaleString()} 字（今日 +${bundle.totals.wordsToday}）`,
        `全平台粉丝：${bundle.totals.totalFollowers.toLocaleString()}（近 7 天 +${bundle.totals.followers7d}）`,
        `总曝光：${bundle.totals.totalViews.toLocaleString()} · 平均互动率 ${bundle.totals.avgEngagementPct}%`,
        ...bundle.insights.map((i) => `  [${i.tag}] ${i.text}`),
      ].join('\n')
    );
  });

metricsCmd
  .command('record')
  .description('上报/更新某平台粉丝、曝光与互动率，大屏实时更新')
  .requiredOption('--platform <platform>', '平台 ID')
  .option('--followers <n>', '当前粉丝数')
  .option('--delta-today <n>', '今日涨粉')
  .option('--delta-7d <n>', '近 7 天涨粉')
  .option('--views <n>', '总阅读/播放量')
  .option('--engagement <pct>', '互动率百分比，如 6.5')
  .action((cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const p = cmdOpts.platform as PlatformId;
    if (!(p in PLATFORMS)) printError(opts, 'metrics.record', `无效平台：${p}`);
    const patch: Record<string, number> = {};
    if (cmdOpts.followers !== undefined) patch.followers = Number(cmdOpts.followers);
    if (cmdOpts.deltaToday !== undefined) patch.followersDeltaToday = Number(cmdOpts.deltaToday);
    if (cmdOpts.delta7d !== undefined) patch.followersDelta7d = Number(cmdOpts.delta7d);
    if (cmdOpts.views !== undefined) patch.totalViews = Number(cmdOpts.views);
    if (cmdOpts.engagement !== undefined) patch.engagementRatePct = Number(cmdOpts.engagement);
    const updated = storage.updatePlatformStats(p, { ...patch, dataSource: 'cli' });
    printResult(opts, 'metrics.record', storage, updated.find((x) => x.platform === p));
  });

metricsCmd
  .command('sync')
  .description('通过桌面端持久化登录会话自动采集已授权平台的真实粉丝与曝光数据（需桌面端在线）')
  .option('--platform <platform>', '仅同步单个平台，省略则同步全部已授权平台')
  .action(async (cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const res = await callBridge(storage, opts, '/api/metrics/sync', 'POST', {
      platform: cmdOpts.platform || undefined,
    });
    if (!res.ok) printError(opts, 'metrics.sync', res.error || '桌面端未在线');
    printResult(opts, 'metrics.sync', storage, res.data);
  });

// ===== 12. Multi-Agent Swarm Dispatch (PicoClaw / Claude / OpenClaw / Built-in AI) =====
const swarmCmd = program
  .command('swarm')
  .description('派出多个子代理 Agent（如 PicoClaw / Claude Code / 内置并发 AI）并行写稿并自动存草稿');

swarmCmd
  .command('profiles')
  .description('列出当前配置的子代理写手配置')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const profiles = storage.listAgentProfiles();
    printResult(opts, 'swarm.profiles', storage, profiles, () =>
      profiles.map((p) => `[${p.engine}] ${p.name} (${p.platforms.join(',')})`).join('\n')
    );
  });

swarmCmd
  .command('dispatch')
  .description('派出多个子代理并行写多平台文章并自动同步草稿箱（需桌面端在线）')
  .requiredOption('--topic <topic>', '文章主题、要求或 GitHub 仓库地址')
  .option('--platforms <list>', '目标平台列表', 'csdn,zhihu,wechat')
  .option('--engine <engine>', '指定子代理引擎（picoclaw | claude | openclaw | codex | builtin_ai）')
  .option('--no-auto-push', '仅本地存档，不自动推送草稿箱')
  .option('--fallback', '外部 CLI 未安装时自动回退内置并发 AI', false)
  .action(async (cmdOpts: Record<string, unknown>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const platforms = String(cmdOpts.platforms || 'csdn,zhihu,wechat')
      .split(',')
      .map((s) => s.trim() as PlatformId)
      .filter((p) => p in PLATFORMS);
    const res = await callBridge(storage, opts, '/api/swarm/dispatch', 'POST', {
      topic: String(cmdOpts.topic || ''),
      platforms,
      dispatchMode: cmdOpts.engine ? 'engine' : 'auto',
      preferredEngine: cmdOpts.engine ? String(cmdOpts.engine) : undefined,
      autoPushDraft: cmdOpts.autoPush !== false,
      fallbackToBuiltinAi: Boolean(cmdOpts.fallback),
    });
    if (!res.ok) printError(opts, 'swarm.dispatch', res.error || '派单失败（请确保桌面端正在运行）');
    printResult(opts, 'swarm.dispatch', storage, res.data);
  });

swarmCmd
  .command('missions')
  .description('查看子代理派单任务与完成状态')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const missions = storage.listSwarmMissions();
    printResult(opts, 'swarm.missions', storage, missions, () =>
      missions
        .map((m) => `[${m.status}] ${m.id}  ${m.topic.slice(0, 32)} (${m.tasks.length} 子代理)`)
        .join('\n')
    );
  });

const scheduleCmd = program.command('schedule').description('内容分发排期日历管理');

scheduleCmd
  .command('list')
  .description('列出全部分发排期')
  .action(() => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const list = storage.listSchedules();
    printResult(opts, 'schedule.list', storage, list, () =>
      list.map((s) => `[${s.status}] ${s.scheduledAt.slice(0, 16)}  ${s.title} (${s.platforms.join(',')})`).join('\n')
    );
  });

scheduleCmd
  .command('add')
  .description('新增一条分发排期到日历')
  .requiredOption('--title <title>', '排期标题')
  .requiredOption('--date <iso>', '计划发布时间，如 2026-12-05T18:00:00+08:00')
  .option('--platforms <list>', '逗号分隔的目标平台', 'csdn,zhihu,wechat')
  .option('--status <status>', 'planned | awaiting_publish | draft_synced | published', 'planned')
  .option('--note <note>', '备注', '')
  .action((cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    const now = new Date().toISOString();
    const item: ContentScheduleItem = {
      id: generateId('sch'),
      title: cmdOpts.title,
      targetType: 'media_article',
      targetId: 'manual',
      platforms: cmdOpts.platforms
        .split(',')
        .map((s) => s.trim() as PlatformId)
        .filter((p) => p in PLATFORMS),
      scheduledAt: cmdOpts.date,
      status: (cmdOpts.status as ScheduleStatus) || 'planned',
      note: cmdOpts.note || '',
      createdAt: now,
      updatedAt: now,
    };
    const saved = storage.saveSchedule(item);
    printResult(opts, 'schedule.add', storage, saved);
  });

const notifyCmd = program.command('notify').description('飞书卡片等消息播报');
notifyCmd
  .command('feishu')
  .description('向已配置的飞书群机器人发送数据日报卡片')
  .option('--title <title>', '卡片标题', 'EasyWrite 易写 · 创作与全平台数据日报')
  .option('--webhook <url>', '可选覆盖飞书 Webhook 地址')
  .action(async (cmdOpts: Record<string, string>) => {
    const opts = program.opts<GlobalOpts>();
    const storage = getStorage(opts);
    try {
      const settings = storage.getSettings();
      const bundle = storage.getDashboardBundle();
      const res = await sendFeishuCard({
        webhookUrl: cmdOpts.webhook || settings.feishuWebhookUrl || '',
        title: cmdOpts.title,
        markdownLines: [
          `**累计产出**：${bundle.totals.totalWords.toLocaleString()} 字（今日 +${bundle.totals.wordsToday}）`,
          `**全平台粉丝**：${bundle.totals.totalFollowers.toLocaleString()}（近 7 天 +${bundle.totals.followers7d}）`,
          ...bundle.insights.map((i) => `• **[${i.tag}]** ${i.text}`),
        ],
      });
      printResult(opts, 'notify.feishu', storage, res);
    } catch (err) {
      printError(opts, 'notify.feishu', err);
    }
  });

program.parseAsync(process.argv).catch((err) => {
  printError(program.opts<GlobalOpts>(), 'cli', err);
});
