import http from 'node:http';
import path from 'node:path';
import type { CaptureRouteSpec, PlatformId, WorkspaceStorage, XhsSlide } from '@easywrite/core';
import type { AgentSwarmRunner, DispatchSwarmInput } from './agent-swarm-runner';
import type { PlatformConnectorManager } from './platform-connector';
import type { PlatformMetricsCollector } from './platform-metrics-collector';
import type { ProjectSandboxRunner } from './project-runner';
import { captureProjectRoutes, renderXhsSlidesToPng } from './screenshot-studio';

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': 'http://127.0.0.1',
  });
  res.end(JSON.stringify(payload, null, 2));
}

/**
 * 本地 HTTP Bridge（仅绑定 127.0.0.1）：
 * 让外部 CLI（easywrite / ew）与其他 AI Agent 可以直接调用桌面端已授权的平台会话、项目沙箱运行器与 Chromium 仿真截图美化引擎。
 */
export class LocalAgentBridgeServer {
  private server: http.Server | null = null;
  public port = 18932;

  constructor(
    private storage: WorkspaceStorage,
    private runner: ProjectSandboxRunner,
    private connector: PlatformConnectorManager,
    private metricsCollector?: PlatformMetricsCollector,
    private swarmRunner?: AgentSwarmRunner
  ) {}

