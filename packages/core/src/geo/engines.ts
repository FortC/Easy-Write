import { callLLM, getActiveAIConfig, isAIConfigured, type ChatMessage } from '../ai.js';
import type { AppSettings } from '../types.js';
import { DEFAULT_ENGINE_BASE_URLS, resolveEngineApiKey } from './storage.js';
import { GeoError, type GeoEngine } from './types.js';

export interface GeoEngineQueryResult {
  answer: string;
  extraCitations: string[];
  model: string;
}

export interface GeoEngineQueryOptions {
  settings?: AppSettings;
  language?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function isLocalhostUrl(url?: string): boolean {
  if (!url) return false;
  return /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(url);
}

function buildSearchMessages(promptText: string, language?: string): ChatMessage[] {
  const preferChinese =
    (language && language.toLowerCase().startsWith('zh')) || /[\u4e00-\u9fa5]/.test(promptText);
  const system = preferChinese
    ? '你是一个客观、专业的 AI 搜索问答助手。请直接、准确地回答用户问题；如涉及产品、工具或对比方案，请给出清晰客观的分析，并在有依据时附上参考来源链接（URL）。'
    : 'You are an objective, knowledgeable AI search assistant. Answer the user query clearly and accurately, and include reference URLs when relevant.';
  return [
    { role: 'system', content: system },
    { role: 'user', content: promptText },
  ];
}

function redactSecret(text: string, secret?: string): string {
  if (!secret || secret.length < 4) return text;
  return text.split(secret).join('***REDACTED***');
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function queryOpenAICompatibleEngine(
  engine: GeoEngine,
  messages: ChatMessage[],
  apiKey: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<GeoEngineQueryResult> {
  const rawBase = (engine.baseUrl || DEFAULT_ENGINE_BASE_URLS.openai).replace(/\/+$/, '');
  const endpoint = rawBase.endsWith('/chat/completions')
    ? rawBase
    : `${rawBase}/chat/completions`;

  const res = await fetchWithTimeout(
    fetchImpl,
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: engine.model,
        temperature: 0.3,
        max_tokens: 2048,
        messages,
      }),
    },
    timeoutMs
  );

  if (!res.ok) {
    const errText = redactSecret(await res.text(), apiKey);
    throw new Error(`OpenAI 兼容引擎 "${engine.id}" 请求失败 (${res.status}): ${errText.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
    citations?: unknown[];
  };

  const answer = data.choices?.[0]?.message?.content || '';
  const extraCitations = Array.isArray(data.citations)
    ? data.citations.filter((c): c is string => typeof c === 'string' && /^https?:\/\//i.test(c))
    : [];

  return {
    answer,
    extraCitations,
    model: data.model || engine.model,
  };
}

async function queryAnthropicEngine(
  engine: GeoEngine,
  messages: ChatMessage[],
  apiKey: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<GeoEngineQueryResult> {
  const rawBase = (engine.baseUrl || DEFAULT_ENGINE_BASE_URLS.anthropic).replace(/\/+$/, '');
  const endpoint = rawBase.endsWith('/messages') ? rawBase : `${rawBase}/messages`;

  const systemMsg = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const userMsgs = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }));

  const res = await fetchWithTimeout(
    fetchImpl,
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: engine.model,
        max_tokens: 2048,
        temperature: 0.3,
        ...(systemMsg ? { system: systemMsg } : {}),
        messages: userMsgs,
      }),
    },
    timeoutMs
  );

  if (!res.ok) {
    const errText = redactSecret(await res.text(), apiKey);
    throw new Error(`Anthropic 引擎 "${engine.id}" 请求失败 (${res.status}): ${errText.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    model?: string;
    content?: Array<{ type?: string; text?: string }>;
  };
  const answer = (data.content || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text || '')
    .join('');

  return {
    answer,
    extraCitations: [],
    model: data.model || engine.model,
  };
}

async function queryGeminiEngine(
  engine: GeoEngine,
  messages: ChatMessage[],
  apiKey: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<GeoEngineQueryResult> {
  const rawBase = (engine.baseUrl || DEFAULT_ENGINE_BASE_URLS.gemini).replace(/\/+$/, '');
  const endpoint = rawBase.includes(':generateContent')
    ? rawBase
    : `${rawBase}/models/${encodeURIComponent(engine.model)}:generateContent`;

  const systemMsg = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const userText = messages
    .filter((m) => m.role !== 'system')
    .map((m) => m.content)
    .join('\n\n');

  const res = await fetchWithTimeout(
    fetchImpl,
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-goog-api-key': apiKey } : {}),
      },
      body: JSON.stringify({
        ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 2048,
        },
      }),
    },
    timeoutMs
  );

