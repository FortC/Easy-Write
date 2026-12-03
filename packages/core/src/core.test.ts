import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeProject,
  buildDouyinScriptFromMarkdown,
  buildXhsSlidesFromMarkdown,
  countChineseWords,
  detectArticleIssues,
  evaluateNovelChapterMetrics,
  extractLocalImageRefs,
  generateNovelBlueprint,
  generatePlatformArticleVariant,
  renderMarkdownToCleanHtml,
  renderMarkdownToWeChatHtml,
  replaceLocalImageRefs,
  reviewArticleWithCloudAI,
  sanitizeArticleDeterministically,
  splitMarkdownByLocalImages,
  WorkspaceStorage,
} from './index.js';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('@easywrite/core', () => {
  it('initializes workspace with starter novel and multi-platform article', () => {
    const dir = createTempDir('ew-ws-');
    const storage = new WorkspaceStorage(dir);
    const novels = storage.listNovels();
    const articles = storage.listArticles();
    const overview = storage.getOverview();

    expect(novels.length).toBe(1);
    expect(novels[0].worldRules.length).toBeGreaterThanOrEqual(3);
    expect(novels[0].characters.length).toBeGreaterThanOrEqual(2);
    expect(articles.length).toBe(1);
    expect(Object.keys(articles[0].variants)).toEqual(
      expect.arrayContaining(['csdn', 'oschina', 'zhihu', 'wechat', 'xiaohongshu', 'douyin'])
    );
    expect(overview.novelsCount).toBe(1);
    expect(overview.articlesCount).toBe(1);
  });

  it('evaluates novel chapter metrics for fanqie and qidian', () => {
    const sample =
      '雨夜冰冷。\n\n“你以为你能逃得掉吗？”黑衣人冷笑。\n\n陆砚反手拔刀，眼中寒光一闪：“那就试试看！”';
    expect(countChineseWords(sample)).toBeGreaterThan(25);
    const metrics = evaluateNovelChapterMetrics(
      { content: sample, targetWords: 2200, order: 1 },
      'fanqie'
    );
    expect(metrics.hasEndingHook).toBe(true);
    expect(metrics.dialogueRatioPct).toBeGreaterThan(20);
  });

  it('renders WeChat HTML, Xiaohongshu slides, and Douyin script cleanly', () => {
    const md = '# 标题\n\n## 第一部分\n- 要点一：架构清晰\n- 要点二：自动截图\n\n```ts\nconst ok = true;\n```';
    const html = renderMarkdownToWeChatHtml(md, 'editorial-indigo');
    expect(html).toContain('data-easywrite-theme="editorial-indigo"');
    expect(html).toContain('<pre');

    const slides = buildXhsSlidesFromMarkdown('实战分享', md, []);
    expect(slides.length).toBeGreaterThanOrEqual(2);
    expect(slides[0].layout).toBe('cover');

    const script = buildDouyinScriptFromMarkdown('实战分享', md, []);
    expect(script.length).toBeGreaterThanOrEqual(2);
    expect(script[0].durationSec).toBeGreaterThan(0);
  });

  it('analyzes a local project and generates offline fallback novel & article variants', async () => {
    const wsDir = createTempDir('ew-ws-');
    const sampleProj = createTempDir('ew-proj-');
    fs.writeFileSync(
      path.join(sampleProj, 'package.json'),
      JSON.stringify({
        name: 'demo-web-app',
        scripts: { dev: 'vite --port 5180' },
        dependencies: { react: '^19.0.0' },
        devDependencies: { vite: '^6.0.0', typescript: '^5.0.0' },
      }),
      'utf8'
    );
    fs.writeFileSync(path.join(sampleProj, 'README.md'), '# Demo Web App\n一个示例项目', 'utf8');
    fs.mkdirSync(path.join(sampleProj, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(sampleProj, 'src', 'App.tsx'),
      'export default function App() { return <h1>Hello</h1>; }',
      'utf8'
    );

    const storage = new WorkspaceStorage(wsDir);
    const snapshot = await analyzeProject({
      input: sampleProj,
      reposBaseDir: storage.getReposDir(),
    });
    expect(snapshot.name).toBe('demo-web-app');
    expect(snapshot.techStack).toContain('React');
    expect(snapshot.detectedPort).toBe(5180);

    const settings = storage.getSettings();
    const { novel, usedFallback: novelFb } = await generateNovelBlueprint(settings, {
      genre: '都市脑洞',
      targetPlatform: 'fanqie',
      premise: '每天醒来能看到未来24小时的财经热搜',
    });
    expect(novelFb).toBe(true);
    expect(novel.worldRules.length).toBeGreaterThan(0);
    expect(novel.chapters.length).toBeGreaterThan(0);

    const { variant, usedFallback: artFb } = await generatePlatformArticleVariant(settings, {
      platform: 'csdn',
      prompt: '介绍这个开源项目的核心设计',
      project: snapshot,
    });
    expect(artFb).toBe(true);
    expect(variant.title).toContain('demo-web-app');
    expect(variant.content).toContain('demo-web-app');
  });

  it('extracts & replaces local image paths for CSDN, splits markdown for Zhihu, and auto-archives on recordDraftSync', () => {
    const md =
      '# 标题\n\n第一段说明。\n\n![首页截图](E:/shots/home.png)\n\n## 第二节\n\n![远程图](https://cdn.example.com/a.png)\n\n![次页截图](file:///E:/shots/sub.png)\n\n结尾总结。';

    const localRefs = extractLocalImageRefs(md);
    expect(localRefs.length).toBe(2);
    expect(localRefs[0].normalizedPath).toBe('E:/shots/home.png');
    expect(localRefs[1].normalizedPath).toBe('E:/shots/sub.png');

    const replaced = replaceLocalImageRefs(md, {
      'E:/shots/home.png': 'https://i-blog.csdnimg.cn/direct/aaa.png',
      'file:///E:/shots/sub.png': 'https://i-blog.csdnimg.cn/direct/bbb.png',
    });
    expect(replaced).toContain('https://i-blog.csdnimg.cn/direct/aaa.png');
    expect(replaced).toContain('https://i-blog.csdnimg.cn/direct/bbb.png');
    expect(replaced).not.toContain('E:/shots/home.png');

    const segments = splitMarkdownByLocalImages(md);
    expect(segments.filter((s) => s.type === 'image').length).toBe(2);
    expect(segments.filter((s) => s.type === 'markdown').length).toBe(3);

    const zhihuHtml = renderMarkdownToCleanHtml('## 核心亮点\n\n- 极速同步\n- 自动传图');
    expect(zhihuHtml).toContain('<h2>');
    expect(zhihuHtml).toContain('<li>极速同步</li>');

    // Auto-archive test when pushing a brand-new draft directly (e.g. from CLI/Bridge)
    const wsDir = createTempDir('ew-sync-ws-');
    const storage = new WorkspaceStorage(wsDir);
    const archived = storage.recordDraftSync({
      targetType: 'media_article',
      targetId: 'cli',
      platform: 'csdn',
      title: '直接推送自动归档测试',
      content: replaced,
      status: 'success',
      draftUrl: 'https://mp.csdn.net/mp_blog/creation/editor/12345',
      message: 'CSDN 草稿写入成功',
    });
    const savedArticle = storage.getArticle(archived.archivedId);
    expect(savedArticle).not.toBeNull();
    expect(savedArticle?.variants.csdn?.status).toBe('synced');
    expect(savedArticle?.variants.csdn?.lastSyncUrl).toContain('12345');
  });

  it('starts with 100% honest zero real-data state, purges legacy demo data, and supports schedules + agent swarm persistence', () => {
    const wsDir = createTempDir('ew-dash-ws-');
    const storage = new WorkspaceStorage(wsDir);

    // 1. Brand-new workspace must NEVER fabricate platform followers or schedules
    const initial = storage.getDashboardBundle();
    expect(initial.platformSnapshots.length).toBe(8);
    expect(initial.hasRealPlatformData).toBe(false);
    expect(initial.totals.totalFollowers).toBe(0);
    expect(initial.schedules.length).toBe(0);
    expect(initial.insights.length).toBeGreaterThanOrEqual(3);
    expect(initial.platformSnapshots.every((p) => p.dataSource === 'none')).toBe(true);

    // 2. Simulate legacy v1.3.0 demo platform-stats.json and verify automatic cleanup
    fs.writeFileSync(
      path.join(wsDir, 'platform-stats.json'),
      JSON.stringify([
        { platform: 'csdn', followers: 4820, followersDeltaToday: 26, followersDelta7d: 185, totalViews: 128400, engagementRatePct: 4.8, updatedAt: '2026-12-01' },
        { platform: 'zhihu', followers: 3640, followersDeltaToday: 19, followersDelta7d: 162, totalViews: 96500, engagementRatePct: 6.2, updatedAt: '2026-12-01' },
        { platform: 'xiaohongshu', followers: 6150, followersDeltaToday: 39, followersDelta7d: 292, totalViews: 156000, engagementRatePct: 11.4, updatedAt: '2026-12-01' },
      ]),
      'utf8'
    );
    const afterPurge = storage.getDashboardBundle();
    expect(afterPurge.hasRealPlatformData).toBe(false);
    expect(afterPurge.totals.totalFollowers).toBe(0);

    // 3. Real platform sync updates stats cleanly and computes follower delta on next sync
    storage.updatePlatformStats('csdn', {
      followers: 2400,
      totalViews: 55000,
      engagementRatePct: 8.5,
      dataSource: 'synced',
    });
    storage.updatePlatformStats('csdn', {
      followers: 2435,
      totalViews: 56200,
      dataSource: 'synced',
    });
    const afterStatBundle = storage.getDashboardBundle();
    expect(afterStatBundle.hasRealPlatformData).toBe(true);
    expect(afterStatBundle.syncedPlatformsCount).toBe(1);
    expect(afterStatBundle.totals.totalFollowers).toBe(2435);
    expect(afterStatBundle.totals.followersToday).toBe(35);

    // 4. Schedule CRUD
    const now = new Date().toISOString();
    const createdSch = storage.saveSchedule({
      id: 'sch_unit_test',
      title: '自动化单元测试排期',
      targetType: 'media_article',
      targetId: storage.listArticles()[0].id,
      platforms: ['csdn', 'zhihu'],
      scheduledAt: '2026-12-15T19:30:00',
      status: 'awaiting_publish',
      note: '测试备注',
      createdAt: now,
      updatedAt: now,
    });
    expect(storage.listSchedules().some((s) => s.id === createdSch.id)).toBe(true);
    expect(storage.deleteSchedule(createdSch.id)).toBe(true);

    // 5. Single-article variant review metrics
    const art = storage.listArticles()[0];
    const updatedArt = storage.updateArticleVariantMetrics(
      art.id,
      'zhihu',
      { views: 12400, likes: 380, comments: 45, favorites: 510, shares: 62 },
      'published'
    );
    expect(updatedArt?.variants.zhihu?.status).toBe('published');
    expect(updatedArt?.variants.zhihu?.metrics?.views).toBe(12400);

    // 6. Multi-Agent Swarm profiles (PicoClaw / Claude / Built-in AI) & mission persistence
    const profiles = storage.listAgentProfiles();
    expect(profiles.some((p) => p.engine === 'picoclaw')).toBe(true);
    expect(profiles.some((p) => p.engine === 'builtin_ai')).toBe(true);
    const savedMission = storage.saveSwarmMission({
      id: 'mission_unit_1',
      topic: '测试多子代理并行写稿',
      sourceType: 'prompt',
      platforms: ['csdn', 'zhihu'],
      autoPushDraft: true,
      notifyFeishu: false,
      fallbackToBuiltinAi: true,
      maxConcurrency: 2,
      status: 'awaiting_publish',
      tasks: [],
      createdAt: now,
      updatedAt: now,
    });
    expect(storage.listSwarmMissions()[0]?.id).toBe(savedMission.id);
    expect(storage.deleteSwarmMission(savedMission.id)).toBe(true);
  });

  it('detects and cleans leaked local paths (C://, C:\\, localhost) & AI chatter while preserving screenshot tags', async () => {
    const dirtyTitle = 'EasyWrite 实战教程（参考 C:\\Users\\ASUS\\Easy-write）';
    const dirtyBody = [
      '好的，以下是根据你的大纲撰写的 CSDN 技术文章：',
      '',
      '本文介绍一款优秀的跨平台写作工具。',
      '发布地址：C://Users/ASUS/Easy-write/release',
      '线上地址：http://localhost:5173/dashboard',
      '本地源码目录在 E:\\clb-pjs\\Easy-write 中可以看到完整结构。',
      '',
      '![真实大屏截图](E:/shots/dashboard.png)',
      '',
      '配置示例密钥 sk-1234567890abcdefghij1234 请妥善保管。',
      '```ts',
      'console.log("hello");',
      '',
      '希望这篇文章对您有所帮助！',
    ].join('\n');

    const issues = detectArticleIssues(dirtyTitle, dirtyBody);
    expect(issues.some((i) => i.category === 'local_path')).toBe(true);
    expect(issues.some((i) => i.category === 'localhost_url')).toBe(true);
    expect(issues.some((i) => i.category === 'secret_leak')).toBe(true);
    expect(issues.some((i) => i.category === 'ai_chatter')).toBe(true);
    // Legitimate screenshot ref must NOT be flagged as local_path leak!
    expect(issues.some((i) => i.snippet.includes('E:/shots/dashboard.png'))).toBe(false);

    const sanitized = sanitizeArticleDeterministically(dirtyTitle, dirtyBody, {
      publicRepoUrl: 'https://github.com/FortC/Easy-Write',
    });
    expect(sanitized.content).not.toContain('C://');
    expect(sanitized.content).not.toContain('E:\\clb-pjs');
    expect(sanitized.content).not.toContain('http://localhost:5173');
    expect(sanitized.content).not.toContain('sk-1234567890');
    expect(sanitized.content).not.toContain('好的，以下是');
    expect(sanitized.content).toContain('https://github.com/FortC/Easy-Write');
    expect(sanitized.content).toContain('![真实大屏截图](E:/shots/dashboard.png)');
    expect(sanitized.fixedIssues.length).toBeGreaterThanOrEqual(4);

    // Full review pipeline (offline fallback still produces passed clean article + structured report)
    const wsDir = createTempDir('ew-review-ws-');
    const storage = new WorkspaceStorage(wsDir);
    const reviewed = await reviewArticleWithCloudAI(storage.getSettings(), {
      platform: 'csdn',
      title: dirtyTitle,
      content: dirtyBody,
      publicRepoUrl: 'https://github.com/FortC/Easy-Write',
    });
    expect(reviewed.report.passed).toBe(true);
    expect(reviewed.content).not.toContain('C://');
    expect(reviewed.content).toContain('![真实大屏截图](E:/shots/dashboard.png)');
    expect(reviewed.report.fixedIssues.length).toBeGreaterThanOrEqual(3);
  });
});