  public async start(port?: number): Promise<{ running: boolean; port: number }> {
    if (this.server) return { running: true, port: this.port };
    this.port = port || this.storage.getSettings().bridgePort || 18932;

    this.server = http.createServer(async (req, res) => {
      const method = req.method || 'GET';
      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
      const pathname = urlObj.pathname;

      try {
        if (method === 'GET' && pathname === '/health') {
          return sendJson(res, 200, {
            ok: true,
            service: 'easywrite-desktop-bridge',
            version: '1.5.0',
            workspaceDir: this.storage.workspaceDir,
            port: this.port,
          });
        }

        if (method === 'GET' && pathname === '/api/overview') {
          return sendJson(res, 200, { ok: true, data: this.storage.getOverview() });
        }

        if (method === 'GET' && pathname === '/api/accounts') {
          const accounts = await this.connector.checkAllAccounts();
          return sendJson(res, 200, { ok: true, data: accounts });
        }

        if (method === 'POST' && pathname.startsWith('/api/accounts/') && pathname.endsWith('/login')) {
          const platform = pathname.split('/')[3] as PlatformId;
          const result = this.connector.openLoginWindow(platform);
          return sendJson(res, 200, { ok: true, data: result });
        }

        if (method === 'GET' && pathname === '/api/project/status') {
          return sendJson(res, 200, { ok: true, data: this.runner.getState() });
        }

        if (method === 'POST' && pathname === '/api/project/run') {
          const body = await readJsonBody(req);
          const state = await this.runner.start({
            projectPath: String(body.projectPath || ''),
            command: String(body.command || 'builtin:static'),
            port: body.port ? Number(body.port) : undefined,
          });
          return sendJson(res, 200, { ok: true, data: state });
        }

        if (method === 'POST' && pathname === '/api/project/stop') {
          const state = await this.runner.stop();
          return sendJson(res, 200, { ok: true, data: state });
        }

        if (method === 'POST' && pathname === '/api/project/capture') {
          const body = await readJsonBody(req);
          const baseUrl = String(body.baseUrl || this.runner.getState().url || '');
          if (!baseUrl) {
            return sendJson(res, 400, { ok: false, error: '请提供 baseUrl 或先通过 /api/project/run 启动项目' });
          }
          const routes = (body.routes as CaptureRouteSpec[] | undefined) || [
            { route: '/', label: '首页概览' },
          ];
          const bucket = String(body.bucket || 'cli-capture');
          const shots = await captureProjectRoutes({
            baseUrl,
            routes,
            outputDir: this.storage.getScreenshotsDir(bucket),
            device: (body.device as 'desktop' | 'laptop' | 'mobile') || 'desktop',
            frameStyle: (body.frameStyle as 'macos' | 'browser' | 'minimal' | 'none') || 'macos',
          });
          return sendJson(res, 200, { ok: true, data: shots });
        }

        if (method === 'POST' && pathname === '/api/xhs/export') {
          const body = await readJsonBody(req);
          const slides = (body.slides as XhsSlide[]) || [];
          const bucket = String(body.bucket || 'xhs-cards');
          const outDir = path.join(this.storage.getExportsDir(), bucket);
          const files = await renderXhsSlidesToPng(slides, outDir);
          return sendJson(res, 200, { ok: true, data: { outputDir: outDir, files } });
        }

        if (method === 'POST' && pathname === '/api/metrics/sync') {
          if (!this.metricsCollector) {
            return sendJson(res, 503, { ok: false, error: 'Metrics collector unavailable' });
          }
          const body = await readJsonBody(req);
          const data = body.platform
            ? [await this.metricsCollector.syncSinglePlatform(body.platform as PlatformId)]
            : await this.metricsCollector.syncAllConnectedPlatforms();
          return sendJson(res, 200, { ok: true, data });
        }

        if (method === 'GET' && pathname === '/api/swarm/engines') {
          const data = this.swarmRunner ? this.swarmRunner.detectEngines() : [];
          return sendJson(res, 200, { ok: true, data });
        }

        if (method === 'GET' && pathname === '/api/swarm/missions') {
          return sendJson(res, 200, { ok: true, data: this.storage.listSwarmMissions() });
        }

        if (method === 'POST' && pathname === '/api/swarm/dispatch') {
          if (!this.swarmRunner) {
            return sendJson(res, 503, { ok: false, error: 'Agent Swarm runner unavailable' });
          }
          const body = await readJsonBody(req);
          const mission = await this.swarmRunner.dispatchMission({
            topic: String(body.topic || ''),
            platforms: Array.isArray(body.platforms)
              ? (body.platforms as PlatformId[])
              : ['csdn', 'zhihu', 'wechat'],
            projectSnapshotId: body.projectSnapshotId ? String(body.projectSnapshotId) : undefined,
            dispatchMode: (body.dispatchMode as DispatchSwarmInput['dispatchMode']) || 'auto',
            preferredEngine: body.preferredEngine as DispatchSwarmInput['preferredEngine'],
            workerProfileId: body.workerProfileId ? String(body.workerProfileId) : undefined,
            autoPushDraft: body.autoPushDraft !== false,
            notifyFeishu: Boolean(body.notifyFeishu),
            fallbackToBuiltinAi: Boolean(body.fallbackToBuiltinAi),
            maxConcurrency: body.maxConcurrency ? Number(body.maxConcurrency) : 3,
          });
          return sendJson(res, 200, { ok: true, data: mission });
        }

        if (method === 'POST' && pathname === '/api/swarm/cancel') {
          const body = await readJsonBody(req);
          const data = this.swarmRunner ? this.swarmRunner.cancelMission(String(body.missionId || '')) : null;
          return sendJson(res, 200, { ok: true, data });
        }

        if (method === 'POST' && pathname === '/api/draft/push') {
          const body = await readJsonBody(req);
          const rec = await this.connector.pushDraft({
            targetType: (body.targetType as 'novel_chapter' | 'media_article') || 'media_article',
            targetId: String(body.targetId || 'cli'),
            subId: body.subId ? String(body.subId) : undefined,
            platform: body.platform as PlatformId,
            title: String(body.title || ''),
            content: String(body.content || ''),
            htmlContent: body.htmlContent ? String(body.htmlContent) : undefined,
            summary: body.summary ? String(body.summary) : undefined,
            tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
            coverImagePath: body.coverImagePath ? String(body.coverImagePath) : undefined,
            keepWindowOpen: body.keepWindowOpen !== false,
          });
          return sendJson(res, 200, { ok: true, data: rec });
        }

        return sendJson(res, 404, { ok: false, error: `Unknown endpoint: ${method} ${pathname}` });
      } catch (err) {
        return sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });

    await new Promise<void>((resolve) => {
      this.server!.once('error', () => {
        // Port busy — still resolve gracefully without crashing desktop app
        resolve();
      });
      this.server!.listen(this.port, '127.0.0.1', () => resolve());
    });

    return { running: Boolean(this.server?.listening), port: this.port };
  }

  public async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => {
      this.server?.close(() => resolve());
    });
    this.server = null;
  }
}
