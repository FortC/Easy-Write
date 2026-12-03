import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import {
  analyzeProject,
  generateNovelBlueprint,
  generateNovelChapterText,
  generatePlatformArticleVariant,
  PLATFORMS,
  reviewArticleWithCloudAI,
  sendFeishuCard,
  summarizeNovelChapter,
  testAIConnection,
  WorkspaceStorage,
  type AgentWorkerProfile,
  type AppSettings,
  type ArticleScreenshot,
  type CaptureRouteSpec,
  type ContentScheduleItem,
  type MediaArticle,
  type NovelPlatformStyle,
  type NovelProject,
  type PlatformId,
  type PlatformSnapshotMetric,
  type VariantPerformanceMetrics,
  type XhsSlide,
} from '@easywrite/core';
import { AgentSwarmRunner, type DispatchSwarmInput } from './agent-swarm-runner';
import { LocalAgentBridgeServer } from './bridge-server';
import { PlatformConnectorManager } from './platform-connector';
import { PlatformMetricsCollector } from './platform-metrics-collector';
import { ProjectSandboxRunner } from './project-runner';
import { captureProjectRoutes, renderXhsSlidesToPng } from './screenshot-studio';

let mainWindow: BrowserWindow | null = null;
let appTray: Tray | null = null;
const storage = new WorkspaceStorage();

const runner = new ProjectSandboxRunner({
  onStateChange: (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('runner:stateChanged', state);
    }
  },
});

const connector = new PlatformConnectorManager(storage, {
  onWorkspaceChanged: () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('workspace:changed');
    }
  },
  onProgress: (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('draft:progress', ev);
    }
  },
  onOpenEmbeddedTab: (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('publish:openTab', ev);
    }
  },
});

const metricsCollector = new PlatformMetricsCollector(storage, connector, {
  onWorkspaceChanged: () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('workspace:changed');
    }
  },
  onProgress: (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('metrics:syncProgress', ev);
    }
  },
});

const swarmRunner = new AgentSwarmRunner(storage, connector, {
  onMissionUpdated: (mission) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('swarm:missionUpdated', mission);
    }
  },
  onWorkspaceChanged: () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('workspace:changed');
    }
  },
});

const bridge = new LocalAgentBridgeServer(storage, runner, connector, metricsCollector, swarmRunner);

function resolveCliEntryPath(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'cli', 'easywrite.cjs'),
    path.resolve(__dirname, '../../cli/dist/index.cjs'),
    path.resolve(process.cwd(), 'packages/cli/dist/index.cjs'),
    path.resolve(process.cwd(), '../cli/dist/index.cjs'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || candidates[0];
}

function resolveAssetIcon(fileName: string): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icons', fileName),
    path.resolve(__dirname, '../assets', fileName),
    path.resolve(process.cwd(), 'packages/desktop/assets', fileName),
    path.resolve(process.cwd(), 'assets', fileName),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function createAppTray(): void {
  if (appTray) return;
  const trayIconPath = resolveAssetIcon('icon_tray.ico') || resolveAssetIcon('icon.ico') || resolveAssetIcon('icon.png');
  if (!trayIconPath) return;
  const icon = nativeImage.createFromPath(trayIconPath);
  if (icon.isEmpty()) return;

  appTray = new Tray(icon);
  appTray.setToolTip(`EasyWrite 易写 v${app.getVersion()} (Agent Bridge: 127.0.0.1:${bridge.port})`);
  appTray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '打开 EasyWrite 主窗口',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          } else {
            mainWindow = createMainWindow();
          }
        },
      },
      {
        label: '打开本地工作空间目录',
        click: () => void shell.openPath(storage.workspaceDir),
      },
      { type: 'separator' },
      {
        label: '退出 EasyWrite',
        click: () => app.quit(),
      },
    ])
  );
  appTray.on('double-click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createMainWindow(): BrowserWindow {
  const winIconPath = resolveAssetIcon('icon.ico') || resolveAssetIcon('icon.png');
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: 'EasyWrite 易写 — 全能 AI 创作与多平台草稿分发工作台',
    icon: winIconPath,
    backgroundColor: '#FAF9F6',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });

  // Intercept <webview> attachment so only safe http/https URLs attach cleanly
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    if (!/^https?:\/\//i.test(params.src || '')) {
      event.preventDefault();
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  return win;
}

