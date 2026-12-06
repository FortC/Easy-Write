import fs from 'node:fs';
import path from 'node:path';
import { getActiveAIConfig, isAIConfigured } from '../ai.js';
import { generateId } from '../storage.js';
import type { AppSettings } from '../types.js';
import {
  GeoError,
  type GeoConfig,
  type GeoConfigPublic,
  type GeoEngine,
  type GeoEngineSnapshot,
  type GeoEngineType,
  type GeoPrompt,
  type GeoRun,
} from './types.js';

export const VALID_GEO_ENGINE_TYPES: readonly GeoEngineType[] = [
  'openai',
  'anthropic',
  'gemini',
  'builtin',
];

export const DEFAULT_ENGINE_BASE_URLS: Record<Exclude<GeoEngineType, 'builtin'>, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
};

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonStrict<T>(filePath: string, label: string): T {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new GeoError(
      `无法读取 ${label}：${filePath}`,
      '请检查文件路径是否存在且具有读取权限，或先运行 ew geo init 初始化目录。'
    );
  }
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new GeoError(
      `${label} JSON 格式无效：${err instanceof Error ? err.message : String(err)}`,
      `请修复文件 ${filePath} 的 JSON 语法，或运行 ew geo init --force 重新初始化配置。`
    );
  }
}

function sanitizeIdForFile(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'run';
}

export function resolveEngineApiKey(engine: GeoEngine): string {
  if (engine.apiKeyEnv) {
    const envVal = process.env[engine.apiKeyEnv];
    if (envVal && envVal.trim().length > 0) {
      return envVal.trim();
    }
  }
  return engine.apiKey?.trim() || '';
}

export function sanitizeGeoEngine(engine: GeoEngine, settings?: AppSettings): GeoEngineSnapshot {
  let hasApiKey = false;
  let model = engine.model;
  let baseUrl = engine.baseUrl;

  if (engine.type === 'builtin') {
    if (settings) {
      const active = getActiveAIConfig(settings);
      hasApiKey = isAIConfigured(active);
      model = engine.model && engine.model !== 'builtin' ? engine.model : active.model || 'builtin';
      baseUrl = active.apiBaseUrl || undefined;
    } else {
      hasApiKey = true;
    }
  } else {
    hasApiKey = resolveEngineApiKey(engine).length > 0;
  }

  return {
    id: engine.id,
    label: engine.label,
    type: engine.type,
    ...(baseUrl ? { baseUrl } : {}),
    model,
    ...(engine.apiKeyEnv ? { apiKeyEnv: engine.apiKeyEnv } : {}),
    hasApiKey,
  };
}

export function sanitizeGeoConfig(config: GeoConfig, settings?: AppSettings): GeoConfigPublic {
  return {
    brand: {
      name: config.brand.name,
      aliases: [...(config.brand.aliases || [])],
      ...(config.brand.domain !== undefined ? { domain: config.brand.domain } : {}),
    },
    competitors: (config.competitors || []).map((c) => ({
      name: c.name,
      ...(c.aliases && c.aliases.length > 0 ? { aliases: [...c.aliases] } : {}),
    })),
    engines: (config.engines || []).map((e) => sanitizeGeoEngine(e, settings)),
    ...(config.settings ? { settings: { ...config.settings } } : {}),
  };
}

export function createDefaultGeoConfig(settings?: AppSettings): GeoConfig {
  const activeModel = settings ? getActiveAIConfig(settings).model || 'builtin' : 'builtin';
  return {
    brand: {
      name: 'EasyWrite',
      aliases: ['易写'],
      domain: '',
    },
    competitors: [],
    engines: [
      {
        id: 'builtin',
        label: 'EasyWrite 内置 AI',
        type: 'builtin',
        model: activeModel,
      },
    ],
    settings: {
      language: 'zh-CN',
    },
  };
}

export interface GeoInitResult {
  geoDir: string;
  configPath: string;
  promptsPath: string;
  runsDir: string;
  reportsDir: string;
  created: boolean;
  config: GeoConfigPublic;
}

export class GeoStorage {
  public readonly workspaceDir: string;
  public readonly geoDir: string;

  constructor(workspaceDir: string) {
    this.workspaceDir = workspaceDir;
    this.geoDir = path.join(workspaceDir, 'geo');
  }

  public getConfigPath(): string {
    return path.join(this.geoDir, 'config.json');
  }

  public getPromptsPath(): string {
    return path.join(this.geoDir, 'prompts.json');
  }

  public getRunsDir(): string {
    return path.join(this.geoDir, 'runs');
  }

