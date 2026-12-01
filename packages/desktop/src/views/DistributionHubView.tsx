import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  LogIn,
  LogOut,
  Play,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { PLATFORM_LIST, PLATFORMS, type PlatformId } from '@easywrite/core/shared';
import { useAppStore } from '../store/useAppStore';

const CLI_PRESETS = [
  { label: '能力清单 (Agent Schema)', args: ['capabilities', '--json'] },
  { label: '平台授权状态', args: ['auth', 'status', '--json'] },
  { label: 'Bridge 连通性', args: ['bridge', 'status', '--json'] },
  { label: '列出小说项目', args: ['novel', 'list', '--json'] },
  { label: '列出草稿列表', args: ['draft', 'list', '--json'] },
];

export function DistributionHubView() {
  const accounts = useAppStore((s) => s.accounts);
  const pushRecords = useAppStore((s) => s.pushRecords);
  const bridgeInfo = useAppStore((s) => s.bridgeInfo);
  const setAccounts = useAppStore((s) => s.setAccounts);
  const notify = useAppStore((s) => s.notify);

  const [checking, setChecking] = useState(false);
  const [cliCommandInput, setCliCommandInput] = useState('capabilities --json');
  const [cliOutput, setCliOutput] = useState('');
  const [cliRunning, setCliRunning] = useState(false);

  const handleCheckAll = async () => {
    setChecking(true);
    try {
      const updated = await window.easywrite.checkAllAccounts();
      setAccounts(updated);
      notify('已刷新全部 8 个平台的本机授权状态', 'success');
    } finally {
      setChecking(false);
    }
  };

  const handleLogin = async (platform: PlatformId) => {
    await window.easywrite.openPlatformLogin(platform);
    notify(
      `已打开 ${PLATFORMS[platform].name} 官方安全登录窗口，登录完成后关闭窗口即自动同步状态。`,
      'info'
    );
  };

  const handleDisconnect = async (platform: PlatformId) => {
    const updated = await window.easywrite.disconnectPlatform(platform);
    setAccounts(updated);
    notify(`已清除 ${PLATFORMS[platform].name} 的本机登录会话`, 'info');
  };

  const runCli = async (args: string[]) => {
    setCliRunning(true);
    setCliCommandInput(args.join(' '));
    try {
      const res = await window.easywrite.runCliCommand(args);
      setCliOutput(
        `$ easywrite ${args.join(' ')}\n[exit ${res.exitCode}]\n\n${res.stdout || res.stderr || '(无输出)'}`
      );
    } catch (err) {
      setCliOutput(`执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCliRunning(false);
    }
  };

  const agentPromptSnippet = `你可以使用本机已安装的 EasyWrite CLI 来完成长篇小说续写、GitHub 项目源码分析、仿真截图与多平台草稿箱同步（仅存草稿）：
1. 查看完整 JSON 能力清单：node "${bridgeInfo?.cliPath || 'packages/cli/dist/index.cjs'}" capabilities --json
2. 分析项目并生成多平台草稿：easywrite generate article --project <path-or-github-url> --platforms csdn,zhihu,wechat,xiaohongshu --json
3. 运行项目并自动截图美化：easywrite project capture <url-or-path> --routes /,/demo --frame macos --json
4. 将草稿推送至目标平台草稿箱：easywrite draft push <article-id> --to csdn,zhihu,oschina,wechat --json`;

  return (
    <div className="h-full overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Platform Account Connection Matrix */}
        <div className="ew-card rounded-2xl p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                8 大平台安全授权与草稿箱连接中心
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                每个平台使用独立隔离持久化会话（persist partition），登录凭证仅存于本机；同步时<strong>仅存草稿、绝不自动发布、绝不绕过平台安全校验</strong>。
              </p>
            </div>
            <button
              disabled={checking}
              onClick={() => void handleCheckAll()}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              刷新全部连接状态
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORM_LIST.map((p) => {
              const acc = accounts.find((a) => a.platform === p.id);
              const isConnected = acc?.status === 'connected' || acc?.status === 'api_configured';
              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 text-sm font-bold">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: p.accentColor }}
                        />
                        {p.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isConnected
                            ? 'bg-emerald-500/15 text-emerald-600'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {acc?.status === 'api_configured'
                          ? '官方 API 就绪'
                          : isConnected
                            ? '已授权'
                            : '未连接'}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {acc?.note || p.draftBehaviorHint}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center gap-1.5">
                    <button
                      onClick={() => void handleLogin(p.id)}
                      className="ew-btn-primary flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold"
                    >
                      <LogIn className="h-3 w-3" /> {isConnected ? '重新登录' : '安全登录'}
                    </button>
                    <button
                      onClick={() => void window.easywrite.openPlatformDraftBox(p.id)}
                      className="ew-btn-subtle rounded-lg p-1.5"
                      title="打开该平台草稿箱"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    {isConnected && acc?.status === 'connected' && (
                      <button
                        onClick={() => void handleDisconnect(p.id)}
                        className="ew-btn-subtle rounded-lg p-1.5 text-red-500"
                        title="清除本机登录态"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Agent-Friendly CLI Console */}
        <div className="ew-card rounded-2xl p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Terminal className="h-5 w-5 text-[var(--accent)]" />
                EasyWrite CLI & 外部 AI Agent 接入控制台
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                全部子命令均支持 <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">--json</code> 机器可读协议，并自动通过本地 Bridge（127.0.0.1:{bridgeInfo?.port || 18932}）复用桌面端已授权会话与 Chromium 截图引擎。
              </p>
            </div>
            <button
              onClick={async () => {
                await window.easywrite.copyRichText({ text: agentPromptSnippet });
                notify('已复制外部 Agent 接入指令模板，可直接粘贴给 Claude Code / Cursor / Antigravity！', 'success');
              }}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              <Copy className="h-3.5 w-3.5" /> 复制外部 Agent 接入提示词
            </button>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {CLI_PRESETS.map((preset) => (
              <button
                key={preset.label}
                disabled={cliRunning}
                onClick={() => void runCli(preset.args)}
                className="ew-btn-subtle rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs">
              <span className="font-bold text-[var(--accent)]">easywrite</span>
              <input
                value={cliCommandInput}
                onChange={(e) => setCliCommandInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const args = cliCommandInput.trim().split(/\s+/).filter(Boolean);
                    void runCli(args);
                  }
                }}
                className="w-full bg-transparent outline-none"
                placeholder="输入任意 CLI 参数，如：draft list --json"
              />
            </div>
            <button
              disabled={cliRunning}
              onClick={() => {
                const args = cliCommandInput.trim().split(/\s+/).filter(Boolean);
                void runCli(args);
              }}
              className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              {cliRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              执行
            </button>
          </div>

          <pre className="mt-3 max-h-72 overflow-auto rounded-xl bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-emerald-300">
            {cliOutput || '# 点击上方快捷预设或输入命令体验 easywrite CLI 实时输出（完整支持 --json 给外部 Agent 解析）'}
          </pre>
        </div>

        {/* Push History */}
        <div className="ew-card rounded-2xl p-6">
          <h2 className="mb-3 text-base font-bold">最近草稿箱同步记录 ({pushRecords.length})</h2>
          {pushRecords.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] py-8 text-center text-xs text-[var(--text-muted)]">
              暂无同步记录，在小说工坊或自媒体工坊点击「同步至草稿箱」后将在此追踪全部状态。
            </div>
          ) : (
            <div className="space-y-2">
              {pushRecords.slice(0, 15).map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="rounded px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: PLATFORMS[rec.platform]?.accentColor || '#4F46E5' }}
                      >
                        {PLATFORMS[rec.platform]?.name || rec.platform}
                      </span>
                      <span className="truncate font-bold">{rec.title}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-secondary)]">{rec.message}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        rec.status === 'success'
                          ? 'bg-emerald-500/15 text-emerald-600'
                          : rec.status === 'needs_user_action'
                            ? 'bg-amber-500/15 text-amber-600'
                            : 'bg-red-500/15 text-red-600'
                      }`}
                    >
                      {rec.status === 'success' && <CheckCircle2 className="h-3 w-3" />}
                      {rec.status === 'success'
                        ? '已入草稿箱'
                        : rec.status === 'needs_user_action'
                          ? '待人工确认'
                          : '失败'}
                    </span>
                    <button
                      onClick={() => void window.easywrite.openPlatformDraftBox(rec.platform)}
                      className="ew-btn-subtle rounded-lg px-2.5 py-1 text-[11px]"
                    >
                      打开草稿箱
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