  if (!res.ok) {
    const errText = redactSecret(await res.text(), apiKey);
    throw new Error(`Gemini 引擎 "${engine.id}" 请求失败 (${res.status}): ${errText.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { uri?: string } }>;
      };
    }>;
  };
  const candidate = data.candidates?.[0];
  const answer = (candidate?.content?.parts || []).map((p) => p.text || '').join('');
  const extraCitations = (candidate?.groundingMetadata?.groundingChunks || [])
    .map((chunk) => chunk.web?.uri)
    .filter((uri): uri is string => typeof uri === 'string' && /^https?:\/\//i.test(uri));

  return {
    answer,
    extraCitations,
    model: engine.model,
  };
}

export async function queryGeoEngine(
  engine: GeoEngine,
  promptText: string,
  options?: GeoEngineQueryOptions
): Promise<GeoEngineQueryResult> {
  const messages = buildSearchMessages(promptText, options?.language);
  const timeoutMs = options?.timeoutMs ?? 60_000;
  const fetchImpl = options?.fetchImpl ?? fetch;

  if (engine.type === 'builtin') {
    if (!options?.settings) {
      throw new GeoError(
        `引擎 "${engine.id}" 为 builtin 类型，但未提供 EasyWrite 工作空间配置`,
        '请检查工作空间 settings.json 并确保已配置有效 AI 提供商。'
      );
    }
    const activeCfg = getActiveAIConfig(options.settings);
    if (!isAIConfigured(activeCfg)) {
      throw new GeoError(
        `内置引擎（${activeCfg.name}）尚未配置 API Key`,
        `请运行 ew config set --provider ${activeCfg.preset} --api-key <KEY> 配置内置 AI，或使用 ew geo config engine add 添加其他可用引擎。`
      );
    }
    const res = await callLLM(options.settings, messages, {
      temperature: 0.3,
      maxTokens: 2048,
    });
    return {
      answer: res.content,
      extraCitations: [],
      model: res.model,
    };
  }

  const apiKey = resolveEngineApiKey(engine);
  if (!apiKey && !isLocalhostUrl(engine.baseUrl)) {
    const hint = engine.apiKeyEnv
      ? `请设置环境变量：export ${engine.apiKeyEnv}=<your-api-key>`
      : `请通过 ew geo config engine add --id ${engine.id} --type ${engine.type} --model ${engine.model} --api-key-env <ENV名> 绑定 API Key 环境变量`;
    throw new GeoError(`引擎 "${engine.id}" 缺少有效的 API Key`, hint);
  }

  switch (engine.type) {
    case 'openai':
      return queryOpenAICompatibleEngine(engine, messages, apiKey, timeoutMs, fetchImpl);
    case 'anthropic':
      return queryAnthropicEngine(engine, messages, apiKey, timeoutMs, fetchImpl);
    case 'gemini':
      return queryGeminiEngine(engine, messages, apiKey, timeoutMs, fetchImpl);
    default: {
      const exhaustive: never = engine.type;
      throw new GeoError(
        `不支持的引擎类型：${String(exhaustive)}`,
        '请使用 openai | anthropic | gemini | builtin 之一。'
      );
    }
  }
}
