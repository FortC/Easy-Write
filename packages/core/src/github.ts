import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { generateId } from './storage.js';
import type { ProjectFileExcerpt, ProjectSnapshot } from './types.js';

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  '.next',
  '.nuxt',
  '.vite',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  'coverage',
  '.idea',
  '.vscode',
  'release',
  'out',
]);

const CODE_EXT_LANG: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.vue': 'vue',
  '.py': 'python',
  '.rs': 'rust',
  '.go': 'go',
  '.java': 'java',
  '.json': 'json',
  '.toml': 'toml',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.html': 'html',
  '.css': 'css',
  '.md': 'markdown',
};

export function parseGitHubInput(input: string): { owner: string; repo: string; cloneUrl: string; webUrl: string } | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i
  );
  if (urlMatch) {
    const [, owner, repo] = urlMatch;
    return {
      owner,
      repo,
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
      webUrl: `https://github.com/${owner}/${repo}`,
    };
  }
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch && !fs.existsSync(trimmed)) {
    const [, owner, repo] = shortMatch;
    return {
      owner,
      repo,
      cloneUrl: `https://github.com/${owner}/${repo}.git`,
      webUrl: `https://github.com/${owner}/${repo}`,
    };
  }
  return null;
}

export async function cloneOrUpdateGitHubRepo(
  repoInput: string,
  reposBaseDir: string,
  githubToken?: string
): Promise<{ localPath: string; webUrl: string; repoName: string }> {
  const parsed = parseGitHubInput(repoInput);
  if (!parsed) {
    throw new Error(`无法识别 GitHub 仓库地址：${repoInput}，请使用 https://github.com/owner/repo 或 owner/repo 格式`);
  }

  fs.mkdirSync(reposBaseDir, { recursive: true });
  const targetDir = path.join(reposBaseDir, `${parsed.owner}__${parsed.repo}`);
  const authedUrl = githubToken
    ? `https://x-access-token:${encodeURIComponent(githubToken)}@github.com/${parsed.owner}/${parsed.repo}.git`
    : parsed.cloneUrl;

  if (fs.existsSync(path.join(targetDir, '.git'))) {
    try {
      await execFileAsync('git', ['-C', targetDir, 'pull', '--ff-only'], { timeout: 60_000 });
    } catch {
      // Keep existing checkout if offline or diverged
    }
    return { localPath: targetDir, webUrl: parsed.webUrl, repoName: parsed.repo };
  }

  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }

  await execFileAsync('git', ['clone', '--depth', '1', authedUrl, targetDir], {
    timeout: 120_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });

  return { localPath: targetDir, webUrl: parsed.webUrl, repoName: parsed.repo };
}

function walkTree(
  rootDir: string,
  currentDir: string,
  depth: number,
  maxDepth: number,
  treeLines: string[],
  allFiles: string[]
): void {
  if (depth > maxDepth || treeLines.length > 160) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }

  entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.env.example') {
      if (entry.isDirectory()) continue;
    }
    if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;

    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    const indent = '  '.repeat(depth);

    if (entry.isDirectory()) {
      treeLines.push(`${indent}📁 ${entry.name}/`);
      walkTree(rootDir, fullPath, depth + 1, maxDepth, treeLines, allFiles);
    } else {
      treeLines.push(`${indent}📄 ${entry.name}`);
      allFiles.push(relPath);
    }
  }
}

function readExcerptSafe(filePath: string, maxChars = 2200): string {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 256 * 1024) {
      const fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(maxChars);
      const bytes = fs.readSync(fd, buf, 0, maxChars, 0);
      fs.closeSync(fd);
      return buf.toString('utf8', 0, bytes) + '\n... (文件内容较长，已截断)';
    }
    const content = fs.readFileSync(filePath, 'utf8');
    return content.length > maxChars ? content.slice(0, maxChars) + '\n... (已截断)' : content;
  } catch {
    return '';
  }
}

