import { useMemo, useState } from 'react';
import {
  Camera,
  FolderGit2,
  FolderOpen,
  Globe,
  Laptop,
  Loader2,
  Monitor,
  Play,
  Plus,
  Smartphone,
  Sparkles,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  ArticleScreenshot,
  CaptureRouteSpec,
  MediaArticle,
  MediaPlatformVariant,
  PlatformId,
} from '@easywrite/core/shared';
import { LocalImage } from '../components/LocalImage';
import { useAppStore } from '../store/useAppStore';

export function ProjectStudioView() {
  const projects = useAppStore((s) => s.projects);
  const articles = useAppStore((s) => s.articles);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const runnerState = useAppStore((s) => s.runnerState);
  const setActiveProject = useAppStore((s) => s.setActiveProject);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const saveArticle = useAppStore((s) => s.saveArticle);
  const setNav = useAppStore((s) => s.setNav);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const notify = useAppStore((s) => s.notify);

  const [repoInput, setRepoInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const [runCommand, setRunCommand] = useState('');
  const [runPort, setRunPort] = useState(5173);
  const [customTargetUrl, setCustomTargetUrl] = useState('');
  const [device, setDevice] = useState<'desktop' | 'laptop' | 'mobile'>('desktop');
  const [frameStyle, setFrameStyle] = useState<ArticleScreenshot['frameStyle']>('macos');
  const [routesText, setRoutesText] = useState('/ | 首页核心界面');
  const [startingRunner, setStartingRunner] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [capturedShots, setCapturedShots] = useState<ArticleScreenshot[]>([]);
  const [creatingArticle, setCreatingArticle] = useState(false);
  const [attachArticleId, setAttachArticleId] = useState('');

  const selectProject = (id: string) => {
    setActiveProject(id);
    const p = projects.find((x) => x.id === id);
    if (p) {
      setRunCommand(p.detectedRunCommand || 'builtin:static');
      setRunPort(p.detectedPort || 5173);
      setRoutesText(
        (p.suggestedRoutes.length ? p.suggestedRoutes : ['/'])
          .map((r, i) => `${r} | ${i === 0 ? '首页总览' : `页面 ${r}`}`)
          .join('\n')
      );
    }
  };

  const handlePickLocalFolder = async () => {
    const dir = await window.easywrite.pickFolder();
    if (dir) {
      setRepoInput(dir);
    }
  };

  const handleAnalyze = async () => {
    if (!repoInput.trim()) {
      notify('请输入 GitHub 仓库地址（如 owner/repo）或选择本地项目目录', 'warning');
      return;
    }
    setAnalyzing(true);
    try {
      const snap = await window.easywrite.analyzeProject(repoInput.trim());
      await refreshAll();
      setActiveProject(snap.id);
      setRunCommand(snap.detectedRunCommand);
      setRunPort(snap.detectedPort);
      setRoutesText(
        (snap.suggestedRoutes.length ? snap.suggestedRoutes : ['/'])
          .map((r, i) => `${r} | ${i === 0 ? '首页总览' : `页面 ${r}`}`)
          .join('\n')
      );
      setRepoInput('');
      notify(`已完成项目「${snap.name}」深度解析（识别到 ${snap.framework}）`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '项目解析失败', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStartRunner = async () => {
    if (!activeProject) {
      notify('请先在上方导入或选择一个项目', 'warning');
      return;
    }
    setStartingRunner(true);
    try {
      const cmd = runCommand.trim() || activeProject.detectedRunCommand || 'builtin:static';
      const port = runPort || activeProject.detectedPort || 5173;
      const state = await window.easywrite.runnerStart({
        projectPath: activeProject.localPath,
        command: cmd,
        port,
      });
      setCustomTargetUrl(state.url);
      notify(`项目已运行于 ${state.url}，现在可以一键批量仿真截图！`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '启动项目失败', 'error');
    } finally {
      setStartingRunner(false);
    }
  };

  const handleStopRunner = async () => {
    await window.easywrite.runnerStop();
    notify('已停止项目运行进程', 'info');
  };

  const handleCapture = async () => {
    const baseUrl = customTargetUrl.trim() || runnerState.url;
    if (!baseUrl) {
      notify('请先点击「一键运行项目」，或直接填入要截图的本地/在线 URL', 'warning');
      return;
    }
    const routes: CaptureRouteSpec[] = routesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [routePart, labelPart] = line.split('|').map((s) => s.trim());
        return {
          route: routePart || '/',
          label: labelPart || routePart || '主界面演示',
          waitMs: 900,
        };
      });

    setCapturing(true);
    try {
      const shots = await window.easywrite.captureRoutes({
        baseUrl,
        routes: routes.length ? routes : [{ route: '/', label: '首页概览' }],
        bucket: activeProject?.name || 'web-capture',
        device,
        frameStyle,
      });
      setCapturedShots((prev) => [...shots, ...prev]);
      notify(`成功截取并美化 ${shots.length} 张高清项目演示图！`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '仿真截图失败', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const handleGenerateArticleWithShots = async () => {
    if (!activeProject && capturedShots.length === 0) {
      notify('请先解析项目或截取至少一张演示截图', 'warning');
      return;
    }
    setCreatingArticle(true);
    try {
      const targetPlatforms: PlatformId[] = ['csdn', 'oschina', 'zhihu', 'wechat', 'xiaohongshu', 'douyin'];
      const variants: Partial<Record<PlatformId, MediaPlatformVariant>> = {};
      let firstContent = '';
      let title = activeProject ? `${activeProject.name} 深度实战图文解析` : '项目实测图文解析';

      for (const p of targetPlatforms) {
        const res = await window.easywrite.aiGenerateVariant({
          platform: p,
          prompt: `围绕项目「${activeProject?.name || '目标项目'}」撰写图文并茂的实战拆解与界面评测文章，务必自然穿插所有实测截图并配详细说明`,
          projectId: activeProject?.id,
          screenshots: capturedShots,
          baseContent: firstContent || undefined,
        });
        variants[p] = res.variant;
        if (!firstContent) {
          firstContent = res.variant.content;
          title = res.variant.title;
        }
      }

      const now = new Date().toISOString();
      const article: MediaArticle = {
        id: `art_${Date.now().toString(36)}`,
        title,
        sourceType: activeProject?.sourceType === 'github' ? 'github' : 'local-project',
        sourceRef: activeProject?.repoUrl || activeProject?.localPath || customTargetUrl,
        prompt: `基于项目 ${activeProject?.name || ''} 与 ${capturedShots.length} 张仿真截图生成`,
        projectSnapshotId: activeProject?.id,
        screenshots: capturedShots,
        baseContent: firstContent,
        variants,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await saveArticle(article);
      setActiveArticle(saved.id);
      setNav('media');
      notify('已带着实测美化截图一次性生成 6 大平台图文草稿！', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '图文成稿失败', 'error');
    } finally {
      setCreatingArticle(false);
    }
  };

  const handleAttachToArticle = async () => {
    const targetId = attachArticleId || articles[0]?.id;
    const art = articles.find((a) => a.id === targetId);
    if (!art || capturedShots.length === 0) return;
    await saveArticle({
      ...art,
      screenshots: [...capturedShots, ...art.screenshots],
    });
    setActiveArticle(art.id);
    setNav('media');
    notify(`已将 ${capturedShots.length} 张美化截图附加到《${art.title}》，可直接插入正文！`, 'success');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Import Bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
        <div className="flex items-center gap-2 text-sm font-bold">
          <FolderGit2 className="h-4 w-4 text-emerald-600" />
          GitHub / 本地项目解析与仿真截图室
        </div>
        <div className="flex min-w-[320px] flex-1 items-center gap-2">
          <input
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleAnalyze()}
            placeholder="输入 GitHub 仓库（如 https://github.com/owner/repo）或选择本地项目目录..."
            className="ew-input flex-1 rounded-xl px-3.5 py-2 text-xs"
          />
          <button
            onClick={() => void handlePickLocalFolder()}
            className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
          >
            <FolderOpen className="h-3.5 w-3.5" /> 选本地目录
          </button>
          <button
            disabled={analyzing}
            onClick={() => void handleAnalyze()}
            className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            {analyzing ? '正在克隆/扫描...' : '深度解析项目'}
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Project List */}
        <div className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs font-bold text-[var(--text-secondary)]">
            已解析项目 ({projects.length})
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
            {projects.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--text-muted)]">
                暂无已解析项目，请在顶部粘贴 GitHub 地址或选择本地项目文件夹。
              </div>
            ) : (
              projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => selectProject(p.id)}
                  className={`group cursor-pointer rounded-xl border p-3 transition ${
                    p.id === activeProject?.id
                      ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)]'
                      : 'border-transparent hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold">{p.name}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void window.easywrite.deleteProject(p.id).then(() => refreshAll());
                      }}
                      className="opacity-0 transition group-hover:opacity-100 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[var(--text-secondary)]">{p.framework}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {p.techStack.slice(0, 3).map((t) => (
                      <span
                        key={t}
                        className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Center + Right Studio Workspace */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-5xl space-y-5">
            {/* Project Capsule Card */}
            {activeProject && (
              <div className="ew-card rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold">{activeProject.name}</h2>
                      <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {activeProject.framework}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-muted)]">
                      {activeProject.repoUrl || activeProject.localPath}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeProject.techStack.map((t) => (
                      <span
                        key={t}
                        className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-semibold"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <pre className="max-h-40 overflow-auto rounded-xl bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {activeProject.treeSummary}
                  </pre>
                  <div className="space-y-1.5 rounded-xl bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-secondary)]">
                    <div className="font-bold text-[var(--text-primary)]">自动探测亮点</div>
                    {activeProject.highlights.map((h, i) => (
                      <div key={i}>• {h}</div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Live Sandbox Runner + Capture Controller */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Step 1: Run Project */}
              <div className="ew-card space-y-3 rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-bold">
                    <Terminal className="h-4 w-4 text-[var(--accent)]" />
                    1. 一键运行项目（沙箱预览服务）
                  </h3>
                  {runnerState.running ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600">
                      <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                      运行中
                    </span>
                  ) : (
                    <span className="text-[11px] text-[var(--text-muted)]">未运行</span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    value={runCommand || activeProject?.detectedRunCommand || 'builtin:static'}
                    onChange={(e) => setRunCommand(e.target.value)}
                    placeholder="启动命令（如 npm run dev 或 builtin:static）"
                    className="ew-input col-span-2 rounded-xl px-3 py-2 font-mono text-xs"
                  />
                  <input
                    type="number"
                    value={runPort || activeProject?.detectedPort || 5173}
                    onChange={(e) => setRunPort(Number(e.target.value))}
                    placeholder="端口"
                    className="ew-input rounded-xl px-3 py-2 font-mono text-xs"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    disabled={startingRunner || !activeProject}
                    onClick={() => void handleStartRunner()}
                    className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    {startingRunner ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    启动项目
                  </button>
                  <button
                    disabled={!runnerState.running}
                    onClick={() => void handleStopRunner()}
                    className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                  >
                    <Square className="h-3.5 w-3.5" /> 停止
                  </button>
                  {runnerState.url && (
                    <button
                      onClick={() => void window.easywrite.openPath(runnerState.url)}
                      className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
                    >
                      <Globe className="h-3.5 w-3.5" /> {runnerState.url}
                    </button>
                  )}
                </div>

                <div className="h-36 overflow-y-auto rounded-xl bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {runnerState.logs.length === 0 ? (
                    <span className="text-zinc-500">
                      启动日志将实时显示在这里（静态 HTML 项目支持 builtin:static 零依赖秒启）。
                    </span>
                  ) : (
                    runnerState.logs.map((line, i) => <div key={i}>{line}</div>)
                  )}
                </div>
              </div>

              {/* Step 2: Chromium Simulation Capture */}
              <div className="ew-card space-y-3 rounded-2xl p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <Camera className="h-4 w-4 text-emerald-600" />
                  2. Chromium 多视口仿真截图 & 自动美化
                </h3>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                    目标预览地址（自动关联已启动服务，也可直接填任意本地/在线网址）
                  </label>
                  <input
                    value={customTargetUrl || runnerState.url}
                    onChange={(e) => setCustomTargetUrl(e.target.value)}
                    placeholder="http://127.0.0.1:5173 或 https://example.com"
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
                  />
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="text-[var(--text-muted)]">快捷地址：</span>
                    {[
                      ['Vite :5173', 'http://127.0.0.1:5173'],
                      ['Next/Node :3000', 'http://127.0.0.1:3000'],
                      ['Java/Vue :8080', 'http://127.0.0.1:8080'],
                      ['FastAPI :8000', 'http://127.0.0.1:8000'],
                    ].map(([label, url]) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => setCustomTargetUrl(url)}
                        className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                      仿真设备视口
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['desktop', '桌面', Monitor],
                          ['laptop', '笔电', Laptop],
                          ['mobile', '手机', Smartphone],
                        ] as const
                      ).map(([k, label, Icon]) => (
                        <button
                          key={k}
                          onClick={() => setDevice(k)}
                          className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-semibold ${
                            device === k
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border-subtle)]'
                          }`}
                        >
                          <Icon className="h-3 w-3" /> {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                      自动美化包装样式
                    </label>
                    <select
                      value={frameStyle}
                      onChange={(e) =>
                        setFrameStyle(e.target.value as ArticleScreenshot['frameStyle'])
                      }
                      className="ew-input w-full rounded-xl px-2.5 py-1.5 text-xs"
                    >
                      <option value="macos">macOS 精致窗口 + 渐变底纹</option>
                      <option value="browser">清爽浏览器框 + 青蓝渐变</option>
                      <option value="minimal">极简圆角投影</option>
                      <option value="none">无包装原始截图</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                    批量巡航路由清单（每行一条：`路由 | 图注名称`）
                  </label>
                  <textarea
                    value={routesText}
                    onChange={(e) => setRoutesText(e.target.value)}
                    rows={3}
                    className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
                  />
                </div>

                <button
                  disabled={capturing}
                  onClick={() => void handleCapture()}
                  className="ew-btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold"
                >
                  {capturing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                  {capturing ? '正在无头浏览器渲染并合成美化图...' : '一键仿真截图并套用美化边框'}
                </button>
              </div>
            </div>

            {/* Captured Beautified Gallery */}
            <div className="ew-card rounded-2xl p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold">3. 实测美化截图画廊 ({capturedShots.length})</h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    截图完成后可直接生成图文并茂的多平台文章，或附加到已有草稿中。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {articles.length > 0 && capturedShots.length > 0 && (
                    <>
                      <select
                        value={attachArticleId || articles[0]?.id}
                        onChange={(e) => setAttachArticleId(e.target.value)}
                        className="ew-input rounded-xl px-2.5 py-1.5 text-xs"
                      >
                        {articles.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.title.slice(0, 24)}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => void handleAttachToArticle()}
                        className="ew-btn-subtle rounded-xl px-3 py-1.5 text-xs font-semibold"
                      >
                        附加到选中稿件
                      </button>
                    </>
                  )}
                  <button
                    disabled={creatingArticle || (!activeProject && capturedShots.length === 0)}
                    onClick={() => void handleGenerateArticleWithShots()}
                    className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    {creatingArticle ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    带着截图一键生成 6 大平台图文稿
                  </button>
                </div>
              </div>

              {capturedShots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-subtle)] py-12 text-center text-xs text-[var(--text-muted)]">
                  尚未截取仿真画面，请先启动项目或输入预览 URL 后点击「一键仿真截图」。
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {capturedShots.map((shot) => (
                    <div
                      key={shot.id}
                      className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                    >
                      <LocalImage
                        filePath={shot.styledPath || shot.rawPath}
                        alt={shot.label}
                        className="h-56 w-full object-contain bg-[var(--bg-subtle)] p-2"
                      />
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-bold">{shot.label}</div>
                          <div className="truncate text-[11px] text-[var(--text-muted)]">
                            {shot.route} · {shot.width}×{shot.height} · {shot.frameStyle}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            onClick={() => void window.easywrite.openPath(shot.styledPath || shot.rawPath)}
                            className="ew-btn-subtle rounded-lg px-2.5 py-1 text-[11px]"
                          >
                            查看原图
                          </button>
                          <button
                            onClick={() =>
                              setCapturedShots((prev) => prev.filter((item) => item.id !== shot.id))
                            }
                            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                            title="移除此截图"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
