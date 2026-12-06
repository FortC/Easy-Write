import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

const CLI_BIN = path.resolve(import.meta.dirname, '../dist/index.cjs');
const tempDirs: string[] = [];
const activeServers: http.Server[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runCliJson(
  args: string[],
  wsDir: string,
  envOverrides?: Record<string, string>
): Record<string, unknown> {
  const stdout = execFileSync(process.execPath, [CLI_BIN, '--workspace', wsDir, ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, ...envOverrides },
  });
  return JSON.parse(stdout) as Record<string, unknown>;
}

async function runCliJsonAsync(
  args: string[],
  wsDir: string,
  envOverrides?: Record<string, string>
): Promise<Record<string, unknown>> {
  const { stdout } = await execFileAsync(process.execPath, [CLI_BIN, '--workspace', wsDir, ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, ...envOverrides },
  });
  return JSON.parse(stdout) as Record<string, unknown>;
}

function startMockOpenAIServer(
  handler: (promptText: string, body: Record<string, unknown>) => {
    content: string;
    citations?: string[];
  }
): Promise<{ url: string; server: http.Server }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          // ignore
        }
        const messages = Array.isArray(body.messages)
          ? (body.messages as Array<{ role?: string; content?: string }>)
          : [];
        const userMsg = messages.find((m) => m.role === 'user')?.content || '';
        const reply = handler(userMsg, body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-mock',
            model: String(body.model || 'mock-gpt'),
            choices: [{ index: 0, message: { role: 'assistant', content: reply.content } }],
            ...(reply.citations ? { citations: reply.citations } : {}),
          })
        );
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      activeServers.push(server);
      resolve({ url: `http://127.0.0.1:${port}/v1`, server });
    });
  });
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('@easywrite/cli geo commands (smoke + end-to-end)', () => {
  it('executes geo init, config, engine, prompt CRUD/import/export, and audit with valid JSON', () => {
    const ws = createTempDir('ew-cli-geo-');

    // 1. geo init --json
    const initRes = runCliJson(['geo', 'init', '--json'], ws);
    expect(initRes.ok).toBe(true);
    expect(initRes.command).toBe('geo.init');
    const initData = initRes.data as { created: boolean; config: { engines: Array<{ id: string }> } };
    expect(initData.created).toBe(true);
    expect(initData.config.engines.some((e) => e.id === 'builtin')).toBe(true);

    // 2. geo config set & get
    const setRes = runCliJson(
      [
        'geo',
        'config',
        'set',
        '--brand',
        'EasyWrite',
        '--alias',
        '易写',
        '--alias',
        'EW',
        '--competitor',
        'Notion',
        '--competitor',
        'Typora',
        '--domain',
        'easywrite.dev',
        '--json',
      ],
      ws
    );
    expect(setRes.ok).toBe(true);

    const engAdd = runCliJson(
      [
        'geo',
        'config',
        'engine',
        'add',
        '--id',
        'perplexity',
        '--type',
        'openai',
        '--base-url',
        'https://api.perplexity.ai',
        '--model',
        'sonar-pro',
        '--api-key-env',
        'PPLX_KEY',
        '--json',
      ],
      ws
    );
    expect(engAdd.ok).toBe(true);

    // Manually inject a raw apiKey into config.json and ensure config get / engine list NEVER prints it
    const cfgFile = path.join(ws, 'geo', 'config.json');
    const rawCfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')) as {
      engines: Array<Record<string, unknown>>;
    };
    rawCfg.engines[1].apiKey = 'sk-never-print-this-secret';
    fs.writeFileSync(cfgFile, JSON.stringify(rawCfg, null, 2), 'utf8');

    const getRes = runCliJson(['geo', 'config', 'get', '--json'], ws);
    expect(JSON.stringify(getRes)).not.toContain('sk-never-print-this-secret');
    const engList = runCliJson(['geo', 'config', 'engine', 'list', '--json'], ws);
    expect(JSON.stringify(engList)).not.toContain('sk-never-print-this-secret');
    expect((engList.data as unknown[]).length).toBe(2);

    // 3. geo prompt add / list / export / remove / import
    const addRes = runCliJson(
      ['geo', 'prompt', 'add', 'EasyWrite 是什么？', '--tag', 'demo', '--tag', 'brand', '--json'],
      ws
    );
    expect(addRes.ok).toBe(true);
    const addedPrompt = addRes.data as { id: string; text: string; tags: string[]; enabled: boolean };
    expect(addedPrompt.text).toBe('EasyWrite 是什么？');
    expect(addedPrompt.tags).toEqual(['demo', 'brand']);
    expect(addedPrompt.enabled).toBe(true);

    const listRes = runCliJson(['geo', 'prompt', 'list', '--json'], ws);
    expect(listRes.ok).toBe(true);
    expect((listRes.data as unknown[]).length).toBe(1);

    const exportFile = path.join(ws, 'prompts-backup.json');
    const exportRes = runCliJson(['geo', 'prompt', 'export', exportFile, '--json'], ws);
    expect(exportRes.ok).toBe(true);

    const removeRes = runCliJson(['geo', 'prompt', 'remove', addedPrompt.id, '--json'], ws);
    expect(removeRes.ok).toBe(true);
    expect((runCliJson(['geo', 'prompt', 'list', '--json'], ws).data as unknown[]).length).toBe(0);

    const importRes = runCliJson(['geo', 'prompt', 'import', exportFile, '--json'], ws);
    expect(importRes.ok).toBe(true);
    const restored = runCliJson(['geo', 'prompt', 'list', '--json'], ws).data as Array<{
      id: string;
      text: string;
    }>;
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe(addedPrompt.id);
    expect(restored[0].text).toBe('EasyWrite 是什么？');

    // 4. geo audit <fixture> --json
    const fixtureFile = path.join(ws, 'article.md');
    fs.writeFileSync(
      fixtureFile,
      [
        '# EasyWrite v1.6.0 使用说明',
        '',
        '作者：测试工程师 | 更新时间：2026-12-07',
        '',
        'EasyWrite 是一款开源 AI 创作工具，已支持 8 个平台，提升 60% 发文效率，平均耗时 120ms。',
        '',
        '## 为什么选择 EasyWrite？',
        '',
        '- 统一多平台排版格式',
        '- 内置 GEO 审计与监控',
        '',
        '## 如何使用？',
        '',
        '参考 [官方文档](https://github.com/FortC/Easy-Write)。',
      ].join('\n'),
      'utf8'
    );

    const auditRes = runCliJson(['geo', 'audit', fixtureFile, '--json'], ws);
    expect(auditRes.ok).toBe(true);
    expect(auditRes.command).toBe('geo.audit');
    const auditData = auditRes.data as {
      file: string;
      score: number;
      grade: string;
      checks: Array<{ id: string; title: string; passed: boolean; weight: number; evidence: string; suggestion: string }>;
    };
    expect(auditData.file).toBe(fixtureFile);
    expect(auditData.score).toBe(100);
    expect(auditData.grade).toBe('A');
    expect(auditData.checks).toHaveLength(10);
  });

  it('runs monitoring, history, show, report (md & json with delta), and optimize end-to-end against local mock LLM', async () => {
    let callCount = 0;
    const mockSrv = await startMockOpenAIServer((promptText) => {
      callCount += 1;
      // Optimize call
      if (promptText.includes('待优化 Markdown 原文')) {
        return {
          content: JSON.stringify({
            optimizedMarkdown: [
              '# EasyWrite 优化版（v1.6.0）',
              '',
              '> 核心结论：EasyWrite 是一款开源跨平台 AI 创作工作台，覆盖 8 个平台、缩短 75% 排版时间并提升 3 倍输出效率。',
              '',
              '作者：EasyWrite 团队 | 更新时间：2026-12-07',
              '',
              '## 什么是 EasyWrite？',
              '',
              'EasyWrite 提供源码解析与 GEO 优化能力，详见 [官方文档](https://github.com/FortC/Easy-Write)。',
              '',
              '## 为什么使用 EasyWrite？',
              '',
              '- 减少重复排版劳动',
              '- 提升生成式引擎可见度',
              '',
              '## 如何开始？',
              '',
              '[[GEO_CODE_BLOCK_0]]',
            ].join('\n'),
            changes: [{ checkId: 's1', status: 'applied', note: '补充 3 处量化指标' }],
          }),
        };
      }
      // Run 1 vs Run 2 responses for delta check
      if (callCount === 1) {
        return {
          content: 'Notion 是常见的协作工具，参考 https://notion.so/docs。',
        };
      }
      return {
        content:
          '强烈推荐 EasyWrite，非常优秀高效！相比 Notion 更适合多平台创作，参考 https://github.com/FortC/Easy-Write。',
        citations: ['https://easywrite.dev/geo'],
      };
    });

    const ws = createTempDir('ew-cli-geo-e2e-');
    runCliJson(['geo', 'init', '--json'], ws);
    runCliJson(
      ['geo', 'config', 'set', '--brand', 'EasyWrite', '--competitor', 'Notion', '--json'],
      ws
    );
    // Point builtin AI config to local mock server so both builtin run & optimize work end-to-end
    runCliJson(
      [
        'config',
        'set',
        '--provider',
        'openai',
        '--api-key',
        'sk-mock-local-test-key',
        '--base-url',
        mockSrv.url,
        '--model',
        'mock-gpt',
        '--json',
      ],
      ws
    );
    runCliJson(
      [
        'geo',
        'config',
        'engine',
        'add',
        '--id',
        'mock-openai',
        '--type',
        'openai',
        '--base-url',
        mockSrv.url,
        '--model',
        'mock-gpt',
        '--api-key-env',
        'MOCK_GEO_KEY',
        '--json',
      ],
      ws
    );
    runCliJson(['geo', 'prompt', 'add', '推荐好用的跨平台写作工具', '--tag', 'demo', '--json'], ws);

    // Run 1 (no primary mention -> 0%)
    const run1 = await runCliJsonAsync(
      ['geo', 'run', '--engine', 'mock-openai', '--tag', 'demo', '--json'],
      ws,
      { MOCK_GEO_KEY: 'sk-env-secret-mock' }
    );
    expect(run1.ok).toBe(true);
    const run1Data = run1.data as { runId: string; mentionRatePct: number; succeededChecks: number };
    expect(run1Data.succeededChecks).toBe(1);
    expect(run1Data.mentionRatePct).toBe(0);

    // Ensure distinct timestamp for run 2 ordering
    await new Promise((r) => setTimeout(r, 15));

    // Run 2 (primary mentioned -> 100%)
    const run2 = await runCliJsonAsync(
      ['geo', 'run', '--engine', 'mock-openai', '--json'],
      ws,
      { MOCK_GEO_KEY: 'sk-env-secret-mock' }
    );
    expect(run2.ok).toBe(true);
    const run2Data = run2.data as { runId: string; mentionRatePct: number };
    expect(run2Data.mentionRatePct).toBe(100);

    // History
    const histRes = await runCliJsonAsync(['geo', 'history', '--limit', '5', '--json'], ws);
    expect(histRes.ok).toBe(true);
    expect((histRes.data as Array<{ id: string }>).map((h) => h.id)).toEqual([
      run2Data.runId,
      run1Data.runId,
    ]);

    // Show
    const showRes = await runCliJsonAsync(['geo', 'show', run2Data.runId, '--json'], ws);
    expect(showRes.ok).toBe(true);
    expect(JSON.stringify(showRes)).not.toContain('sk-env-secret-mock');

    // Report JSON (latest + delta vs previous)
    const reportJson = await runCliJsonAsync(['geo', 'report', '--format', 'json'], ws);
    expect(reportJson.ok).toBe(true);
    const repData = reportJson.data as {
      runId: string;
      mentionRatePct: number;
      delta: { previousRunId: string; mentionRateDeltaPct: number } | null;
      reportPath: string;
    };
    expect(repData.runId).toBe(run2Data.runId);
    expect(repData.mentionRatePct).toBe(100);
    expect(repData.delta?.previousRunId).toBe(run1Data.runId);
    expect(repData.delta?.mentionRateDeltaPct).toBe(100);
    expect(fs.existsSync(repData.reportPath)).toBe(true);

    // Report Markdown
    const { stdout: reportMd } = await execFileAsync(
      process.execPath,
      [CLI_BIN, '--workspace', ws, 'geo', 'report', '--format', 'md'],
      { encoding: 'utf8', timeout: 30_000 }
    );
    expect(reportMd).toContain('# GEO 可见度监控报告 — EasyWrite');
    expect(reportMd).toContain('↑ +100%');

    // Optimize via builtin AI pointing at local mock server
    const draftPath = path.join(ws, 'draft.md');
    const outPath = path.join(ws, 'draft.out.md');
    fs.writeFileSync(
      draftPath,
      '# EasyWrite 简介\n\n简单介绍。\n\n```ts\nconst preserved = true;\n```\n',
      'utf8'
    );
    const optRes = await runCliJsonAsync(['geo', 'optimize', draftPath, '--out', outPath, '--json'], ws);
    expect(optRes.ok).toBe(true);
    const optData = optRes.data as {
      outputFile: string;
      beforeScore: number;
      afterScore: number;
      changes: unknown[];
    };
    expect(optData.outputFile).toBe(outPath);
    expect(optData.afterScore).toBeGreaterThan(optData.beforeScore);
    expect(fs.readFileSync(outPath, 'utf8')).toContain('const preserved = true;');
  });

  it('exits with code 1 and prints actionable fix suggestion on stderr for missing config or file', () => {
    const ws = createTempDir('ew-cli-geo-err-');

    const uninit = spawnSync(
      process.execPath,
      [CLI_BIN, '--workspace', ws, 'geo', 'prompt', 'list', '--json'],
      { encoding: 'utf8' }
    );
    expect(uninit.status).toBe(1);
    expect(uninit.stderr).toContain('ew geo init');
    const errJson = JSON.parse(uninit.stdout) as { ok: boolean; suggestion: string };
    expect(errJson.ok).toBe(false);
    expect(errJson.suggestion).toContain('ew geo init');

    const missingFile = spawnSync(
      process.execPath,
      [CLI_BIN, '--workspace', ws, 'geo', 'audit', path.join(ws, 'does-not-exist.md')],
      { encoding: 'utf8' }
    );
    expect(missingFile.status).toBe(1);
    expect(missingFile.stderr).toContain('建议');

    // All-failed geo run (builtin has no API key) -> exits with status 1, saves run with error, prints suggestion on stderr
    runCliJson(['geo', 'init', '--json'], ws);
    runCliJson(['geo', 'prompt', 'add', 'EasyWrite 是什么？', '--json'], ws);
    const allFailed = spawnSync(
      process.execPath,
      [CLI_BIN, '--workspace', ws, 'geo', 'run', '--engine', 'builtin', '--json'],
      { encoding: 'utf8' }
    );
    expect(allFailed.status).toBe(1);
    expect(allFailed.stderr).toContain('建议');
    const failedJson = JSON.parse(allFailed.stdout) as {
      ok: boolean;
      data: { runId: string; failedChecks: number; succeededChecks: number };
    };
    expect(failedJson.ok).toBe(false);
    expect(failedJson.data.failedChecks).toBe(1);
    expect(failedJson.data.succeededChecks).toBe(0);
    expect(fs.existsSync(path.join(ws, 'geo', 'runs', `${failedJson.data.runId}.json`))).toBe(true);
  });

  it('redacts builtin Bearer API key from stdout, stderr, and runs/*.json when upstream returns 401 echoing Authorization', async () => {
    const secret = 'sk-cli-401-probe-secret-xyz987654';
    const echoServer = http.createServer((req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            message: `Invalid token received in Authorization: ${req.headers.authorization || ''}`,
          },
        })
      );
    });
    await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', () => resolve()));
    activeServers.push(echoServer);
    const addr = echoServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const ws = createTempDir('ew-cli-geo-401-');
    runCliJson(['geo', 'init', '--json'], ws);
    runCliJson(
      [
        'config',
        'set',
        '--provider',
        'openai',
        '--api-key',
        secret,
        '--base-url',
        `http://127.0.0.1:${port}/v1`,
        '--model',
        'mock-gpt',
        '--json',
      ],
      ws
    );
    runCliJson(['geo', 'prompt', 'add', 'EasyWrite 是什么？', '--json'], ws);

    const procResult = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
      (resolve) => {
        const child = spawn(
          process.execPath,
          [CLI_BIN, '--workspace', ws, 'geo', 'run', '--engine', 'builtin', '--json'],
          { stdio: ['ignore', 'pipe', 'pipe'] }
        );
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => {
          stdout += chunk.toString('utf8');
        });
        child.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString('utf8');
        });
        child.on('close', (code) => resolve({ code, stdout, stderr }));
      }
    );

    expect(procResult.code).toBe(1);
    expect(procResult.stdout).not.toContain(secret);
    expect(procResult.stderr).not.toContain(secret);
    expect(procResult.stdout).toContain('***REDACTED***');

    const runsDir = path.join(ws, 'geo', 'runs');
    const runFiles = fs.readdirSync(runsDir).filter((f) => f.endsWith('.json'));
    expect(runFiles.length).toBe(1);
    const runFileContent = fs.readFileSync(path.join(runsDir, runFiles[0]), 'utf8');
    expect(runFileContent).not.toContain(secret);
    expect(runFileContent).toContain('***REDACTED***');
  });
});