function detectRoutes(rootDir: string, allFiles: string[]): string[] {
  const routes = new Set<string>(['/']);

  // Next.js App Router / Pages Router
  for (const rel of allFiles) {
    const appPage = rel.match(/^(?:src\/)?app\/(.+)\/page\.(?:tsx|jsx|ts|js)$/);
    if (appPage && !appPage[1].includes('[')) {
      routes.add('/' + appPage[1].replace(/^\([^)]+\)\//, ''));
    }
    const pagesRoute = rel.match(/^(?:src\/)?pages\/([^_[\]]+)\.(?:tsx|jsx|ts|js)$/);
    if (pagesRoute && pagesRoute[1] !== 'index' && pagesRoute[1] !== '404') {
      routes.add('/' + pagesRoute[1]);
    }
    if (/^[^/]+\.html$/i.test(rel) && rel.toLowerCase() !== 'index.html') {
      routes.add('/' + rel);
    }
  }

  // Scan React Router / Vue Router definitions in top source files
  const routerCandidates = allFiles.filter((f) =>
    /(router|routes|App)\.(tsx|ts|jsx|js|vue)$/i.test(f)
  );
  for (const rel of routerCandidates.slice(0, 5)) {
    const content = readExcerptSafe(path.join(rootDir, rel), 8000);
    const matches = content.matchAll(/path\s*[:=]\s*['"`](\/[a-zA-Z0-9/_-]+)['"`]/g);
    for (const m of matches) {
      if (m[1] && !m[1].includes(':') && m[1].length < 40) {
        routes.add(m[1]);
      }
    }
  }

  return Array.from(routes).slice(0, 8);
}

export async function analyzeProject(options: {
  input: string;
  reposBaseDir: string;
  githubToken?: string;
}): Promise<ProjectSnapshot> {
  const { input, reposBaseDir, githubToken } = options;
  const parsedGh = parseGitHubInput(input);

  let localPath = input.trim();
  let sourceType: 'github' | 'local' = 'local';
  let repoUrl: string | undefined;
  let projectName = path.basename(localPath);

  if (parsedGh) {
    sourceType = 'github';
    const cloned = await cloneOrUpdateGitHubRepo(input, reposBaseDir, githubToken);
    localPath = cloned.localPath;
    repoUrl = cloned.webUrl;
    projectName = cloned.repoName;
  } else {
    localPath = path.resolve(localPath);
    if (!fs.existsSync(localPath) || !fs.statSync(localPath).isDirectory()) {
      throw new Error(`本地项目目录不存在：${localPath}`);
    }
    projectName = path.basename(localPath);
  }

  const treeLines: string[] = [];
  const allFiles: string[] = [];
  walkTree(localPath, localPath, 0, 3, treeLines, allFiles);

  const techStack = new Set<string>();
  let framework = '通用代码项目';
  let detectedRunCommand = '';
  let detectedInstallCommand: string | undefined;
  let detectedPort = 5173;

  // Detect package manager
  const hasPnpm = fs.existsSync(path.join(localPath, 'pnpm-lock.yaml'));
  const hasYarn = fs.existsSync(path.join(localPath, 'yarn.lock'));
  const pm = hasPnpm ? 'pnpm' : hasYarn ? 'yarn' : 'npm';

  const pkgPath = path.join(localPath, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        name?: string;
        description?: string;
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      if (pkg.name) projectName = pkg.name;
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      const scripts = pkg.scripts || {};

      if (deps.typescript) techStack.add('TypeScript');
      if (deps.react) techStack.add('React');
      if (deps.vue) techStack.add('Vue');
      if (deps.next) {
        techStack.add('Next.js');
        framework = 'Next.js 全栈应用';
        detectedPort = 3000;
      } else if (deps.nuxt) {
        techStack.add('Nuxt');
        framework = 'Nuxt 应用';
        detectedPort = 3000;
      } else if (deps.vite) {
        techStack.add('Vite');
        framework = deps.react ? 'Vite + React 应用' : deps.vue ? 'Vite + Vue 应用' : 'Vite Web 应用';
        detectedPort = 5173;
      } else if (deps.electron) {
        techStack.add('Electron');
        framework = 'Electron 桌面应用';
      } else if (deps.express || deps.fastify || deps.koa || deps.hono) {
        techStack.add('Node.js Backend');
        framework = 'Node.js Web 服务';
        detectedPort = 3000;
      }
      if (deps.tailwindcss) techStack.add('Tailwind CSS');
      if (deps.prisma || deps['drizzle-orm']) techStack.add('ORM/Database');

      detectedInstallCommand = `${pm} install`;
      if (scripts.dev) {
        detectedRunCommand = pm === 'npm' ? 'npm run dev' : `${pm} dev`;
        const portMatch = scripts.dev.match(/(?:--port|-p|PORT=)\s*(\d{4,5})/);
        if (portMatch) detectedPort = Number(portMatch[1]);
      } else if (scripts.start) {
        detectedRunCommand = pm === 'npm' ? 'npm start' : `${pm} start`;
      } else if (scripts.preview) {
        detectedRunCommand = pm === 'npm' ? 'npm run preview' : `${pm} preview`;
        detectedPort = 4173;
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  // Python detection
  const hasPyproject = fs.existsSync(path.join(localPath, 'pyproject.toml'));
  const hasReqs = fs.existsSync(path.join(localPath, 'requirements.txt'));
  if (hasPyproject || hasReqs || allFiles.some((f) => f.endsWith('.py'))) {
    techStack.add('Python');
    const reqText = [
      hasReqs ? readExcerptSafe(path.join(localPath, 'requirements.txt'), 2000) : '',
      hasPyproject ? readExcerptSafe(path.join(localPath, 'pyproject.toml'), 2000) : '',
    ].join('\n');
    if (/fastapi|uvicorn/i.test(reqText)) {
      techStack.add('FastAPI');
      framework = 'Python FastAPI 服务';
      detectedRunCommand ||= 'uvicorn main:app --reload --port 8000';
      detectedPort = 8000;
    } else if (/streamlit/i.test(reqText)) {
      techStack.add('Streamlit');
      framework = 'Streamlit 数据应用';
      detectedRunCommand ||= 'streamlit run app.py --server.port 8501';
      detectedPort = 8501;
    } else if (/flask/i.test(reqText)) {
      techStack.add('Flask');
      framework = 'Python Flask 应用';
      detectedRunCommand ||= 'python app.py';
      detectedPort = 5000;
    }
  }

  // Rust / Java / Go / Static HTML detection
  if (fs.existsSync(path.join(localPath, 'Cargo.toml'))) {
    techStack.add('Rust');
    if (framework === '通用代码项目') framework = 'Rust 项目';
    detectedRunCommand ||= 'cargo run';
  }
  if (fs.existsSync(path.join(localPath, 'pom.xml'))) {
    techStack.add('Java / Spring');
    if (framework === '通用代码项目') framework = 'Java Maven 项目';
    detectedPort = 8080;
  }
  if (fs.existsSync(path.join(localPath, 'go.mod'))) {
    techStack.add('Go');
    if (framework === '通用代码项目') framework = 'Go 服务项目';
    detectedPort = 8080;
  }
  if (!detectedRunCommand && fs.existsSync(path.join(localPath, 'index.html'))) {
    techStack.add('HTML/CSS/JS');
    framework = '静态 Web 页面项目';
    detectedRunCommand = 'builtin:static';
    detectedPort = 4178;
  }

  // Read README
  const readmeFile = allFiles.find((f) => /^readme(\.zh|\.cn)?\.md$/i.test(f));
  const readmeExcerpt = readmeFile
    ? readExcerptSafe(path.join(localPath, readmeFile), 3200)
    : '（该项目暂无 README.md）';

  // Pick high-signal core source files
  const priorityPatterns = [
    /^package\.json$/,
    /^src\/App\.(tsx|jsx|vue|ts|js)$/,
    /^src\/main\.(tsx|ts|jsx|js)$/,
    /^src\/index\.(tsx|ts|jsx|js)$/,
    /^app\/page\.(tsx|jsx)$/,
    /^index\.html$/,
    /^(main|app|server)\.(py|ts|js|go)$/,
    /^Cargo\.toml$/,
  ];

  const picked = new Set<string>();
  for (const regex of priorityPatterns) {
    for (const rel of allFiles) {
      if (regex.test(rel) && picked.size < 6) picked.add(rel);
    }
  }
  for (const rel of allFiles) {
    if (picked.size >= 6) break;
    const ext = path.extname(rel).toLowerCase();
    if (['.ts', '.tsx', '.vue', '.py', '.js', '.rs', '.go'].includes(ext)) {
      picked.add(rel);
    }
  }

  const coreExcerpts: ProjectFileExcerpt[] = Array.from(picked).map((rel) => {
    const ext = path.extname(rel).toLowerCase();
    return {
      relativePath: rel,
      language: CODE_EXT_LANG[ext] || 'text',
      excerpt: readExcerptSafe(path.join(localPath, rel), 1600),
    };
  });

  const suggestedRoutes = detectRoutes(localPath, allFiles);
  const stackArr = Array.from(techStack);
  const highlights = [
    `项目类型：${framework}${stackArr.length ? `（${stackArr.join(' / ')}）` : ''}`,
    `源码规模：共扫描到 ${allFiles.length} 个核心文件，推荐访问路由 ${suggestedRoutes.join(', ')}`,
    detectedRunCommand
      ? `已识别启动方式：${detectedRunCommand === 'builtin:static' ? '内置静态服务器一键托管' : detectedRunCommand}（端口 ${detectedPort}）`
      : '未检测到标准 Web 启动命令，可手动指定运行命令或输入在线演示地址截图',
  ];

  const architectureSummary = [
    `项目名称：${projectName}`,
    `技术栈：${stackArr.join('、') || '通用源码'}`,
    `框架形态：${framework}`,
    `关键入口文件：${coreExcerpts.map((c) => c.relativePath).join(', ') || '无'}`,
    `推荐演示路由：${suggestedRoutes.join(', ')}`,
  ].join('\n');

  return {
    id: generateId('proj'),
    name: projectName,
    sourceType,
    repoUrl,
    localPath,
    techStack: stackArr,
    framework,
    detectedRunCommand: detectedRunCommand || 'builtin:static',
    detectedInstallCommand,
    detectedPort,
    suggestedRoutes,
    treeSummary: treeLines.slice(0, 80).join('\n'),
    readmeExcerpt,
    coreExcerpts,
    architectureSummary,
    highlights,
    analyzedAt: new Date().toISOString(),
  };
}
