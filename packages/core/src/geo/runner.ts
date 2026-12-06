import { getActiveAIConfig } from '../ai.js';
import { generateId } from '../storage.js';
import type { AppSettings } from '../types.js';
import { analyzeGeoAnswer, computeShareOfVoice } from './analyzer.js';
import { queryGeoEngine, type GeoEngineQueryResult } from './engines.js';
import { GeoStorage, resolveEngineApiKey, sanitizeGeoEngine } from './storage.js';
import {
  GeoError,
  type GeoEngine,
  type GeoRun,
  type GeoRunPromptEntry,
} from './types.js';

export interface RunGeoMonitoringOptions {
  storage: GeoStorage;
  settings?: AppSettings;
  engineIds?: string[];
  tag?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** 可选注入自定义查询器（便于单测 mock） */
  engineQuerier?: (engine: GeoEngine, promptText: string) => Promise<GeoEngineQueryResult>;
}

export interface RunGeoMonitoringSummary {
  runId: string;
  createdAt: string;
  runPath: string;
  brand: string;
  engineIds: string[];
  promptCount: number;
  totalChecks: number;
  succeededChecks: number;
  failedChecks: number;
  mentionCount: number;
  mentionRatePct: number;
  primaryShareOfVoicePct: number;
  errors: Array<{ promptId: string; engineId: string; error: string }>;
  run: GeoRun;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function redactSecrets(text: string, secrets: Array<string | undefined>): string {
  let out = text;
  for (const rawSecret of secrets) {
    const trimmed = rawSecret?.trim();
    if (!trimmed || trimmed.length < 4) continue;
    out = out.split(trimmed).join('***REDACTED***');
    if (rawSecret && rawSecret !== trimmed && rawSecret.length >= 4) {
      out = out.split(rawSecret).join('***REDACTED***');
    }
  }
  return out;
}

export async function runGeoMonitoring(
  options: RunGeoMonitoringOptions
): Promise<RunGeoMonitoringSummary> {
  const { storage } = options;
  storage.requireInitialized();

  const config = storage.getConfig();
  const prompts = storage.listPrompts({ tag: options.tag, enabledOnly: true });

  if (prompts.length === 0) {
    const scopeHint = options.tag
      ? `标签 "${options.tag}" 下没有启用的监控 Prompt`
      : '当前没有任何启用的监控 Prompt';
    throw new GeoError(
      scopeHint,
      options.tag
        ? `请检查标签名称，或执行 ew geo prompt add "<问题>" --tag ${options.tag} 添加 Prompt。`
        : '请先执行 ew geo prompt add "<问题>" 添加至少一条监控 Prompt。'
    );
  }

  let selectedEngines: GeoEngine[];
  if (options.engineIds && options.engineIds.length > 0) {
    const requested = Array.from(new Set(options.engineIds.map((id) => id.trim()).filter(Boolean)));
    const engineMap = new Map(config.engines.map((e) => [e.id, e]));
    const missing = requested.filter((id) => !engineMap.has(id));
    if (missing.length > 0) {
      const available = config.engines.map((e) => e.id).join(', ');
      throw new GeoError(
        `未找到指定引擎：${missing.join(', ')}`,
        `当前可用引擎：${available || '(无)'}。请运行 ew geo config engine list 查看，或使用 ew geo config engine add 添加。`
      );
    }
    selectedEngines = requested.map((id) => engineMap.get(id)!);
  } else {
    selectedEngines = config.engines;
  }

  if (selectedEngines.length === 0) {
    throw new GeoError(
      '尚未配置任何监控引擎',
      '请先执行 ew geo init 或 ew geo config engine add 添加至少一个引擎。'
    );
  }

  const runId = generateId('run');
  const createdAt = new Date().toISOString();
  const entries: GeoRunPromptEntry[] = [];
  const errors: Array<{ promptId: string; engineId: string; error: string }> = [];

  for (const prompt of prompts) {
    for (const engine of selectedEngines) {
      try {
        const res = options.engineQuerier
          ? await options.engineQuerier(engine, prompt.text)
          : await queryGeoEngine(engine, prompt.text, {
              settings: options.settings,
              language: config.settings?.language,
              timeoutMs: options.timeoutMs,
              fetchImpl: options.fetchImpl,
            });

        const analyzed = analyzeGeoAnswer({
          promptId: prompt.id,
          promptText: prompt.text,
          engineId: engine.id,
          rawAnswer: res.answer,
          brand: config.brand,
          competitors: config.competitors,
          extraCitations: res.extraCitations,
        });
        entries.push(analyzed);
      } catch (err) {
        const rawMessage =
          err instanceof GeoError
            ? `${err.message}（${err.suggestion}）`
            : err instanceof Error
              ? err.message
              : String(err);
        const activeAiKey = options.settings ? getActiveAIConfig(options.settings).apiKey : undefined;
        const providerKeys = options.settings
          ? Object.values(options.settings.providers || {}).map((p) => p?.apiKey)
          : [];
        const message = redactSecrets(rawMessage, [
          resolveEngineApiKey(engine),
          engine.apiKey,
          activeAiKey,
          ...providerKeys,
        ]);
        entries.push({
          promptId: prompt.id,
          promptText: prompt.text,
          engineId: engine.id,
          answer: '',
          truncated: false,
          mentions: [],
          sentiment: 'unknown',
          citations: [],
          competitorsMentioned: [],
          error: message,
        });
        errors.push({ promptId: prompt.id, engineId: engine.id, error: message });
      }
    }
  }

  const run: GeoRun = {
    id: runId,
    createdAt,
    engineIds: selectedEngines.map((e) => e.id),
    engineSnapshots: selectedEngines.map((e) => sanitizeGeoEngine(e, options.settings)),
    brandSnapshot: {
      name: config.brand.name,
      aliases: [...(config.brand.aliases || [])],
      ...(config.brand.domain !== undefined ? { domain: config.brand.domain } : {}),
    },
    competitorsSnapshot: (config.competitors || []).map((c) => ({
      name: c.name,
      ...(c.aliases && c.aliases.length > 0 ? { aliases: [...c.aliases] } : {}),
    })),
    prompts: entries,
  };

  const runPath = storage.saveRun(run);

  const validEntries = entries.filter((e) => !e.error);
  const mentionCount = validEntries.filter((e) => e.mentions.some((m) => m.isPrimary)).length;
  const mentionRatePct =
    validEntries.length > 0 ? round1((mentionCount / validEntries.length) * 100) : 0;
  const sov = computeShareOfVoice(entries, run.brandSnapshot, run.competitorsSnapshot);
  const primarySov = sov.find((s) => s.isPrimary)?.shareOfVoicePct ?? 0;

  return {
    runId,
    createdAt,
    runPath,
    brand: run.brandSnapshot.name,
    engineIds: run.engineIds,
    promptCount: prompts.length,
    totalChecks: entries.length,
    succeededChecks: validEntries.length,
    failedChecks: errors.length,
    mentionCount,
    mentionRatePct,
    primaryShareOfVoicePct: primarySov,
    errors,
    run,
  };
}
