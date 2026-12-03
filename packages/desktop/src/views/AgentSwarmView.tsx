import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Cpu,
  Edit3,
  ExternalLink,
  FolderGit2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  MEDIA_PLATFORMS,
  PLATFORMS,
  type AgentEngineType,
  type AgentWorkerProfile,
  type PlatformId,
  type SwarmSubTask,
} from '@easywrite/core/shared';
import { PlatformGlyph } from '../components/PlatformGlyph';
import { useAppStore } from '../store/useAppStore';

const ENGINE_LABELS: Record<AgentEngineType, string> = {
  picoclaw: 'PicoClaw',
  openclaw: 'OpenClaw',
  claude: 'Claude Code',
  codex: 'Codex CLI',
  gemini: 'Gemini CLI',
  builtin_ai: '内置并发 AI',
  custom_cli: '自定义 CLI',
};

const DEFAULT_ARGS_BY_ENGINE: Record<AgentEngineType, string> = {
  picoclaw: 'agent -m "{prompt}"',
  openclaw: 'agent -m "{prompt}"',
  claude: '-p "{prompt}"',
  codex: 'exec "{prompt}"',
  gemini: '-p "{prompt}"',
  builtin_ai: '',
  custom_cli: '"{prompt}"',
};

function taskStatusMeta(status: SwarmSubTask['status']) {
  switch (status) {
    case 'queued':
      return { label: '排队等待', cls: 'planned', spinning: false };
    case 'running':
      return { label: '子代理写作中', cls: 'draft_synced', spinning: true };
    case 'reviewing':
      return { label: '云端 AI 二次审稿中', cls: 'awaiting_publish', spinning: true };
    case 'writing_done':
      return { label: '写稿完成', cls: 'draft_synced', spinning: false };
    case 'pushing_draft':
      return { label: '写入草稿箱中', cls: 'awaiting_publish', spinning: true };
    case 'awaiting_publish':
      return { label: '草稿已就绪 · 等你点发布', cls: 'published', spinning: false };
    case 'completed':
      return { label: '已本地归档', cls: 'draft_synced', spinning: false };
    case 'failed':
      return { label: '执行失败', cls: 'failed', spinning: false };
    case 'cancelled':
      return { label: '已中止', cls: 'planned', spinning: false };
  }
}

