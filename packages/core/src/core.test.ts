import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeProject,
  buildDouyinScriptFromMarkdown,
  buildXhsSlidesFromMarkdown,
  countChineseWords,
  evaluateNovelChapterMetrics,
  generateNovelBlueprint,
  generatePlatformArticleVariant,
  renderMarkdownToWeChatHtml,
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
});
