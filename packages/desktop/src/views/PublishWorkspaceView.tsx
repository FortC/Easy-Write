import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart2,
  CheckCircle2,
  ExternalLink,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PLATFORM_LIST, PLATFORMS, type PlatformId } from '@easywrite/core/shared';
import { PlatformGlyph } from '../components/PlatformGlyph';
import {
  useAppStore,
  type EmbeddedPlatformTab,
} from '../store/useAppStore';
import type { ElectronWebviewElement } from '../vite-env';
import { DistributionHubView } from './DistributionHubView';

function EmbeddedPlatformPane({
  tab,
  active,
}: {
  tab: EmbeddedPlatformTab;
  active: boolean;
}) {
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const lastLoadedSrcRef = useRef<string>(tab.url);

  const accounts = useAppStore((s) => s.accounts);
  const articles = useAppStore((s) => s.articles);
  const syncingMetrics = useAppStore((s) => s.syncingMetrics);
  const updatePublishTab = useAppStore((s) => s.updatePublishTab);
  const syncMetricsFromWebContents = useAppStore((s) => s.syncMetricsFromWebContents);
  const setAccounts = useAppStore((s) => s.setAccounts);
  const notify = useAppStore((s) => s.notify);

  const [urlInput, setUrlInput] = useState(tab.url);
  const [pushPickerOpen, setPushPickerOpen] = useState(false);
  const [pushingHere, setPushingHere] = useState(false);

  const meta = PLATFORMS[tab.platform];
  const acc = accounts.find((a) => a.platform === tab.platform);
  const connected = acc?.status === 'connected' || acc?.status === 'api_configured';

  // Sync external URL requests (e.g. clicking "去平台发布" with a new draftUrl) into live <webview>
  useEffect(() => {
    setUrlInput(tab.url);
    const el = webviewRef.current;
    if (el && tab.url && tab.url !== lastLoadedSrcRef.current) {
      lastLoadedSrcRef.current = tab.url;
      try {
        void el.loadURL(tab.url);
      } catch {
        // webview may still be booting
      }
    }
  }, [tab.url]);

  // Attach Electron <webview> lifecycle listeners cleanly
  useEffect(() => {
    const el = webviewRef.current;
    if (!el) return;

    const onStartLoad = () => updatePublishTab(tab.id, { loading: true });
    const onStopLoad = () => {
      let wcId: number | undefined;
      try {
        wcId = el.getWebContentsId();
      } catch {
        // ignore
      }
      updatePublishTab(tab.id, { loading: false, ...(wcId ? { webContentsId: wcId } : {}) });
    };
    const onDomReady = () => {
      try {
        const wcId = el.getWebContentsId();
        updatePublishTab(tab.id, { webContentsId: wcId });
      } catch {
        // ignore
      }
    };
    const onNavigate = (ev: Event) => {
      const navUrl = (ev as unknown as { url?: string }).url;
      if (navUrl) {
        lastLoadedSrcRef.current = navUrl;
        setUrlInput(navUrl);
      }
      // Refresh login cookie status silently after navigation
      void window.easywrite.checkAllAccounts().then((accs) => setAccounts(accs));
    };
    const onTitleUpdated = (ev: Event) => {
      const title = (ev as unknown as { title?: string }).title;
      if (title) {
        updatePublishTab(tab.id, { title: title.slice(0, 18) });
      }
    };

    el.addEventListener('did-start-loading', onStartLoad);
    el.addEventListener('did-stop-loading', onStopLoad);
    el.addEventListener('dom-ready', onDomReady);
    el.addEventListener('did-navigate', onNavigate);
    el.addEventListener('did-navigate-in-page', onNavigate);
    el.addEventListener('page-title-updated', onTitleUpdated);

    return () => {
      el.removeEventListener('did-start-loading', onStartLoad);
      el.removeEventListener('did-stop-loading', onStopLoad);
      el.removeEventListener('dom-ready', onDomReady);
      el.removeEventListener('did-navigate', onNavigate);
      el.removeEventListener('did-navigate-in-page', onNavigate);
      el.removeEventListener('page-title-updated', onTitleUpdated);
    };
  }, [tab.id, updatePublishTab, setAccounts]);

  const handleGoUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    lastLoadedSrcRef.current = normalized;
    setUrlInput(normalized);
    try {
      void webviewRef.current?.loadURL(normalized);
    } catch {
      // ignore
    }
  };

  const handleSyncCurrentPage = async () => {
    let wcId = tab.webContentsId;
    if (!wcId && webviewRef.current) {
      try {
        wcId = webviewRef.current.getWebContentsId();
      } catch {
        // ignore
      }
    }
    if (!wcId) {
      notify('页面尚未加载完成，请稍候 1 秒后再试', 'warning');
      return;
    }
    const res = await syncMetricsFromWebContents(tab.platform, wcId);
    notify(res.message, res.ok ? 'success' : 'warning');
  };

  const handleCheckAuth = async () => {
    const accs = await window.easywrite.checkAllAccounts();
    setAccounts(accs);
    const cur = accs.find((a) => a.platform === tab.platform);
    const isOk = cur?.status === 'connected' || cur?.status === 'api_configured';
    notify(
      isOk
        ? `${meta.name} 已成功检测并保存本机登录态！`
        : `${meta.name} 尚未检测到登录凭证，请在下方页面完成扫码/账号登录后再点刷新`,
      isOk ? 'success' : 'info'
    );
  };

  const handleInjectArticleIntoCurrentTab = async (articleId: string) => {
    const art = articles.find((a) => a.id === articleId);
    if (!art) return;
    const v = art.variants[tab.platform];
    const title = v?.title || art.title;
    const content = v?.content || art.baseContent;
    let wcId = tab.webContentsId;
    if (!wcId && webviewRef.current) {
      try {
        wcId = webviewRef.current.getWebContentsId();
      } catch {
        // ignore
      }
    }
    setPushPickerOpen(false);
    setPushingHere(true);
    try {
      const rec = await window.easywrite.pushDraft({
        targetType: 'media_article',
        targetId: art.id,
        platform: tab.platform,
        title,
        content,
        htmlContent: v?.htmlContent,
        summary: v?.summary,
        tags: v?.tags,
        coverImagePath: v?.coverImagePath,
        keepWindowOpen: true,
        webContentsId: wcId,
      });
      notify(rec.message, rec.status === 'success' ? 'success' : 'warning');
    } catch (err) {
      notify(err instanceof Error ? err.message : '写入草稿失败', 'error');
    } finally {
      setPushingHere(false);
    }
  };

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden"
      style={{ display: active ? 'flex' : 'none' }}
    >
      {/* Compact Browser Action Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => webviewRef.current?.goBack()}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            title="后退"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => webviewRef.current?.goForward()}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            title="前进"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => webviewRef.current?.reload()}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            title="刷新当前页"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${tab.loading ? 'animate-spin text-[var(--accent)]' : ''}`} />
          </button>
        </div>

        {/* Editable URL Bar */}
        <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-full bg-[var(--bg-subtle)] px-3 py-1">
          <PlatformGlyph platform={tab.platform} size={16} />
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleGoUrl();
            }}
            className="w-full bg-transparent font-mono text-[11.5px] text-[var(--text-primary)] outline-none"
          />
        </div>

        {/* Login Auth Status & Quick Controls */}
        <button
          onClick={() => void handleCheckAuth()}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
            connected
              ? 'bg-[var(--good-bg)] text-[var(--good)]'
              : 'bg-[var(--warn-bg)] text-[var(--warn)]'
          }`}
          title="点击刷新检测当前页签的登录 Cookie 状态"
        >
          {connected ? <CheckCircle2 className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
          {connected ? '已登录' : '待登录 · 点此刷新'}
        </button>

        {/* Sync Real Metrics directly from THIS live visible page! */}
        <button
          disabled={syncingMetrics}
          onClick={() => void handleSyncCurrentPage()}
          className="ew-btn-subtle inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold"
          title="直接从当前可见的平台后台页面精准提取粉丝数与阅读/曝光数据"
        >
          <BarChart2 className="h-3.5 w-3.5 text-[var(--accent)]" />
          {syncingMetrics ? '采集中...' : '采集当前页数据'}
        </button>

        {/* Inject Saved Draft right into this tab (Zero Popups!) */}
        <div className="relative">
          <button
            disabled={pushingHere || articles.length === 0}
            onClick={() => setPushPickerOpen((v) => !v)}
            className="ew-btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold"
          >
            {pushingHere ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Send className="h-3 w-3" />
            )}
            {pushingHere ? '正在写入当前页...' : '写草稿到此页'}
          </button>
          {pushPickerOpen && (
            <div className="ew-panel absolute right-0 top-9 z-40 w-80 p-2 shadow-2xl">
              <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                选择本地稿件直接写入当前 {meta.shortName} 页签
              </div>
              <div className="max-h-60 overflow-y-auto">
                {articles.map((art) => (
                  <button
                    key={art.id}
                    onClick={() => void handleInjectArticleIntoCurrentTab(art.id)}
                    className="flex w-full flex-col rounded-xl px-2.5 py-2 text-left transition hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {art.variants[tab.platform]?.title || art.title}
                    </span>
                    <span className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                      更新于 {art.updatedAt.slice(5, 16).replace('T', ' ')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => void window.easywrite.openPath(urlInput)}
          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          title="在系统外部浏览器打开"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Live Persistent Isolated <webview> */}
      <div className="relative min-h-0 flex-1 bg-white">
        <webview
          ref={webviewRef}
          src={tab.url}
          partition={`persist:easywrite-${tab.platform}`}
          className="h-full w-full"
          style={{ width: '100%', height: '100%', display: 'flex' }}
        />
      </div>
    </div>
  );
}

export function PublishWorkspaceView() {
  const publishTabs = useAppStore((s) => s.publishTabs);
  const activePublishTabId = useAppStore((s) => s.activePublishTabId);
  const accounts = useAppStore((s) => s.accounts);
  const setActivePublishTab = useAppStore((s) => s.setActivePublishTab);
  const openEmbeddedTab = useAppStore((s) => s.openEmbeddedTab);
  const closePublishTab = useAppStore((s) => s.closePublishTab);

  const [newTabMenuOpen, setNewTabMenuOpen] = useState(false);

  return (
    <div className="flex h-full flex-col overflow-hidden px-4 pb-4 pt-1">
      <div className="ew-panel mx-auto flex min-h-0 w-full max-w-[1680px] flex-1 flex-col overflow-hidden">
        {/* Built-in Multi-Tab Strip (Replaces Annoying Popup Windows!) */}
        <div className="flex items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-3 py-2">
          {/* Pinned Tab 0: Draft Library & Batch Push Hub */}
          <button
            onClick={() => setActivePublishTab('hub')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              activePublishTabId === 'hub'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--border-subtle)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/60 hover:text-[var(--text-primary)]'
            }`}
          >
            <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>草稿库与一键多发</span>
          </button>

          <div className="h-4 w-px bg-[var(--border-strong)]" />

          {/* Open Platform Tabs */}
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {publishTabs.map((tab) => {
              const isAct = activePublishTabId === tab.id;
              const acc = accounts.find((a) => a.platform === tab.platform);
              const isConn = acc?.status === 'connected' || acc?.status === 'api_configured';
              return (
                <div
                  key={tab.id}
                  onClick={() => setActivePublishTab(tab.id)}
                  className={`group inline-flex max-w-[200px] shrink-0 cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition ${
                    isAct
                      ? 'bg-[var(--bg-surface)] font-semibold text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--border-subtle)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/60 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <PlatformGlyph platform={tab.platform} size={16} />
                  <span className="truncate">{PLATFORMS[tab.platform].shortName}</span>
                  {tab.loading ? (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--accent)]" />
                  ) : (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isConn ? 'bg-[#30d158]' : 'bg-[#ff9f0a]'
                      }`}
                    />
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closePublishTab(tab.id);
                    }}
                    className="ml-0.5 rounded-full p-0.5 text-[var(--text-muted)] opacity-65 transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:opacity-100"
                    title="关闭页签"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}

            {/* Add New Embedded Platform Tab Button */}
            <div className="relative shrink-0">
              <button
                onClick={() => setNewTabMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                title="在软件内新增一个平台页签（不弹出新窗口）"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>打开平台页签</span>
              </button>

              {newTabMenuOpen && (
                <div className="ew-panel absolute left-0 top-9 z-40 w-80 p-2.5 shadow-2xl">
                  <div className="mb-1.5 px-2 text-[11px] font-semibold text-[var(--text-secondary)]">
                    选择要内置打开的平台（独立登录态 · 告别多弹窗）
                  </div>
                  <div className="space-y-1">
                    {PLATFORM_LIST.map((p) => {
                      const acc = accounts.find((a) => a.platform === p.id);
                      const isConn = acc?.status === 'connected' || acc?.status === 'api_configured';
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--bg-subtle)]"
                        >
                          <div className="flex items-center gap-2">
                            <PlatformGlyph platform={p.id} size={18} />
                            <span className="text-xs font-semibold">{p.name}</span>
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isConn ? 'bg-[#30d158]' : 'bg-[var(--text-muted)]/40'
                              }`}
                            />
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => {
                                openEmbeddedTab({
                                  platform: p.id,
                                  url: p.draftBoxUrl,
                                  mode: 'draft',
                                  focus: true,
                                });
                                setNewTabMenuOpen(false);
                              }}
                              className="ew-btn-subtle rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                            >
                              草稿箱
                            </button>
                            <button
                              onClick={() => {
                                openEmbeddedTab({
                                  platform: p.id,
                                  url: p.loginUrl,
                                  mode: 'login',
                                  focus: true,
                                });
                                setNewTabMenuOpen(false);
                              }}
                              className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]"
                            >
                              登录
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <span className="hidden text-[11px] text-[var(--text-muted)] xl:inline">
            内置多页签模式 · 登录 / 存草稿 / 发布 / 采集数据均不弹窗
          </span>
        </div>

        {/* Workspace Body: Pinned Hub OR Persistent Embedded Webview Panes */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div
            className="h-full w-full overflow-hidden"
            style={{ display: activePublishTabId === 'hub' ? 'block' : 'none' }}
          >
            <DistributionHubView />
          </div>

          {publishTabs.map((tab) => (
            <EmbeddedPlatformPane
              key={tab.id}
              tab={tab}
              active={activePublishTabId === tab.id}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
