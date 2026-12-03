import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import {
  Bold,
  Camera,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  Film,
  FolderGit2,
  Heading2,
  Heading3,
  ImagePlus,
  List,
  Loader2,
  Minus,
  Plus,
  Quote,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Table2,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  adaptContentForPlatform,
  buildDouyinScriptFromMarkdown,
  buildXhsSlidesFromMarkdown,
  countChineseWords,
  MEDIA_PLATFORMS,
  PLATFORMS,
  renderMarkdownToWeChatHtml,
  WECHAT_THEMES,
  type MediaArticle,
  type MediaPlatformVariant,
  type PlatformId,
} from '@easywrite/core/shared';
import { LocalImage } from '../components/LocalImage';
import { useAppStore } from '../store/useAppStore';

export function MediaStudioView() {
  const articles = useAppStore((s) => s.articles);
  const projects = useAppStore((s) => s.projects);
  const activeArticleId = useAppStore((s) => s.activeArticleId);
  const setActiveArticle = useAppStore((s) => s.setActiveArticle);
  const saveArticle = useAppStore((s) => s.saveArticle);
  const deleteArticle = useAppStore((s) => s.deleteArticle);
  const setNav = useAppStore((s) => s.setNav);
  const notify = useAppStore((s) => s.notify);
  const refreshAll = useAppStore((s) => s.refreshAll);

  const activeArticle = useMemo(
    () => articles.find((a) => a.id === activeArticleId) || articles[0],
    [articles, activeArticleId]
  );

  const [activePlatform, setActivePlatform] = useState<PlatformId>('csdn');
  const [wechatThemeId, setWechatThemeId] = useState('editorial-indigo');
  const [aiBusy, setAiBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchPlatforms, setBatchPlatforms] = useState<PlatformId[]>(['csdn', 'zhihu', 'oschina', 'wechat']);
  const [savedHint, setSavedHint] = useState('');
  const [exportingXhs, setExportingXhs] = useState(false);

  // Local editable state for active platform variant
  const [varTitle, setVarTitle] = useState('');
  const [varTags, setVarTags] = useState('');
  const [varSummary, setVarSummary] = useState('');
  const [varContent, setVarContent] = useState('');
  const [selectedXhsIndex, setSelectedXhsIndex] = useState(0);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  // Create article modal
  const [createOpen, setCreateOpen] = useState(false);
  const [sourceMode, setSourceMode] = useState<'prompt' | 'project'>('prompt');
  const [newPrompt, setNewPrompt] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [githubQuickInput, setGithubQuickInput] = useState('');
  const [targetPlatforms, setTargetPlatforms] = useState<PlatformId[]>([
    'csdn',
    'oschina',
    'zhihu',
    'wechat',
    'xiaohongshu',
    'douyin',
  ]);
  const [creatingArticle, setCreatingArticle] = useState(false);

  // Inline local image map for previewing local screenshots inside Markdown HTML
  const [previewDataUrls, setPreviewDataUrls] = useState<Record<string, string>>({});

  const activeVariant: MediaPlatformVariant | undefined = activeArticle?.variants[activePlatform];

  useEffect(() => {
    if (!activeArticle) return;
    if (activeVariant) {
      setVarTitle(activeVariant.title);
      setVarTags((activeVariant.tags || []).join(', '));
      setVarSummary(activeVariant.summary || '');
      setVarContent(activeVariant.content || '');
      if (activeVariant.wechatThemeId) setWechatThemeId(activeVariant.wechatThemeId);
    } else {
      setVarTitle(activeArticle.title);
      setVarTags('');
      setVarSummary('');
      setVarContent('');
    }
    setSelectedXhsIndex(0);
  }, [activeArticle?.id, activePlatform, activeVariant?.title, activeVariant?.content]);

  // Debounced auto-save so edits are always safely archived in local storage
  useEffect(() => {
    if (!activeArticle) return;
    const prevTitle = activeVariant?.title ?? activeArticle.title;
    const prevContent = activeVariant?.content ?? '';
    if (varTitle === prevTitle && varContent === prevContent) return;
    const timer = setTimeout(() => {
      void persistVariant();
    }, 950);
    return () => clearTimeout(timer);
  }, [varTitle, varContent, activeArticle?.id, activePlatform]);

  // Ctrl+S instant save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void persistVariant().then(() => notify('当前稿件已存档至本地工作空间', 'success'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeArticle?.id, activePlatform, varTitle, varContent, varTags, varSummary]);

  const insertAtCursor = (prefix: string, suffix = '', placeholder = '') => {
    const el = editorRef.current;
    if (!el) {
      setVarContent((prev) => prev + prefix + placeholder + suffix);
      return;
    }
    const start = el.selectionStart ?? varContent.length;
    const end = el.selectionEnd ?? varContent.length;
    const selected = varContent.slice(start, end) || placeholder;
    const next = varContent.slice(0, start) + prefix + selected + suffix + varContent.slice(end);
    setVarContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + prefix.length + selected.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handlePasteImage = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!activeArticle) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((it) => it.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const ext = file.type.split('/')[1] || 'png';
      const savedPath = await window.easywrite.savePastedImage({
        base64: dataUrl,
        ext,
        bucket: activeArticle.id,
      });
      const norm = savedPath.replace(/\\/g, '/');
      const label = `截图_${new Date().toLocaleTimeString().replace(/:/g, '')}`;
      insertAtCursor(`\n![${label}](${norm})\n`);
      await saveArticle({
        ...activeArticle,
        screenshots: [
          ...activeArticle.screenshots,
          {
            id: `paste_${Date.now().toString(36)}`,
            route: 'clipboard',
            label,
            caption: `${label}（粘贴截图）`,
            device: 'desktop',
            frameStyle: 'none',
            rawPath: savedPath,
            styledPath: savedPath,
            width: 1200,
            height: 800,
            createdAt: new Date().toISOString(),
          },
        ],
      });
      notify('已自动保存粘贴的截图并插入正文（同步 CSDN/知乎时自动传官方图床）！', 'success');
    };
    reader.readAsDataURL(file);
  };

  const handleCreateBlankArticle = async () => {
    const now = new Date().toISOString();
    const blank: MediaArticle = {
      id: `art_${Date.now().toString(36)}`,
      title: '未命名新稿件',
      sourceType: 'prompt',
      sourceRef: '手动新建',
      prompt: '',
      screenshots: [],
      baseContent: '',
      variants: {
        [activePlatform]: {
          platform: activePlatform,
          title: '未命名新稿件',
          summary: '',
          tags: [],
          content: '',
          status: 'draft',
        },
      },
      createdAt: now,
      updatedAt: now,
    };
    const saved = await saveArticle(blank);
    setActiveArticle(saved.id);
    notify('已新建空白草稿，支持直接粘贴图文与截图！', 'success');
  };

  const handleGenerateAllPlatforms = async () => {
    if (!activeArticle || aiBusy) return;
    await persistVariant();
    setAiBusy(true);
    try {
      const nextVariants = { ...activeArticle.variants };
      let base = varContent || activeArticle.baseContent;
      for (const p of MEDIA_PLATFORMS) {
        const res = await window.easywrite.aiGenerateVariant({
          platform: p.id,
          prompt: activeArticle.prompt || varTitle || activeArticle.title,
          projectId: activeArticle.projectSnapshotId,
          screenshots: activeArticle.screenshots,
          baseContent: base || undefined,
          wechatThemeId,
        });
        nextVariants[p.id] = res.variant;
        if (!base) base = res.variant.content;
      }
      await saveArticle({
        ...activeArticle,
        baseContent: base,
        variants: nextVariants,
      });
      notify('已一次性生成全部 6 个自媒体平台专属版本！', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '批量生成失败', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportMd = async () => {
    const out = await window.easywrite.exportMarkdownFile({
      fileName: varTitle || 'article',
      content: `# ${varTitle}\n\n${varContent}\n`,
    });
    if (out) notify(`已导出 Markdown：${out}`, 'success');
  };

  // Preload local screenshot data URLs for live Markdown / WeChat preview
  useEffect(() => {
    if (!activeArticle) return;
    const paths = new Set<string>();
    for (const s of activeArticle.screenshots) {
      if (s.styledPath) paths.add(s.styledPath.replace(/\\/g, '/'));
      if (s.rawPath) paths.add(s.rawPath.replace(/\\/g, '/'));
    }
    const mdMatches = varContent.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g);
    for (const m of mdMatches) {
      if (m[1] && !/^https?:|^data:/i.test(m[1])) paths.add(m[1]);
    }
    paths.forEach((p) => {
      if (previewDataUrls[p]) return;
      void window.easywrite.readImageAsDataUrl(p).then((url) => {
        if (url) {
          setPreviewDataUrls((prev) => ({ ...prev, [p]: url }));
        }
      });
    });
  }, [activeArticle, varContent]);

  const resolvePreviewImage = (src: string) => {
    const norm = src.replace(/\\/g, '/');
    return previewDataUrls[norm] || previewDataUrls[src] || src;
  };

  const persistVariant = async (overrides?: Partial<MediaPlatformVariant>) => {
    if (!activeArticle) return;
    const nextContent = overrides?.content ?? varContent;
    const nextTitle = overrides?.title ?? varTitle;
    const nextTags =
      overrides?.tags ??
      varTags
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);

    const nextVariant: MediaPlatformVariant = {
      ...(activeVariant || {
        platform: activePlatform,
        title: nextTitle,
        summary: varSummary,
        tags: nextTags,
        content: nextContent,
        status: 'draft' as const,
      }),
      title: nextTitle,
      summary: overrides?.summary ?? varSummary,
      tags: nextTags,
      content: nextContent,
      wechatThemeId: activePlatform === 'wechat' ? wechatThemeId : activeVariant?.wechatThemeId,
      htmlContent:
        activePlatform === 'wechat'
          ? renderMarkdownToWeChatHtml(nextContent, wechatThemeId)
          : activeVariant?.htmlContent,
      xhsSlides:
        activePlatform === 'xiaohongshu'
          ? overrides?.xhsSlides ||
            activeVariant?.xhsSlides ||
            buildXhsSlidesFromMarkdown(nextTitle, nextContent, activeArticle.screenshots)
          : activeVariant?.xhsSlides,
      douyinScript:
        activePlatform === 'douyin'
          ? overrides?.douyinScript ||
            activeVariant?.douyinScript ||
            buildDouyinScriptFromMarkdown(nextTitle, nextContent, activeArticle.screenshots)
          : activeVariant?.douyinScript,
      ...overrides,
    };

    await saveArticle({
      ...activeArticle,
      variants: {
        ...activeArticle.variants,
        [activePlatform]: nextVariant,
      },
    });
    setSavedHint(`已存档 ${new Date().toLocaleTimeString()}`);
  };

  const handleGeneratePlatform = async (platform: PlatformId) => {
    if (!activeArticle || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await window.easywrite.aiGenerateVariant({
        platform,
        prompt: activeArticle.prompt || activeArticle.title,
        projectId: activeArticle.projectSnapshotId,
        screenshots: activeArticle.screenshots,
        baseContent: activeArticle.baseContent || varContent,
        wechatThemeId,
      });
      await saveArticle({
        ...activeArticle,
        baseContent: activeArticle.baseContent || res.variant.content,
        variants: {
          ...activeArticle.variants,
          [platform]: res.variant,
        },
      });
      setActivePlatform(platform);
      notify(
        `已生成「${PLATFORMS[platform].name}」专属内容${res.usedFallback ? '（离线模板）' : ''}`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : '生成失败', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleCreateMultiPlatformArticle = async () => {
    if (sourceMode === 'prompt' && !newPrompt.trim()) {
      notify('请输入一段创作主题或文章描述', 'warning');
      return;
    }
    if (targetPlatforms.length === 0) {
      notify('请至少勾选一个目标平台', 'warning');
      return;
    }
    setCreatingArticle(true);
    try {
      let projectId = selectedProjectId || undefined;
      let sourceRef = newPrompt.slice(0, 48);

      if (sourceMode === 'project') {
        if (githubQuickInput.trim()) {
          const snap = await window.easywrite.analyzeProject(githubQuickInput.trim());
          await refreshAll();
          projectId = snap.id;
          sourceRef = snap.repoUrl || snap.localPath;
        } else if (projectId) {
          const p = projects.find((x) => x.id === projectId);
          sourceRef = p?.repoUrl || p?.localPath || '';
        } else {
          notify('请选择已分析项目或输入 GitHub 仓库地址', 'warning');
          setCreatingArticle(false);
          return;
        }
      }

      const now = new Date().toISOString();
      const variants: Partial<Record<PlatformId, MediaPlatformVariant>> = {};
      let firstContent = '';
      let mainTitle = newPrompt.slice(0, 36) || '项目深度解析';

      for (const p of targetPlatforms) {
        const res = await window.easywrite.aiGenerateVariant({
          platform: p,
          prompt: newPrompt.trim() || '结合源码架构、核心亮点与部署实操撰写一篇高质量图文实战文章',
          projectId,
          baseContent: firstContent || undefined,
          wechatThemeId,
        });
        variants[p] = res.variant;
        if (!firstContent) {
          firstContent = res.variant.content;
          mainTitle = res.variant.title;
        }
      }

      const article: MediaArticle = {
        id: `art_${Date.now().toString(36)}`,
        title: mainTitle,
        sourceType: sourceMode === 'project' ? 'github' : 'prompt',
        sourceRef,
        prompt: newPrompt.trim() || '基于项目代码分析自动生成',
        projectSnapshotId: projectId,
        screenshots: [],
        baseContent: firstContent,
        variants,
        createdAt: now,
        updatedAt: now,
      };

      const saved = await saveArticle(article);
      setActiveArticle(saved.id);
      setActivePlatform(targetPlatforms[0]);
      setCreateOpen(false);
      setNewPrompt('');
      setGithubQuickInput('');
      notify(`已一次性生成 ${targetPlatforms.length} 个平台专属草稿！`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : '创建多平台稿件失败', 'error');
    } finally {
      setCreatingArticle(false);
    }
  };

  const handleInsertScreenshot = (shotIndex: number) => {
    if (!activeArticle) return;
    const shot = activeArticle.screenshots[shotIndex];
    if (!shot) return;
    const imgPath = (shot.styledPath || shot.rawPath).replace(/\\/g, '/');
    const block = `\n\n### 实测画面：${shot.label}\n\n![${shot.label}](${imgPath})\n\n> **图文说明**：${shot.caption}\n`;
    const next = varContent + block;
    setVarContent(next);
    void persistVariant({ content: next });
    notify(`已将「${shot.label}」图文说明插入当前正文（推送 CSDN/知乎时将自动上传官方图床）`, 'success');
  };

  const handlePickLocalImage = async () => {
    if (!activeArticle) return;
    const picked = await window.easywrite.pickImageFile();
    if (!picked) return;
    const norm = picked.replace(/\\/g, '/');
    const baseName = norm.split('/').pop()?.replace(/\.[^.]+$/, '') || '配图';
    const nextShot = {
      id: `img_${Date.now().toString(36)}`,
      route: 'local',
      label: baseName,
      caption: `${baseName}（本地插入配图）`,
      device: 'desktop' as const,
      frameStyle: 'none' as const,
      rawPath: picked,
      styledPath: picked,
      width: 1200,
      height: 800,
      createdAt: new Date().toISOString(),
    };
    const nextContent = `${varContent}\n\n![${baseName}](${norm})\n`;
    setVarContent(nextContent);
    await saveArticle({
      ...activeArticle,
      screenshots: [...activeArticle.screenshots, nextShot],
      variants: {
        ...activeArticle.variants,
        [activePlatform]: {
          ...(activeVariant || {
            platform: activePlatform,
            title: varTitle || activeArticle.title,
            summary: varSummary,
            tags: varTags.split(/[,，、\s]+/).filter(Boolean),
            content: nextContent,
            status: 'draft' as const,
          }),
          content: nextContent,
        },
      },
    });
    notify(`已插入本地图片「${baseName}」，同步至 CSDN / 知乎 / 公众号时将自动上传至平台图床！`, 'success');
  };

  const handleBatchPushCurrent = async () => {
    if (!activeArticle || batchPlatforms.length === 0) return;
    await persistVariant();
    setSyncing(true);
    let ok = 0;
    try {
      for (const p of batchPlatforms) {
        const v = activeArticle.variants[p];
        const title = p === activePlatform ? varTitle : v?.title || activeArticle.title;
        const content = p === activePlatform ? varContent : v?.content || activeArticle.baseContent || varContent;
        const rec = await window.easywrite.pushDraft({
          targetType: 'media_article',
          targetId: activeArticle.id,
          subId: p,
          platform: p,
          title,
          content,
          htmlContent:
            p === 'wechat'
              ? renderMarkdownToWeChatHtml(content, v?.wechatThemeId || wechatThemeId)
              : undefined,
          summary: v?.summary || varSummary || title,
          tags: v?.tags || varTags.split(/[,，、\s]+/).filter(Boolean),
          coverImagePath:
            activeArticle.screenshots[0]?.styledPath || activeArticle.screenshots[0]?.rawPath,
          keepWindowOpen: true,
        });
        if (rec.status === 'success') ok++;
      }
      await refreshAll();
      setBatchModalOpen(false);
      notify(`一键多平台同步完成：${ok}/${batchPlatforms.length} 个平台已落入草稿箱并更新软件本地存档！`, ok > 0 ? 'success' : 'warning');
    } catch (err) {
      notify(err instanceof Error ? err.message : '批量同步失败', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleCloudReviewVariant = async () => {
    if (!activeArticle) return;
    if (!varContent.trim()) {
      notify('当前正文为空，无需审稿', 'warning');
      return;
    }
    setReviewing(true);
    try {
      const proj = activeArticle.projectSnapshotId
        ? projects.find((p) => p.id === activeArticle.projectSnapshotId)
        : undefined;
      const reviewed = await window.easywrite.reviewArticleVariant({
        platform: activePlatform,
        title: varTitle || activeArticle.title,
        content: varContent,
        topic: activeArticle.prompt,
        publicRepoUrl: proj?.repoUrl,
        wechatThemeId,
      });
      setVarTitle(reviewed.title);
      setVarContent(reviewed.content);
      const nextVariant: MediaPlatformVariant = {
        ...(activeVariant || {
          platform: activePlatform,
          title: reviewed.title,
          summary: varSummary,
          tags: varTags.split(/[,，、\s]+/).filter(Boolean),
          content: reviewed.content,
          status: 'ready' as const,
        }),
        title: reviewed.title,
        content: reviewed.content,
        htmlContent: reviewed.htmlContent ?? activeVariant?.htmlContent,
        xhsSlides: reviewed.xhsSlides ?? activeVariant?.xhsSlides,
        reviewReport: reviewed.report,
      };
      await saveArticle({
        ...activeArticle,
        variants: {
          ...activeArticle.variants,
          [activePlatform]: nextVariant,
        },
      });
      notify(
        `二次审稿完成（评分 ${reviewed.report.score}/100，修复 ${reviewed.report.fixedIssues.length} 项）：${reviewed.report.summary}`,
        reviewed.report.passed ? 'success' : 'warning'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : '云端审稿失败', 'error');
    } finally {
      setReviewing(false);
    }
  };

  const handleCopyFormatted = async () => {
    const adapted = adaptContentForPlatform(varContent, activePlatform, {
      title: varTitle,
      tags: varTags.split(/[,，、\s]+/).filter(Boolean),
      wechatThemeId,
    });
    await window.easywrite.copyRichText({
      text: adapted.formatted,
      html: activePlatform === 'wechat' ? adapted.html : undefined,
    });
    notify(
      activePlatform === 'wechat'
        ? '已复制带精美样式的微信公众号富文本，可直接 Ctrl+V 粘贴到公众号后台！'
        : `已复制适配 ${PLATFORMS[activePlatform].name} 的标准格式正文！`,
      'success'
    );
  };

  const handlePushDraft = async () => {
    if (!activeArticle) return;
    await persistVariant();
    setSyncing(true);
    try {
      const rec = await window.easywrite.pushDraft({
        targetType: 'media_article',
        targetId: activeArticle.id,
        subId: activePlatform,
        platform: activePlatform,
        title: varTitle,
        content: varContent,
        htmlContent:
          activePlatform === 'wechat'
            ? renderMarkdownToWeChatHtml(varContent, wechatThemeId)
            : undefined,
        summary: varSummary,
        tags: varTags.split(/[,，、\s]+/).filter(Boolean),
        coverImagePath: activeArticle.screenshots[0]?.styledPath || activeArticle.screenshots[0]?.rawPath,
        keepWindowOpen: true,
      });
      await refreshAll();
      notify(rec.message, rec.status === 'success' ? 'success' : 'warning');
    } catch (err) {
      notify(err instanceof Error ? err.message : '同步草稿箱失败', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleExportXhsPngs = async () => {
    if (!activeArticle) return;
    const slides =
      activeVariant?.xhsSlides ||
      buildXhsSlidesFromMarkdown(varTitle, varContent, activeArticle.screenshots);
    setExportingXhs(true);
    try {
      const res = await window.easywrite.exportXhsSlides({
        slides,
        bucket: `xhs_${activeArticle.id}`,
      });
      notify(`已生成 ${res.files.length} 张 3:4 高清小红书图文卡片 PNG！`, 'success');
      await window.easywrite.openPath(res.outputDir);
    } catch (err) {
      notify(err instanceof Error ? err.message : '卡片导出失败', 'error');
    } finally {
      setExportingXhs(false);
    }
  };

  const renderedWechatHtml = useMemo(() => {
    if (activePlatform !== 'wechat') return '';
    return renderMarkdownToWeChatHtml(varContent || '', wechatThemeId, {
      resolveImageSrc: resolvePreviewImage,
    });
  }, [activePlatform, varContent, wechatThemeId, previewDataUrls]);

  const renderedMarkdownHtml = useMemo(() => {
    if (activePlatform === 'wechat' || activePlatform === 'xiaohongshu' || activePlatform === 'douyin') {
      return '';
    }
    const cleanMd = (varContent || '').replace(/^@\[TOC\].*\n+/m, '');
    const html = marked.parse(cleanMd, { async: false }) as string;
    return html.replace(/<img([^>]+)src="([^"]+)"/gi, (_m, attrs, src) => {
      return `<img${attrs}src="${resolvePreviewImage(src)}"`;
    });
  }, [activePlatform, varContent, previewDataUrls]);

  const xhsSlides = useMemo(() => {
    if (activePlatform !== 'xiaohongshu' || !activeArticle) return [];
    return (
      activeVariant?.xhsSlides ||
      buildXhsSlidesFromMarkdown(varTitle, varContent, activeArticle.screenshots)
    );
  }, [activePlatform, activeArticle, activeVariant, varTitle, varContent]);

  const douyinScenes = useMemo(() => {
    if (activePlatform !== 'douyin' || !activeArticle) return [];
    return (
      activeVariant?.douyinScript ||
      buildDouyinScriptFromMarkdown(varTitle, varContent, activeArticle.screenshots)
    );
  }, [activePlatform, activeArticle, activeVariant, varTitle, varContent]);

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Article List Sidebar */}
      <div className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-3">
          <span className="text-xs font-bold text-[var(--text-secondary)]">稿件存档 ({articles.length})</span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => void handleCreateBlankArticle()}
              className="ew-btn-subtle inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
              title="新建空白手动编辑稿件"
            >
              <FilePlus2 className="h-3 w-3" /> 空白
            </button>
            <button
              onClick={() => setCreateOpen(true)}
              className="ew-btn-primary inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
              title="AI 向导新建多平台稿件"
            >
              <Plus className="h-3 w-3" /> AI新建
            </button>
          </div>
        </div>
        <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {articles.map((art) => {
            const isSel = art.id === activeArticle?.id;
            return (
              <div
                key={art.id}
                onClick={() => setActiveArticle(art.id)}
                className={`group cursor-pointer rounded-xl border px-3 py-2.5 transition ${
                  isSel
                    ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)]'
                    : 'border-transparent hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="line-clamp-2 text-xs font-bold text-[var(--text-primary)]">
                    {art.title}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`确定删除稿件「${art.title}」？`)) {
                        void deleteArticle(art.id);
                      }
                    }}
                    className="opacity-0 transition group-hover:opacity-100 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span>{Object.keys(art.variants).length} 平台</span>
                  <span>{art.screenshots.length} 张配图</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Main Area */}
      {activeArticle ? (
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Top 6-Platform Switcher Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {MEDIA_PLATFORMS.map((p) => {
                const hasVar = Boolean(activeArticle.variants[p.id]);
                const isSel = activePlatform === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      void persistVariant();
                      setActivePlatform(p.id);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      isSel
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: p.accentColor }}
                    />
                    {p.shortName}
                    {hasVar && <Check className="h-3 w-3 text-emerald-500" />}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                disabled={aiBusy}
                onClick={() => void handleGeneratePlatform(activePlatform)}
                className="ew-btn-subtle inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
              >
                {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5 text-[var(--accent)]" />}
                AI 适配
              </button>
              <button
                disabled={aiBusy}
                onClick={() => void handleGenerateAllPlatforms()}
                className="ew-btn-subtle rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                title="一键为全部 6 个自媒体平台生成专属风格版本"
              >
                生成全 6 平台
              </button>
              <button
                onClick={() => void handleCopyFormatted()}
                className="ew-btn-subtle inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium"
              >
                <Copy className="h-3.5 w-3.5" />
                {activePlatform === 'wechat' ? '复制微信样式' : '复制'}
              </button>
              <button
                disabled={reviewing || aiBusy}
                onClick={() => void handleCloudReviewVariant()}
                className="ew-btn-subtle inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
                title="执行云端 AI 二次审稿 + 本地路径（C:\ / C://）泄露清洗与排版润色"
              >
                {reviewing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {reviewing ? '云端审稿中...' : '云端 AI 二次审稿'}
              </button>
              <button
                onClick={() => void handleExportMd()}
                className="ew-btn-subtle rounded-xl px-2.5 py-1.5 text-xs font-medium"
                title="导出当前文稿为 .md 文件"
              >
                导出 MD
              </button>
              <button
                disabled={syncing}
                onClick={() => void handlePushDraft()}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
              >
                {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                推 {PLATFORMS[activePlatform].shortName} 草稿
              </button>
              <button
                disabled={syncing}
                onClick={() => setBatchModalOpen(true)}
                className="ew-btn-subtle inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)]"
              >
                一键多平台
              </button>
            </div>
          </div>

          {/* Split Editor + Live Platform Preview */}
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
            {/* Left Editor Pane */}
            <div className="flex min-h-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              <div className="space-y-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <input
                  value={varTitle}
                  onChange={(e) => setVarTitle(e.target.value)}
                  onBlur={() => void persistVariant()}
                  placeholder={`输入 ${PLATFORMS[activePlatform].name} 标题...`}
                  className="w-full bg-transparent text-base font-bold outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={varTags}
                    onChange={(e) => setVarTags(e.target.value)}
                    onBlur={() => void persistVariant()}
                    placeholder="标签（逗号分隔，如：AI, 开源, 实战）"
                    className="ew-input rounded-lg px-2.5 py-1 text-xs"
                  />
                  <input
                    value={varSummary}
                    onChange={(e) => setVarSummary(e.target.value)}
                    onBlur={() => void persistVariant()}
                    placeholder="一句话摘要 / 导语"
                    className="ew-input rounded-lg px-2.5 py-1 text-xs"
                  />
                </div>

                {/* Screenshot Strip for Instant Insertion */}
                <div className="flex items-center gap-2 overflow-x-auto pt-1">
                  <button
                    onClick={() => void handlePickLocalImage()}
                    className="ew-btn-subtle inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-[var(--accent)]" />
                    插入本地图片
                  </button>
                  <button
                    onClick={() => setNav('studio')}
                    className="ew-btn-subtle inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                  >
                    <Camera className="h-3.5 w-3.5 text-emerald-600" />
                    去仿真截图室抓图
                  </button>
                  {activeArticle.screenshots.map((shot, idx) => (
                    <button
                      key={shot.id}
                      onClick={() => handleInsertScreenshot(idx)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
                    >
                      <ImagePlus className="h-3 w-3" />
                      插入图{idx + 1}：{shot.label}
                    </button>
                  ))}
                  {savedHint && (
                    <span className="ml-auto shrink-0 text-[11px] text-emerald-600">✓ {savedHint}</span>
                  )}
                </div>

                {activeVariant?.reviewReport && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-[11px] ${
                      activeVariant.reviewReport.passed
                        ? 'bg-[var(--good-bg)] text-[var(--good)]'
                        : 'bg-[var(--warn-bg)] text-[var(--warn)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      二次审稿 {activeVariant.reviewReport.score}/100（
                      {activeVariant.reviewReport.usedCloudAi ? '云端 AI' : '本地安全规则'}）：
                      {activeVariant.reviewReport.summary}
                    </span>
                    {activeVariant.reviewReport.fixedIssues.length > 0 && (
                      <span className="text-[10.5px] opacity-90">
                        已自动修复：{activeVariant.reviewReport.fixedIssues.slice(0, 2).join('；')}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Markdown Quick Formatting Toolbar */}
              <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3 py-1.5">
                {(
                  [
                    [Heading2, '二级标题', '\n## ', '', '小节标题'],
                    [Heading3, '三级标题', '\n### ', '', '要点标题'],
                    [Bold, '加粗', '**', '**', '重点内容'],
                    [Quote, '引用', '\n> ', '', '引用说明或金句'],
                    [Code2, '代码块', '\n```ts\n', '\n```\n', '// 在此粘贴代码'],
                    [List, '列表', '\n- ', '', '清单要点'],
                    [Table2, '对比表', '\n| 维度 | 方案 A | 方案 B |\n| :--- | :--- | :--- |\n| 特点 | ', ' | — |\n', '示例'],
                    [Minus, '分割线', '\n\n---\n\n', '', ''],
                  ] as const
                ).map(([Icon, title, pre, suf, ph]) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => insertAtCursor(pre, suf, ph)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                    title={title}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">{title}</span>
                  </button>
                ))}
                <span className="ml-auto text-[10px] text-[var(--text-muted)]">
                  支持 Ctrl+V 直接粘贴截图 · Ctrl+S 保存
                </span>
              </div>

              <textarea
                ref={editorRef}
                value={varContent}
                onChange={(e) => setVarContent(e.target.value)}
                onPaste={(e) => void handlePasteImage(e)}
                onBlur={() => void persistVariant()}
                placeholder={`在这里编写、直接 Ctrl+V 粘贴截图，或点击上方「AI 适配」产出 ${PLATFORMS[activePlatform].name} 专属版本...`}
                className="flex-1 resize-none bg-transparent p-5 font-mono text-[13.5px] leading-7 text-[var(--text-primary)] outline-none"
              />

              {/* Live Word Count & Sync Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1.5 text-[11px] text-[var(--text-muted)]">
                <div className="flex items-center gap-3">
                  <span>
                    字数：<strong className="text-[var(--text-primary)]">{countChineseWords(varContent)}</strong>
                    （推荐 {PLATFORMS[activePlatform].recommendedWordRange[0]}–{PLATFORMS[activePlatform].recommendedWordRange[1]}）
                  </span>
                  <span>约 {Math.max(1, Math.ceil(countChineseWords(varContent) / 380))} 分钟阅读</span>
                </div>
                <div className="flex items-center gap-2">
                  {activeVariant?.lastSyncedAt && (
                    <button
                      onClick={() =>
                        void window.easywrite.openPlatformDraftBox(
                          activePlatform,
                          activeVariant.lastSyncUrl
                        )
                      }
                      className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline"
                    >
                      ✓ 已存草稿 <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right Platform-Adaptive Preview Pane */}
            <div className="flex min-h-0 flex-col bg-[var(--bg-subtle)]/50">
              {/* WeChat Preview */}
              {activePlatform === 'wechat' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                      <Smartphone className="h-3.5 w-3.5 text-emerald-600" />
                      微信公众号排版主题
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {WECHAT_THEMES.map((t) => (
                        <button
                          key={t.id}
                          onClick={() => {
                            setWechatThemeId(t.id);
                            void persistVariant({
                              wechatThemeId: t.id,
                              htmlContent: renderMarkdownToWeChatHtml(varContent, t.id),
                            });
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                            wechatThemeId === t.id
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: t.accent }}
                          />
                          {t.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-6">
                    <div className="mx-auto w-full max-w-[400px] overflow-hidden rounded-[36px] border-[8px] border-zinc-800 bg-white shadow-2xl">
                      <div className="flex items-center justify-between bg-zinc-50 px-5 py-2.5 text-[11px] text-zinc-500">
                        <span>9:41</span>
                        <span className="font-semibold text-zinc-800">公众号预览</span>
                        <span>5G</span>
                      </div>
                      <div className="border-b border-zinc-100 px-5 py-3">
                        <div className="text-base font-bold leading-snug text-zinc-900">
                          {varTitle || '文章标题'}
                        </div>
                        <div className="mt-1 text-[11px] text-zinc-400">EasyWrite 创作号 · 刚刚</div>
                      </div>
                      <div
                        className="max-h-[580px] overflow-y-auto"
                        dangerouslySetInnerHTML={{ __html: renderedWechatHtml }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Xiaohongshu 3:4 Carousel Card Preview */}
              {activePlatform === 'xiaohongshu' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
                    <span className="text-xs font-bold">
                      小红书 3:4 图文轮播卡片（共 {xhsSlides.length} 页）
                    </span>
                    <button
                      disabled={exportingXhs || xhsSlides.length === 0}
                      onClick={() => void handleExportXhsPngs()}
                      className="ew-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      {exportingXhs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      导出 3:4 高清 PNG 套图
                    </button>
                  </div>
                  <div className="flex flex-1 flex-col items-center overflow-y-auto p-5">
                    {xhsSlides[selectedXhsIndex] && (
                      <div
                        className="flex aspect-[3/4] w-full max-w-[340px] flex-col justify-between rounded-3xl border border-black/10 p-6 text-zinc-900 shadow-xl"
                        style={{
                          background: `linear-gradient(155deg, #FAF9F6 0%, ${xhsSlides[selectedXhsIndex].themeColor}18 55%, ${xhsSlides[selectedXhsIndex].themeColor}30 100%)`,
                        }}
                      >
                        <div>
                          <span
                            className="inline-block rounded-full px-3 py-1 text-[11px] font-bold text-white"
                            style={{ backgroundColor: xhsSlides[selectedXhsIndex].themeColor }}
                          >
                            {xhsSlides[selectedXhsIndex].badge}
                          </span>
                          <h3 className="mt-3 text-xl font-extrabold leading-snug">
                            {xhsSlides[selectedXhsIndex].title}
                          </h3>
                          {xhsSlides[selectedXhsIndex].subtitle && (
                            <p className="mt-1.5 text-xs text-zinc-600">
                              {xhsSlides[selectedXhsIndex].subtitle}
                            </p>
                          )}
                          {xhsSlides[selectedXhsIndex].screenshotPath && (
                            <LocalImage
                              filePath={xhsSlides[selectedXhsIndex].screenshotPath}
                              className="mt-3 max-h-36 w-full rounded-xl border-2 border-white object-cover shadow"
                            />
                          )}
                          <div className="mt-3 space-y-2">
                            {xhsSlides[selectedXhsIndex].bullets.map((b, idx) => (
                              <div
                                key={idx}
                                className="flex items-start gap-2 rounded-xl bg-white/85 px-3 py-2 text-xs font-medium shadow-2xs"
                              >
                                <span
                                  className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold text-white"
                                  style={{ backgroundColor: xhsSlides[selectedXhsIndex].themeColor }}
                                >
                                  {idx + 1}
                                </span>
                                <span>{b}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center justify-between border-t border-dashed border-black/15 pt-2 text-[10px] text-zinc-500">
                          <span>EasyWrite 图文卡片</span>
                          <span className="font-bold">
                            {selectedXhsIndex + 1} / {xhsSlides.length}
                          </span>
                        </div>
                      </div>
                    )}
                    <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                      {xhsSlides.map((s, idx) => (
                        <button
                          key={s.id}
                          onClick={() => setSelectedXhsIndex(idx)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            selectedXhsIndex === idx
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          第 {idx + 1} 页
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Douyin Shot-by-Shot Script Board */}
              {activePlatform === 'douyin' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                      <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
                      抖音短视频分镜脚本 & 口播提词表
                    </span>
                    <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                      预计总时长：{douyinScenes.reduce((s, x) => s + x.durationSec, 0)} 秒
                    </span>
                  </div>
                  <div className="flex-1 space-y-3 overflow-y-auto p-4">
                    {douyinScenes.map((sc) => (
                      <div key={sc.id} className="ew-card rounded-2xl p-4 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[var(--accent)]">
                            镜头 {sc.index} · {sc.shotType}
                          </span>
                          <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px]">
                            {sc.durationSec}s
                          </span>
                        </div>
                        <div className="mt-2 space-y-1.5">
                          <div>
                            <span className="font-semibold text-[var(--text-muted)]">画面：</span>
                            {sc.visualCue}
                          </div>
                          <div className="rounded-xl bg-[var(--bg-canvas)] p-2.5 text-[13px] leading-relaxed font-medium">
                            🎙️ {sc.voiceover}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                            <span>字幕：{sc.subtitleText}</span>
                            {sc.bgmHint && <span>🎵 {sc.bgmHint}</span>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CSDN / OSChina / Zhihu Rich Preview */}
              {(activePlatform === 'csdn' ||
                activePlatform === 'oschina' ||
                activePlatform === 'zhihu') && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
                    <span className="text-xs font-bold">
                      {PLATFORMS[activePlatform].name} 专栏实时排版预览
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      支持代码块、表格与本地实测截图即时渲染
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto bg-[var(--bg-surface)] p-6">
                    <div className="ew-prose mx-auto max-w-2xl">
                      <h1>{varTitle || '未命名文章'}</h1>
                      <div dangerouslySetInnerHTML={{ __html: renderedMarkdownHtml }} />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <Sparkles className="h-10 w-10 text-[var(--accent)]" />
          <div className="text-sm font-bold">新建你的第一篇多平台矩阵稿件</div>
          <button
            onClick={() => setCreateOpen(true)}
            className="ew-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
          >
            立即创建
          </button>
        </div>
      )}

      {/* One-Click Multi-Platform Batch Push Modal */}
      {batchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => !syncing && setBatchModalOpen(false)}
        >
          <div
            className="ew-card w-full max-w-lg space-y-4 rounded-2xl p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">存档并一键同步至多个平台草稿箱</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              同步前将自动保存至软件本地草稿存档；CSDN 与知乎会自动将文中的本地截图上传至平台官方图床后再写入正文（仅保存草稿，不自动发布）。
            </p>
            <div className="flex flex-wrap gap-2">
              {MEDIA_PLATFORMS.map((p) => {
                const checked = batchPlatforms.includes(p.id);
                return (
                  <button
                    key={p.id}
                    onClick={() =>
                      setBatchPlatforms((prev) =>
                        prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                      checked
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-subtle)]'
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.accentColor }} />
                    {p.name}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setBatchModalOpen(false)}
                className="ew-btn-subtle rounded-xl px-4 py-2 text-xs font-semibold"
              >
                取消
              </button>
              <button
                disabled={syncing || batchPlatforms.length === 0}
                onClick={() => void handleBatchPushCurrent()}
                className="ew-btn-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                {syncing ? '正在逐平台写入草稿...' : `立即同步 (${batchPlatforms.length} 平台)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Multi-Platform Article Wizard */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => !creatingArticle && setCreateOpen(false)}
        >
          <div
            className="ew-card w-full max-w-2xl space-y-4 rounded-2xl p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                一源多态创作向导（GitHub 项目 / 灵感描述 → 多平台同步生成）
              </h3>
              <button
                onClick={() => setCreateOpen(false)}
                className="text-xs text-[var(--text-muted)]"
              >
                关闭
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-subtle)] p-1">
              <button
                onClick={() => setSourceMode('prompt')}
                className={`rounded-lg py-2 text-xs font-semibold ${
                  sourceMode === 'prompt' ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs' : ''
                }`}
              >
                ✍️ 按一段描述 / 灵感主题创作
              </button>
              <button
                onClick={() => setSourceMode('project')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                  sourceMode === 'project' ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs' : ''
                }`}
              >
                <FolderGit2 className="h-3.5 w-3.5" /> 读取 GitHub / 本地项目源码创作
              </button>
            </div>

            {sourceMode === 'project' && (
              <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                {projects.length > 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                      选择已分析的项目
                    </label>
                    <select
                      value={selectedProjectId}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                      className="ew-input w-full rounded-xl px-3 py-2 text-xs"
                    >
                      <option value="">-- 或者在下方直接输入新的 GitHub 仓库 --</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.framework})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    直接输入 GitHub 仓库 URL 或本地路径（将自动克隆并解析架构）
                  </label>
                  <input
                    value={githubQuickInput}
                    onChange={(e) => setGithubQuickInput(e.target.value)}
                    placeholder="https://github.com/owner/repo 或 E:\projects\my-app"
                    className="ew-input w-full rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                {sourceMode === 'project' ? '写作角度 / 重点要求（可选）' : '主题与核心描述 *'}
              </label>
              <textarea
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                rows={3}
                placeholder={
                  sourceMode === 'project'
                    ? '例：重点剖析这个项目的核心设计亮点、架构流程图，并面向开发者给出上手教程'
                    : '例：写一篇深度对比 React 19 与 Vue 3.5 状态管理选型的实战文章，配代码示例与选型决策表'
                }
                className="ew-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-[var(--text-secondary)]">
                选择要同步生成的目标平台（支持一稿多态）
              </label>
              <div className="flex flex-wrap gap-2">
                {MEDIA_PLATFORMS.map((p) => {
                  const checked = targetPlatforms.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      onClick={() =>
                        setTargetPlatforms((prev) =>
                          prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                        )
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        checked
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: p.accentColor }}
                      />
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setCreateOpen(false)}
                className="ew-btn-subtle rounded-xl px-4 py-2 text-xs font-semibold"
              >
                取消
              </button>
              <button
                disabled={creatingArticle}
                onClick={() => void handleCreateMultiPlatformArticle()}
                className="ew-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {creatingArticle ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {creatingArticle ? '正在分析并生成多平台版本...' : `一键生成 ${targetPlatforms.length} 个平台草稿`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
