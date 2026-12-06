import {
  buildDouyinScriptFromMarkdown,
  buildXhsSlidesFromMarkdown,
  countChineseWords,
  renderMarkdownToWeChatHtml,
} from './formatters.js';
import { PLATFORMS } from './platforms.js';
import { generateId } from './storage.js';
import type {
  AIProviderConfig,
  AppSettings,
  ArticleScreenshot,
  MediaPlatformVariant,
  NovelChapter,
  NovelPlatformStyle,
  NovelProject,
  PlatformId,
  ProjectSnapshot,
} from './types.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AICompletionResult {
  content: string;
  usedFallback: boolean;
  provider: string;
  model: string;
}

export function getActiveAIConfig(settings: AppSettings): AIProviderConfig {
  return settings.providers[settings.activeProvider] || settings.providers.deepseek;
}

export function isAIConfigured(config: AIProviderConfig): boolean {
  if (!config.apiBaseUrl || !config.model) return false;
  if (config.preset === 'ollama') return true;
  return Boolean(config.apiKey && config.apiKey.trim().length > 4);
}

function redactSecret(text: string, secret?: string): string {
  const trimmed = secret?.trim();
  if (!trimmed || trimmed.length < 4) return text;
  let out = text.split(trimmed).join('***REDACTED***');
  if (secret && secret !== trimmed && secret.length >= 4) {
    out = out.split(secret).join('***REDACTED***');
  }
  return out;
}

export async function testAIConnection(
  settings: AppSettings
): Promise<{ ok: boolean; provider: string; model: string; latencyMs: number; message: string }> {
  const cfg = getActiveAIConfig(settings);
  if (!isAIConfigured(cfg)) {
    return {
      ok: false,
      provider: cfg.name,
      model: cfg.model || '(未填)',
      latencyMs: 0,
      message: `尚未配置 ${cfg.name} 的 API Key 或模型名称`,
    };
  }
  const start = Date.now();
  try {
    const res = await callLLM(
      settings,
      [{ role: 'user', content: '请仅回复 OK' }],
      { temperature: 0, maxTokens: 16 }
    );
    return {
      ok: true,
      provider: res.provider,
      model: res.model,
      latencyMs: Date.now() - start,
      message: `连接成功（${res.provider} / ${res.model}，耗时 ${Date.now() - start}ms）`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: cfg.name,
      model: cfg.model,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function callLLM(
  settings: AppSettings,
  messages: ChatMessage[],
  options?: {
    temperature?: number;
    maxTokens?: number;
    onChunk?: (chunk: string) => void;
    fallbackContent?: () => string;
  }
): Promise<AICompletionResult> {
  const cfg = getActiveAIConfig(settings);

  if (!isAIConfigured(cfg)) {
    if (options?.fallbackContent) {
      const content = options.fallbackContent();
      options.onChunk?.(content);
      return {
        content,
        usedFallback: true,
        provider: 'offline-template',
        model: 'smart-template-v1',
      };
    }
    throw new Error(`尚未配置 ${cfg.name} 的 API Key，请前往「设置」填入任一模型 API Key`);
  }

  const temperature = options?.temperature ?? cfg.temperature ?? 0.75;
  const maxTokens = options?.maxTokens ?? cfg.maxTokens ?? 4096;
  const baseUrl = cfg.apiBaseUrl.replace(/\/+$/, '');

  // Anthropic Native Messages API
  if (cfg.preset === 'anthropic') {
    const systemMsg = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const nonSystem = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: maxTokens,
        temperature,
        system: systemMsg || undefined,
        messages: nonSystem,
      }),
    });

    if (!res.ok) {
      const errText = redactSecret(await res.text(), cfg.apiKey);
      throw new Error(`Anthropic API 请求失败 (${res.status}): ${errText.slice(0, 300)}`);
    }

    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (data.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text || '')
      .join('');
    options?.onChunk?.(text);
    return { content: text, usedFallback: false, provider: cfg.name, model: cfg.model };
  }

  // OpenAI-Compatible Chat Completions (supports DeepSeek, OpenAI, Qwen, Kimi, GLM, Ollama, Custom)
  const useStream = Boolean(options?.onChunk);
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature,
      max_tokens: maxTokens,
      stream: useStream,
      messages,
    }),
  });

  if (!res.ok) {
    const errText = redactSecret(await res.text(), cfg.apiKey);
    throw new Error(`${cfg.name} API 请求失败 (${res.status}): ${errText.slice(0, 300)}`);
  }

  if (useStream && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            options?.onChunk?.(delta);
          }
        } catch {
          // ignore partial JSON chunk
        }
      }
    }
    return { content: fullText, usedFallback: false, provider: cfg.name, model: cfg.model };
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content || '';
  options?.onChunk?.(content);
  return { content, usedFallback: false, provider: cfg.name, model: cfg.model };
}