  public getReportsDir(): string {
    return path.join(this.geoDir, 'reports');
  }

  public isInitialized(): boolean {
    return fs.existsSync(this.getConfigPath());
  }

  public init(options?: { force?: boolean; settings?: AppSettings }): GeoInitResult {
    const force = Boolean(options?.force);
    const existed = this.isInitialized();

    ensureDir(this.geoDir);
    ensureDir(this.getRunsDir());
    ensureDir(this.getReportsDir());

    if (!existed || force) {
      writeJsonAtomic(this.getConfigPath(), createDefaultGeoConfig(options?.settings));
    }
    if (!fs.existsSync(this.getPromptsPath()) || force) {
      writeJsonAtomic(this.getPromptsPath(), []);
    }

    const config = this.getConfig();
    return {
      geoDir: this.geoDir,
      configPath: this.getConfigPath(),
      promptsPath: this.getPromptsPath(),
      runsDir: this.getRunsDir(),
      reportsDir: this.getReportsDir(),
      created: !existed || force,
      config: sanitizeGeoConfig(config, options?.settings),
    };
  }

  public requireInitialized(): void {
    if (!this.isInitialized()) {
      throw new GeoError(
        `当前工作空间尚未初始化 GEO 目录（未找到 ${this.getConfigPath()}）`,
        '请先执行 ew geo init 初始化 GEO 配置与数据目录。'
      );
    }
  }

  // ===== Config =====
  public getConfig(): GeoConfig {
    this.requireInitialized();
    const raw = readJsonStrict<Partial<GeoConfig>>(this.getConfigPath(), 'GEO 配置文件');
    const defaults = createDefaultGeoConfig();
    return {
      brand: {
        name: raw.brand?.name ?? defaults.brand.name,
        aliases: Array.isArray(raw.brand?.aliases) ? raw.brand.aliases : [],
        domain: raw.brand?.domain ?? '',
      },
      competitors: Array.isArray(raw.competitors) ? raw.competitors : [],
      engines: Array.isArray(raw.engines) && raw.engines.length > 0 ? raw.engines : defaults.engines,
      settings: {
        ...defaults.settings,
        ...(raw.settings || {}),
      },
    };
  }

  public getConfigOrNull(): GeoConfig | null {
    if (!this.isInitialized()) return null;
    try {
      return this.getConfig();
    } catch {
      return null;
    }
  }

  public saveConfig(config: GeoConfig): GeoConfig {
    ensureDir(this.geoDir);
    writeJsonAtomic(this.getConfigPath(), config);
    return config;
  }

  public updateConfig(patch: {
    brand?: string;
    aliases?: string[];
    competitors?: string[];
    domain?: string;
    language?: string;
  }): GeoConfig {
    const current = this.getConfig();
    const nextBrand = {
      ...current.brand,
      ...(patch.brand !== undefined ? { name: patch.brand.trim() } : {}),
      ...(patch.aliases !== undefined
        ? { aliases: Array.from(new Set(patch.aliases.map((a) => a.trim()).filter(Boolean))) }
        : {}),
      ...(patch.domain !== undefined ? { domain: patch.domain.trim() } : {}),
    };

    if (!nextBrand.name) {
      throw new GeoError(
        '品牌名称不能为空',
        '请通过 --brand <品牌名> 指定有效的品牌名称。'
      );
    }

    const existingCompetitorMap = new Map(
      current.competitors.map((c) => [c.name.toLowerCase(), c])
    );
    const nextCompetitors =
      patch.competitors !== undefined
        ? Array.from(
            new Map(
              patch.competitors
                .map((name) => name.trim())
                .filter(Boolean)
                .map((name) => {
                  const prev = existingCompetitorMap.get(name.toLowerCase());
                  return [
                    name.toLowerCase(),
                    {
                      name,
                      ...(prev?.aliases && prev.aliases.length > 0 ? { aliases: prev.aliases } : {}),
                    },
                  ];
                })
            ).values()
          )
        : current.competitors;

    const nextSettings = {
      ...(current.settings || {}),
      ...(patch.language !== undefined ? { language: patch.language.trim() } : {}),
    };

    return this.saveConfig({
      ...current,
      brand: nextBrand,
      competitors: nextCompetitors,
      settings: nextSettings,
    });
  }

  public upsertEngine(input: {
    id: string;
    type: string;
    model: string;
    baseUrl?: string;
    label?: string;
    apiKeyEnv?: string;
    apiKey?: string;
  }): GeoEngine {
    const id = input.id.trim();
    if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) {
      throw new GeoError(
        `无效的引擎 ID：「${input.id}」`,
        '引擎 ID 只能包含字母、数字、点、下划线或连字符，例如 chatgpt、perplexity、gemini。'
      );
    }