function registerIpcHandlers(): void {
  // ===== App Meta / About =====
  ipcMain.handle('app:meta', () => ({
    name: 'EasyWrite（易写）',
    version: app.getVersion(),
    description: 'PC 端全能 AI 创作、项目仿真截图与多平台草稿分发工作台',
    author: 'Caoyuhao',
    email: '1245507952@qq.com',
    homepage: 'https://www.clblog.online',
    githubUrl: 'https://github.com/FortC/Easy-Write',
    giteeUrl: 'https://gitee.com/caoyuhao97/Easy-Write',
    issuesUrl: 'https://github.com/FortC/Easy-Write/issues',
    license: 'MIT',
  }));

  // ===== Overview, Big-Screen Analytics, Schedules & Feishu =====
  ipcMain.handle('workspace:overview', () => storage.getOverview());
  ipcMain.handle('dashboard:bundle', () => storage.getDashboardBundle());
  ipcMain.handle('schedules:list', () => storage.listSchedules());
  ipcMain.handle('schedules:save', (_e, item: ContentScheduleItem) => storage.saveSchedule(item));
  ipcMain.handle('schedules:delete', (_e, id: string) => storage.deleteSchedule(id));
  ipcMain.handle(
    'metrics:updatePlatform',
    (_e, input: { platform: PlatformId; patch: Partial<Omit<PlatformSnapshotMetric, 'platform'>> }) =>
      storage.updatePlatformStats(input.platform, input.patch)
  );
  ipcMain.handle('metrics:syncAll', () => metricsCollector.syncAllConnectedPlatforms());
  ipcMain.handle('metrics:syncPlatform', (_e, platform: PlatformId) =>
    metricsCollector.syncSinglePlatform(platform)
  );
  ipcMain.handle(
    'metrics:syncFromWebContents',
    (_e, input: { platform: PlatformId; webContentsId: number }) =>
      metricsCollector.syncFromWebContents(input.platform, input.webContentsId)
  );
  ipcMain.handle('metrics:resetStats', () => storage.resetPlatformStats());

  // ===== Cloud AI Second-Pass Article Reviewer =====
  ipcMain.handle(
    'ai:reviewVariant',
    async (
      _e,
      input: {
        platform: PlatformId;
        title: string;
        content: string;
        topic?: string;
        publicRepoUrl?: string;
        wechatThemeId?: string;
      }
    ) => reviewArticleWithCloudAI(storage.getSettings(), input)
  );

  // ===== Multi-Agent Swarm (PicoClaw / Claude / OpenClaw / Built-in AI) =====
  ipcMain.handle('swarm:detectEngines', () => swarmRunner.detectEngines());
  ipcMain.handle('swarm:listProfiles', () => storage.listAgentProfiles());
  ipcMain.handle('swarm:saveProfile', (_e, profile: AgentWorkerProfile) =>
    storage.saveAgentProfile(profile)
  );
  ipcMain.handle('swarm:deleteProfile', (_e, id: string) => storage.deleteAgentProfile(id));
  ipcMain.handle('swarm:listMissions', () => storage.listSwarmMissions());
  ipcMain.handle('swarm:dispatch', (_e, input: DispatchSwarmInput) =>
    swarmRunner.dispatchMission(input)
  );
  ipcMain.handle('swarm:cancel', (_e, missionId: string) => swarmRunner.cancelMission(missionId));
  ipcMain.handle('swarm:deleteMission', (_e, id: string) => storage.deleteSwarmMission(id));
  ipcMain.handle(
    'metrics:updateVariant',
    (
      _e,
      input: {
        articleId: string;
        platform: PlatformId;
        metrics: VariantPerformanceMetrics;
        status?: 'draft' | 'ready' | 'synced' | 'published';
      }
    ) => storage.updateArticleVariantMetrics(input.articleId, input.platform, input.metrics, input.status)
  );
  ipcMain.handle(
    'feishu:sendCard',
    async (_e, input?: { title?: string; subtitle?: string; lines?: string[] }) => {
      const settings = storage.getSettings();
      const bundle = storage.getDashboardBundle();
      const defaultLines = [
        `**累计创作产出**：${bundle.totals.totalWords.toLocaleString()} 字（今日 +${bundle.totals.wordsToday.toLocaleString()} · 近 7 天 +${bundle.totals.words7d.toLocaleString()}）`,
        `**全平台粉丝**：${bundle.totals.totalFollowers.toLocaleString()}（今日 +${bundle.totals.followersToday} · 近 7 天 +${bundle.totals.followers7d}）`,
        `**总阅读/曝光**：${bundle.totals.totalViews.toLocaleString()} · 平均互动率 ${bundle.totals.avgEngagementPct}%`,
        `**草稿同步与排期**：已同步草稿 ${bundle.overview.syncedDraftsCount} 次 · 待发布排期 ${
          bundle.schedules.filter((s) => s.status === 'planned' || s.status === 'awaiting_publish').length
        } 期`,
        '',
        ...bundle.insights.map((ins) => `• **[${ins.tag}]** ${ins.text}`),
      ];
      return sendFeishuCard({
        webhookUrl: settings.feishuWebhookUrl || '',
        title: input?.title || 'EasyWrite 易写 · 创作与全平台数据日报',
        subtitle: input?.subtitle || `覆盖 ${Object.keys(PLATFORMS).length} 大平台`,
        markdownLines: input?.lines && input.lines.length > 0 ? input.lines : defaultLines,
        accentColor: 'carmine',
      });
    }
  );
  ipcMain.handle('settings:get', () => storage.getSettings());
  ipcMain.handle('settings:save', (_e, patch: Partial<AppSettings>) => {
    if (patch.workspaceDir && patch.workspaceDir !== storage.workspaceDir) {
      storage.switchWorkspace(patch.workspaceDir);
    }
    return storage.saveSettings(patch);
  });
  ipcMain.handle('ai:testConnection', () => testAIConnection(storage.getSettings()));

  ipcMain.handle('dialog:pickFolder', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: '选择本地项目或工作空间目录',
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('dialog:pickImage', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      title: '选择本地图片插入文章（同步时自动上传图床）',
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle(
    'fs:savePastedImage',
    (_e, input: { base64: string; ext?: string; bucket?: string }) => {
      const dir = storage.getScreenshotsDir(input.bucket || 'pasted');
      const ext = (input.ext || 'png').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'png';
      const filePath = path.join(dir, `paste_${Date.now().toString(36)}.${ext}`);
      const cleanBase64 = input.base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      fs.writeFileSync(filePath, Buffer.from(cleanBase64, 'base64'));
      return filePath;
    }
  );

  ipcMain.handle('fs:exportMarkdown', async (_e, input: { fileName: string; content: string }) => {
    const safeName = (input.fileName || 'article').replace(/[<>:"/\\|?*]/g, '_').slice(0, 60);
    const res = await dialog.showSaveDialog({
      title: '导出 Markdown 文稿',
      defaultPath: path.join(storage.getExportsDir(), `${safeName}.md`),
      filters: [{ name: 'Markdown 文件', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, input.content, 'utf8');
    return res.filePath;
  });

  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    if (/^(https?:|mailto:)/i.test(targetPath)) {
      await shell.openExternal(targetPath);
    } else if (fs.existsSync(targetPath)) {
      await shell.openPath(targetPath);
    }
  });

  ipcMain.handle('clipboard:write', (_e, payload: { text: string; html?: string }) => {
    if (payload.html) {
      clipboard.write({ text: payload.text || '', html: payload.html });
    } else {
      clipboard.writeText(payload.text || '');
    }
    return true;
  });

  ipcMain.handle('bridge:info', () => ({
    running: true,
    port: bridge.port,
    cliPath: resolveCliEntryPath(),
  }));

  // ===== Novels =====
  ipcMain.handle('novels:list', () => storage.listNovels());
  ipcMain.handle('novels:save', (_e, novel: NovelProject) => storage.saveNovel(novel));
  ipcMain.handle('novels:delete', (_e, id: string) => storage.deleteNovel(id));
  ipcMain.handle('novels:exportTxt', (_e, id: string) => storage.exportNovelToTxt(id));

  ipcMain.handle(
    'ai:novelBlueprint',
    async (
      _e,
      input: { title?: string; genre: string; targetPlatform: NovelPlatformStyle; premise: string }
    ) => {
      const result = await generateNovelBlueprint(storage.getSettings(), input);
      const saved = storage.saveNovel(result.novel);
      return { novel: saved, usedFallback: result.usedFallback };
    }
  );

  ipcMain.handle(
    'ai:writeChapter',
    async (
      event,
      input: {
        novelId: string;
        chapterId: string;
        action: 'draft' | 'continue' | 'expand' | 'polish' | 'conflict_boost';
        customInstruction?: string;
        streamId?: string;
      }
    ) => {
      const novel = storage.getNovel(input.novelId);
      if (!novel) throw new Error(`未找到小说：${input.novelId}`);
      const chapter = novel.chapters.find((c) => c.id === input.chapterId);
      if (!chapter) throw new Error(`未找到章节：${input.chapterId}`);

      return generateNovelChapterText(
        storage.getSettings(),
        novel,
        chapter,
        input.action,
        input.customInstruction,
        input.streamId
          ? (chunk) => {
              if (!event.sender.isDestroyed()) {
                event.sender.send('ai:chunk', { streamId: input.streamId, chunk });
              }
            }
          : undefined
      );
    }
  );

  ipcMain.handle(
    'ai:summarizeChapter',
    async (_e, input: { novelId: string; chapterId: string }) => {
      const novel = storage.getNovel(input.novelId);
      if (!novel) throw new Error(`未找到小说：${input.novelId}`);
      const chapter = novel.chapters.find((c) => c.id === input.chapterId);
      if (!chapter) throw new Error(`未找到章节：${input.chapterId}`);
      return summarizeNovelChapter(storage.getSettings(), novel, chapter);
    }
  );

  // ===== Media Articles =====
  ipcMain.handle('articles:list', () => storage.listArticles());
  ipcMain.handle('articles:save', (_e, article: MediaArticle) => storage.saveArticle(article));
  ipcMain.handle('articles:delete', (_e, id: string) => storage.deleteArticle(id));

  ipcMain.handle(
    'ai:generateVariant',
    async (
      event,
      input: {
        platform: PlatformId;
        prompt: string;
        projectId?: string;
        screenshots?: ArticleScreenshot[];
        baseContent?: string;
        wechatThemeId?: string;
        streamId?: string;
      }
    ) => {
      const project = input.projectId ? storage.getProject(input.projectId) : null;
      return generatePlatformArticleVariant(storage.getSettings(), {
        platform: input.platform,
        prompt: input.prompt,
        project,
        screenshots: input.screenshots || [],
        baseContent: input.baseContent,
        wechatThemeId: input.wechatThemeId,
        onChunk: input.streamId
          ? (chunk) => {
              if (!event.sender.isDestroyed()) {
                event.sender.send('ai:chunk', { streamId: input.streamId, chunk });
              }
            }
          : undefined,
      });
    }
  );

  ipcMain.handle('xhs:exportSlides', async (_e, input: { slides: XhsSlide[]; bucket: string }) => {
    const outDir = path.join(storage.getExportsDir(), input.bucket || 'xhs-cards');
    const files = await renderXhsSlidesToPng(input.slides, outDir);
    return { outputDir: outDir, files };
  });

  // ===== Projects & Live Screenshot Studio =====
  ipcMain.handle('projects:list', () => storage.listProjects());
  ipcMain.handle('projects:analyze', async (_e, input: string) => {
    const settings = storage.getSettings();
    const snapshot = await analyzeProject({
      input,
      reposBaseDir: storage.getReposDir(),
      githubToken: settings.githubToken || undefined,
    });
    return storage.saveProject(snapshot);
  });
  ipcMain.handle('projects:delete', (_e, id: string) => storage.deleteProject(id));

  ipcMain.handle('runner:state', () => runner.getState());
  ipcMain.handle(
    'runner:start',
    (_e, input: { projectPath: string; command: string; port?: number }) => runner.start(input)
  );
  ipcMain.handle('runner:stop', () => runner.stop());

  ipcMain.handle(
    'studio:captureRoutes',
    async (
      _e,
      input: {
        baseUrl: string;
        routes: CaptureRouteSpec[];
        bucket: string;
        device: 'desktop' | 'laptop' | 'mobile';
        frameStyle: ArticleScreenshot['frameStyle'];
      }
    ) => {
      return captureProjectRoutes({
        baseUrl: input.baseUrl,
        routes: input.routes,
        outputDir: storage.getScreenshotsDir(input.bucket || 'studio'),
        device: input.device,
        frameStyle: input.frameStyle,
      });
    }
  );

  ipcMain.handle('fs:readImageDataUrl', (_e, filePath: string) => {
    const clean = filePath.replace(/^file:\/\/\/?/i, '');
    if (!fs.existsSync(clean)) return '';
    const ext = path.extname(clean).toLowerCase();
    const mime =
      ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/png';
    return `data:${mime};base64,${fs.readFileSync(clean).toString('base64')}`;
  });

  // ===== Platform Accounts & Draft Delivery =====
  ipcMain.handle('accounts:list', () => storage.listAccounts());
  ipcMain.handle('accounts:checkAll', () => connector.checkAllAccounts());
  ipcMain.handle('accounts:login', (_e, platform: PlatformId) =>
    connector.openLoginWindow(platform, (accounts) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('accounts:updated', accounts);
      }
    })
  );
  ipcMain.handle('accounts:draftBox', (_e, platform: PlatformId, customUrl?: string) =>
    connector.openDraftBoxWindow(platform, customUrl)
  );
  ipcMain.handle('accounts:disconnect', (_e, platform: PlatformId) =>
    connector.disconnectPlatform(platform)
  );
  ipcMain.handle('draft:push', (_e, input) => connector.pushDraft(input));
  ipcMain.handle('draft:records', () => storage.listPushRecords());

  // ===== Built-in CLI Runner =====
  ipcMain.handle('cli:run', async (_e, args: string[]) => {
    const cliEntry = resolveCliEntryPath();
    if (!fs.existsSync(cliEntry)) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: `未找到 CLI 构建产物（${cliEntry}），请先执行 pnpm build:cli`,
      };
    }

    return new Promise<{ exitCode: number; stdout: string; stderr: string }>((resolve) => {
      execFile(
        process.execPath,
        [cliEntry, ...args],
        {
          timeout: 60_000,
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: '1',
            EASYWRITE_WORKSPACE: storage.workspaceDir,
            EASYWRITE_BRIDGE_PORT: String(bridge.port),
          },
        },
        (error, stdout, stderr) => {
          resolve({
            exitCode: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
            stdout: stdout || '',
            stderr: stderr || (error ? error.message : ''),
          });
        }
      );
    });
  });
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      if (mainWindow && !mainWindow.isDestroyed() && /^https?:\/\//i.test(url)) {
        mainWindow.webContents.send('publish:openTab', { url, focus: true });
      }
      return { action: 'deny' };
    });
  }
});

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.caoyuhao.easywrite');
  }
  app.setAboutPanelOptions({
    applicationName: 'EasyWrite（易写）',
    applicationVersion: app.getVersion(),
    copyright: '作者：Caoyuhao <1245507952@qq.com>',
    credits:
      '主页：https://www.clblog.online\nGitHub：https://github.com/FortC/Easy-Write\nGitee：https://gitee.com/caoyuhao97/Easy-Write\n问题反馈：https://github.com/FortC/Easy-Write/issues\n许可证：MIT',
  });
  registerIpcHandlers();
  await bridge.start();
  mainWindow = createMainWindow();
  createAppTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  void runner.stop();
  void bridge.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
