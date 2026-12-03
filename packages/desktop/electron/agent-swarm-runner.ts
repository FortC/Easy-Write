import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeProject,
  buildDouyinScriptFromMarkdown,
  buildXhsSlidesFromMarkdown,
  countChineseWords,
  generateId,
  generatePlatformArticleVariant,
  PLATFORMS,
  renderMarkdownToWeChatHtml,
  reviewArticleWithCloudAI,
  sendFeishuCard,
  type AgentEngineStatus,
  type AgentEngineType,
  type AgentWorkerProfile,
  type MediaArticle,
  type MediaPlatformVariant,
  type PlatformId,
  type ProjectSnapshot,
  type SwarmMission,
  type SwarmSubTask,
  type WorkspaceStorage,
} from '@easywrite/core';
import type { PlatformConnectorManager } from './platform-connector';

export interface DispatchSwarmInput {
  topic: string;
  publicRepoUrl?: string;
  platforms: PlatformId[];
  projectSnapshotId?: string;
  dispatchMode: 'auto' | 'engine' | 'profile';
  preferredEngine?: AgentEngineType;
  workerProfileId?: string;
  autoPushDraft?: boolean;
  enableCloudReview?: boolean;
  notifyFeishu?: boolean;
  fallbackToBuiltinAi?: boolean;
  maxConcurrency?: number;
}

const ENGINE_CATALOG: Array<{
  engine: AgentEngineType;
  label: string;
  defaultCommand: string;
  installHint: string;
}> = [
  {
    engine: 'picoclaw',
    label: 'PicoClaw (Sipeed 轻量级 Agent)',
    defaultCommand: 'picoclaw',
    installHint: '前往 https://github.com/sipeed/picoclaw 下载二进制或执行 picoclaw onboard 初始化',
  },
  {
    engine: 'openclaw',
    label: 'OpenClaw CLI Agent',
    defaultCommand: 'openclaw',
    installHint: '安装 OpenClaw CLI 并配置 PATH 后即可自动识别',
  },
  {
    engine: 'claude',
    label: 'Claude Code CLI',
    defaultCommand: 'claude',
    installHint: 'npm i -g @anthropic-ai/claude-code',
  },
  {
    engine: 'codex',
    label: 'OpenAI Codex CLI',
    defaultCommand: 'codex',
    installHint: 'npm i -g @openai/codex',
  },
  {
    engine: 'gemini',
    label: 'Gemini CLI',
    defaultCommand: 'gemini',
    installHint: 'npm i -g @google/gemini-cli',
  },
  {
    engine: 'builtin_ai',
    label: 'EasyWrite 内置并发 AI 子代理',
    defaultCommand: 'builtin_ai',
    installHint: '零外部依赖，直接使用设置页配置的大模型（DeepSeek / OpenAI / 通义 / Kimi 等）多开并发写作',
  },
];