function tryExtractJson<T>(raw: string): T | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

export async function generateNovelBlueprint(
  settings: AppSettings,
  input: {
    title?: string;
    genre: string;
    targetPlatform: NovelPlatformStyle;
    premise: string;
  }
): Promise<{ novel: NovelProject; usedFallback: boolean }> {
  const platformLabel =
    input.targetPlatform === 'fanqie'
      ? '番茄小说（强冲突、黄金三章、快节奏爽感、每章约2200字）'
      : input.targetPlatform === 'qidian'
        ? '起点中文网（宏大世界观、体系自洽、深度伏笔、每章约3200字）'
        : '通用连载网文';

  const systemPrompt = `你是拥有十年爆款经验的顶级网文总编，深谙${platformLabel}的签约与追读逻辑。请根据用户灵感，输出严格合法的 JSON 小说架构蓝图（不要输出除 JSON 以外的解释文字）。`;

  const userPrompt = `请为以下小说构思完整的世界观、角色库、伏笔清单、前两卷大纲以及第一卷前 5 章细纲：
- 暂定书名：${input.title || '请你起一个吸睛爆款书名'}
- 题材类型：${input.genre}
- 目标平台：${platformLabel}
- 核心脑洞/描述：${input.premise}

严格返回以下 JSON 结构：
{
  "title": "书名",
  "subtitle": "一句话卖点",
  "blurb": "200字以内平台简介",
  "tags": ["标签1", "标签2", "标签3", "标签4"],
  "coreConflict": "全书核心矛盾与终极主线",
  "goldenThreeChaptersPlan": "黄金三章节奏设计",
  "worldRules": [
    {"category": "power|geography|faction|timeline|glossary|taboo", "title": "规则名", "content": "详细设定", "importance": "core|normal"}
  ],
  "characters": [
    {"name": "姓名", "aliases": ["别称"], "role": "protagonist|deuteragonist|antagonist|supporting", "realmOrIdentity": "身份/境界", "personality": "性格", "motivation": "核心动机", "goldenFinger": "能力/金手指", "speechStyle": "语言风格", "relations": "关系网", "status": "初始状态"}
  ],
  "foreshadowings": [
    {"title": "伏笔名", "detail": "埋设细节", "plantedChapterTitle": "第1章 ...", "plannedPayoff": "预计回收方式"}
  ],
  "volumes": [
    {"order": 1, "title": "第一卷：...", "summary": "卷纲概述", "arcGoal": "本卷阶段目标"},
    {"order": 2, "title": "第二卷：...", "summary": "卷纲概述", "arcGoal": "本卷阶段目标"}
  ],
  "chapters": [
    {"order": 1, "title": "第1章 ...", "outline": "详细章纲", "hook": "章末悬念钩子", "pacingTag": "铺垫|推进|小高潮|大高潮|反转|收束"}
  ]
}`;

  const now = new Date().toISOString();
  const targetWords = input.targetPlatform === 'qidian' ? 3200 : 2200;

  const buildFallbackNovel = (): NovelProject => {
    const vol1Id = generateId('vol');
    const vol2Id = generateId('vol');
    const title = input.title?.trim() || `${input.genre}之破局纪元`;
    return {
      id: generateId('novel'),
      title,
      subtitle: `${input.premise.slice(0, 42)}`,
      genre: input.genre || '玄幻脑洞',
      targetPlatform: input.targetPlatform,
      blurb: `围绕「${input.premise}」展开的高能长篇连载。主角从危机四伏的绝境起步，依托独特底牌步步破局，揭开世界表象之下的宏大真相。`,
      tags: [input.genre || '脑洞', input.targetPlatform === 'fanqie' ? '快节奏' : '宏大世界观', '智斗', '升级流'],
      coreConflict: `主角打破既有秩序压迫与探寻终极真相之间的持久博弈（灵感核心：${input.premise}）。`,
      goldenThreeChaptersPlan:
        '第1章：开篇直入生死/退无可退危机，核心金手指觉醒并打出首次爽感反击；第2章：利用规则信息差解决后续追责并获取第一桶资源；第3章：引出更大舞台与宿命强敌，立住长线期待感。',
      worldRules: [
        {
          id: generateId('wr'),
          category: 'power',
          title: '核心实力/资源阶梯体系',
          content: '划分为九大阶位，每阶存在清晰瓶颈与跃迁条件，杜绝战力崩坏。',
          importance: 'core',
        },
        {
          id: generateId('wr'),
          category: 'taboo',
          title: '能力代价与世界铁律',
          content: '任何越级收益都伴随对等约束或冷却限制，确保智斗与反转有理有据。',
          importance: 'core',
        },
        {
          id: generateId('wr'),
          category: 'faction',
          title: '表世界与暗面势力格局',
          content: '由官方秩序机构、古老利益家族与地下情报组织构成三方博弈。',
          importance: 'normal',
        },
      ],
      characters: [
        {
          id: generateId('char'),
          name: '林深',
          aliases: ['阿深'],
          role: 'protagonist',
          realmOrIdentity: '初入局者 · 蛰伏期',
          personality: '理性果决、擅长布局、不轻易交底',
          motivation: '摆脱底层棋子命运，查明家族/身世背后的隐秘',
          goldenFinger: `围绕「${input.premise.slice(0, 28)}」衍生的独特推演/成长机制`,
          speechStyle: '克制干练，关键时刻一针见血',
          relations: '初期遭既得利益者打压，与核心盟友不打不相识',
          status: '危机初现，刚刚激活核心底牌',
        },
        {
          id: generateId('char'),
          name: '苏明微',
          aliases: ['苏姑娘'],
          role: 'deuteragonist',
          realmOrIdentity: '情报线核心人物',
          personality: '机敏通透、外柔内刚',
          motivation: '寻找失落的关键证据，打破旧规束缚',
          goldenFinger: '四通八达的人脉网络与鉴真直觉',
          speechStyle: '言辞机锋暗藏，善于借力打力',
          relations: '与主角互利共赢，逐步建立深度信任',
          status: '暗中观察主角的破局之举',
        },
        {
          id: generateId('char'),
          name: '周凛',
          aliases: ['周少'],
          role: 'antagonist',
          realmOrIdentity: '第一卷主要压迫源 · 豪门/强宗核心成员',
          personality: '傲慢多疑、不择手段',
          motivation: '巩固自身继承权并彻底清除隐患',
          goldenFinger: '雄厚背景资源与高阶护卫',
          speechStyle: '习惯居高临下施压',
          relations: '主角第一阶段必须跨过的拦路虎',
          status: '正准备在开篇彻底打压主角',
        },
      ],
      foreshadowings: [
        {
          id: generateId('fs'),
          title: '开篇遗留的神秘信物',
          detail: '表面平平无奇，却在主角触发金手指时产生共鸣，指向更宏大的旧时代隐秘。',
          plantedChapterTitle: '第1章 绝境初醒',
          plannedPayoff: '第一卷高潮处揭开其背后关联的隐藏势力',
          status: 'open',
        },
      ],
      volumes: [
        {
          id: vol1Id,
          order: 1,
          title: '第一卷：微末破局',
          summary: '主角在绝境中觉醒核心能力，步步为营反制强敌，完成原始积累并踏入真正的大舞台。',
          arcGoal: '逆转开局劣势，清算第一卷反派，拿到进入高阶舞台的入场券',
        },
        {
          id: vol2Id,
          order: 2,
          title: '第二卷：风云初动',
          summary: '进入更广阔的核心疆域，卷入多方阵营博弈，揭开世界底层真相的一角。',
          arcGoal: '建立自己的班底，首次触及终极阴谋核心',
        },
      ],
      chapters: [
        {
          id: generateId('ch'),
          volumeId: vol1Id,
          order: 1,
          title: '第1章 绝境初醒，底牌现世',
          outline: `开篇直接将主角抛入无可退避的危机场景，结合「${input.premise}」完成首次能力觉醒并反制挑衅者。`,
          targetWords,
          wordCount: 0,
          content: '',
          summary: '',
          hook: '危机暂缓，却收到一份指向幕后黑手的密信。',
          pacingTag: '小高潮',
          featuredCharacterIds: [],
          status: 'outline',
          updatedAt: now,
          syncedPlatforms: {},
        },
        {
          id: generateId('ch'),
          volumeId: vol1Id,
          order: 2,
          title: '第2章 信息差反杀与第一桶金',
          outline: '利用刚刚掌握的规则优势，在交易/试炼场合以小博大，顺利拿到关键资源并震慑宵小。',
          targetWords,
          wordCount: 0,
          content: '',
          summary: '',
          hook: '关键盟友现身试探，提出一场高风险合作。',
          pacingTag: '推进',
          featuredCharacterIds: [],
          status: 'outline',
          updatedAt: now,
          syncedPlatforms: {},
        },
        {
          id: generateId('ch'),
          volumeId: vol1Id,
          order: 3,
          title: '第3章 登台亮剑，宿敌初现',
          outline: '公开场合迎战强敌布局，以出人意料的破局手法赢得满堂震惊，正式站稳脚跟。',
          targetWords,
          wordCount: 0,
          content: '',
          summary: '',
          hook: '远方更高阶的势力目光悄然落到了主角身上。',
          pacingTag: '大高潮',
          featuredCharacterIds: [],
          status: 'outline',
          updatedAt: now,
          syncedPlatforms: {},
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
  };

  const res = await callLLM(
    settings,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    {
      temperature: 0.8,
      maxTokens: 4096,
      fallbackContent: () => JSON.stringify(buildFallbackNovel()),
    }
  );

  if (res.usedFallback) {
    return { novel: buildFallbackNovel(), usedFallback: true };
  }

  const parsed = tryExtractJson<{
    title?: string;
    subtitle?: string;
    blurb?: string;
    tags?: string[];
    coreConflict?: string;
    goldenThreeChaptersPlan?: string;
    worldRules?: Array<Omit<NovelProject['worldRules'][number], 'id'>>;
    characters?: Array<Omit<NovelProject['characters'][number], 'id'>>;
    foreshadowings?: Array<Omit<NovelProject['foreshadowings'][number], 'id' | 'status'>>;
    volumes?: Array<{ order: number; title: string; summary: string; arcGoal: string }>;
    chapters?: Array<{
      order: number;
      title: string;
      outline: string;
      hook?: string;
      pacingTag?: NovelChapter['pacingTag'];
    }>;
  }>(res.content);

  if (!parsed) {
    return { novel: buildFallbackNovel(), usedFallback: true };
  }

  const volumes = (parsed.volumes && parsed.volumes.length > 0
    ? parsed.volumes
    : [{ order: 1, title: '第一卷：初露锋芒', summary: '开篇崛起卷', arcGoal: '立稳根基' }]
  ).map((v, idx) => ({
    id: generateId('vol'),
    order: v.order || idx + 1,
    title: v.title,
    summary: v.summary || '',
    arcGoal: v.arcGoal || '',
  }));

  const firstVolId = volumes[0].id;
  const chapters: NovelChapter[] = (parsed.chapters || []).map((c, idx) => ({
    id: generateId('ch'),
    volumeId: firstVolId,
    order: c.order || idx + 1,
    title: c.title || `第${idx + 1}章`,
    outline: c.outline || '',
    targetWords,
    wordCount: 0,
    content: '',
    summary: '',
    hook: c.hook || '',
    pacingTag: c.pacingTag || '推进',
    featuredCharacterIds: [],
    status: 'outline',
    updatedAt: now,
    syncedPlatforms: {},
  }));

  return {
    usedFallback: false,
    novel: {
      id: generateId('novel'),
      title: parsed.title || input.title || '未命名新书',
      subtitle: parsed.subtitle || '',
      genre: input.genre,
      targetPlatform: input.targetPlatform,
      blurb: parsed.blurb || '',
      tags: parsed.tags || [input.genre],
      coreConflict: parsed.coreConflict || '',
      goldenThreeChaptersPlan: parsed.goldenThreeChaptersPlan || '',
      worldRules: (parsed.worldRules || []).map((r) => ({ ...r, id: generateId('wr') })),
      characters: (parsed.characters || []).map((c) => ({
        ...c,
        aliases: c.aliases || [],
        id: generateId('char'),
      })),
      foreshadowings: (parsed.foreshadowings || []).map((f) => ({
        ...f,
        id: generateId('fs'),
        status: 'open',
      })),
      volumes,
      chapters:
        chapters.length > 0
          ? chapters
          : [
              {
                id: generateId('ch'),
                volumeId: firstVolId,
                order: 1,
                title: '第1章 开篇',
                outline: input.premise,
                targetWords,
                wordCount: 0,
                content: '',
                summary: '',
                hook: '',
                pacingTag: '小高潮',
                featuredCharacterIds: [],
                status: 'outline',
                updatedAt: now,
                syncedPlatforms: {},
              },
            ],
      createdAt: now,
      updatedAt: now,
    },
  };
}

export type NovelWriteAction = 'draft' | 'continue' | 'expand' | 'polish' | 'conflict_boost';

export async function generateNovelChapterText(
  settings: AppSettings,
  novel: NovelProject,
  chapter: NovelChapter,
  action: NovelWriteAction,
  customInstruction?: string,
  onChunk?: (chunk: string) => void
): Promise<AICompletionResult> {
  const coreRules = novel.worldRules
    .filter((r) => r.importance === 'core')
    .concat(novel.worldRules.filter((r) => r.importance !== 'core').slice(0, 4))
    .map((r) => `- [${r.category}] ${r.title}：${r.content}`)
    .join('\n');

  const activeChars = (
    chapter.featuredCharacterIds.length > 0
      ? novel.characters.filter((c) => chapter.featuredCharacterIds.includes(c.id))
      : novel.characters.slice(0, 4)
  )
    .map(
      (c) =>
        `- ${c.name}（${c.realmOrIdentity}）：性格【${c.personality}】；动机【${c.motivation}】；能力【${c.goldenFinger}】；语风【${c.speechStyle}】；当前状态【${c.status}】`
    )
    .join('\n');

  const prevChapters = novel.chapters
    .filter((c) => c.order < chapter.order)
    .sort((a, b) => a.order - b.order)
    .slice(-3)
    .map((c) => `- ${c.title}：${c.summary || c.outline || c.content.slice(0, 160)}`)
    .join('\n');

  const openForeshadows = novel.foreshadowings
    .filter((f) => f.status === 'open')
    .slice(0, 4)
    .map((f) => `- ${f.title}：${f.detail}（预计回收：${f.plannedPayoff}）`)
    .join('\n');

  const styleGuide =
    novel.targetPlatform === 'fanqie'
      ? '【番茄小说规范】短段落（每段 35–75 字），强画面感与情绪推进，多用动作和对话展现爽感，章尾必须留强悬念钩子。禁止水字数和冗长说明文。'
      : novel.targetPlatform === 'qidian'
        ? '【起点中文网规范】文风沉稳老练，注重细节铺陈、逻辑推演与世界观厚重感，人物智商在线，章末留有余味或格局反转。'
        : '【精品连载规范】节奏张弛有度，画面生动，人物言行严格贴合人设。';

  const actionPromptMap: Record<NovelWriteAction, string> = {
    draft: `请根据本章细纲，撰写完整章节正文（目标约 ${chapter.targetWords || 2200} 字），直接输出小说正文，不要输出标题外的元说明。`,
    continue: `请无缝衔接以下已写正文继续往下写约 1000 字，推进本章高潮并在结尾落下钩子。只输出新增的续写内容：\n\n【已有正文末尾】\n${chapter.content.slice(-1500)}`,
    expand: `请对以下章节正文进行深度扩写，补充环境氛围、微表情、打斗/博弈细节与心理张力，使字数和画面质感显著提升：\n\n${chapter.content}`,
    polish: `请润色优化以下章节正文，消除AI腔与重复句式，增强对话锋利度与代入感，保持原剧情脉络不变：\n\n${chapter.content}`,
    conflict_boost: `请重写并强化以下章节中的冲突张力、反转爽点与章末悬念，让读者迫不及待点下一章：\n\n${chapter.content}`,
  };

  const systemPrompt = `你是顶级中文网文作家。你必须严格遵守以下世界观铁律与角色人设，绝不可吃设定或人物 OOC。\n${styleGuide}`;
  const userPrompt = `《${novel.title}》（${novel.genre}）
【核心世界观规则】
${coreRules || '暂无额外设定'}

【本章涉及角色档案】
${activeChars || '暂无角色设定'}

【前情提要】
${prevChapters || '本章为开篇章节'}

【待回收伏笔】
${openForeshadows || '暂无'}

【当前章节】${chapter.title}（节奏定位：${chapter.pacingTag}）
【本章细纲】${chapter.outline || '自由发挥推进主线'}
【章末预设钩子】${chapter.hook || '请设计有张力的悬念结尾'}
${customInstruction ? `【作者补充指令】${customInstruction}` : ''}

${actionPromptMap[action]}`;

  return callLLM(
    settings,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    {
      temperature: 0.85,
      maxTokens: 4096,
      onChunk,
      fallbackContent: () => {
        const protagonist = novel.characters.find((c) => c.role === 'protagonist')?.name || '主角';
        const rival = novel.characters.find((c) => c.role === 'antagonist')?.name || '对手';
        return [
          `夜色沉沉，风声掠过檐角。`,
          ``,
          `${protagonist}缓缓收拢五指，眼神冷静如铁。刚才那一瞬间的异动，已经彻底印证了他的猜测——${chapter.outline || '眼前的局势远比表面凶险'}。`,
          ``,
          `“怎么，事到临头，还想装傻不成？”${rival}冷笑一声，脚步重重踏前，周身气势压得空气都泛起阵阵寒意。`,
          ``,
          `${protagonist}却连眉梢都没动一下，反手将袖中暗藏的底牌扣紧，唇角勾起一抹极淡的弧度：“你算漏了一件事。”`,
          ``,
          `话音未落，局势骤变！原本稳操胜券的包围圈，竟在这一息之间露出了致命破绽。`,
          ``,
          `（提示：当前为离线智能模板演示内容；前往「设置」填入 DeepSeek / OpenAI / 通义千问 / Claude 等任意 API Key，即可解锁基于全套世界观与角色记忆的完整长篇 AI 流式创作。${chapter.hook ? `\n\n【预留钩子】${chapter.hook}` : ''}）`,
        ].join('\n');
      },
    }
  );
}

export async function summarizeNovelChapter(
  settings: AppSettings,
  novel: NovelProject,
  chapter: NovelChapter
): Promise<{ summary: string; hook: string; usedFallback: boolean }> {
  const res = await callLLM(
    settings,
    [
      {
        role: 'system',
        content: '你是网文剧情记忆管家。请提炼章节核心剧情摘要（100字内）与章末悬念钩子（40字内），返回 JSON：{"summary":"...","hook":"..."}',
      },
      {
        role: 'user',
        content: `小说：《${novel.title}》\n章节：${chapter.title}\n正文：\n${chapter.content.slice(0, 6000)}`,
      },
    ],
    {
      temperature: 0.3,
      maxTokens: 500,
      fallbackContent: () =>
        JSON.stringify({
          summary: `${chapter.title}推进了主线剧情（共 ${countChineseWords(chapter.content)} 字）：${(chapter.outline || chapter.content).slice(0, 80)}`,
          hook: chapter.hook || chapter.content.trim().split('\n').pop()?.slice(0, 40) || '下章悬念待续',
        }),
    }
  );

  const parsed = tryExtractJson<{ summary?: string; hook?: string }>(res.content);
  return {
    summary: parsed?.summary || chapter.outline || chapter.content.slice(0, 90),
    hook: parsed?.hook || chapter.hook || '',
    usedFallback: res.usedFallback,
  };
}

export async function generatePlatformArticleVariant(
  settings: AppSettings,
  options: {
    platform: PlatformId;
    prompt: string;
    project?: ProjectSnapshot | null;
    screenshots?: ArticleScreenshot[];
    baseContent?: string;
    wechatThemeId?: string;
    onChunk?: (chunk: string) => void;
  }
): Promise<{ variant: MediaPlatformVariant; usedFallback: boolean }> {
  const { platform, prompt, project, screenshots = [], baseContent, wechatThemeId = 'editorial-indigo' } = options;
  const meta = PLATFORMS[platform];

  const screenshotContext =
    screenshots.length > 0
      ? screenshots
          .map(
            (s, i) =>
              `- 图${i + 1}：路由 \`${s.route}\`｜标题「${s.label}」｜说明：${s.caption}｜图片Markdown引用：\`![图${i + 1}：${s.label}](${(s.styledPath || s.rawPath).replace(/\\/g, '/')})\``
          )
          .join('\n')
      : '暂无已截取的项目画面（请在合适位置用引用块标出建议配图说明）。';

  const projectContext = project
    ? `【已解析代码项目信息】
- 项目名称：${project.name}
- 来源：${project.repoUrl || project.localPath}
- 技术栈：${project.techStack.join('、') || '通用'}
- 框架类型：${project.framework}
- 启动命令：${project.detectedRunCommand}（端口 ${project.detectedPort}）
- 目录结构：
\`\`\`
${project.treeSummary.slice(0, 1500)}
\`\`\`
- README 摘要：
${project.readmeExcerpt.slice(0, 1500)}
- 核心源码片段：
${project.coreExcerpts
  .slice(0, 3)
  .map((c) => `#### ${c.relativePath}\n\`\`\`${c.language}\n${c.excerpt.slice(0, 800)}\n\`\`\``)
  .join('\n\n')}`
    : '';

  const platformInstruction: Record<PlatformId, string> = {
    csdn: '撰写 CSDN 高质量技术博客：第一行输出 `# 标题`，随后包含 `@[TOC](文章目录)`、背景痛点、架构拆解、核心代码解析、实操截图说明、踩坑总结，并在末尾给出一行 `<!-- TAGS: 标签1,标签2,标签3,标签4 -->`。',
    oschina: '撰写开源中国（OSChina）社区文章：注重开源价值、技术选型对比、项目结构、快速运行步骤与实测界面图文解说，第一行输出 `# 标题`，末尾附 `<!-- TAGS: ... -->`。',
    zhihu: '撰写知乎高赞专栏/回答风格文章：开篇痛点钩子 + 结论先行 + 逻辑分层论证 + 表格对比 + 图文演示 + 克制高级的收尾，第一行 `# 标题`，末尾附 `<!-- TAGS: ... -->`。',
    wechat: '撰写微信公众号爆款推文：亲切有温度、短段呼吸感、金句高亮、图文并茂、结尾设置互动提问，第一行 `# 标题`，末尾附 `<!-- TAGS: ... -->`。',
    xiaohongshu: '撰写小红书爆款图文笔记：第一行 `# 20字以内吸睛爆款标题（含Emoji）`，正文分段紧凑、善用 Emoji 与清单符号、400–750字、结尾带 `#话题标签`，并给出 `<!-- TAGS: ... -->`。',
    douyin: '撰写抖音 60 秒短视频分镜与口播脚本：第一行 `# 短视频爆款标题`，正文按 `### 镜头 1（Xs · 景别）` 拆解黄金前 3 秒钩子、画面/项目演示、口播逐字稿、字幕与结尾互动引导，末尾附 `<!-- TAGS: ... -->`。',
    fanqie: '按番茄小说章节风格撰写，第一行 `# 章节标题`。',
    qidian: '按起点中文网章节风格撰写，第一行 `# 章节标题`。',
  };

  const fallbackMarkdown = (): string => {
    const titleBase = project ? `${project.name} 深度实战解析` : prompt.slice(0, 26) || '全平台干货实战指南';
    const shotMarkdown =
      screenshots.length > 0
        ? `\n\n## 界面实测与图文演示\n\n` +
          screenshots
            .map(
              (s, i) =>
                `### 实测画面 ${i + 1}：${s.label}（\`${s.route}\`）\n\n![图${i + 1}：${s.label}](${(s.styledPath || s.rawPath).replace(/\\/g, '/')})\n\n> **图文解说**：${s.caption || `上图为项目实际运行在 ${s.device} 视口下的 ${s.label} 界面效果，交互层级清晰，开箱即用。`}`
            )
            .join('\n\n')
        : '';

    const stackLine = project?.techStack.length ? project.techStack.join(' + ') : '现代工程架构';
    const codeBlock = project?.coreExcerpts[0]
      ? `\n\n## 核心源码速览（\`${project.coreExcerpts[0].relativePath}\`）\n\n\`\`\`${project.coreExcerpts[0].language}\n${project.coreExcerpts[0].excerpt.slice(0, 600)}\n\`\`\``
      : '';

    if (platform === 'xiaohongshu') {
      return `# 挖到宝了！${titleBase}实测体验✨效率直接起飞\n\n家人们今天分享一个超硬核的实战笔记👇\n\n💡 **主题亮点**：${prompt || project?.framework || '一键跑通全流程'}\n🛠️ **核心技术栈**：${stackLine}\n\n✅ **为什么值得收藏？**\n1. 结构清晰，零门槛上手，少走 80% 弯路\n2. 真实运行实测，不是纸上谈兵\n3. 配套图文拆解，滑动卡片直接抄作业${shotMarkdown ? `\n\n📸 后面几页放了真实运行截图，效果一眼惊艳！` : ''}\n\n评论区告诉我你最关心哪个细节，点赞收藏不迷路！\n#${project?.name || '效率工具'} #技术干货 #自媒体创作 #实战分享\n<!-- TAGS: ${project?.name || '效率工具'},实战干货,技术分享,AI创作 -->`;
    }

    if (platform === 'douyin') {
      const scenes = buildDouyinScriptFromMarkdown(titleBase, baseContent || prompt, screenshots);
      return `# 60秒带你实测：${titleBase}\n\n${scenes
        .map(
          (s) =>
            `### 镜头 ${s.index}（${s.durationSec}s · ${s.shotType}）\n- **画面**：${s.visualCue}\n- **口播**：${s.voiceover}\n- **字幕**：${s.subtitleText}\n- **BGM建议**：${s.bgmHint || '轻快节奏'}`
        )
        .join('\n\n')}\n<!-- TAGS: 效率工具,项目实战,短视频脚本,AI创作 -->`;
    }

    const prefix = platform === 'csdn' ? '@[TOC](文章目录)\n\n' : '';
    const titlePrefix =
      platform === 'csdn'
        ? `【实战深度拆解】${titleBase}`
        : platform === 'oschina'
          ? `开源推荐与源码分析：${titleBase}`
          : platform === 'zhihu'
            ? `深度评测：${titleBase}，为什么这套设计思路值得借鉴？`
            : `${titleBase}：从架构原理到真实运行效果一次讲透`;

    return `# ${titlePrefix}\n\n${prefix}> **摘要**：本文面向 **${meta.name}** 读者，围绕「${prompt || project?.name || '核心主题'}」展开深度拆解${project ? `，结合真实源码（${stackLine}）` : ''}${screenshots.length ? `与 ${screenshots.length} 张项目运行实测截图` : ''}，帮你快速掌握核心思路与落地方法。\n\n## 一、背景与核心痛点\n\n在实际研发与内容落地过程中，我们经常面对结构复杂、上手成本高、缺少直观演示的问题。${prompt || '通过系统化拆解与工程实践，可以大幅降低理解与复用门槛。'}\n\n## 二、架构亮点与核心设计\n\n${
      project
        ? `- **项目定位**：${project.framework}\n- **核心技术栈**：${stackLine}\n- **一键启动方式**：\`${project.detectedRunCommand}\`（默认端口 \`${project.detectedPort}\`）\n- **仓库来源**：${project.repoUrl || project.localPath}`
        : `- **目标明确**：围绕核心场景化繁为简\n- **可复用性强**：模块化拆分，便于持续迭代\n- **图文并茂**：结合实操示例，读完即可直接上手`
    }${codeBlock}${shotMarkdown}\n\n## 三、实践总结与建议\n\n1. 先跑通最小可行闭环，再逐步完善细节与扩展插件。\n2. 结合可视化截图与清晰目录，能显著提升 **${meta.name}** 读者的完读率与收藏率。\n\n> 欢迎在评论区留言交流你的实战心得！（注：当前为离线智能模板生成；在「设置」填入 AI API Key 后即可启用大模型深度定制创作）\n<!-- TAGS: ${(project?.techStack.slice(0, 3) || ['技术实战', '架构设计', '效率工具']).join(',')},${meta.shortName} -->`;
  };

  const res = await callLLM(
    settings,
    [
      {
        role: 'system',
        content: `你是资深技术专栏作家兼全平台自媒体爆款内容主编。目标平台：${meta.name}（${meta.description}）。请务必把提供的真实项目截图用 Markdown 图片语法自然嵌入到对应图文讲解段落中！`,
      },
      {
        role: 'user',
        content: `【创作需求/主题描述】
${prompt}

${projectContext}

【可用项目仿真截图（请自然插入正文并配图文说明）】
${screenshotContext}

${baseContent ? `【参考母稿内容（请基于此改写为最适合 ${meta.name} 的版本）】\n${baseContent.slice(0, 4000)}` : ''}

【输出规范】
${platformInstruction[platform]}`,
      },
    ],
    {
      temperature: 0.78,
      maxTokens: 4096,
      onChunk: options.onChunk,
      fallbackContent: fallbackMarkdown,
    }
  );

  const raw = res.content.trim();
  const tagMatch = raw.match(/<!--\s*TAGS:\s*(.+?)\s*-->/i);
  const tags = tagMatch
    ? tagMatch[1]
        .split(/[,，、\s]+/)
        .map((t) => t.replace(/^#/, '').trim())
        .filter(Boolean)
        .slice(0, 6)
    : project?.techStack.slice(0, 4) || ['效率工具', '实战分享'];

  const cleanedContent = raw.replace(/<!--\s*TAGS:[\s\S]*?-->/gi, '').trim();
  const titleMatch = cleanedContent.match(/^#\s+(.+)$/m);
  const extractedTitle = titleMatch
    ? titleMatch[1].trim()
    : project
      ? `${project.name}：${meta.name}实战解析`
      : prompt.slice(0, 36) || '未命名文章';

  const bodyWithoutH1 = titleMatch
    ? cleanedContent.replace(/^#\s+.+\n+/, '').trim()
    : cleanedContent;

  const summary = bodyWithoutH1
    .replace(/^@\[TOC\].*\n+/m, '')
    .replace(/[#>*`!\[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  const variant: MediaPlatformVariant = {
    platform,
    title: extractedTitle,
    summary,
    tags,
    content: bodyWithoutH1,
    coverImagePath: screenshots[0]?.styledPath || screenshots[0]?.rawPath,
    status: 'ready',
  };

  if (platform === 'wechat') {
    variant.wechatThemeId = wechatThemeId;
    variant.htmlContent = renderMarkdownToWeChatHtml(bodyWithoutH1, wechatThemeId);
  } else if (platform === 'xiaohongshu') {
    variant.xhsSlides = buildXhsSlidesFromMarkdown(extractedTitle, bodyWithoutH1, screenshots);
  } else if (platform === 'douyin') {
    variant.douyinScript = buildDouyinScriptFromMarkdown(extractedTitle, bodyWithoutH1, screenshots);
  }

  return { variant, usedFallback: res.usedFallback };
}
