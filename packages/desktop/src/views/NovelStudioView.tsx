import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  Flame,
  Globe,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import {
  countChineseWords,
  evaluateNovelChapterMetrics,
  type NovelChapter,
  type NovelCharacter,
  type NovelForeshadowing,
  type NovelPlatformStyle,
  type NovelProject,
  type WorldRule,
} from '@easywrite/core/shared';
import { useAppStore } from '../store/useAppStore';

type NovelSubTab = 'write' | 'world' | 'characters' | 'foreshadowing' | 'overview';
type RightDrawerTab = 'coach' | 'phone' | 'sync';

const RULE_CATEGORY_LABELS: Record<WorldRule['category'], string> = {
  power: '力量/升级体系',
  geography: '地理版图',
  faction: '势力格局',
  timeline: '编年时间线',
  glossary: '专有名词',
  taboo: '世界铁律/红线',
};

const ROLE_LABELS: Record<NovelCharacter['role'], string> = {
  protagonist: '核心主角',
  deuteragonist: '重要搭档',
  antagonist: '主要反派',
  supporting: '关键配角',
};

export function NovelStudioView() {
  const novels = useAppStore((s) => s.novels);
  const activeNovelId = useAppStore((s) => s.activeNovelId);
  const activeChapterId = useAppStore((s) => s.activeChapterId);
  const zenMode = useAppStore((s) => s.zenMode);
  const setZenMode = useAppStore((s) => s.setZenMode);
  const setActiveNovel = useAppStore((s) => s.setActiveNovel);
  const saveNovel = useAppStore((s) => s.saveNovel);
  const deleteNovel = useAppStore((s) => s.deleteNovel);
  const notify = useAppStore((s) => s.notify);
  const refreshAll = useAppStore((s) => s.refreshAll);

  const [subTab, setSubTab] = useState<NovelSubTab>('write');
  const [rightTab, setRightTab] = useState<RightDrawerTab>('coach');
  const [newModalOpen, setNewModalOpen] = useState(false);

  // AI blueprint form
  const [bpTitle, setBpTitle] = useState('');
  const [bpGenre, setBpGenre] = useState('东方玄幻 · 智斗升级');
  const [bpPlatform, setBpPlatform] = useState<NovelPlatformStyle>('fanqie');
  const [bpPremise, setBpPremise] = useState('');
  const [creatingBook, setCreatingBook] = useState(false);

  // Active writing states
  const [aiBusy, setAiBusy] = useState(false);
  const [customInstruction, setCustomInstruction] = useState('');
  const [syncingPlatform, setSyncingPlatform] = useState<'fanqie' | 'qidian' | null>(null);

  const activeNovel: NovelProject | undefined = useMemo(
    () => novels.find((n) => n.id === activeNovelId) || novels[0],
    [novels, activeNovelId]
  );

  const activeChapter: NovelChapter | undefined = useMemo(() => {
    if (!activeNovel) return undefined;
    return activeNovel.chapters.find((c) => c.id === activeChapterId) || activeNovel.chapters[0];
  }, [activeNovel, activeChapterId]);

  const [draftContent, setDraftContent] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftOutline, setDraftOutline] = useState('');
  const [draftHook, setDraftHook] = useState('');

  useEffect(() => {
    if (activeChapter) {
      setDraftContent(activeChapter.content || '');
      setDraftTitle(activeChapter.title || '');
      setDraftOutline(activeChapter.outline || '');
      setDraftHook(activeChapter.hook || '');
    }
  }, [activeChapter?.id]);

  // Debounced auto-save so novel drafts never lose edits
  useEffect(() => {
    if (!activeNovel || !activeChapter) return;
    if (
      draftContent === (activeChapter.content || '') &&
      draftTitle === (activeChapter.title || '') &&
      draftOutline === (activeChapter.outline || '')
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void persistCurrentChapter();
    }, 1000);
    return () => clearTimeout(timer);
  }, [draftContent, draftTitle, draftOutline, activeChapter?.id]);

  // Ctrl+S instant save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void persistCurrentChapter().then(() => notify('当前章节已存档至本地', 'success'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeNovel?.id, activeChapter?.id, draftContent, draftTitle, draftOutline, draftHook]);

  const handleGoNextChapter = async () => {
    if (!activeNovel || !activeChapter) return;
    await persistCurrentChapter();
    const sorted = activeNovel.chapters.slice().sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((c) => c.id === activeChapter.id);
    if (idx >= 0 && idx < sorted.length - 1) {
      setActiveNovel(activeNovel.id, sorted[idx + 1].id);
    } else {
      await handleAddChapter();
    }
  };

  const metrics = useMemo(() => {
    if (!activeNovel || !activeChapter) return null;
    return evaluateNovelChapterMetrics(
      { content: draftContent, targetWords: activeChapter.targetWords, order: activeChapter.order },
      activeNovel.targetPlatform
    );
  }, [activeNovel, activeChapter, draftContent]);

  const persistCurrentChapter = async (overrides?: Partial<NovelChapter>) => {
    if (!activeNovel || !activeChapter) return;
    const nextContent = overrides?.content ?? draftContent;
    const nextChapters = activeNovel.chapters.map((c) =>
      c.id === activeChapter.id
        ? {
            ...c,
            title: overrides?.title ?? draftTitle,
            outline: overrides?.outline ?? draftOutline,
            hook: overrides?.hook ?? draftHook,
            content: nextContent,
            wordCount: countChineseWords(nextContent),
            status: nextContent.trim().length > 200 ? ('draft' as const) : c.status,
            updatedAt: new Date().toISOString(),
            ...overrides,
          }
        : c
    );
    await saveNovel({ ...activeNovel, chapters: nextChapters });
  };

  const handleCreateBook = async () => {
    if (!bpPremise.trim()) {
      notify('请输入一句话核心脑洞或故事主线', 'warning');
      return;
    }
    setCreatingBook(true);
    try {
      const res = await window.easywrite.aiGenerateNovelBlueprint({
        title: bpTitle.trim() || undefined,
        genre: bpGenre.trim() || '玄幻脑洞',
        targetPlatform: bpPlatform,
        premise: bpPremise.trim(),
      });
      await refreshAll();
      setActiveNovel(res.novel.id, res.novel.chapters[0]?.id);
      setNewModalOpen(false);
      setBpTitle('');
      setBpPremise('');
      setSubTab('world');
      notify(
        res.usedFallback
          ? `已用智能模板生成《${res.novel.title}》完整架构（填入 AI Key 可解锁深度定制）`
          : `AI 已生成《${res.novel.title}》世界观、角色库与开篇大纲！`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : '建书失败', 'error');
    } finally {
      setCreatingBook(false);
    }
  };

  const handleAddChapter = async () => {
    if (!activeNovel) return;
    const nextOrder =
      activeNovel.chapters.reduce((max, c) => Math.max(max, c.order), 0) + 1;
    const volId = activeNovel.volumes[0]?.id || 'vol_default';
    const newCh: NovelChapter = {
      id: `ch_${Date.now().toString(36)}`,
      volumeId: volId,
      order: nextOrder,
      title: `第${nextOrder}章 新章节`,
      outline: '',
      targetWords: activeNovel.targetPlatform === 'qidian' ? 3200 : 2200,
      wordCount: 0,
      content: '',
      summary: '',
      hook: '',
      pacingTag: '推进',
      featuredCharacterIds: [],
      status: 'outline',
      updatedAt: new Date().toISOString(),
      syncedPlatforms: {},
    };
    const updated = await saveNovel({
      ...activeNovel,
      chapters: [...activeNovel.chapters, newCh],
    });
    setActiveNovel(updated.id, newCh.id);
    notify(`已新增 ${newCh.title}`, 'success');
  };

  const handleAiWrite = async (
    action: 'draft' | 'continue' | 'expand' | 'polish' | 'conflict_boost'
  ) => {
    if (!activeNovel || !activeChapter || aiBusy) return;
    await persistCurrentChapter();
    setAiBusy(true);
    const streamId = `novel_${Date.now()}`;
    const baseBefore = action === 'continue' ? (draftContent ? `${draftContent}\n\n` : '') : '';
    let streamed = '';

    const unsubscribe = window.easywrite.onAiChunk(({ streamId: sid, chunk }) => {
      if (sid !== streamId) return;
      streamed += chunk;
      setDraftContent(baseBefore + streamed);
    });

    try {
      const res = await window.easywrite.aiWriteNovelChapter({
        novelId: activeNovel.id,
        chapterId: activeChapter.id,
        action,
        customInstruction: customInstruction.trim() || undefined,
        streamId,
      });
      const finalContent = baseBefore + res.content;
      setDraftContent(finalContent);
      await persistCurrentChapter({ content: finalContent });
      notify(
        res.usedFallback
          ? '已完成智能模板生成（前往设置填入 AI Key 可解锁全长篇流式写作）'
          : `AI 写作完成（${res.provider} / ${res.model}）`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI 写作失败', 'error');
    } finally {
      unsubscribe();
      setAiBusy(false);
    }
  };

  const handleSummarizeChapter = async () => {
    if (!activeNovel || !activeChapter) return;
    await persistCurrentChapter();
    setAiBusy(true);
    try {
      const res = await window.easywrite.aiSummarizeChapter({
        novelId: activeNovel.id,
        chapterId: activeChapter.id,
      });
      setDraftHook(res.hook);
      await persistCurrentChapter({ summary: res.summary, hook: res.hook });
      notify('已自动提炼本章剧情摘要与悬念钩子，将自动注入下一章写作记忆！', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '摘要提炼失败', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handlePushChapterDraft = async (platform: 'fanqie' | 'qidian') => {
    if (!activeNovel || !activeChapter) return;
    await persistCurrentChapter();
    setSyncingPlatform(platform);
    try {
      const rec = await window.easywrite.pushDraft({
        targetType: 'novel_chapter',
        targetId: activeNovel.id,
        subId: activeChapter.id,
        platform,
        title: draftTitle,
        content: draftContent,
        keepWindowOpen: true,
      });
      await refreshAll();
      notify(rec.message, rec.status === 'success' ? 'success' : 'warning');
    } catch (err) {
      notify(err instanceof Error ? err.message : '同步草稿失败', 'error');
    } finally {
      setSyncingPlatform(null);
    }
  };

  const handleExportTxt = async () => {
    if (!activeNovel) return;
    await persistCurrentChapter();
    const res = await window.easywrite.exportNovelTxt(activeNovel.id);
    notify(`已导出整书 TXT（${res.totalWords.toLocaleString()} 字）：${res.filePath}`, 'success');
    await window.easywrite.openPath(res.filePath);
  };

  // World rule CRUD helpers
  const addWorldRule = async () => {
    if (!activeNovel) return;
    const next: WorldRule = {
      id: `wr_${Date.now().toString(36)}`,
      category: 'power',
      title: '新世界观设定',
      content: '填写力量体系、地理势力或不可违背的核心铁律...',
      importance: 'core',
    };
    await saveNovel({ ...activeNovel, worldRules: [...activeNovel.worldRules, next] });
  };

  const addCharacter = async () => {
    if (!activeNovel) return;
    const next: NovelCharacter = {
      id: `char_${Date.now().toString(36)}`,
      name: '新角色',
      aliases: [],
      role: 'supporting',
      realmOrIdentity: '身份/境界',
      personality: '核心性格特质',
      motivation: '推动其行动的欲望或执念',
      goldenFinger: '专属能力或底牌',
      speechStyle: '标志性说话风格',
      relations: '与主角及其他人的关系',
      status: '当前状态',
    };
    await saveNovel({ ...activeNovel, characters: [...activeNovel.characters, next] });
  };

  const addForeshadowing = async () => {
    if (!activeNovel) return;
    const next: NovelForeshadowing = {
      id: `fs_${Date.now().toString(36)}`,
      title: '新伏笔线索',
      detail: '描述埋下的细节、物品或反常言行',
      plantedChapterTitle: activeChapter?.title || '第1章',
      plannedPayoff: '计划在哪一卷/哪一章回收反转',
      status: 'open',
    };
    await saveNovel({ ...activeNovel, foreshadowings: [...activeNovel.foreshadowings, next] });
  };

  if (!activeNovel) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <BookOpen className="h-12 w-12 text-orange-500/70" />
        <h2 className="text-lg font-bold">还没有小说作品</h2>
        <p className="max-w-md text-sm text-[var(--text-secondary)]">
          一键让 AI 为你构建适配番茄小说或起点中文网的完整世界观、角色档案与黄金三章大纲。
        </p>
        <button
          onClick={() => setNewModalOpen(true)}
          className="ew-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" /> AI 新建长篇小说
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Studio Header */}
      {!zenMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
          <div className="flex items-center gap-3">
            <select
              value={activeNovel.id}
              onChange={(e) => setActiveNovel(e.target.value)}
              className="ew-input rounded-xl px-3 py-1.5 text-sm font-bold"
            >
              {novels.map((n) => (
                <option key={n.id} value={n.id}>
                  《{n.title}》
                </option>
              ))}
            </select>

            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                activeNovel.targetPlatform === 'fanqie'
                  ? 'bg-orange-500/12 text-orange-600'
                  : 'bg-rose-500/12 text-rose-600'
              }`}
            >
              {activeNovel.targetPlatform === 'fanqie'
                ? '番茄小说模式'
                : activeNovel.targetPlatform === 'qidian'
                  ? '起点中文网模式'
                  : '通用连载'}
            </span>

            <button
              onClick={() => setNewModalOpen(true)}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" /> AI 建新书
            </button>
          </div>

          {/* Sub-navigation Tabs */}
          <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
            {(
              [
                ['write', '章节写作', Flame],
                ['world', `世界观 (${activeNovel.worldRules.length})`, Globe],
                ['characters', `角色库 (${activeNovel.characters.length})`, Users],
                ['foreshadowing', `伏笔表 (${activeNovel.foreshadowings.length})`, ListTree],
                ['overview', '总纲与三章', BookOpen],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => setSubTab(key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  subTab === key
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleExportTxt}
              className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5" /> 导出 TXT
            </button>
            <button
              onClick={() => {
                if (confirm(`确定删除小说《${activeNovel.title}》？`)) {
                  void deleteNovel(activeNovel.id);
                }
              }}
              className="rounded-xl p-2 text-[var(--text-muted)] transition hover:bg-red-500/10 hover:text-red-500"
              title="删除当前小说"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area by SubTab */}
      {subTab === 'write' && activeChapter && (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Chapter Tree */}
          {!zenMode && (
            <div className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                <span className="text-xs font-bold text-[var(--text-secondary)]">卷章目录</span>
                <button
                  onClick={handleAddChapter}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent)] hover:opacity-90"
                >
                  <Plus className="h-3 w-3" /> 新章节
                </button>
              </div>
              <div className="flex-1 space-y-1 overflow-y-auto p-2.5">
                {activeNovel.chapters
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((ch) => {
                    const isSel = ch.id === activeChapter.id;
                    return (
                      <button
                        key={ch.id}
                        onClick={() => {
                          void persistCurrentChapter();
                          setActiveNovel(activeNovel.id, ch.id);
                        }}
                        className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                          isSel
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold">{ch.title}</span>
                          <span className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                            {ch.pacingTag}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span>{ch.wordCount.toLocaleString()} / {ch.targetWords} 字</span>
                          <span>{ch.summary ? '已录记忆' : '待摘要'}</span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Center Paper Editor */}
          <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
            {/* Chapter Meta + AI Action Bar */}
            <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
              <div className="flex items-center justify-between gap-3">
                <input
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={() => void persistCurrentChapter()}
                  className="w-full bg-transparent text-lg font-bold outline-none"
                  placeholder="输入章节标题，如：第1章 ..."
                />
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() => void persistCurrentChapter().then(() => notify('本章已自动保存', 'success'))}
                    className="ew-btn-subtle rounded-lg px-3 py-1.5 text-xs font-medium"
                  >
                    保存
                  </button>
                  <button
                    onClick={() => setZenMode(!zenMode)}
                    className="ew-btn-subtle rounded-lg p-1.5"
                    title={zenMode ? '退出专注禅模式' : '专注禅模式'}
                  >
                    {zenMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Chapter Outline & AI Bar */}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <input
                  value={draftOutline}
                  onChange={(e) => setDraftOutline(e.target.value)}
                  onBlur={() => void persistCurrentChapter()}
                  placeholder="本章细纲（AI 写作时会自动结合世界观、前序摘要与本章细纲推进）..."
                  className="ew-input min-w-[260px] flex-1 rounded-lg px-3 py-1.5 text-xs"
                />
                <input
                  value={customInstruction}
                  onChange={(e) => setCustomInstruction(e.target.value)}
                  placeholder="可选补充指令（如：加强主角装逼反杀的心理细节）"
                  className="ew-input w-64 rounded-lg px-3 py-1.5 text-xs"
                />
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  disabled={aiBusy}
                  onClick={() => void handleAiWrite('draft')}
                  className="ew-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  AI 生成本章
                </button>
                <button
                  disabled={aiBusy}
                  onClick={() => void handleAiWrite('continue')}
                  className="ew-btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
                >
                  <Wand2 className="h-3.5 w-3.5 text-[var(--accent)]" /> 续写推进
                </button>
                <button
                  disabled={aiBusy}
                  onClick={() => void handleAiWrite('expand')}
                  className="ew-btn-subtle rounded-lg px-2.5 py-1.5 text-xs font-medium"
                >
                  场景扩写
                </button>
                <button
                  disabled={aiBusy}
                  onClick={() => void handleAiWrite('polish')}
                  className="ew-btn-subtle rounded-lg px-2.5 py-1.5 text-xs font-medium"
                >
                  润色去 AI 腔
                </button>
                <button
                  disabled={aiBusy}
                  onClick={() => void handleAiWrite('conflict_boost')}
                  className="ew-btn-subtle rounded-lg px-2.5 py-1.5 text-xs font-medium"
                >
                  爽点/冲突强化
                </button>
                <button
                  disabled={aiBusy || !draftContent.trim()}
                  onClick={() => void handleSummarizeChapter()}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> 完稿提炼记忆摘要
                </button>
              </div>
            </div>

            {/* Paper Writing Surface */}
            <div className="flex-1 overflow-y-auto px-6 py-6">
              <div className="mx-auto max-w-3xl">
                <textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  onBlur={() => void persistCurrentChapter()}
                  placeholder="在这里开始书写，或点击上方「AI 生成本章」自动注入全书世界观、角色档案、前情摘要与待回收伏笔..."
                  className="min-h-[62vh] w-full resize-none bg-transparent text-[16px] leading-[1.95] tracking-wide text-[var(--text-primary)] outline-none"
                />
              </div>
            </div>

            {/* Bottom Status Strip */}
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-2 text-xs text-[var(--text-muted)]">
              <div className="flex items-center gap-4">
                <span>
                  本章字数：<strong className="text-[var(--text-primary)]">{metrics?.wordCount ?? 0}</strong> /{' '}
                  {metrics?.targetWords ?? 2200}
                </span>
                <span>段均字数：{metrics?.avgParagraphLength ?? 0} 字</span>
                <span>对话占比：{metrics?.dialogueRatioPct ?? 0}%</span>
              </div>
              <div className="flex items-center gap-3">
                {metrics?.hasEndingHook ? (
                  <span className="text-emerald-600">✓ 检测到章末悬念钩子</span>
                ) : (
                  <span className="text-amber-600">建议在章尾补充悬念钩子</span>
                )}
                <button
                  onClick={() => void handleGoNextChapter()}
                  className="rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] hover:opacity-90"
                >
                  下一章 →
                </button>
              </div>
            </div>
          </div>

          {/* Right Contextual Drawer */}
          {!zenMode && (
            <div className="flex w-80 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] p-1.5">
                {(
                  [
                    ['coach', '设定 & 节奏', Eye],
                    ['phone', '手机仿真', Smartphone],
                    ['sync', '同步草稿', Send],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    onClick={() => setRightTab(key)}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                      rightTab === key
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {rightTab === 'coach' && metrics && (
                  <>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>平台节奏体检</span>
                        <span className="text-[var(--accent)]">{metrics.completionPct}%</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)] transition-all"
                          style={{ width: `${metrics.completionPct}%` }}
                        />
                      </div>
                      <ul className="mt-3 space-y-1.5 text-xs text-[var(--text-secondary)]">
                        {metrics.platformTips.map((tip, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <div className="mb-2 text-xs font-bold text-[var(--text-secondary)]">
                        已自动注入 AI 的核心铁律
                      </div>
                      <div className="space-y-2">
                        {activeNovel.worldRules.slice(0, 4).map((r) => (
                          <div
                            key={r.id}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                          >
                            <div className="font-bold text-[var(--text-primary)]">{r.title}</div>
                            <p className="mt-1 line-clamp-3 text-[var(--text-secondary)]">{r.content}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 text-xs font-bold text-[var(--text-secondary)]">
                        核心角色速查
                      </div>
                      <div className="space-y-2">
                        {activeNovel.characters.slice(0, 4).map((c) => (
                          <div
                            key={c.id}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold">{c.name}</span>
                              <span className="text-[10px] text-[var(--accent)]">{c.realmOrIdentity}</span>
                            </div>
                            <p className="mt-1 text-[var(--text-secondary)]">语风：{c.speechStyle}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {rightTab === 'phone' && (
                  <div className="mx-auto w-[260px] rounded-[34px] border-[6px] border-zinc-800 bg-[#F4EFE4] p-4 text-zinc-900 shadow-xl">
                    <div className="mx-auto mb-3 h-1.5 w-14 rounded-full bg-zinc-400/60" />
                    <div className="mb-2 text-[10px] text-zinc-500">
                      {activeNovel.title} · 移动端读者视口仿真
                    </div>
                    <div className="mb-3 text-sm font-bold">{draftTitle}</div>
                    <div className="max-h-[470px] space-y-3 overflow-y-auto pr-1 text-[13px] leading-[1.85]">
                      {(draftContent || '正文为空，输入文字后可实时预览番茄/起点读者手机端阅读观感。')
                        .split(/\n+/)
                        .filter(Boolean)
                        .map((p, idx) => (
                          <p key={idx} className="indent-6">
                            {p}
                          </p>
                        ))}
                    </div>
                  </div>
                )}

                {rightTab === 'sync' && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                      安全规则：同步动作<strong>仅写入平台草稿箱</strong>，绝不自动公开发布。您可以随时前往作家后台终审发布。
                    </div>
                    <button
                      disabled={syncingPlatform !== null}
                      onClick={() => void handlePushChapterDraft('fanqie')}
                      className="flex w-full items-center justify-between rounded-xl bg-[#FF5E3A] px-4 py-3 text-xs font-bold text-white transition hover:opacity-95 disabled:opacity-60"
                    >
                      <span>存入番茄小说作家草稿箱</span>
                      {syncingPlatform === 'fanqie' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      disabled={syncingPlatform !== null}
                      onClick={() => void handlePushChapterDraft('qidian')}
                      className="flex w-full items-center justify-between rounded-xl bg-[#C8252C] px-4 py-3 text-xs font-bold text-white transition hover:opacity-95 disabled:opacity-60"
                    >
                      <span>存入起点中文网作家草稿箱</span>
                      {syncingPlatform === 'qidian' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                      <div className="font-bold">本章摘要（供下章记忆注入）</div>
                      <p className="mt-1.5 text-[var(--text-secondary)]">
                        {activeChapter.summary || '暂未提炼，点击上方「完稿提炼记忆摘要」自动生成。'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                      <div className="font-bold">章末钩子</div>
                      <input
                        value={draftHook}
                        onChange={(e) => setDraftHook(e.target.value)}
                        onBlur={() => void persistCurrentChapter()}
                        className="ew-input mt-1.5 w-full rounded-lg px-2.5 py-1.5 text-xs"
                        placeholder="记录本章结尾留给读者的悬念..."
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* World Bible Tab */}
      {subTab === 'world' && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">世界观设定集（World Bible）</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  标记为「核心铁律」的设定会在每次 AI 写章节时强制注入上下文，杜绝后期吃设定。
                </p>
              </div>
              <button
                onClick={addWorldRule}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <Plus className="h-4 w-4" /> 新增设定条目
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {activeNovel.worldRules.map((rule) => (
                <div key={rule.id} className="ew-card space-y-2.5 rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={rule.category}
                      onChange={(e) => {
                        const next = activeNovel.worldRules.map((r) =>
                          r.id === rule.id
                            ? { ...r, category: e.target.value as WorldRule['category'] }
                            : r
                        );
                        void saveNovel({ ...activeNovel, worldRules: next });
                      }}
                      className="ew-input rounded-lg px-2.5 py-1 text-xs font-semibold"
                    >
                      {Object.entries(RULE_CATEGORY_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          const next = activeNovel.worldRules.map((r) =>
                            r.id === rule.id
                              ? { ...r, importance: r.importance === 'core' ? ('normal' as const) : ('core' as const) }
                              : r
                          );
                          void saveNovel({ ...activeNovel, worldRules: next });
                        }}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          rule.importance === 'core'
                            ? 'bg-amber-500/15 text-amber-600'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {rule.importance === 'core' ? '★ 核心铁律' : '常规设定'}
                      </button>
                      <button
                        onClick={() =>
                          void saveNovel({
                            ...activeNovel,
                            worldRules: activeNovel.worldRules.filter((r) => r.id !== rule.id),
                          })
                        }
                        className="text-[var(--text-muted)] hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <input
                    value={rule.title}
                    onChange={(e) => {
                      const next = activeNovel.worldRules.map((r) =>
                        r.id === rule.id ? { ...r, title: e.target.value } : r
                      );
                      void saveNovel({ ...activeNovel, worldRules: next });
                    }}
                    className="ew-input w-full rounded-lg px-3 py-1.5 text-sm font-bold"
                  />
                  <textarea
                    value={rule.content}
                    onChange={(e) => {
                      const next = activeNovel.worldRules.map((r) =>
                        r.id === rule.id ? { ...r, content: e.target.value } : r
                      );
                      void saveNovel({ ...activeNovel, worldRules: next });
                    }}
                    rows={4}
                    className="ew-input w-full rounded-lg px-3 py-2 text-xs leading-relaxed"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Characters Tab */}
      {subTab === 'characters' && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">角色档案库（Character Codex）</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  记录人物动机、语言风格、金手指与当前状态，防止长篇写作中角色 OOC。
                </p>
              </div>
              <button
                onClick={addCharacter}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <Plus className="h-4 w-4" /> 新增角色
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {activeNovel.characters.map((ch) => (
                <div key={ch.id} className="ew-card space-y-2.5 rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      value={ch.name}
                      onChange={(e) =>
                        void saveNovel({
                          ...activeNovel,
                          characters: activeNovel.characters.map((c) =>
                            c.id === ch.id ? { ...c, name: e.target.value } : c
                          ),
                        })
                      }
                      className="ew-input w-40 rounded-lg px-2.5 py-1 text-sm font-bold"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        value={ch.role}
                        onChange={(e) =>
                          void saveNovel({
                            ...activeNovel,
                            characters: activeNovel.characters.map((c) =>
                              c.id === ch.id
                                ? { ...c, role: e.target.value as NovelCharacter['role'] }
                                : c
                            ),
                          })
                        }
                        className="ew-input rounded-lg px-2 py-1 text-xs"
                      >
                        {Object.entries(ROLE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() =>
                          void saveNovel({
                            ...activeNovel,
                            characters: activeNovel.characters.filter((c) => c.id !== ch.id),
                          })
                        }
                        className="text-[var(--text-muted)] hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {(
                    [
                      ['realmOrIdentity', '身份 / 境界'],
                      ['personality', '性格特点'],
                      ['motivation', '核心动机'],
                      ['goldenFinger', '能力 / 金手指'],
                      ['speechStyle', '语言风格'],
                      ['status', '当前状态'],
                    ] as const
                  ).map(([field, label]) => (
                    <div key={field} className="flex items-center gap-2 text-xs">
                      <span className="w-24 shrink-0 text-[var(--text-muted)]">{label}</span>
                      <input
                        value={ch[field]}
                        onChange={(e) =>
                          void saveNovel({
                            ...activeNovel,
                            characters: activeNovel.characters.map((c) =>
                              c.id === ch.id ? { ...c, [field]: e.target.value } : c
                            ),
                          })
                        }
                        className="ew-input flex-1 rounded-lg px-2.5 py-1 text-xs"
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Foreshadowing Tab */}
      {subTab === 'foreshadowing' && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">伏笔与回收追踪表</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  未回收伏笔将持续提醒 AI 在合适章节埋线呼应或爆发反转。
                </p>
              </div>
              <button
                onClick={addForeshadowing}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <Plus className="h-4 w-4" /> 新增伏笔
              </button>
            </div>
            <div className="space-y-3">
              {activeNovel.foreshadowings.map((fs) => (
                <div key={fs.id} className="ew-card space-y-2 rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      value={fs.title}
                      onChange={(e) =>
                        void saveNovel({
                          ...activeNovel,
                          foreshadowings: activeNovel.foreshadowings.map((f) =>
                            f.id === fs.id ? { ...f, title: e.target.value } : f
                          ),
                        })
                      }
                      className="ew-input flex-1 rounded-lg px-3 py-1.5 text-sm font-bold"
                    />
                    <button
                      onClick={() =>
                        void saveNovel({
                          ...activeNovel,
                          foreshadowings: activeNovel.foreshadowings.map((f) =>
                            f.id === fs.id
                              ? { ...f, status: f.status === 'open' ? ('resolved' as const) : ('open' as const) }
                              : f
                          ),
                        })
                      }
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        fs.status === 'open'
                          ? 'bg-amber-500/15 text-amber-600'
                          : 'bg-emerald-500/15 text-emerald-600'
                      }`}
                    >
                      {fs.status === 'open' ? '待回收' : '✓ 已回收'}
                    </button>
                    <button
                      onClick={() =>
                        void saveNovel({
                          ...activeNovel,
                          foreshadowings: activeNovel.foreshadowings.filter((f) => f.id !== fs.id),
                        })
                      }
                      className="text-[var(--text-muted)] hover:text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <textarea
                    value={fs.detail}
                    onChange={(e) =>
                      void saveNovel({
                        ...activeNovel,
                        foreshadowings: activeNovel.foreshadowings.map((f) =>
                          f.id === fs.id ? { ...f, detail: e.target.value } : f
                        ),
                      })
                    }
                    rows={2}
                    className="ew-input w-full rounded-lg px-3 py-1.5 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <input
                      value={fs.plantedChapterTitle}
                      onChange={(e) =>
                        void saveNovel({
                          ...activeNovel,
                          foreshadowings: activeNovel.foreshadowings.map((f) =>
                            f.id === fs.id ? { ...f, plantedChapterTitle: e.target.value } : f
                          ),
                        })
                      }
                      placeholder="埋设章节"
                      className="ew-input rounded-lg px-2.5 py-1.5"
                    />
                    <input
                      value={fs.plannedPayoff}
                      onChange={(e) =>
                        void saveNovel({
                          ...activeNovel,
                          foreshadowings: activeNovel.foreshadowings.map((f) =>
                            f.id === fs.id ? { ...f, plannedPayoff: e.target.value } : f
                          ),
                        })
                      }
                      placeholder="预计回收点"
                      className="ew-input rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Book Overview & Golden 3 Chapters */}
      {subTab === 'overview' && (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="ew-card mx-auto max-w-4xl space-y-4 rounded-2xl p-6">
            <h2 className="text-lg font-bold">总纲设计 & 黄金三章规划</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">作品名称</label>
                <input
                  value={activeNovel.title}
                  onChange={(e) => void saveNovel({ ...activeNovel, title: e.target.value })}
                  className="ew-input w-full rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">目标连载平台规范</label>
                <select
                  value={activeNovel.targetPlatform}
                  onChange={(e) =>
                    void saveNovel({
                      ...activeNovel,
                      targetPlatform: e.target.value as NovelPlatformStyle,
                    })
                  }
                  className="ew-input w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="fanqie">番茄小说（快节奏 / 短段落 / 2200字）</option>
                  <option value="qidian">起点中文网（宏大世界观 / 3200字+）</option>
                  <option value="general">通用连载</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">作品简介</label>
              <textarea
                value={activeNovel.blurb}
                onChange={(e) => void saveNovel({ ...activeNovel, blurb: e.target.value })}
                rows={3}
                className="ew-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">全书核心矛盾</label>
              <textarea
                value={activeNovel.coreConflict}
                onChange={(e) => void saveNovel({ ...activeNovel, coreConflict: e.target.value })}
                rows={3}
                className="ew-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                黄金三章节奏蓝图（决定签约与首秀留存）
              </label>
              <textarea
                value={activeNovel.goldenThreeChaptersPlan}
                onChange={(e) =>
                  void saveNovel({ ...activeNovel, goldenThreeChaptersPlan: e.target.value })
                }
                rows={4}
                className="ew-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>
      )}

      {/* AI New Book Modal */}
      {newModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => !creatingBook && setNewModalOpen(false)}
        >
          <div
            className="ew-card w-full max-w-xl space-y-4 rounded-2xl p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <Sparkles className="h-4 w-4 text-orange-500" />
                AI 一键构建长篇小说架构（世界观 + 角色 + 大纲）
              </h3>
              <button
                onClick={() => setNewModalOpen(false)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                关闭
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">目标平台</label>
                <select
                  value={bpPlatform}
                  onChange={(e) => setBpPlatform(e.target.value as NovelPlatformStyle)}
                  className="ew-input w-full rounded-xl px-3 py-2 text-sm"
                >
                  <option value="fanqie">番茄小说（爽点密集 / 短段落）</option>
                  <option value="qidian">起点中文网（体系厚重 / 长线伏笔）</option>
                  <option value="general">通用长篇</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">题材风格</label>
                <input
                  value={bpGenre}
                  onChange={(e) => setBpGenre(e.target.value)}
                  placeholder="如：都市脑洞 / 科幻末世 / 古言权谋"
                  className="ew-input w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                暂定书名（留空由 AI 起爆款书名）
              </label>
              <input
                value={bpTitle}
                onChange={(e) => setBpTitle(e.target.value)}
                placeholder="可选"
                className="ew-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                核心脑洞 / 金手指 / 一段剧情描述 *
              </label>
              <textarea
                value={bpPremise}
                onChange={(e) => setBpPremise(e.target.value)}
                rows={4}
                placeholder="例：程序员穿越修仙界，发现灵气运行底层竟然是可读写的开源代码，别人炼丹靠火候，他直接打补丁热更新..."
                className="ew-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setNewModalOpen(false)}
                className="ew-btn-subtle rounded-xl px-4 py-2 text-xs font-semibold"
              >
                取消
              </button>
              <button
                disabled={creatingBook}
                onClick={() => void handleCreateBook()}
                className="ew-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {creatingBook ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {creatingBook ? '正在构建世界观与大纲...' : '一键生成全套架构'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