function resolveExecutable(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return null;
  if (trimmed === 'builtin_ai') return 'builtin_ai';

  // Direct absolute/relative path check
  if (fs.existsSync(trimmed)) return path.resolve(trimmed);

  const isWin = process.platform === 'win32';
  const locator = isWin ? 'where.exe' : 'which';
  try {
    const res = spawnSync(locator, [trimmed], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
    });
    if (res.status === 0 && res.stdout) {
      const candidates = res.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      // Prefer .exe / .cmd over .ps1 on Windows so spawn works cleanly
      const preferred =
        candidates.find((c) => /\.(exe|cmd|bat)$/i.test(c)) || candidates[0];
      if (preferred && fs.existsSync(preferred)) return preferred;
    }
  } catch {
    // ignore
  }

  // Common extra directories (Go bin, npm global, Cargo, local bin)
  const home = os.homedir();
  const extraDirs = [
    path.join(home, 'go', 'bin'),
    path.join(home, '.local', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, '.picoclaw', 'bin'),
    path.join(process.env.APPDATA || '', 'npm'),
  ].filter(Boolean);

  const exts = isWin ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of extraDirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${trimmed}${ext}`);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function buildSubagentPrompt(params: {
  platform: PlatformId;
  topic: string;
  systemPrompt: string;
  project?: ProjectSnapshot | null;
}): string {
  const meta = PLATFORMS[params.platform];
  const [minW, maxW] = meta.recommendedWordRange;
  const projectBlock = params.project
    ? `\n\n【关联项目参考资料】\n- 项目名：${params.project.name}\n- 技术栈：${params.project.techStack.join(', ')}\n- 架构概述：${params.project.architectureSummary}\n- 核心亮点：${params.project.highlights.join('；')}\n- README 节选：\n${params.project.readmeExcerpt.slice(0, 1200)}\n`
    : '';

  return [
    params.systemPrompt,
    '',
    `你的任务是为【${meta.name}】平台独立撰写一篇可直接发布的高质量中文原创稿件。`,
    `平台内容风格要求：${meta.description}`,
    `建议字数范围：${minW}-${maxW} 字。`,
    '',
    `【核心选题 / 要求】`,
    params.topic,
    projectBlock,
    '【严格输出格式与合规要求】',
    '1. 第一行必须是文章标题，格式为：`# 吸引人的平台爆款标题`',
    '2. 第二行给出 3-5 个标签，格式为：`标签：标签1, 标签2, 标签3`',
    '3. 空一行后直接输出完整 Markdown 正文（结构清晰、带小标题、干货细节充足；不要输出任何“好的我来帮你写”之类的客套话）。',
    '4. 严禁把本机磁盘目录路径（如 C:\\xxx、C://xxx、D:/xxx、file:///）或 localhost 写进文章正文或误写为「发布地址/项目地址/下载链接」；若无公开链接请用“项目根目录”等通用表述。',
  ].join('\n');
}

