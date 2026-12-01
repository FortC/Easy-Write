import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export interface RunnerState {
  running: boolean;
  projectPath: string;
  command: string;
  url: string;
  port: number;
  mode: 'static' | 'process' | 'idle';
  pid?: number;
  startedAt?: string;
  logs: string[];
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export class ProjectSandboxRunner {
  private child: ChildProcess | null = null;
  private staticServer: http.Server | null = null;
  private state: RunnerState = {
    running: false,
    projectPath: '',
    command: '',
    url: '',
    port: 0,
    mode: 'idle',
    logs: [],
  };
  private onLog?: (line: string) => void;
  private onStateChange?: (state: RunnerState) => void;

  constructor(callbacks?: {
    onLog?: (line: string) => void;
    onStateChange?: (state: RunnerState) => void;
  }) {
    this.onLog = callbacks?.onLog;
    this.onStateChange = callbacks?.onStateChange;
  }

  public getState(): RunnerState {
    return { ...this.state, logs: [...this.state.logs] };
  }

  private pushLog(line: string): void {
    const clean = line.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '').trimEnd();
    if (!clean) return;
    this.state.logs.push(clean);
    if (this.state.logs.length > 200) {
      this.state.logs = this.state.logs.slice(-200);
    }
    this.onLog?.(clean);
  }

  private emitState(): void {
    this.onStateChange?.(this.getState());
  }

  public async stop(): Promise<RunnerState> {
    if (this.staticServer) {
      await new Promise<void>((resolve) => {
        this.staticServer?.close(() => resolve());
      });
      this.staticServer = null;
    }

    if (this.child) {
      const pid = this.child.pid;
      this.child.removeAllListeners();
      if (process.platform === 'win32' && pid) {
        await new Promise<void>((resolve) => {
          const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
          killer.on('close', () => resolve());
          killer.on('error', () => resolve());
        });
      } else {
        try {
          this.child.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
      this.child = null;
    }

    this.pushLog('[EasyWrite Runner] 项目运行环境已停止');
    this.state = {
      ...this.state,
      running: false,
      mode: 'idle',
      pid: undefined,
    };
    this.emitState();
    return this.getState();
  }

  private async startStaticServer(rootDir: string, preferredPort: number): Promise<RunnerState> {
    const serveRoot = fs.existsSync(path.join(rootDir, 'dist', 'index.html'))
      ? path.join(rootDir, 'dist')
      : fs.existsSync(path.join(rootDir, 'public', 'index.html'))
        ? path.join(rootDir, 'public')
        : rootDir;

    const server = http.createServer((req, res) => {
      const reqUrl = (req.url || '/').split('?')[0];
      let targetPath = path.join(serveRoot, reqUrl === '/' ? 'index.html' : reqUrl);
      if (!targetPath.startsWith(serveRoot)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
        targetPath = path.join(targetPath, 'index.html');
      }
      if (!fs.existsSync(targetPath)) {
        const spaIndex = path.join(serveRoot, 'index.html');
        if (fs.existsSync(spaIndex)) {
          targetPath = spaIndex;
        } else {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
      }
      const ext = path.extname(targetPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(targetPath).pipe(res);
    });

    const actualPort = await new Promise<number>((resolve, reject) => {
      server.once('error', () => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve(typeof addr === 'object' && addr ? addr.port : preferredPort);
        });
      });
      server.listen(preferredPort || 4178, '127.0.0.1', () => {
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : preferredPort);
      });
    });

    this.staticServer = server;
    const url = `http://127.0.0.1:${actualPort}`;
    this.state = {
      running: true,
      projectPath: rootDir,
      command: 'builtin:static',
      url,
      port: actualPort,
      mode: 'static',
      startedAt: new Date().toISOString(),
      logs: [`[EasyWrite Runner] 内置静态预览服务器已启动：${url}（根目录：${serveRoot}）`],
    };
    this.emitState();
    return this.getState();
  }

  private async waitForHttpReady(url: string, timeoutMs = 25_000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!this.state.running) return false;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1500);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (res.status < 500) return true;
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  }

  public async start(options: {
    projectPath: string;
    command: string;
    port?: number;
  }): Promise<RunnerState> {
    await this.stop();

    const projectPath = path.resolve(options.projectPath);
    if (!fs.existsSync(projectPath)) {
      throw new Error(`项目目录不存在：${projectPath}`);
    }

    const command = (options.command || 'builtin:static').trim();
    const port = options.port || 5173;

    if (command === 'builtin:static') {
      return this.startStaticServer(projectPath, port || 4178);
    }

    const defaultUrl = `http://127.0.0.1:${port}`;
    this.state = {
      running: true,
      projectPath,
      command,
      url: defaultUrl,
      port,
      mode: 'process',
      startedAt: new Date().toISOString(),
      logs: [`[EasyWrite Runner] 正在 ${projectPath} 启动：${command}`],
    };

    const child = spawn(command, {
      cwd: projectPath,
      shell: true,
      windowsHide: true,
      env: { ...process.env, BROWSER: 'none', FORCE_COLOR: '0' },
    });
    this.child = child;
    this.state.pid = child.pid;
    this.emitState();

    const detectUrl = (text: string) => {
      const m = text.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})/i);
      if (m) {
        const detectedPort = Number(m[1]);
        const normalized = `http://127.0.0.1:${detectedPort}`;
        if (this.state.url !== normalized) {
          this.state.url = normalized;
          this.state.port = detectedPort;
          this.emitState();
        }
      }
    };

    child.stdout?.on('data', (buf: Buffer) => {
      const text = buf.toString('utf8');
      detectUrl(text);
      text.split(/\r?\n/).forEach((l) => this.pushLog(l));
    });

    child.stderr?.on('data', (buf: Buffer) => {
      const text = buf.toString('utf8');
      detectUrl(text);
      text.split(/\r?\n/).forEach((l) => this.pushLog(l));
    });

    child.on('exit', (code) => {
      this.pushLog(`[EasyWrite Runner] 进程退出，退出码：${code ?? 'null'}`);
      this.state.running = false;
      this.state.mode = 'idle';
      this.child = null;
      this.emitState();
    });

    // Wait briefly so URL can be detected or become reachable
    const ready = await this.waitForHttpReady(this.state.url, 16_000);
    if (ready) {
      this.pushLog(`[EasyWrite Runner] 服务已就绪，可进行仿真截图：${this.state.url}`);
    } else {
      this.pushLog(`[EasyWrite Runner] 服务仍在初始化或监听不同端口，当前预览地址：${this.state.url}`);
    }
    this.emitState();
    return this.getState();
  }
}
