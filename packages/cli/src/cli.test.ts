import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const CLI_BIN = path.resolve(import.meta.dirname, '../dist/index.cjs');
const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runCliJson(args: string[], wsDir: string): Record<string, unknown> {
  const stdout = execFileSync(process.execPath, [CLI_BIN, '--workspace', wsDir, '--json', ...args], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  return JSON.parse(stdout) as Record<string, unknown>;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('@easywrite/cli (Agent JSON protocol)', () => {
  it('returns machine-readable capabilities manifest and workspace status', () => {
    const ws = createTempDir('ew-cli-ws-');
    const cap = runCliJson(['capabilities'], ws);
    expect(cap.ok).toBe(true);
    const data = cap.data as { platforms: Array<{ id: string }>; commands: string[] };
    expect(data.platforms.length).toBe(8);
    expect(data.commands.length).toBeGreaterThan(10);

    const status = runCliJson(['status'], ws);
    expect(status.ok).toBe(true);
  });

  it('creates a novel, writes chapter 1, exports TXT, and generates multi-platform article from local project', () => {
    const ws = createTempDir('ew-cli-ws-');
    const proj = createTempDir('ew-cli-proj-');
    fs.writeFileSync(path.join(proj, 'index.html'), '<h1>Hello EasyWrite</h1>', 'utf8');
    fs.writeFileSync(path.join(proj, 'README.md'), '# Static Demo\n用于测试 CLI 解析与多平台发文', 'utf8');

    const createdNovel = runCliJson(
      ['novel', 'create', '--genre', '科幻悬疑', '--platform', 'qidian', '--premise', '在太空电梯里发现时间闭环'],
      ws
    );
    expect(createdNovel.ok).toBe(true);
    const novelId = ((createdNovel.data as { novel: { id: string } }).novel).id;

    const written = runCliJson(['novel', 'write', novelId, '--chapter', 'next', '--summarize'], ws);
    expect(written.ok).toBe(true);
    expect((written.data as { wordCount: number }).wordCount).toBeGreaterThan(50);

    const exported = runCliJson(['novel', 'export', novelId], ws);
    expect(exported.ok).toBe(true);
    expect(fs.existsSync((exported.data as { filePath: string }).filePath)).toBe(true);

    const analyzed = runCliJson(['project', 'analyze', proj], ws);
    expect(analyzed.ok).toBe(true);
    const projId = (analyzed.data as { id: string }).id;

    const generated = runCliJson(
      ['generate', 'article', '--project', projId, '--platforms', 'csdn,zhihu,wechat,xiaohongshu,douyin'],
      ws
    );
    expect(generated.ok).toBe(true);
    const artId = (generated.data as { articleId: string }).articleId;

    const shown = runCliJson(['draft', 'show', artId, '--platform', 'wechat'], ws);
    expect(shown.ok).toBe(true);
    expect(((shown.data as { adapted: { html: string } }).adapted).html).toContain('data-easywrite-theme');
  });
});