    if (!VALID_GEO_ENGINE_TYPES.includes(input.type as GeoEngineType)) {
      throw new GeoError(
        `不支持的引擎类型：「${input.type}」`,
        `请使用支持的 --type 参数：${VALID_GEO_ENGINE_TYPES.join(' | ')}`
      );
    }

    const type = input.type as GeoEngineType;
    const model = input.model.trim();
    if (!model) {
      throw new GeoError(
        '模型名称不能为空',
        '请通过 --model <模型名> 指定目标模型，例如 gpt-4o、sonar-pro、gemini-2.5-flash。'
      );
    }

    let baseUrl = input.baseUrl?.trim();
    if (!baseUrl && type !== 'builtin') {
      baseUrl = DEFAULT_ENGINE_BASE_URLS[type];
    }
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new GeoError(
        `无效的 --base-url 地址：「${baseUrl}」`,
        '请提供以 http:// 或 https:// 开头的完整 API 地址，例如 https://api.openai.com/v1。'
      );
    }

    const config = this.getConfig();
    const existing = config.engines.find((e) => e.id === id);

    const engine: GeoEngine = {
      id,
      label: input.label?.trim() || existing?.label || id,
      type,
      ...(baseUrl ? { baseUrl } : {}),
      model,
      ...(input.apiKeyEnv !== undefined
        ? input.apiKeyEnv.trim()
          ? { apiKeyEnv: input.apiKeyEnv.trim() }
          : {}
        : existing?.apiKeyEnv
          ? { apiKeyEnv: existing.apiKeyEnv }
          : {}),
      ...(input.apiKey !== undefined
        ? input.apiKey.trim()
          ? { apiKey: input.apiKey.trim() }
          : {}
        : existing?.apiKey
          ? { apiKey: existing.apiKey }
          : {}),
    };

    const nextEngines = existing
      ? config.engines.map((e) => (e.id === id ? engine : e))
      : [...config.engines, engine];

    this.saveConfig({ ...config, engines: nextEngines });
    return engine;
  }

  public listEngines(settings?: AppSettings): GeoEngineSnapshot[] {
    const config = this.getConfig();
    return config.engines.map((e) => sanitizeGeoEngine(e, settings));
  }

  // ===== Prompts =====
  public listPrompts(options?: { tag?: string; enabledOnly?: boolean }): GeoPrompt[] {
    this.requireInitialized();
    const filePath = this.getPromptsPath();
    const prompts = fs.existsSync(filePath)
      ? readJsonStrict<GeoPrompt[]>(filePath, 'GEO Prompts 文件')
      : [];
    const normalized = Array.isArray(prompts) ? prompts : [];
    return normalized.filter((p) => {
      if (options?.enabledOnly && !p.enabled) return false;
      if (options?.tag) {
        const needle = options.tag.trim().toLowerCase();
        return (p.tags || []).some((t) => t.toLowerCase() === needle);
      }
      return true;
    });
  }

  public savePrompts(prompts: GeoPrompt[]): GeoPrompt[] {
    this.requireInitialized();
    writeJsonAtomic(this.getPromptsPath(), prompts);
    return prompts;
  }

  public addPrompt(input: { text: string; tags?: string[]; enabled?: boolean }): GeoPrompt {
    const text = input.text.trim();
    if (!text) {
      throw new GeoError(
        'Prompt 内容不能为空',
        '请提供非空的追踪问题文本，例如：ew geo prompt add "EasyWrite 是什么？" --tag demo'
      );
    }

    const prompts = this.listPrompts();
    const tags = Array.from(new Set((input.tags || []).map((t) => t.trim()).filter(Boolean)));
    const created: GeoPrompt = {
      id: generateId('prm'),
      text,
      tags,
      enabled: input.enabled ?? true,
      createdAt: new Date().toISOString(),
    };
    this.savePrompts([...prompts, created]);
    return created;
  }

  public removePrompt(id: string): GeoPrompt {
    const prompts = this.listPrompts();
    const found = prompts.find((p) => p.id === id);
    if (!found) {
      throw new GeoError(
        `未找到 Prompt ID：「${id}」`,
        '请先运行 ew geo prompt list 查看所有可用的 Prompt ID。'
      );
    }
    this.savePrompts(prompts.filter((p) => p.id !== id));
    return found;
  }

  public exportPromptsToFile(outFile: string): { filePath: string; count: number } {
    const prompts = this.listPrompts();
    const resolved = path.resolve(outFile);
    writeJsonAtomic(resolved, prompts);
    return { filePath: resolved, count: prompts.length };
  }

  public importPromptsFromFile(inFile: string): {
    filePath: string;
    imported: number;
    updated: number;
    total: number;
    prompts: GeoPrompt[];
  } {
    this.requireInitialized();
    const resolved = path.resolve(inFile);
    if (!fs.existsSync(resolved)) {
      throw new GeoError(
        `导入文件不存在：${resolved}`,
        '请检查文件路径是否正确，或先用 ew geo prompt export <file.json> 导出样例格式。'
      );
    }

    const raw = readJsonStrict<unknown>(resolved, 'Prompt 导入文件');
    let rawItems: unknown[];
    if (Array.isArray(raw)) {
      rawItems = raw;
    } else if (
      raw &&
      typeof raw === 'object' &&
      'prompts' in raw &&
      Array.isArray((raw as { prompts?: unknown }).prompts)
    ) {
      rawItems = (raw as { prompts: unknown[] }).prompts;
    } else if (
      raw &&
      typeof raw === 'object' &&
      'data' in raw &&
      Array.isArray((raw as { data?: unknown }).data)
    ) {
      rawItems = (raw as { data: unknown[] }).data;
    } else {
      throw new GeoError(
        '导入文件格式无效：期望 JSON 数组（GeoPrompt[]）或包含 prompts 数组的对象',
        '请确保 JSON 文件格式为 [{"id":"...","text":"...","tags":[],"enabled":true,"createdAt":"..."}]。'
      );
    }

    const existing = this.listPrompts();
    const byId = new Map(existing.map((p) => [p.id, p]));
    const order: string[] = existing.map((p) => p.id);
    let imported = 0;
    let updated = 0;

    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<GeoPrompt>;
      const text = typeof obj.text === 'string' ? obj.text.trim() : '';
      if (!text) continue;

      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateId('prm');
      const normalized: GeoPrompt = {
        id,
        text,
        tags: Array.isArray(obj.tags)
          ? Array.from(new Set(obj.tags.map((t) => String(t).trim()).filter(Boolean)))
          : [],
        enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
        createdAt:
          typeof obj.createdAt === 'string' && obj.createdAt.trim()
            ? obj.createdAt.trim()
            : new Date().toISOString(),
      };

      if (byId.has(id)) {
        updated += 1;
      } else {
        imported += 1;
        order.push(id);
      }
      byId.set(id, normalized);
    }

    const merged = order.map((id) => byId.get(id)!);
    this.savePrompts(merged);
    return {
      filePath: resolved,
      imported,
      updated,
      total: merged.length,
      prompts: merged,
    };
  }

  // ===== Runs =====
  public saveRun(run: GeoRun): string {
    this.requireInitialized();
    const runsDir = this.getRunsDir();
    ensureDir(runsDir);
    const filePath = path.join(runsDir, `${sanitizeIdForFile(run.id)}.json`);
    writeJsonAtomic(filePath, run);
    return filePath;
  }

  public listRuns(): GeoRun[] {
    this.requireInitialized();
    const runsDir = this.getRunsDir();
    if (!fs.existsSync(runsDir)) return [];
    const files = fs.readdirSync(runsDir).filter((f) => f.endsWith('.json'));
    const runs: GeoRun[] = [];
    for (const file of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(runsDir, file), 'utf8')) as GeoRun;
        if (parsed && parsed.id && Array.isArray(parsed.prompts)) {
          runs.push(parsed);
        }
      } catch {
        // skip corrupted file
      }
    }
    return runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getRun(runId: string): GeoRun {
    this.requireInitialized();
    const direct = path.join(this.getRunsDir(), `${sanitizeIdForFile(runId)}.json`);
    if (fs.existsSync(direct)) {
      return readJsonStrict<GeoRun>(direct, `GEO Run (${runId})`);
    }
    const found = this.listRuns().find((r) => r.id === runId);
    if (!found) {
      throw new GeoError(
        `未找到监控运行记录：「${runId}」`,
        '请运行 ew geo history 查看全部可用的 runId。'
      );
    }
    return found;
  }

  // ===== Reports =====
  public saveReportArtifact(runId: string, format: 'md' | 'json', content: string): string {
    this.requireInitialized();
    const reportsDir = this.getReportsDir();
    ensureDir(reportsDir);
    const ext = format === 'json' ? 'json' : 'md';
    const filePath = path.join(reportsDir, `${sanitizeIdForFile(runId)}.${ext}`);
    fs.writeFileSync(filePath, content, 'utf8');
    return filePath;
  }
}