function parseGeneratedArticleOutput(
  rawText: string,
  platform: PlatformId,
  fallbackTitle: string
): MediaPlatformVariant {
  const cleaned = rawText
    .replace(/\u001b\[[0-9;]*m/g, '') // strip ANSI escape codes from CLI tools
    .trim();

  const lines = cleaned.split(/\r?\n/);
  let title = fallbackTitle;
  let tags: string[] = [PLATFORMS[platform].shortName, 'AI创作', '干货'];
  const bodyLines: string[] = [];
  let foundTitle = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!foundTitle && /^#\s+(.+)/.test(trimmed)) {
      title = trimmed.replace(/^#\s+/, '').trim();
      foundTitle = true;
      continue;
    }
    if (bodyLines.length < 3 && /^(?:标签|Tags?)[:：]\s*(.+)/i.test(trimmed)) {
      const m = trimmed.match(/^(?:标签|Tags?)[:：]\s*(.+)/i);
      if (m) {
        const parsedTags = m[1]
          .split(/[,，、#\s]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 6);
        if (parsedTags.length > 0) tags = parsedTags;
      }
      continue;
    }
    bodyLines.push(line);
  }

  const content = bodyLines.join('\n').trim() || cleaned;
  const plainSummary = content
    .replace(/[#*`>\-\[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  const variant: MediaPlatformVariant = {
    platform,
    title,
    summary: plainSummary,
    tags,
    content,
    status: 'ready',
  };

  if (platform === 'wechat') {
    variant.wechatThemeId = 'editorial-indigo';
    variant.htmlContent = renderMarkdownToWeChatHtml(content, 'editorial-indigo');
  } else if (platform === 'xiaohongshu') {
    variant.xhsSlides = buildXhsSlidesFromMarkdown(title, content, []);
  } else if (platform === 'douyin') {
    variant.douyinScript = buildDouyinScriptFromMarkdown(title, content, []);
  }

  return variant;
}

function splitArgsTemplate(template: string, promptValue: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  let quoteChar = '';
  for (let i = 0; i < template.length; i++) {
    const ch = template[i];
    if (inQuotes) {
      if (ch === quoteChar) {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      inQuotes = true;
      quoteChar = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        result.push(current.replace(/\{prompt\}/g, promptValue));
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    result.push(current.replace(/\{prompt\}/g, promptValue));
  }
  return result;
}

/**
 * 多子代理并行创作调度器（Agent Swarm）：
 * 支持派出多个 PicoClaw / OpenClaw / Claude Code / Codex / Gemini CLI / 内置并发 AI 子代理，
 * 并行完成各平台文章编写 -> 自动汇总归档 -> 自动推送已授权平台草稿箱 -> 用户只需最后点发布！
 */
export class AgentSwarmRunner {
  private activeProcesses = new Map<string, ChildProcess>();
  private cancelledMissions = new Set<string>();
  private onMissionUpdated?: (mission: SwarmMission) => void;
  private onWorkspaceChanged?: () => void;

  constructor(
    private storage: WorkspaceStorage,
    private connector: PlatformConnectorManager,
    callbacks?: {
      onMissionUpdated?: (mission: SwarmMission) => void;
      onWorkspaceChanged?: () => void;
    }
  ) {
    this.onMissionUpdated = callbacks?.onMissionUpdated;
    this.onWorkspaceChanged = callbacks?.onWorkspaceChanged;
  }

  public detectEngines(): AgentEngineStatus[] {
    return ENGINE_CATALOG.map((item) => {
      if (item.engine === 'builtin_ai') {
        const settings = this.storage.getSettings();
        const cfg = settings.providers[settings.activeProvider];
        const hasKey = Boolean(
          cfg &&
            cfg.apiBaseUrl &&
            cfg.model &&
            (cfg.preset === 'ollama' || (cfg.apiKey && cfg.apiKey.trim().length > 4))
        );
        return {
          engine: item.engine,
          label: item.label,
          available: true,
          command: 'builtin_ai',
          resolvedPath: hasKey ? `${cfg.name} (${cfg.model})` : '内置离线模板引擎（可配 Key 升级）',
          installHint: item.installHint,
        };
      }
      const resolved = resolveExecutable(item.defaultCommand);
      return {
        engine: item.engine,
        label: item.label,
        available: Boolean(resolved),
        command: item.defaultCommand,
        resolvedPath: resolved || undefined,
        installHint: item.installHint,
      };
    });
  }

  private pickWorkerForPlatform(
    platform: PlatformId,
    profiles: AgentWorkerProfile[],
    input: DispatchSwarmInput
  ): AgentWorkerProfile {
    const enabled = profiles.filter((p) => p.enabled);
    const pool = enabled.length > 0 ? enabled : profiles;

    if (input.dispatchMode === 'profile' && input.workerProfileId) {
      const exact = profiles.find((p) => p.id === input.workerProfileId);
      if (exact) return exact;
    }

    if (input.dispatchMode === 'engine' && input.preferredEngine) {
      const byEngine =
        pool.find((p) => p.engine === input.preferredEngine && p.platforms.includes(platform)) ||
        pool.find((p) => p.engine === input.preferredEngine);
      if (byEngine) return byEngine;

      const defArgs: Record<AgentEngineType, string> = {
        picoclaw: 'agent -m "{prompt}"',
        openclaw: 'agent -m "{prompt}"',
        claude: '-p "{prompt}"',
        codex: 'exec "{prompt}"',
        gemini: '-p "{prompt}"',
        builtin_ai: '',
        custom_cli: '"{prompt}"',
      };
      return {
        id: `adhoc_${input.preferredEngine}`,
        name: `${input.preferredEngine.toUpperCase()} 子代理`,
        engine: input.preferredEngine,
        role: '多平台并发写手',
        platforms: [platform],
        command: input.preferredEngine,
        argsTemplate: defArgs[input.preferredEngine],
        systemPrompt: '你是专业的多平台内容创作者，请输出结构严谨、适合直接发布的高质量中文原创内容。',
        enabled: true,
        concurrency: 3,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    // Auto smart matching: prefer enabled profile specialized for this platform
    const specialized = pool.find((p) => p.platforms.includes(platform));
    return specialized || pool[0];
  }

  public async dispatchMission(input: DispatchSwarmInput): Promise<SwarmMission> {
    const rawTopic = input.topic.trim();
    if (!rawTopic) throw new Error('请输入任务主题、选题描述或 GitHub 仓库地址');
    const platforms = (input.platforms.length > 0
      ? input.platforms
      : (['csdn', 'zhihu', 'wechat'] as PlatformId[])) as PlatformId[];

    const isGithubOrPath = /^(https?:\/\/github\.com\/|[a-zA-Z]:\\|\/)/.test(rawTopic);
    const profiles = this.storage.listAgentProfiles();
    const now = new Date().toISOString();
    const missionId = generateId('mission');

    const tasks: SwarmSubTask[] = platforms.map((platform) => {
      const worker = this.pickWorkerForPlatform(platform, profiles, input);
      return {
        id: generateId('sub'),
        platform,
        workerProfileId: worker.id,
        workerName: worker.name,
        engine: worker.engine,
        status: 'queued',
        logs: [`[${now.slice(11, 19)}] 已分配给 ${worker.name} (${worker.engine})，等待并发调度...`],
      };
    });

    const mission: SwarmMission = {
      id: missionId,
      topic: rawTopic,
      publicRepoUrl: input.publicRepoUrl?.trim() || undefined,
      sourceType: isGithubOrPath
        ? rawTopic.startsWith('http')
          ? 'github'
          : 'local-project'
        : 'prompt',
      projectSnapshotId: input.projectSnapshotId,
      platforms,
      autoPushDraft: input.autoPushDraft !== false,
      enableCloudReview: input.enableCloudReview !== false,
      notifyFeishu: Boolean(input.notifyFeishu),
      fallbackToBuiltinAi: Boolean(input.fallbackToBuiltinAi),
      maxConcurrency: Math.max(1, Math.min(6, input.maxConcurrency || 3)),
      status: 'running',
      tasks,
      createdAt: now,
      updatedAt: now,
    };

    this.storage.saveSwarmMission(mission);
    this.onMissionUpdated?.(mission);

    // Run orchestrator asynchronously so IPC returns the live mission immediately
    void this.executeMissionPipeline(mission, profiles);
    return mission;
  }

  public cancelMission(missionId: string): SwarmMission | null {
    this.cancelledMissions.add(missionId);
    const mission = this.storage.getSwarmMission(missionId);
    if (!mission) return null;

    for (const task of mission.tasks) {
      const child = this.activeProcesses.get(task.id);
      if (child && !child.killed) {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        this.activeProcesses.delete(task.id);
      }
      if (task.status === 'queued' || task.status === 'running' || task.status === 'pushing_draft') {
        task.status = 'cancelled';
        task.logs.push(`[${new Date().toISOString().slice(11, 19)}] 已被用户中止`);
      }
    }
    mission.status = 'cancelled';
    mission.finishedAt = new Date().toISOString();
    this.storage.saveSwarmMission(mission);
    this.onMissionUpdated?.(mission);
    return mission;
  }

  private persistAndEmit(mission: SwarmMission) {
    mission.updatedAt = new Date().toISOString();
    this.storage.saveSwarmMission(mission);
    this.onMissionUpdated?.({ ...mission, tasks: mission.tasks.map((t) => ({ ...t, logs: [...t.logs] })) });
  }

  private async executeMissionPipeline(
    mission: SwarmMission,
    profiles: AgentWorkerProfile[]
  ): Promise<void> {
    let project: ProjectSnapshot | null = mission.projectSnapshotId
      ? this.storage.getProject(mission.projectSnapshotId)
      : null;

    // Auto-analyze project if topic is GitHub URL or local path
    if (!project && mission.sourceType !== 'prompt') {
      try {
        mission.tasks[0]?.logs.push(`[项目解析] 正在扫描项目源码与架构：${mission.topic}`);
        this.persistAndEmit(mission);
        project = await analyzeProject({
          input: mission.topic,
          reposBaseDir: this.storage.getReposDir(),
          githubToken: this.storage.getSettings().githubToken,
        });
        this.storage.saveProject(project);
        mission.projectSnapshotId = project.id;
        this.persistAndEmit(mission);
      } catch (err) {
        mission.tasks[0]?.logs.push(
          `[项目解析提醒] 未能解析为源码项目，将按纯主题继续：${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    // Prepare unified MediaArticle container in local draft library
    const articleId = mission.articleId || generateId('art');
    mission.articleId = articleId;
    let article: MediaArticle = this.storage.getArticle(articleId) || {
      id: articleId,
      title: project ? `${project.name} 深度实战与多平台解读` : mission.topic.slice(0, 42),
      sourceType: mission.sourceType,
      sourceRef: mission.topic,
      prompt: mission.topic,
      projectSnapshotId: project?.id,
      screenshots: [],
      baseContent: '',
      variants: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.storage.saveArticle(article);

    // ===== Phase 1: Parallel Subagent Writing Pool =====
    const queue = [...mission.tasks];
    const generatedVariants = new Map<PlatformId, MediaPlatformVariant>();

    const runWorker = async () => {
      while (queue.length > 0) {
        if (this.cancelledMissions.has(mission.id)) return;
        const task = queue.shift();
        if (!task) return;
        const worker =
          profiles.find((p) => p.id === task.workerProfileId) ||
          ({
            id: task.workerProfileId,
            name: task.workerName,
            engine: task.engine,
            role: '子代理写手',
            platforms: [task.platform],
            command: task.engine,
            argsTemplate: 'agent -m "{prompt}"',
            systemPrompt: '输出高质量、可直接发布的中文原创文章。',
            enabled: true,
            concurrency: 1,
            createdAt: '',
            updatedAt: '',
          } as AgentWorkerProfile);

        await this.executeSingleSubTask(mission, task, worker, project, (variant) => {
          generatedVariants.set(task.platform, variant);
          article = {
            ...article,
            title: article.baseContent ? article.title : variant.title,
            baseContent: article.baseContent || variant.content,
            variants: {
              ...article.variants,
              [task.platform]: variant,
            },
          };
          this.storage.saveArticle(article);
          task.articleId = article.id;
          task.title = variant.title;
          task.wordCount = countChineseWords(variant.content);
          this.onWorkspaceChanged?.();
        });
      }
    };

    const workers = Array.from(
      { length: Math.min(mission.maxConcurrency, mission.tasks.length) },
      () => runWorker()
    );
    await Promise.all(workers);

    // ===== Phase 2: Auto-Push to Connected Platform Draft Boxes (Serialized Safely) =====
    if (mission.autoPushDraft && !this.cancelledMissions.has(mission.id)) {
      const accounts = await this.connector.checkAllAccounts();
      for (const task of mission.tasks) {
        if (this.cancelledMissions.has(mission.id)) break;
        if (task.status !== 'writing_done') continue;
        const variant = generatedVariants.get(task.platform);
        if (!variant) continue;

        const acc = accounts.find((a) => a.platform === task.platform);
        const isConnected = acc?.status === 'connected' || acc?.status === 'api_configured';

        if (!isConnected) {
          task.status = 'completed';
          task.draftMessage = '已归档至软件本地草稿库（该平台尚未登录授权，前往草稿箱授权后可一键推送）';
          task.logs.push(`[草稿同步] ${PLATFORMS[task.platform].name} 未授权登录，已保留本地完整存档`);
          this.persistAndEmit(mission);
          continue;
        }

        task.status = 'pushing_draft';
        task.logs.push(`[草稿同步] 正在自动写入 ${PLATFORMS[task.platform].name} 官方草稿箱...`);
        this.persistAndEmit(mission);

        try {
          const rec = await this.connector.pushDraft({
            targetType: 'media_article',
            targetId: article.id,
            platform: task.platform,
            title: variant.title,
            content: variant.content,
            htmlContent: variant.htmlContent,
            summary: variant.summary,
            tags: variant.tags,
            coverImagePath: variant.coverImagePath,
            keepWindowOpen: false,
          });
          task.draftUrl = rec.draftUrl;
          task.draftMessage = rec.message;
          if (rec.status === 'success' || rec.status === 'needs_user_action') {
            task.status = 'awaiting_publish';
            task.logs.push(`[草稿就绪] ${rec.message}`);
          } else {
            task.status = 'completed';
            task.logs.push(`[草稿提醒] 已本地存档，推送提示：${rec.message}`);
          }
        } catch (err) {
          task.status = 'completed';
          task.draftMessage = `本地已存档，推送草稿异常：${err instanceof Error ? err.message : String(err)}`;
          task.logs.push(`[草稿异常] ${task.draftMessage}`);
        }
        this.persistAndEmit(mission);
      }
    } else {
      for (const task of mission.tasks) {
        if (task.status === 'writing_done') {
          task.status = 'completed';
        }
      }
    }

    // Finalize mission status
    if (!this.cancelledMissions.has(mission.id)) {
      const anyFailed = mission.tasks.some((t) => t.status === 'failed');
      const anyAwaiting = mission.tasks.some((t) => t.status === 'awaiting_publish');
      mission.status = anyFailed ? 'partial_failed' : anyAwaiting ? 'awaiting_publish' : 'completed';
      mission.finishedAt = new Date().toISOString();
      this.persistAndEmit(mission);
      this.onWorkspaceChanged?.();

      // Phase 3: Optional Feishu interactive card summary
      if (mission.notifyFeishu) {
        const webhook = this.storage.getSettings().feishuWebhookUrl;
        if (webhook) {
          const readyLines = mission.tasks.map((t) => {
            const pName = PLATFORMS[t.platform].shortName;
            const st =
              t.status === 'awaiting_publish'
                ? '草稿箱已就绪（等你点发布）'
                : t.status === 'completed'
                  ? '已本地归档'
                  : '失败';
            return `- **${pName}** (${t.workerName})：${st}${t.wordCount ? ` · ${t.wordCount} 字` : ''}`;
          });
          await sendFeishuCard({
            webhookUrl: webhook,
            title: `🤖 EasyWrite 多子代理创作完成：${article.title.slice(0, 28)}`,
            subtitle: `共派出 ${mission.tasks.length} 个子代理，点击平台草稿箱即可审阅发布`,
            markdownLines: readyLines,
            accentColor: anyFailed ? 'orange' : 'green',
          });
        }
      }
    }
    this.cancelledMissions.delete(mission.id);
  }

  private async executeSingleSubTask(
    mission: SwarmMission,
    task: SwarmSubTask,
    worker: AgentWorkerProfile,
    project: ProjectSnapshot | null,
    onDone: (variant: MediaPlatformVariant) => void
  ): Promise<void> {
    const startTs = Date.now();
    task.status = 'running';
    task.startedAt = new Date().toISOString();
    task.error = undefined;
    task.logs.push(`[启动] 正在调用 ${worker.name} 为 ${PLATFORMS[task.platform].name} 撰写稿件...`);
    this.persistAndEmit(mission);

    const runBuiltinFallback = async (reason?: string): Promise<MediaPlatformVariant> => {
      if (reason) {
        task.logs.push(`[回退] ${reason}`);
        this.persistAndEmit(mission);
      }
      let chars = 0;
      let lastEmit = Date.now();
      const { variant, usedFallback } = await generatePlatformArticleVariant(
        this.storage.getSettings(),
        {
          platform: task.platform,
          prompt: `${worker.systemPrompt}\n\n${mission.topic}`,
          project,
          onChunk: (chunk) => {
            chars += chunk.length;
            if (Date.now() - lastEmit > 600) {
              task.logs[task.logs.length - 1] = `[内置 AI 流式生成中] 已输出约 ${chars} 字符...`;
              this.persistAndEmit(mission);
              lastEmit = Date.now();
            }
          },
        }
      );
      task.logs.push(
        `[初稿完成] ${usedFallback ? '离线模板' : '内置 AI 大模型'} 已生成《${variant.title}》（${countChineseWords(
          variant.content
        )} 字）`
      );
      return variant;
    };

    const finalizeWithOptionalCloudReview = async (draftVariant: MediaPlatformVariant) => {
      if (mission.enableCloudReview === false) {
        onDone(draftVariant);
        return;
      }
      task.status = 'reviewing';
      task.logs.push('[二次审稿] 正在执行云端 AI 复核与本地路径/链接安全体检（自动规避 C:\\ / C:// 等误写）...');
      this.persistAndEmit(mission);

      const publicRepoUrl =
        mission.publicRepoUrl ||
        project?.repoUrl ||
        (mission.topic.match(/https?:\/\/github\.com\/[^\s)\]]+/i)?.[0] ?? undefined);

      const reviewed = await reviewArticleWithCloudAI(this.storage.getSettings(), {
        platform: task.platform,
        title: draftVariant.title,
        content: draftVariant.content,
        topic: mission.topic,
        publicRepoUrl,
        wechatThemeId: draftVariant.wechatThemeId,
      });

      const finalVariant: MediaPlatformVariant = {
        ...draftVariant,
        title: reviewed.title,
        content: reviewed.content,
        htmlContent: reviewed.htmlContent ?? draftVariant.htmlContent,
        xhsSlides: reviewed.xhsSlides ?? draftVariant.xhsSlides,
        douyinScript: reviewed.douyinScript ?? draftVariant.douyinScript,
        reviewReport: reviewed.report,
      };
      task.reviewReport = reviewed.report;
      task.logs.push(
        `[审稿完成] 评分 ${reviewed.report.score}/100（${
          reviewed.report.usedCloudAi ? `云端 ${reviewed.report.reviewerModel}` : '本地静态规则清洗'
        }）· 修复 ${reviewed.report.fixedIssues.length} 项：${reviewed.report.summary}`
      );
      onDone(finalVariant);
    };

    try {
      let producedVariant: MediaPlatformVariant | null = null;
      const captureProduced = (v: MediaPlatformVariant) => {
        producedVariant = v;
      };

      if (worker.engine === 'builtin_ai') {
        task.logs.push('[内置 AI] 启动并发大模型写手...');
        this.persistAndEmit(mission);
        captureProduced(await runBuiltinFallback());
      } else {
        const resolvedBin = resolveExecutable(worker.command);
        if (!resolvedBin) {
          if (mission.fallbackToBuiltinAi) {
            captureProduced(
              await runBuiltinFallback(
                `本机未找到 "${worker.command}"，已按设置自动切换 EasyWrite 内置并发 AI 子代理`
              )
            );
          } else {
            throw new Error(
              `本机未找到外部 Agent 可执行文件 "${worker.command}"。请先安装 ${worker.engine}（如 PicoClaw / Claude Code）并在子代理配置中指定路径，或勾选「外部 CLI 不可用时自动回退内置 AI」。`
            );
          }
        } else {
          const prompt = buildSubagentPrompt({
            platform: task.platform,
            topic: mission.topic,
            systemPrompt: worker.systemPrompt,
            project,
          });
          const rawOutput = await this.invokeCliSubagent(mission, task, worker, resolvedBin, prompt);
          if (rawOutput.trim().length < 40) {
            throw new Error(`外部子代理输出过短（${rawOutput.trim().length} 字符），请检查该 Agent 的模型与 API Key 配置`);
          }
          const variant = parseGeneratedArticleOutput(
            rawOutput,
            task.platform,
            project ? `${project.name}：${PLATFORMS[task.platform].shortName} 实战解析` : mission.topic.slice(0, 36)
          );
          task.logs.push(
            `[初稿完成] ${worker.name} 已输出《${variant.title}》（${countChineseWords(variant.content)} 字）`
          );
          captureProduced(variant);
        }
      }

      if (producedVariant) {
        await finalizeWithOptionalCloudReview(producedVariant);
      }

      task.status = 'writing_done';
      task.finishedAt = new Date().toISOString();
      task.durationMs = Date.now() - startTs;
      this.persistAndEmit(mission);
    } catch (err) {
      if (this.cancelledMissions.has(mission.id)) return;
      task.status = 'failed';
      task.error = err instanceof Error ? err.message : String(err);
      task.finishedAt = new Date().toISOString();
      task.durationMs = Date.now() - startTs;
      task.logs.push(`[失败] ${task.error}`);
      this.persistAndEmit(mission);
    }
  }

  private invokeCliSubagent(
    mission: SwarmMission,
    task: SwarmSubTask,
    worker: AgentWorkerProfile,
    resolvedBin: string,
    prompt: string
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const isWin = process.platform === 'win32';
      const isCmdShim = isWin && /\.(cmd|bat)$/i.test(resolvedBin);
      const isPs1Shim = isWin && /\.ps1$/i.test(resolvedBin);

      // Write prompt to workspace scratch file for auditability & stdin piping
      const promptDir = path.join(this.storage.workspaceDir, '.swarm-prompts');
      if (!fs.existsSync(promptDir)) fs.mkdirSync(promptDir, { recursive: true });
      const promptFile = path.join(promptDir, `${task.id}.md`);
      fs.writeFileSync(promptFile, prompt, 'utf8');

      const hasPlaceholder = worker.argsTemplate.includes('{prompt}');
      const sanitizedSingleLinePrompt = prompt.replace(/\r?\n/g, '  ');
      const args = hasPlaceholder
        ? splitArgsTemplate(
            worker.argsTemplate,
            // Direct .exe supports full UTF-8 args cleanly; .cmd/.ps1 shims are safer with concise instruction + stdin
            isCmdShim || isPs1Shim
              ? `请阅读并严格执行标准输入（或文件 ${promptFile}）中的完整写作任务，直接输出文章 Markdown。`
              : sanitizedSingleLinePrompt
          )
        : splitArgsTemplate(worker.argsTemplate, '');

      task.logs.push(`[CLI] 执行：${path.basename(resolvedBin)} ${args.slice(0, 2).join(' ')} ...`);
      this.persistAndEmit(mission);

      let child: ChildProcess;
      if (isPs1Shim) {
        child = spawn(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolvedBin, ...args],
          { cwd: this.storage.workspaceDir, windowsHide: true }
        );
      } else if (isCmdShim) {
        child = spawn('cmd.exe', ['/c', resolvedBin, ...args], {
          cwd: this.storage.workspaceDir,
          windowsHide: true,
        });
      } else {
        child = spawn(resolvedBin, args, {
          cwd: this.storage.workspaceDir,
          windowsHide: true,
        });
      }

      this.activeProcesses.set(task.id, child);

      // Pipe full prompt to stdin when not passed inline or for shims
      try {
        if (!hasPlaceholder || isCmdShim || isPs1Shim) {
          child.stdin?.write(prompt);
        }
        child.stdin?.end();
      } catch {
        // ignore stdin closed
      }

      let stdout = '';
      let stderr = '';
      let lastEmit = Date.now();
      const timeout = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        reject(new Error(`子代理执行超时（超过 5 分钟）`));
      }, 300_000);

      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stdout += text;
        if (Date.now() - lastEmit > 500) {
          const snippet = text.trim().split(/\r?\n/).slice(-1)[0]?.slice(0, 80);
          if (snippet) {
            task.logs.push(snippet);
            if (task.logs.length > 30) task.logs = task.logs.slice(-30);
            this.persistAndEmit(mission);
          }
          lastEmit = Date.now();
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stderr += text;
        const line = text.trim().split(/\r?\n/).slice(-1)[0]?.slice(0, 100);
        if (line && Date.now() - lastEmit > 500) {
          task.logs.push(`[stderr] ${line}`);
          if (task.logs.length > 30) task.logs = task.logs.slice(-30);
          this.persistAndEmit(mission);
          lastEmit = Date.now();
        }
      });

      child.on('error', (err) => {
        clearTimeout(timeout);
        this.activeProcesses.delete(task.id);
        reject(err);
      });

      child.on('close', (code) => {
        clearTimeout(timeout);
        this.activeProcesses.delete(task.id);
        if (code === 0 && stdout.trim().length > 0) {
          resolve(stdout);
        } else {
          reject(
            new Error(
              stderr.trim().slice(0, 260) ||
                stdout.trim().slice(0, 200) ||
                `子代理退出异常（exit code: ${code}）`
            )
          );
        }
      });
    });
  }
}