export function AgentSwarmView() {
  const agentEngines = useAppStore((s) => s.agentEngines);
  const agentProfiles = useAppStore((s) => s.agentProfiles);
  const swarmMissions = useAppStore((s) => s.swarmMissions);
  const accounts = useAppStore((s) => s.accounts);
  const projects = useAppStore((s) => s.projects);
  const refreshSwarm = useAppStore((s) => s.refreshSwarm);
  const dispatchSwarmMission = useAppStore((s) => s.dispatchSwarmMission);
  const cancelSwarmMission = useAppStore((s) => s.cancelSwarmMission);
  const deleteSwarmMission = useAppStore((s) => s.deleteSwarmMission);
  const saveAgentProfile = useAppStore((s) => s.saveAgentProfile);
  const deleteAgentProfile = useAppStore((s) => s.deleteAgentProfile);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const setNav = useAppStore((s) => s.setNav);
  const notify = useAppStore((s) => s.notify);

  const [tab, setTab] = useState<'dispatch' | 'fleet'>('dispatch');
  const [topic, setTopic] = useState('');
  const [publicRepoUrl, setPublicRepoUrl] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>([
    'csdn',
    'zhihu',
    'wechat',
    'xiaohongshu',
  ]);
  const [dispatchMode, setDispatchMode] = useState<'auto' | 'engine'>('auto');
  const [preferredEngine, setPreferredEngine] = useState<AgentEngineType>('picoclaw');
  const [maxConcurrency, setMaxConcurrency] = useState(3);
  const [autoPushDraft, setAutoPushDraft] = useState(true);
  const [enableCloudReview, setEnableCloudReview] = useState(true);
  const [fallbackToBuiltinAi, setFallbackToBuiltinAi] = useState(true);
  const [notifyFeishu, setNotifyFeishu] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [selectedMissionId, setSelectedMissionId] = useState<string>('');
  const [detecting, setDetecting] = useState(false);
  const [pushingTaskId, setPushingTaskId] = useState<string | null>(null);

  // Worker profile editor modal
  const [editingProfile, setEditingProfile] = useState<AgentWorkerProfile | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const activeMission = useMemo(
    () => swarmMissions.find((m) => m.id === selectedMissionId) || swarmMissions[0] || null,
    [swarmMissions, selectedMissionId]
  );

  const connectedSet = useMemo(
    () =>
      new Set(
        accounts
          .filter((a) => a.status === 'connected' || a.status === 'api_configured')
          .map((a) => a.platform)
      ),
    [accounts]
  );

  const togglePlatform = (pid: PlatformId) => {
    setSelectedPlatforms((prev) =>
      prev.includes(pid) ? (prev.length > 1 ? prev.filter((p) => p !== pid) : prev) : [...prev, pid]
    );
  };

  const handleDispatch = async () => {
    const raw = topic.trim();
    if (!raw && !selectedProjectId) {
      notify('请输入文章主题、写作要求或粘贴 GitHub 项目地址', 'warning');
      return;
    }
    const proj = projects.find((p) => p.id === selectedProjectId);
    const finalTopic = raw || (proj ? `深度实战拆解开源项目 ${proj.name} 的核心架构与上手体验` : '');
    setDispatching(true);
    try {
      const mission = await dispatchSwarmMission({
        topic: finalTopic,
        publicRepoUrl: publicRepoUrl.trim() || undefined,
        platforms: selectedPlatforms,
        projectSnapshotId: selectedProjectId || undefined,
        dispatchMode,
        preferredEngine: dispatchMode === 'engine' ? preferredEngine : undefined,
        autoPushDraft,
        enableCloudReview,
        notifyFeishu,
        fallbackToBuiltinAi,
        maxConcurrency,
      });
      setSelectedMissionId(mission.id);
      setTopic('');
      notify(
        `已派出 ${mission.tasks.length} 个子代理并行写稿${
          autoPushDraft ? '，写完将自动写入已授权平台草稿箱' : ''
        }！`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : '派单失败', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleManualPushTask = async (task: SwarmSubTask) => {
    if (!task.articleId) return;
    setPushingTaskId(task.id);
    try {
      const articles = await window.easywrite.listArticles();
      const art = articles.find((a) => a.id === task.articleId);
      const v = art?.variants[task.platform];
      if (!art || !v) {
        notify('未找到对应的本地稿件版本', 'warning');
        return;
      }
      const rec = await window.easywrite.pushDraft({
        targetType: 'media_article',
        targetId: art.id,
        platform: task.platform,
        title: v.title,
        content: v.content,
        htmlContent: v.htmlContent,
        summary: v.summary,
        tags: v.tags,
        coverImagePath: v.coverImagePath,
        keepWindowOpen: true,
      });
      notify(rec.message, rec.status === 'success' ? 'success' : 'warning');
    } catch (err) {
      notify(err instanceof Error ? err.message : '推送失败', 'error');
    } finally {
      setPushingTaskId(null);
    }
  };

  const handleOpenNewProfile = () => {
    const now = new Date().toISOString();
    setEditingProfile({
      id: '',
      name: 'PicoClaw · 专栏新写手',
      engine: 'picoclaw',
      role: '深度文章与实战教程专家',
      platforms: ['csdn', 'zhihu'],
      command: 'picoclaw',
      argsTemplate: 'agent -m "{prompt}"',
      systemPrompt: '你是资深技术与自媒体作家，注重干货密度、清晰结构与读者共鸣。',
      enabled: true,
      concurrency: 2,
      createdAt: now,
      updatedAt: now,
    });
  };

  const handleSaveProfile = async () => {
    if (!editingProfile || !editingProfile.name.trim()) {
      notify('请输入子代理名称', 'warning');
      return;
    }
    setSavingProfile(true);
    try {
      await saveAgentProfile(editingProfile);
      notify(`已保存子代理配置：${editingProfile.name}`, 'success');
      setEditingProfile(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRedetect = async () => {
    setDetecting(true);
    try {
      await refreshSwarm();
      notify('已完成本机外部 Agent 环境重新检测', 'info');
    } finally {
      setDetecting(false);
    }
  };

  const picoclawReady = agentEngines.find((e) => e.engine === 'picoclaw')?.available;
  const claudeReady = agentEngines.find((e) => e.engine === 'claude')?.available;
  const awaitingCount =
    activeMission?.tasks.filter((t) => t.status === 'awaiting_publish').length || 0;

  return (
    <div className="h-full overflow-y-auto px-5 pb-6 pt-2">
      <div className="mx-auto max-w-[1680px] space-y-4">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
              多子代理 Agent 派单中心
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              同时派出多个 PicoClaw / Claude Code / OpenClaw / 内置并发 AI 子代理并行撰写各平台稿件并自动写入草稿箱，写完你只需点发布。
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="ew-nav-track">
              <button
                onClick={() => setTab('dispatch')}
                className={`ew-nav-pill ${tab === 'dispatch' ? 'active' : ''}`}
              >
                <Bot className="h-3.5 w-3.5" />
                派单与实时看板
              </button>
              <button
                onClick={() => setTab('fleet')}
                className={`ew-nav-pill ${tab === 'fleet' ? 'active' : ''}`}
              >
                <Settings2 className="h-3.5 w-3.5" />
                子代理池 ({agentProfiles.filter((p) => p.enabled).length})
              </button>
            </div>
            {tab === 'fleet' && (
              <button
                onClick={handleOpenNewProfile}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                新增子代理
              </button>
            )}
          </div>
        </div>

        {/* ==================== TAB 1: DISPATCH & LIVE SWARM BOARD ==================== */}
        {tab === 'dispatch' && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[440px_minmax(0,1fr)]">
            {/* LEFT: Mission Composer Panel */}
            <section className="ew-panel flex flex-col gap-4 p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <Cpu className="h-4 w-4 text-[var(--accent)]" />
                  下达多子代理写作任务
                </h2>
                <button
                  onClick={() => setTab('fleet')}
                  className="text-[11.5px] font-medium text-[var(--accent)] hover:underline"
                >
                  环境状态：{picoclawReady ? 'PicoClaw 就绪' : claudeReady ? 'Claude 就绪' : '内置 AI 就绪'} ›
                </button>
              </div>

              {/* Topic & Brief */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  选题描述 / 写作要求 / GitHub 仓库地址
                </label>
                <textarea
                  rows={4}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="例如：对比介绍我开源的 EasyWrite 跨平台写作工具，重点讲清楚 CSDN 自动传图床、知乎正文排版与多 Agent 并行写作体验（也可直接粘贴 https://github.com/owner/repo）"
                  className="ew-input w-full resize-none rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed"
                />
              </div>

              {/* Optional Existing Analyzed Project Picker */}
              {projects.length > 0 && (
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <FolderGit2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                    可选关联已解析项目（自动把源码架构喂给全部子代理）
                  </label>
                  <select
                    value={selectedProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                    className="ew-input w-full rounded-xl py-2 pl-3 pr-8 text-xs"
                  >
                    <option value="">不关联已有项目（仅按上方描述或新 URL）</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}（{p.techStack.slice(0, 3).join('/')}）
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Target Platforms Multi-Select */}
              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    选择要并行写作的目标平台（每个平台派 1 个子代理）
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    已选 {selectedPlatforms.length} 个
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {MEDIA_PLATFORMS.map((p) => {
                    const active = selectedPlatforms.includes(p.id);
                    const isConn = connectedSet.has(p.id);
                    return (
                      <button
                        key={p.id}
                        onClick={() => togglePlatform(p.id)}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <PlatformGlyph platform={p.id} size={18} />
                        <span className="truncate">{p.shortName}</span>
                        <span
                          title={isConn ? '已授权，写完可自动写入草稿箱' : '未授权，写完将先存档在本地'}
                          className={`ml-auto h-1.5 w-1.5 shrink-0 rounded-full ${
                            isConn ? 'bg-[#30d158]' : 'bg-[var(--text-muted)]/40'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Subagent Dispatch Strategy */}
              <div className="space-y-2.5 rounded-2xl bg-[var(--bg-subtle)] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--text-primary)]">子代理调度策略</span>
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <span>最大并发</span>
                    <select
                      value={maxConcurrency}
                      onChange={(e) => setMaxConcurrency(Number(e.target.value))}
                      className="ew-input rounded-lg px-2 py-0.5 font-mono text-xs"
                    >
                      {[1, 2, 3, 4, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} 路并行
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => setDispatchMode('auto')}
                    className={`rounded-full px-3 py-1 text-[11.5px] font-medium transition ${
                      dispatchMode === 'auto'
                        ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    按角色智能分工
                  </button>
                  {(['picoclaw', 'claude', 'openclaw', 'builtin_ai'] as AgentEngineType[]).map(
                    (eng) => {
                      const st = agentEngines.find((e) => e.engine === eng);
                      const isSel = dispatchMode === 'engine' && preferredEngine === eng;
                      return (
                        <button
                          key={eng}
                          onClick={() => {
                            setDispatchMode('engine');
                            setPreferredEngine(eng);
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium transition ${
                            isSel
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              st?.available ? 'bg-[#30d158]' : 'bg-[#ff9f0a]'
                            }`}
                          />
                          {ENGINE_LABELS[eng]}
                        </button>
                      );
                    }
                  )}
                </div>

                <div className="space-y-1.5 pt-1 text-[11.5px] text-[var(--text-secondary)]">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={enableCloudReview}
                      onChange={(e) => setEnableCloudReview(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>写完自动执行云端 AI 二次审稿（清除 C:\xxx、修正错误发布地址与 AI 腔）</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={autoPushDraft}
                      onChange={(e) => setAutoPushDraft(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>审稿通过后自动写入已授权平台草稿箱（内置页签打开，不弹新窗口）</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={fallbackToBuiltinAi}
                      onChange={(e) => setFallbackToBuiltinAi(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>外部 CLI（如 PicoClaw）未安装时，自动回退内置并发 AI 子代理</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={notifyFeishu}
                      onChange={(e) => setNotifyFeishu(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>全部完成后推送飞书群机器人卡片通知</span>
                  </label>
                </div>

                {enableCloudReview && (
                  <div className="pt-1">
                    <input
                      value={publicRepoUrl}
                      onChange={(e) => setPublicRepoUrl(e.target.value)}
                      placeholder="可选填真实公开项目/发布地址（如 https://github.com/u/repo），审稿时自动替换泄露的本地 C:\ 路径"
                      className="ew-input w-full rounded-xl px-3 py-1.5 text-[11px]"
                    />
                  </div>
                )}
              </div>

              <button
                disabled={dispatching}
                onClick={() => void handleDispatch()}
                className="ew-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full py-3 text-xs font-semibold shadow-md"
              >
                {dispatching ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                {dispatching
                  ? '正在派发子代理...'
                  : `立即派出 ${selectedPlatforms.length} 个子代理并行写稿`}
              </button>
            </section>

            {/* RIGHT: Live Multi-Agent Swarm Execution Board */}
            <section className="ew-panel flex min-h-[540px] flex-col p-5">
              {/* Mission Switcher Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div className="flex items-center gap-2 overflow-x-auto">
                  <span className="shrink-0 text-xs font-semibold text-[var(--text-secondary)]">
                    任务批次
                  </span>
                  {swarmMissions.length === 0 ? (
                    <span className="text-xs text-[var(--text-muted)]">暂无派单记录</span>
                  ) : (
                    swarmMissions.slice(0, 6).map((m) => {
                      const isSel = activeMission?.id === m.id;
                      return (
                        <button
                          key={m.id}
                          onClick={() => setSelectedMissionId(m.id)}
                          className={`inline-flex max-w-[200px] items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium transition ${
                            isSel
                              ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              m.status === 'running'
                                ? 'animate-pulse bg-[#0a84ff]'
                                : m.status === 'awaiting_publish' || m.status === 'completed'
                                  ? 'bg-[#30d158]'
                                  : m.status === 'partial_failed'
                                    ? 'bg-[#ff9f0a]'
                                    : 'bg-[var(--text-muted)]'
                            }`}
                          />
                          <span className="truncate">{m.topic}</span>
                        </button>
                      );
                    })
                  )}
                </div>

                {activeMission && (
                  <div className="flex items-center gap-2">
                    {activeMission.status === 'running' && (
                      <button
                        onClick={() => void cancelSwarmMission(activeMission.id)}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--crit-bg)] px-3 py-1 text-xs font-semibold text-[var(--crit)]"
                      >
                        <Square className="h-3 w-3" />
                        中止任务
                      </button>
                    )}
                    {activeMission.articleId && (
                      <button
                        onClick={() => {
                          setActiveArticle(activeMission.articleId!);
                          setNav('media');
                        }}
                        className="ew-btn-subtle inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold"
                      >
                        打开汇总稿件
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      onClick={() => void deleteSwarmMission(activeMission.id)}
                      className="rounded-full p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--crit)]"
                      title="删除此批次记录"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Active Mission Details & Subagent Cards */}
              {activeMission ? (
                <div className="mt-4 flex flex-1 flex-col gap-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--bg-subtle)] px-4 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {activeMission.topic}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        派发于 {activeMission.createdAt.slice(5, 19).replace('T', ' ')} · 共{' '}
                        {activeMission.tasks.length} 个子代理 · 最大 {activeMission.maxConcurrency} 路并发
                      </div>
                    </div>
                    {awaitingCount > 0 && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--good-bg)] px-3 py-1 text-xs font-semibold text-[var(--good)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {awaitingCount} 个平台草稿已就绪，点击下方直接发布！
                      </span>
                    )}
                  </div>

                  {/* Per-Subagent Cards Grid */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {activeMission.tasks.map((task) => {
                      const st = taskStatusMeta(task.status);
                      const sec = task.durationMs ? `${(task.durationMs / 1000).toFixed(1)}s` : '';
                      return (
                        <div
                          key={task.id}
                          className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <PlatformGlyph platform={task.platform} size={26} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-bold text-[var(--text-primary)]">
                                    {PLATFORMS[task.platform].name}
                                  </span>
                                  <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                                    {ENGINE_LABELS[task.engine]}
                                  </span>
                                </div>
                                <div className="truncate text-[11px] text-[var(--text-muted)]">
                                  {task.workerName}
                                  {task.wordCount ? ` · ${task.wordCount.toLocaleString()} 字` : ''}
                                  {sec ? ` · ${sec}` : ''}
                                </div>
                              </div>
                            </div>

                            <span className={`ew-st-chip ${st.cls}`}>
                              {st.spinning ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <span className="dot" />
                              )}
                              {st.label}
                            </span>
                          </div>

                          {task.title && (
                            <div className="mt-2.5 truncate text-xs font-semibold text-[var(--text-primary)]">
                              《{task.title}》
                            </div>
                          )}

                          {/* Cloud AI Second-Pass Review Report Card */}
                          {task.reviewReport && (
                            <div
                              className={`mt-2 rounded-xl px-3 py-2 text-[11px] ${
                                task.reviewReport.passed
                                  ? 'bg-[var(--good-bg)] text-[var(--good)]'
                                  : 'bg-[var(--warn-bg)] text-[var(--warn)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 font-semibold">
                                <span className="inline-flex items-center gap-1">
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  二次审稿 {task.reviewReport.score} 分
                                  {task.reviewReport.fixedIssues.length > 0
                                    ? ` · 自动修复 ${task.reviewReport.fixedIssues.length} 项`
                                    : ' · 未检出路径/格式风险'}
                                </span>
                                <span className="text-[10px] opacity-80">
                                  {task.reviewReport.usedCloudAi ? '云端 AI 复核' : '规则清洗'}
                                </span>
                              </div>
                              {task.reviewReport.fixedIssues.length > 0 && (
                                <div className="mt-1 space-y-0.5 text-[10.5px] opacity-90">
                                  {task.reviewReport.fixedIssues.slice(0, 3).map((fx, i) => (
                                    <div key={i} className="truncate">
                                      ✓ {fx}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Live Monospace Execution Log */}
                          <div className="mt-2.5 max-h-24 overflow-y-auto rounded-xl bg-[var(--bg-subtle)] px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                            {task.logs.slice(-6).map((line, i) => (
                              <div key={i} className="truncate">
                                {line}
                              </div>
                            ))}
                          </div>

                          {task.error && (
                            <div className="mt-2 flex items-start gap-1.5 rounded-xl bg-[var(--crit-bg)] px-3 py-2 text-[11px] text-[var(--crit)]">
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{task.error}</span>
                            </div>
                          )}

                          {/* Action Footer: 1-Click Publish / Edit / Push */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                            <span className="max-w-[200px] truncate text-[11px] text-[var(--text-muted)]">
                              {task.draftMessage || (task.status === 'running' ? '正在并发生成中...' : '本地草稿已归档')}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {task.articleId && (
                                <button
                                  onClick={() => {
                                    setActiveArticle(task.articleId!);
                                    setNav('media');
                                  }}
                                  className="ew-btn-subtle rounded-full px-2.5 py-1 text-[11px] font-medium"
                                >
                                  查看正文
                                </button>
                              )}
                              {task.status === 'awaiting_publish' ? (
                                <button
                                  onClick={() =>
                                    void window.easywrite.openPlatformDraftBox(
                                      task.platform,
                                      task.draftUrl || PLATFORMS[task.platform].draftBoxUrl
                                    )
                                  }
                                  className="ew-btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold"
                                >
                                  去平台发布
                                  <ExternalLink className="h-3 w-3" />
                                </button>
                              ) : task.articleId && task.status === 'completed' ? (
                                <button
                                  disabled={pushingTaskId === task.id}
                                  onClick={() => void handleManualPushTask(task)}
                                  className="ew-btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold"
                                >
                                  <Send className="h-3 w-3" />
                                  {pushingTaskId === task.id ? '推送中...' : '推到草稿箱'}
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                    <Bot className="h-7 w-7" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                    在左侧下达选题，立即派出多个子代理并行干活
                  </h3>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                    支持同时派出多个 PicoClaw、Claude Code、OpenClaw 或 EasyWrite 内置并发 AI 子代理，各写各的平台风格，写完自动归档并写入已授权平台草稿箱，你只需最后点发布。
                  </p>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB 2: SUBAGENT FLEET & LOCAL CLI DETECTOR ==================== */}
        {tab === 'fleet' && (
          <div className="space-y-4">
            {/* Local Agent Engine Auto-Detection Grid */}
            <section className="ew-panel p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Terminal className="h-4 w-4 text-[var(--accent)]" />
                    本机外部子代理引擎检测
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    自动扫描本机 PATH 与常见目录（`go/bin`、`npm`、`.local/bin`），也可在下方子代理配置中直接填写绝对路径（如 `D:\tools\picoclaw.exe`）。
                  </p>
                </div>
                <button
                  disabled={detecting}
                  onClick={() => void handleRedetect()}
                  className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${detecting ? 'animate-spin' : ''}`} />
                  重新检测本机环境
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {agentEngines.map((eng) => (
                  <div
                    key={eng.engine}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">{eng.label}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                          eng.available
                            ? 'bg-[var(--good-bg)] text-[var(--good)]'
                            : 'bg-[var(--warn-bg)] text-[var(--warn)]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            eng.available ? 'bg-[var(--good)]' : 'bg-[#ff9f0a]'
                          }`}
                        />
                        {eng.available ? '已就绪' : '未检测到'}
                      </span>
                    </div>
                    <div className="mt-2 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                      {eng.resolvedPath || eng.installHint}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Configured Subagent Profiles */}
            <section className="ew-panel p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">已配置的子代理写手队伍（按平台智能分工）</h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    你可以为不同平台绑定不同的 PicoClaw / Claude / 自定义 CLI 子代理和专属写作人设
                  </p>
                </div>
                <button
                  onClick={handleOpenNewProfile}
                  className="ew-btn-primary inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增子代理
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {agentProfiles.map((prof) => (
                  <div
                    key={prof.id}
                    className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--text-primary)]">
                              {prof.name}
                            </span>
                            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                              {ENGINE_LABELS[prof.engine]}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-secondary)]">{prof.role}</div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setEditingProfile({ ...prof, platforms: [...prof.platforms] })}
                            className="ew-btn-subtle rounded-full p-1.5"
                            title="编辑子代理"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => void deleteAgentProfile(prof.id)}
                            className="rounded-full p-1.5 text-[var(--text-muted)] hover:bg-[var(--crit-bg)] hover:text-[var(--crit)]"
                            title="删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                        {prof.engine === 'builtin_ai'
                          ? '使用 EasyWrite 内置大模型并发通道'
                          : `${prof.command} ${prof.argsTemplate}`}
                      </div>

                      <p className="mt-2 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                        人设指令：{prof.systemPrompt}
                      </p>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {prof.platforms.map((pid) => (
                          <span
                            key={pid}
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] py-0.5 pl-1 pr-2 text-[11px]"
                          >
                            <PlatformGlyph platform={pid} size={14} />
                            {PLATFORMS[pid].shortName}
                          </span>
                        ))}
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={prof.enabled}
                          onChange={(e) =>
                            void saveAgentProfile({ ...prof, enabled: e.target.checked })
                          }
                          className="accent-[var(--accent)]"
                        />
                        {prof.enabled ? '已启用' : '已停用'}
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Modal: Create / Edit Subagent Worker Profile */}
      {editingProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setEditingProfile(null)}
        >
          <div className="ew-panel w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {editingProfile.id ? '编辑子代理写手' : '新增子代理写手'}
              </h3>
              <button
                onClick={() => setEditingProfile(null)}
                className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">子代理名称</label>
                  <input
                    value={editingProfile.name}
                    onChange={(e) => setEditingProfile({ ...editingProfile, name: e.target.value })}
                    className="ew-input w-full rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--text-secondary)]">引擎类型</label>
                  <select
                    value={editingProfile.engine}
                    onChange={(e) => {
                      const nextEng = e.target.value as AgentEngineType;
                      setEditingProfile({
                        ...editingProfile,
                        engine: nextEng,
                        command: nextEng === 'custom_cli' ? editingProfile.command : nextEng,
                        argsTemplate: DEFAULT_ARGS_BY_ENGINE[nextEng],
                      });
                    }}
                    className="ew-input w-full rounded-xl px-3 py-2"
                  >
                    {(Object.keys(ENGINE_LABELS) as AgentEngineType[]).map((eng) => (
                      <option key={eng} value={eng}>
                        {ENGINE_LABELS[eng]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">角色定位</label>
                <input
                  value={editingProfile.role}
                  onChange={(e) => setEditingProfile({ ...editingProfile, role: e.target.value })}
                  placeholder="例如：CSDN 深度实战技术主笔"
                  className="ew-input w-full rounded-xl px-3 py-2"
                />
              </div>

              {editingProfile.engine !== 'builtin_ai' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                      命令名或绝对路径
                    </label>
                    <input
                      value={editingProfile.command}
                      onChange={(e) => setEditingProfile({ ...editingProfile, command: e.target.value })}
                      placeholder="picoclaw 或 D:\bin\picoclaw.exe"
                      className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                      参数模板（`{'{prompt}'}` 占位）
                    </label>
                    <input
                      value={editingProfile.argsTemplate}
                      onChange={(e) =>
                        setEditingProfile({ ...editingProfile, argsTemplate: e.target.value })
                      }
                      placeholder='agent -m "{prompt}"'
                      className="ew-input w-full rounded-xl px-3 py-2 font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1.5 block font-medium text-[var(--text-secondary)]">
                  负责平台（智能分工模式优先匹配）
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {MEDIA_PLATFORMS.map((p) => {
                    const sel = editingProfile.platforms.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        onClick={() => {
                          const next = sel
                            ? editingProfile.platforms.filter((x) => x !== p.id)
                            : [...editingProfile.platforms, p.id];
                          setEditingProfile({
                            ...editingProfile,
                            platforms: next.length > 0 ? next : [p.id],
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                          sel
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <PlatformGlyph platform={p.id} size={14} />
                        {p.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[var(--text-secondary)]">
                  专属人设与写作规范（System Prompt）
                </label>
                <textarea
                  rows={3}
                  value={editingProfile.systemPrompt}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, systemPrompt: e.target.value })
                  }
                  className="ew-input w-full resize-none rounded-xl px-3 py-2"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setEditingProfile(null)}
                className="ew-btn-subtle rounded-full px-4 py-1.5 text-xs font-semibold"
              >
                取消
              </button>
              <button
                disabled={savingProfile}
                onClick={() => void handleSaveProfile()}
                className="ew-btn-primary rounded-full px-5 py-1.5 text-xs font-semibold"
              >
                {savingProfile ? '保存中...' : '保存子代理'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
