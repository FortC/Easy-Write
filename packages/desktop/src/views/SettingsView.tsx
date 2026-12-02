import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Moon,
  Save,
  Send,
  Sun,
  Webhook,
} from 'lucide-react';
import type { AIProviderPreset, AppSettings } from '@easywrite/core/shared';
import { useAppStore } from '../store/useAppStore';

export function SettingsView() {
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const notify = useAppStore((s) => s.notify);

  const [draft, setDraft] = useState<AppSettings | null>(settings);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [testingFeishu, setTestingFeishu] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (settings) setDraft(structuredClone(settings));
  }, [settings]);

  if (!draft) return null;

  const activeCfg = draft.providers[draft.activeProvider];

  const updateProviderField = (field: keyof typeof activeCfg, value: string | number) => {
    setDraft({
      ...draft,
      providers: {
        ...draft.providers,
        [draft.activeProvider]: {
          ...activeCfg,
          [field]: value,
        },
      },
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveSettings(draft);
      notify('全部设置已保存并立即生效！', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存设置失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setTestResult(null);
    try {
      await saveSettings(draft);
      const res = await window.easywrite.testAiConnection();
      setTestResult({ ok: res.ok, message: res.message });
      notify(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '连接测试异常';
      setTestResult({ ok: false, message: msg });
      notify(msg, 'error');
    } finally {
      setTestingAi(false);
    }
  };

  const handlePickWorkspace = async () => {
    const dir = await window.easywrite.pickFolder();
    if (dir) {
      setDraft({ ...draft, workspaceDir: dir });
    }
  };

  const handleTestFeishu = async () => {
    setTestingFeishu(true);
    try {
      await saveSettings(draft);
      const res = await window.easywrite.sendFeishuDailyCard();
      notify(res.message, res.ok ? 'success' : 'warning');
    } catch (err) {
      notify(err instanceof Error ? err.message : '飞书推送失败', 'error');
    } finally {
      setTestingFeishu(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">系统与 AI 模型设置</h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              所有 API Key 与配置均仅保存在您本机工作空间目录，不上传至任何第三方中转服务器。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              disabled={testingAi}
              onClick={() => void handleTestAi()}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold"
            >
              {testingAi ? '测试连接中...' : '测试 AI 连通性'}
            </button>
            <button
              disabled={saving}
              onClick={() => void handleSave()}
              className="ew-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              <Save className="h-4 w-4" />
              {saving ? '保存中...' : '保存全部设置'}
            </button>
          </div>
        </div>

        {testResult && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
              testResult.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400'
            }`}
          >
            {testResult.ok ? '✓ ' : '✗ '}
            {testResult.message}
          </div>
        )}

        {/* AI Model Provider Section */}
        <div className="ew-card space-y-4 rounded-2xl p-6">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <KeyRound className="h-4 w-4 text-[var(--accent)]" />
            AI 创作大模型引擎配置
          </h2>

          <div className="flex flex-wrap gap-2">
            {(Object.keys(draft.providers) as AIProviderPreset[]).map((preset) => {
              const p = draft.providers[preset];
              const isSel = draft.activeProvider === preset;
              return (
                <button
                  key={preset}
                  onClick={() => setDraft({ ...draft, activeProvider: preset })}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    isSel
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                  }`}
                >
                  {isSel && <Check className="h-3.5 w-3.5" />}
                  {p.name}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                API Base URL
              </label>
              <input
                value={activeCfg.apiBaseUrl}
                onChange={(e) => updateProviderField('apiBaseUrl', e.target.value)}
                placeholder="https://api.deepseek.com/v1"
                className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                模型名称（Model ID）
              </label>
              <input
                value={activeCfg.model}
                onChange={(e) => updateProviderField('model', e.target.value)}
                placeholder="deepseek-chat / gpt-4o / qwen-plus"
                className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                API Key（Ollama 本地模型可留默认值）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={activeCfg.apiKey}
                  onChange={(e) => updateProviderField('apiKey', e.target.value)}
                  placeholder="sk-..."
                  className="ew-input flex-1 rounded-xl px-3 py-2 font-mono text-xs"
                />
                <button
                  onClick={() => setShowKey(!showKey)}
                  className="ew-btn-subtle rounded-xl p-2"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                创意温度（Temperature: {activeCfg.temperature}）
              </label>
              <input
                type="range"
                min={0.1}
                max={1.2}
                step={0.05}
                value={activeCfg.temperature}
                onChange={(e) => updateProviderField('temperature', Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                最大输出 Token（Max Tokens）
              </label>
              <input
                type="number"
                value={activeCfg.maxTokens}
                onChange={(e) => updateProviderField('maxTokens', Number(e.target.value))}
                className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>
        </div>

        {/* WeChat Official Account API & GitHub Token */}
        <div className="ew-card space-y-4 rounded-2xl p-6">
          <h2 className="text-sm font-bold">微信公众号官方草稿箱 API & GitHub 访问令牌</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                公众号 AppID（可选）
              </label>
              <input
                value={draft.wechatApi.appId}
                onChange={(e) =>
                  setDraft({ ...draft, wechatApi: { ...draft.wechatApi, appId: e.target.value } })
                }
                placeholder="wx..."
                className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                公众号 AppSecret（可选）
              </label>
              <input
                type="password"
                value={draft.wechatApi.appSecret}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    wechatApi: { ...draft.wechatApi, appSecret: e.target.value },
                  })
                }
                placeholder="输入 AppSecret"
                className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                默认署名作者
              </label>
              <input
                value={draft.wechatApi.defaultAuthor}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    wechatApi: { ...draft.wechatApi, defaultAuthor: e.target.value },
                  })
                }
                className="ew-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              GitHub Personal Access Token（仅读取私有仓库时选填，公开仓库无需填写）
            </label>
            <input
              type="password"
              value={draft.githubToken}
              onChange={(e) => setDraft({ ...draft, githubToken: e.target.value })}
              placeholder="ghp_..."
              className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        {/* Feishu Daily Card Webhook (Maitian-inspired) */}
        <div className="ew-card space-y-3 rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <Bell className="h-4 w-4 text-[var(--accent)]" />
                飞书群机器人卡片通知（创作日报 / 分发进度播报）
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                粘贴飞书自定义机器人 Webhook 地址后，可在大屏一键推送每日粉丝/字数摘要，或由 CLI 命令 `ew notify feishu` 定时触发。
              </p>
            </div>
            <button
              disabled={testingFeishu}
              onClick={() => void handleTestFeishu()}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              <Send className="h-3.5 w-3.5 text-[var(--accent)]" />
              {testingFeishu ? '发送中...' : '测试发送飞书日报卡片'}
            </button>
          </div>
          <input
            value={draft.feishuWebhookUrl || ''}
            onChange={(e) => setDraft({ ...draft, feishuWebhookUrl: e.target.value })}
            placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            className="ew-input w-full rounded-xl px-3 py-2 font-mono text-xs"
          />
        </div>

        {/* Custom Webhook Extension */}
        <div className="ew-card space-y-3 rounded-2xl p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <Webhook className="h-4 w-4 text-[var(--accent)]" />
              扩展平台自定义 Webhook（对接自建博客 / Halo / 飞书 / 内部发布流）
            </h2>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={draft.customWebhook.enabled}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    customWebhook: { ...draft.customWebhook, enabled: e.target.checked },
                  })
                }
              />
              启用同步镜像
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={draft.customWebhook.endpointUrl}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  customWebhook: { ...draft.customWebhook, endpointUrl: e.target.value },
                })
              }
              placeholder="Webhook URL（POST JSON）"
              className="ew-input rounded-xl px-3 py-2 font-mono text-xs"
            />
            <input
              value={draft.customWebhook.authHeader || ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  customWebhook: { ...draft.customWebhook, authHeader: e.target.value },
                })
              }
              placeholder="可选 Authorization Header（如 Bearer xxx）"
              className="ew-input rounded-xl px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        {/* Workspace & Appearance */}
        <div className="ew-card space-y-4 rounded-2xl p-6">
          <h2 className="text-sm font-bold">本地数据工作空间 & 界面主题</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={draft.workspaceDir}
              onChange={(e) => setDraft({ ...draft, workspaceDir: e.target.value })}
              className="ew-input flex-1 rounded-xl px-3 py-2 font-mono text-xs"
            />
            <button
              onClick={() => void handlePickWorkspace()}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <FolderOpen className="h-3.5 w-3.5" /> 切换目录
            </button>
            <button
              onClick={() => void window.easywrite.openPath(draft.workspaceDir)}
              className="ew-btn-subtle rounded-xl px-3 py-2 text-xs font-semibold"
            >
              在资源管理器打开
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setDraft({ ...draft, theme: 'light' })}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold ${
                  draft.theme === 'light'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <Sun className="h-3.5 w-3.5" /> 晴纸白（日间护眼）
              </button>
              <button
                onClick={() => setDraft({ ...draft, theme: 'dark' })}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold ${
                  draft.theme === 'dark'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <Moon className="h-3.5 w-3.5" /> 墨韵暗（夜间沉浸）
              </button>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">本地 Bridge 端口：</span>
              <input
                type="number"
                value={draft.bridgePort}
                onChange={(e) => setDraft({ ...draft, bridgePort: Number(e.target.value) })}
                className="ew-input w-24 rounded-xl px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
