import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeDashboardBundle, formatDateYmd } from './analytics.js';
import {
  buildDouyinScriptFromMarkdown,
  buildXhsSlidesFromMarkdown,
  countChineseWords,
  renderMarkdownToWeChatHtml,
} from './formatters.js';
import { DEFAULT_AI_PROVIDERS, PLATFORM_LIST } from './platforms.js';
import type {
  AgentWorkerProfile,
  AppSettings,
  ContentScheduleItem,
  DailyActivityMetric,
  DashboardBundle,
  DraftPushRecord,
  MediaArticle,
  NovelProject,
  PlatformAccountState,
  PlatformId,
  PlatformSnapshotMetric,
  ProjectSnapshot,
  SwarmMission,
  VariantPerformanceMetrics,
  WorkspaceOverview,
} from './types.js';

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

export function getDefaultWorkspaceDir(): string {
  return process.env.EASYWRITE_WORKSPACE || path.join(os.homedir(), 'EasyWriteWorkspace');
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 60).trim() || 'untitled';
}

export function createDefaultSettings(workspaceDir = getDefaultWorkspaceDir()): AppSettings {
  return {
    workspaceDir,
    theme: 'light',
    activeProvider: 'deepseek',
    providers: structuredClone(DEFAULT_AI_PROVIDERS),
    wechatApi: {
      appId: '',
      appSecret: '',
      defaultAuthor: 'EasyWrite 创作者',
    },
    customWebhook: {
      enabled: false,
      name: '自定义发布网关',
      endpointUrl: '',
      authHeader: '',
    },
    feishuWebhookUrl: '',
    githubToken: '',
    bridgePort: 18932,
    editorFontSize: 16,
    defaultNovelPlatform: 'fanqie',
  };
}

function createStarterNovel(): NovelProject {
  const now = new Date().toISOString();
  const vol1Id = 'vol_starter_1';
  const vol2Id = 'vol_starter_2';
  const ch1Content = `雨点砸在青石板上，发出密密麻麻的脆响。

陆砚站在城隍庙残破的屋檐下，指尖微微发白。他手里攥着半块发烫的青铜罗盘，盘面上原本模糊的刻痕，此刻正像活过来一般缓缓流转，浮现出一行只有他能看见的淡金小字——

【检测到残缺因果律遗物：听雨铜盘（品阶：天阶残品）】
【可推演未来三息内的一切杀机，每日限三次。】

“呵，陆家逐出来的废脉，居然还敢藏在城西？”

巷口阴影里，三道撑着黑油纸伞的身影缓步逼近。为首的青衫青年嘴角噙着冷笑，正是陆家二房的陆明轩。他腰间佩刀半出鞘，灵气激荡得周围雨幕都向外排开三尺。

“交出你娘留下的玉佩，我让你全尸出城。”陆明轩淡淡道，“否则，今夜暴雨冲刷过后，连城防司都查不到你死在哪个臭水沟里。”

换成昨天，陆砚或许只能转身逃命。

可就在陆明轩话音未落的刹那，掌心青铜罗盘骤然一震！

一幅无比清晰的画面在陆砚脑海中炸开——三息之后，陆明轩并不会直接拔刀，而是左手袖口暗弹三枚淬毒透骨钉，直取他咽喉与双膝！

陆砚呼吸微敛，非但没退，反而迎着雨幕向前踏出半步，将手里那柄锈迹斑斑的柴刀横在身前，声音平静得让陆明轩微微一怔：

“二哥，背后放冷箭的毛病，这么多年怎么还没改？”

话音刚落，三道乌光破雨而至！`;

  return {
    id: 'novel_starter_01',
    title: '青铜纪：我以因果推演长生',
    subtitle: '示范长篇架构（支持番茄快节奏 / 起点宏大世界观自由切换）',
    genre: '东方玄幻 · 智斗升级',
    targetPlatform: 'fanqie',
    blurb:
      '被家族逐出宗门的废脉少年陆砚，在暴雨夜觉醒一枚可推演因果的青铜罗盘。每一次抉择都能洞见三息之后的杀机与机缘，自此从微末巷陌起势，撬动九洲世家与仙门旧律。',
    tags: ['玄幻', '因果推演', '智斗', '升级流', '金手指'],
    coreConflict: '凡尘世家垄断修行命脉与上古因果律失衡之间的博弈；主角以弱胜强，揭开青铜纪元覆灭真相。',
    goldenThreeChaptersPlan:
      '第1章：暴雨退婚/逐出家族后遭遇截杀，觉醒青铜罗盘预知毒针反杀；第2章：凭借罗盘在鬼市捡漏残缺古符并反制追兵；第3章：于青云书院外门大比当众破局，拿回母亲遗物并立下强敌悬念。',
    worldRules: [
      {
        id: 'wr_1',
        category: 'power',
        title: '九境修行体系',
        content:
          '淬体 → 纳气 → 筑基 → 灵海 → 金丹 → 元神 → 洞虚 → 问鼎 → 劫仙。每境分初、中、后、圆满四阶，跨阶作战必须依赖底牌或信息差。',
        importance: 'core',
      },
      {
        id: 'wr_2',
        category: 'taboo',
        title: '青铜罗盘因果代价铁律',
        content:
          '每次强行推演高境界人物的因果，都会消耗寿元或引来“因果反噬”；不可无代价全知全能，确保智斗张力。',
        importance: 'core',
      },
      {
        id: 'wr_3',
        category: 'geography',
        title: '大渊王朝与九洲格局',
        content:
          '故事开篇位于大渊南疆“临安府”，往上依次为江南道、神都洛京、东海蓬莱仙域及北境荒原。',
        importance: 'normal',
      },
      {
        id: 'wr_4',
        category: 'faction',
        title: '三大核心势力',
        content: '皇室镇妖司（秩序）、青云书院（清流学术）、黑水商盟（地下鬼市与情报网络）。',
        importance: 'normal',
      },
    ],
    characters: [
      {
        id: 'char_1',
        name: '陆砚',
        aliases: ['阿砚', '青铜客'],
        role: 'protagonist',
        realmOrIdentity: '纳气一层（伪废脉）',
        personality: '冷静隐忍、极其务实、绝不圣母，但重情义有底线',
        motivation: '查清生母失踪真相，打破血脉阶层枷锁',
        goldenFinger: '听雨青铜罗盘：推演三息杀机、鉴宝辨伪、推演功法破绽',
        speechStyle: '言简意赅，反击时喜欢直戳对手软肋',
        relations: '陆家旁支弃子；与陆明轩有死仇；后续结识镇妖司女捕头沈清霜',
        status: '刚在临安府城西暴雨夜激活罗盘',
      },
      {
        id: 'char_2',
        name: '沈清霜',
        aliases: ['沈捕头'],
        role: 'deuteragonist',
        realmOrIdentity: '临安府镇妖司银牌捕头 · 筑基中期',
        personality: '外冷内热、断案如神、嫉恶如仇',
        motivation: '追查临安府近三年频发的修士失踪案',
        goldenFinger: '玄冰剑意与镇妖司密档权限',
        speechStyle: '干脆利落，习惯用反问试探人心',
        relations: '因城西血案注意到陆砚，从怀疑转为暗中合作',
        status: '正在巡查临安府城西异动',
      },
      {
        id: 'char_3',
        name: '陆明轩',
        aliases: ['陆二少'],
        role: 'antagonist',
        realmOrIdentity: '陆家二房嫡子 · 纳气七层',
        personality: '表面温润如玉，实则阴狠多疑',
        motivation: '夺取陆砚生母遗留玉佩，换取进入青云书院内门的推荐信',
        goldenFinger: '家族供给的二阶灵器与淬毒暗器',
        speechStyle: '语气居高临下，习惯先礼后兵再下死手',
        relations: '陆砚堂兄，第一卷前期核心压迫源',
        status: '带人于城隍庙外截杀陆砚',
      },
    ],
    foreshadowings: [
      {
        id: 'fs_1',
        title: '陆砚生母遗留的残缺白玉佩',
        detail: '陆家二房不惜灭口也要抢夺，玉佩内侧刻有与青铜罗盘同源的古篆。',
        plantedChapterTitle: '第1章 暴雨城隍庙，三息窥杀机',
        plannedPayoff: '第一卷末揭示其为开启“青铜秘境”的钥匙之一',
        status: 'open',
      },
      {
        id: 'fs_2',
        title: '临安府修士频频失踪案',
        detail: '镇妖司暗中调查的失踪者都曾接触过黑水商盟流出的古铜片。',
        plantedChapterTitle: '第2章 鬼市捡漏与银牌捕头',
        plannedPayoff: '串联起大渊皇室与上古遗族的幕后阴谋',
        status: 'open',
      },
    ],
    volumes: [
      {
        id: vol1Id,
        order: 1,
        title: '第一卷：临安微末起风云',
        summary: '主角觉醒青铜罗盘，反杀二房追兵，借鬼市与镇妖司借势崛起，揭开临安府暗流。',
        arcGoal: '突破筑基，清算陆家旧账，拿到前往神都的入场券',
      },
      {
        id: vol2Id,
        order: 2,
        title: '第二卷：青云论道动京华',
        summary: '入青云书院，破各方天骄算计，初探青铜秘境核心秘密。',
        arcGoal: '扬名大渊，正式触碰上古因果律真相',
      },
    ],
    chapters: [
      {
        id: 'ch_starter_1',
        volumeId: vol1Id,
        order: 1,
        title: '第1章 暴雨城隍庙，三息窥杀机',
        outline:
          '暴雨夜陆砚被陆家逐出，遭堂兄陆明轩带人截杀索要母亲玉佩。危机时刻掌心青铜罗盘觉醒，提前三息洞见淬毒暗器轨迹，展开绝地反击。',
        targetWords: 2200,
        wordCount: countChineseWords(ch1Content),
        content: ch1Content,
        summary: '陆砚于城隍庙雨夜觉醒青铜罗盘，识破陆明轩暗箭偷袭，双方冲突正式爆发。',
        hook: '三道淬毒乌光破雨而至，陆砚如何以废脉之躯借三息预知反杀纳气七层？',
        pacingTag: '小高潮',
        featuredCharacterIds: ['char_1', 'char_3'],
        status: 'draft',
        updatedAt: now,
        syncedPlatforms: {},
      },
      {
        id: 'ch_starter_2',
        volumeId: vol1Id,
        order: 2,
        title: '第2章 鬼市捡漏与银牌捕头',
        outline:
          '陆砚利用地形与罗盘推演反制追兵后，连夜潜入临安黑水鬼市典当战利品，意外发现一枚隐含因果波动的残符，并与暗中查案的镇妖司沈清霜迎面撞上。',
        targetWords: 2200,
        wordCount: 0,
        content: '',
        summary: '',
        hook: '沈清霜一眼认出陆砚衣角残留的陆家暗器毒粉，拔剑拦住去路。',
        pacingTag: '推进',
        featuredCharacterIds: ['char_1', 'char_2'],
        status: 'outline',
        updatedAt: now,
        syncedPlatforms: {},
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function createStarterArticle(): MediaArticle {
  const now = new Date().toISOString();
  const baseMd = `# 从零打造 AI 驱动的跨平台创作引擎：架构拆解与实战总结

> 写代码只要半天，写宣传文章、截高清图、给 6 个平台分别排版却要折腾一整天？这篇文章带你拆解如何用「工程化思维」一次性打通项目分析、仿真截图与多平台草稿分发。

## 一、为什么传统写作流效率极低？

很多开发者与自媒体创作者每天都在重复三件机械劳动：

1. **信息割裂**：刚写完一个 GitHub 开源项目，写文章时还得反复切窗口翻目录、贴代码、画架构图。
2. **配图耗时**：启动本地服务、手动调窗口比例、截屏、再拖进修图软件加圆角和阴影。
3. **重复排版**：同一篇干货，CSDN 要目录和 SEO 标签，公众号要 inline CSS 主题，小红书要 3:4 轮播卡片，抖音要口播分镜。

## 二、核心架构设计：一源多态 + 自动化仿真截图

核心思路非常清晰——将**知识源（代码仓库 / 创意灵感）**与**平台交付形态**彻底解耦：

\`\`\`typescript
interface CreationPipeline {
  source: 'github' | 'local-project' | 'prompt';
  captureRoutes: string[];        // 自动运行项目并按路由巡航截图
  targets: PlatformId[];          // CSDN / 开源中国 / 知乎 / 公众号 / 小红书 / 抖音
  deliveryMode: 'draft-only';     // 仅存草稿箱，人工复核后一键发布
}
\`\`\`

### 关键技术亮点

- **本地项目沙箱探测**：自动解析 \`package.json\` / \`pyproject.toml\` 启动命令并监听端口就绪。
- **Chromium 仿真视口截图**：支持桌面端与 iPhone 移动端一键切换，自动套用 macOS 精致窗口边框。
- **安全合规的草稿箱同步**：独立持久化登录会话，绝不绕过平台风控，写完自动落入各平台草稿箱。

## 三、多平台内容差异化策略对照

| 平台 | 核心受众 | 最佳篇幅 | 视觉与格式重点 |
| :--- | :--- | :--- | :--- |
| CSDN / 开源中国 | 开发者 / 架构师 | 2000–4000 字 | 目录、代码块、架构图、运行实测图 |
| 知乎 | 深度阅读用户 | 1500–3000 字 | 痛点切入、结论先行、对比评测表 |
| 微信公众号 | 订阅粉丝 | 1500–2500 字 | 舒适排版主题、手机阅读呼吸感 |
| 小红书 | 轻阅读/效率党 | 300–700 字 | 爆款标题 + 3:4 轮播图文卡片 |
| 抖音 | 短视频观众 | 45–75 秒口播 | 黄金前 3 秒钩子 + 分镜脚本 |

## 四、结语

工具的意义不是替代思考，而是把创作者从繁琐的排版、搬运和重复截图里彻底解放出来。欢迎在评论区分享你平时多平台发文最头疼的环节！`;

  const xhsSlides = buildXhsSlidesFromMarkdown('一套工具打通 6 大自媒体平台 + 自动跑项目截图！', baseMd, []);
  const douyinScript = buildDouyinScriptFromMarkdown('写完代码自动生成多平台图文和实测截图', baseMd, []);

  return {
    id: 'article_starter_01',
    title: '从零打造 AI 驱动的跨平台创作引擎：架构拆解与实战总结',
    sourceType: 'prompt',
    sourceRef: '示范多平台图文草稿',
    prompt: '介绍如何使用工程化思维打通项目源码解析、仿真截图与 CSDN/知乎/开源中国/公众号/小红书/抖音 一稿多发',
    screenshots: [],
    baseContent: baseMd,
    variants: {
      csdn: {
        platform: 'csdn',
        title: '【架构实战】从零打造 AI 跨平台创作与自动仿真截图引擎（附完整架构设计）',
        summary: '拆解如何结合 GitHub 项目解析、Chromium 自动截图美化与多平台草稿箱同步，将技术写作效率提升 5 倍。',
        tags: ['Electron', 'AI写作', '效率工具', '架构设计', '开源实战'],
        content: `@[TOC](文章目录)\n\n${baseMd}`,
        status: 'ready',
      },
      oschina: {
        platform: 'oschina',
        title: '开源实践：如何把 GitHub 项目一键变成多平台图文教程与实测截图？',
        summary: '面向开源作者的自动化文档与社区宣发工程方案。',
        tags: ['开源工具', '自动化', 'TypeScript', '开发者效率'],
        content: baseMd,
        status: 'ready',
      },
      zhihu: {
        platform: 'zhihu',
        title: '为什么越来越多技术博主开始用「一源多态」工作流写文章？这套自动化方案值得一看',
        summary: '深度复盘自媒体与技术专栏创作者的内容生产瓶颈与自动化破局思路。',
        tags: ['效率工具', '自媒体写作', 'AI 应用', '软件工程'],
        content: baseMd,
        status: 'ready',
      },
      wechat: {
        platform: 'wechat',
        title: '写完代码还要写 6 个平台的文章？我做了一套自动截图+排版+存草稿工作台',
        summary: '告别机械复制粘贴，把时间还给真正有价值的深度思考。',
        tags: ['效率神器', 'AI创作', '独立开发'],
        content: baseMd,
        wechatThemeId: 'editorial-indigo',
        htmlContent: renderMarkdownToWeChatHtml(baseMd, 'editorial-indigo'),
        status: 'ready',
      },
      xiaohongshu: {
        platform: 'xiaohongshu',
        title: '救命！写完项目一键生成6大平台草稿+高颜值截图✨效率封神',
        summary: '自媒体人和程序员狂喜的跨平台写作工作台',
        tags: ['效率工具', 'AI写作', '自媒体干货', '程序员日常', '独立开发'],
        content:
          '姐妹们/开发者朋友们谁懂啊！！以前写完一个项目，光给公众号排版、给小红书做封面、给CSDN截演示图就要掉半天头发😭\n\n现在直接一套工作流打通👇\n✅ 导入 GitHub 或输入一句话，自动梳理结构\n✅ 一键跑起项目自动仿真截图，还自带 macOS 高级窗口框\n✅ CSDN / 知乎 / 开源中国 / 公众号 / 小红书 / 抖音 同步生成不同风格\n✅ 直接落入各平台草稿箱，自己检查完点发布就行！\n\n滑动看后面几张卡片，整理了超清晰的实战对照表～\n#效率工具 #AI写作 #自媒体干货 #独立开发 #程序员日常',
        xhsSlides,
        status: 'ready',
      },
      douyin: {
        platform: 'douyin',
        title: '60秒看懂：怎么让AI读完你的代码，自动跑项目截图并写好全平台草稿',
        summary: '快节奏效率展示短视频分镜脚本',
        tags: ['AI工具', '程序员', '自媒体运营', '效率翻倍'],
        content: douyinScript
          .map(
            (s) =>
              `### 镜头 ${s.index}（${s.durationSec}s · ${s.shotType}）\n- **画面**：${s.visualCue}\n- **口播**：${s.voiceover}\n- **字幕**：${s.subtitleText}`
          )
          .join('\n\n'),
        douyinScript,
        status: 'ready',
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

export class WorkspaceStorage {
  public workspaceDir: string;

  constructor(workspaceDir?: string) {
    this.workspaceDir = workspaceDir || getDefaultWorkspaceDir();
    this.init();
  }

  public init(): void {
    ensureDir(this.workspaceDir);
    ensureDir(path.join(this.workspaceDir, 'novels'));
    ensureDir(path.join(this.workspaceDir, 'articles'));
    ensureDir(path.join(this.workspaceDir, 'projects'));
    ensureDir(path.join(this.workspaceDir, 'repos'));
    ensureDir(path.join(this.workspaceDir, 'screenshots'));
    ensureDir(path.join(this.workspaceDir, 'exports'));

    const settingsPath = this.getSettingsPath();
    if (!fs.existsSync(settingsPath)) {
      writeJsonAtomic(settingsPath, createDefaultSettings(this.workspaceDir));
    }

    const accountsPath = this.getAccountsPath();
    if (!fs.existsSync(accountsPath)) {
      const defaults: PlatformAccountState[] = PLATFORM_LIST.map((p) => ({
        platform: p.id,
        status: 'disconnected',
        mode: p.supportsApi ? 'official_api' : 'browser_session',
        note: p.draftBehaviorHint,
      }));
      writeJsonAtomic(accountsPath, defaults);
    }

    // Seed starter examples only if workspace has never been initialized
    const metaPath = path.join(this.workspaceDir, '.easywrite-meta.json');
    if (!fs.existsSync(metaPath)) {
      this.saveNovel(createStarterNovel());
      this.saveArticle(createStarterArticle());
      writeJsonAtomic(metaPath, {
        version: '1.0.0',
        seededAt: new Date().toISOString(),
      });
    }
  }

  public switchWorkspace(newDir: string): void {
    this.workspaceDir = path.resolve(newDir);
    this.init();
  }

  private getSettingsPath(): string {
    return path.join(this.workspaceDir, 'settings.json');
  }

  private getAccountsPath(): string {
    return path.join(this.workspaceDir, 'accounts.json');
  }

  private getPushHistoryPath(): string {
    return path.join(this.workspaceDir, 'push-history.json');
  }

  public getScreenshotsDir(bucket = 'general'): string {
    const dir = path.join(this.workspaceDir, 'screenshots', sanitizeFileName(bucket));
    ensureDir(dir);
    return dir;
  }

  public getReposDir(): string {
    const dir = path.join(this.workspaceDir, 'repos');
    ensureDir(dir);
    return dir;
  }

  public getExportsDir(): string {
    const dir = path.join(this.workspaceDir, 'exports');
    ensureDir(dir);
    return dir;
  }

  // ===== Settings =====
  public getSettings(): AppSettings {
    const defaults = createDefaultSettings(this.workspaceDir);
    const saved = readJsonSafe<Partial<AppSettings>>(this.getSettingsPath(), {});
    return {
      ...defaults,
      ...saved,
      workspaceDir: this.workspaceDir,
      providers: {
        ...defaults.providers,
        ...(saved.providers || {}),
      },
      wechatApi: {
        ...defaults.wechatApi,
        ...(saved.wechatApi || {}),
      },
      customWebhook: {
        ...defaults.customWebhook,
        ...(saved.customWebhook || {}),
      },
    };
  }

  public saveSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const next: AppSettings = {
      ...current,
      ...patch,
      providers: patch.providers ? { ...current.providers, ...patch.providers } : current.providers,
      wechatApi: patch.wechatApi ? { ...current.wechatApi, ...patch.wechatApi } : current.wechatApi,
      customWebhook: patch.customWebhook
        ? { ...current.customWebhook, ...patch.customWebhook }
        : current.customWebhook,
    };
    writeJsonAtomic(this.getSettingsPath(), next);
    return next;
  }

  // ===== Novels =====
  public listNovels(): NovelProject[] {
    const dir = path.join(this.workspaceDir, 'novels');
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const novels: NovelProject[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const file = path.join(dir, entry.name, 'novel.json');
      const novel = readJsonSafe<NovelProject | null>(file, null);
      if (novel) novels.push(novel);
    }
    return novels.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  public getNovel(id: string): NovelProject | null {
    const file = path.join(this.workspaceDir, 'novels', sanitizeFileName(id), 'novel.json');
    return readJsonSafe<NovelProject | null>(file, null);
  }

  public saveNovel(novel: NovelProject): NovelProject {
    const updated: NovelProject = {
      ...novel,
      updatedAt: new Date().toISOString(),
      chapters: novel.chapters.map((ch) => ({
        ...ch,
        wordCount: countChineseWords(ch.content || ''),
      })),
    };
    const novelDir = path.join(this.workspaceDir, 'novels', sanitizeFileName(updated.id));
    ensureDir(novelDir);
    writeJsonAtomic(path.join(novelDir, 'novel.json'), updated);

    // Sync human-readable Markdown chapters for easy external backup / Git versioning
    const chaptersDir = path.join(novelDir, 'chapters');
    ensureDir(chaptersDir);
    for (const ch of updated.chapters) {
      const num = String(ch.order).padStart(3, '0');
      const fileName = `${num}_${sanitizeFileName(ch.title)}.md`;
      const md = `# ${ch.title}\n\n> 细纲：${ch.outline || '无'}\n\n${ch.content || ''}\n`;
      fs.writeFileSync(path.join(chaptersDir, fileName), md, 'utf8');
    }

    return updated;
  }

  public deleteNovel(id: string): boolean {
    const novelDir = path.join(this.workspaceDir, 'novels', sanitizeFileName(id));
    if (!fs.existsSync(novelDir)) return false;
    fs.rmSync(novelDir, { recursive: true, force: true });
    return true;
  }

  public exportNovelToTxt(id: string): { filePath: string; totalWords: number } {
    const novel = this.getNovel(id);
    if (!novel) throw new Error(`未找到小说项目：${id}`);
    const lines: string[] = [
      `《${novel.title}》`,
      novel.subtitle ? `副标题：${novel.subtitle}` : '',
      `简介：${novel.blurb}`,
      '='.repeat(48),
      '',
    ];
    let totalWords = 0;
    const sortedVolumes = [...novel.volumes].sort((a, b) => a.order - b.order);
    for (const vol of sortedVolumes) {
      lines.push(`\n${vol.title}\n${'-'.repeat(32)}\n`);
      const volChapters = novel.chapters
        .filter((c) => c.volumeId === vol.id)
        .sort((a, b) => a.order - b.order);
      for (const ch of volChapters) {
        totalWords += ch.wordCount;
        lines.push(`${ch.title}\n\n${ch.content || '（本章暂未成稿）'}\n\n`);
      }
    }
    const filePath = path.join(this.getExportsDir(), `${sanitizeFileName(novel.title)}.txt`);
    fs.writeFileSync(filePath, lines.filter(Boolean).join('\n'), 'utf8');
    return { filePath, totalWords };
  }

  // ===== Media Articles =====
  public listArticles(): MediaArticle[] {
    const dir = path.join(this.workspaceDir, 'articles');
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const list: MediaArticle[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const article = readJsonSafe<MediaArticle | null>(
        path.join(dir, entry.name, 'article.json'),
        null
      );
      if (article) list.push(article);
    }
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  public getArticle(id: string): MediaArticle | null {
    const file = path.join(this.workspaceDir, 'articles', sanitizeFileName(id), 'article.json');
    return readJsonSafe<MediaArticle | null>(file, null);
  }

  public saveArticle(article: MediaArticle): MediaArticle {
    const prev = this.getArticle(article.id);
    const updated: MediaArticle = {
      ...article,
      updatedAt: new Date().toISOString(),
    };
    const dir = path.join(this.workspaceDir, 'articles', sanitizeFileName(updated.id));
    ensureDir(dir);
    writeJsonAtomic(path.join(dir, 'article.json'), updated);

    // Sync readable platform files & record real local writing word delta
    for (const [platform, variant] of Object.entries(updated.variants)) {
      if (!variant) continue;
      fs.writeFileSync(
        path.join(dir, `${platform}.md`),
        `# ${variant.title}\n\n${variant.content}\n`,
        'utf8'
      );
      if (platform === 'wechat' && variant.htmlContent) {
        fs.writeFileSync(path.join(dir, 'wechat.html'), variant.htmlContent, 'utf8');
      }
      const prevLen = countChineseWords(prev?.variants[platform as PlatformId]?.content || '');
      const nextLen = countChineseWords(variant.content || '');
      if (nextLen > prevLen) {
        this.recordDailyActivity(platform as PlatformId, { wordsDelta: nextLen - prevLen });
      }
    }

    return updated;
  }

  public deleteArticle(id: string): boolean {
    const dir = path.join(this.workspaceDir, 'articles', sanitizeFileName(id));
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  }

  // ===== Project Snapshots =====
  public listProjects(): ProjectSnapshot[] {
    const dir = path.join(this.workspaceDir, 'projects');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJsonSafe<ProjectSnapshot | null>(path.join(dir, f), null))
      .filter((p): p is ProjectSnapshot => Boolean(p))
      .sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt));
  }

  public getProject(id: string): ProjectSnapshot | null {
    return readJsonSafe<ProjectSnapshot | null>(
      path.join(this.workspaceDir, 'projects', `${sanitizeFileName(id)}.json`),
      null
    );
  }

  public saveProject(snapshot: ProjectSnapshot): ProjectSnapshot {
    writeJsonAtomic(
      path.join(this.workspaceDir, 'projects', `${sanitizeFileName(snapshot.id)}.json`),
      snapshot
    );
    return snapshot;
  }

  public deleteProject(id: string): boolean {
    const file = path.join(this.workspaceDir, 'projects', `${sanitizeFileName(id)}.json`);
    if (!fs.existsSync(file)) return false;
    fs.unlinkSync(file);
    return true;
  }

  // ===== Platform Accounts & Push Records =====
  public listAccounts(): PlatformAccountState[] {
    const saved = readJsonSafe<PlatformAccountState[]>(this.getAccountsPath(), []);
    const map = new Map(saved.map((a) => [a.platform, a]));
    const settings = this.getSettings();
    return PLATFORM_LIST.map((meta) => {
      const existing = map.get(meta.id) ?? {
        platform: meta.id,
        status: 'disconnected' as const,
        mode: meta.supportsApi ? ('official_api' as const) : ('browser_session' as const),
        note: meta.draftBehaviorHint,
      };
      if (meta.id === 'wechat' && settings.wechatApi.appId && settings.wechatApi.appSecret) {
        return {
          ...existing,
          status: existing.status === 'connected' ? 'connected' : 'api_configured',
          mode: 'official_api',
          note: '已配置微信公众号官方草稿箱 API（AppID/AppSecret）',
        };
      }
      return existing;
    });
  }

  public updateAccount(platform: PlatformId, patch: Partial<PlatformAccountState>): PlatformAccountState[] {
    const all = this.listAccounts();
    const next = all.map((a) =>
      a.platform === platform
        ? {
            ...a,
            ...patch,
            lastCheckedAt: new Date().toISOString(),
          }
        : a
    );
    writeJsonAtomic(this.getAccountsPath(), next);
    return next;
  }

  public listPushRecords(): DraftPushRecord[] {
    return readJsonSafe<DraftPushRecord[]>(this.getPushHistoryPath(), []).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  public appendPushRecord(record: DraftPushRecord): DraftPushRecord {
    const list = this.listPushRecords();
    const next = [record, ...list.filter((r) => r.id !== record.id)].slice(0, 120);
    writeJsonAtomic(this.getPushHistoryPath(), next);
    return record;
  }

  /**
   * 推送草稿后自动将内容归档/同步回软件本地草稿库，并写入平台同步状态与草稿箱链接
   */
  public recordDraftSync(params: {
    targetType: 'novel_chapter' | 'media_article';
    targetId: string;
    subId?: string;
    platform: PlatformId;
    title: string;
    content: string;
    htmlContent?: string;
    summary?: string;
    tags?: string[];
    coverImagePath?: string;
    status: DraftPushRecord['status'];
    draftUrl?: string;
    message: string;
  }): { archivedId: string; targetType: 'novel_chapter' | 'media_article' } {
    const now = new Date().toISOString();

    if (params.targetType === 'novel_chapter') {
      const novel = this.getNovel(params.targetId);
      if (novel && (params.platform === 'fanqie' || params.platform === 'qidian')) {
        const nextChapters = novel.chapters.map((ch) => {
          if (ch.id !== params.subId) return ch;
          return {
            ...ch,
            title: params.title || ch.title,
            content: params.content || ch.content,
            status: params.status === 'success' ? ('synced' as const) : ch.status,
            updatedAt: now,
            syncedPlatforms: {
              ...ch.syncedPlatforms,
              [params.platform]: {
                syncedAt: now,
                draftUrl: params.draftUrl,
              },
            },
          };
        });
        this.saveNovel({ ...novel, chapters: nextChapters });
      }
      if (params.status === 'success') {
        this.recordDailyActivity(params.platform, {
          draftsDelta: 1,
          wordsDelta: countChineseWords(params.content || ''),
          milestoneLabel: params.title.slice(0, 12),
        });
      }
      return { archivedId: params.targetId, targetType: 'novel_chapter' };
    }

    // media_article: update existing article OR auto-create archive if pushed directly via CLI/API
    let article = this.getArticle(params.targetId);
    if (!article) {
      const newId =
        params.targetId && params.targetId !== 'cli' ? params.targetId : generateId('art');
      article = {
        id: newId,
        title: params.title || '未命名草稿',
        sourceType: 'prompt',
        sourceRef: '草稿同步自动归档',
        prompt: params.summary || params.title || '',
        screenshots: [],
        baseContent: params.content,
        variants: {},
        createdAt: now,
        updatedAt: now,
      };
    }

    const existingVariant = article.variants[params.platform];
    const nextVariant = {
      ...(existingVariant || {
        platform: params.platform,
        title: params.title,
        summary: params.summary || '',
        tags: params.tags || [],
        content: params.content,
        status: 'draft' as const,
      }),
      title: params.title || existingVariant?.title || article.title,
      summary: params.summary ?? existingVariant?.summary ?? '',
      tags: params.tags && params.tags.length > 0 ? params.tags : existingVariant?.tags || [],
      content: params.content || existingVariant?.content || article.baseContent,
      htmlContent: params.htmlContent ?? existingVariant?.htmlContent,
      coverImagePath: params.coverImagePath ?? existingVariant?.coverImagePath,
      status: params.status === 'success' ? ('synced' as const) : ('ready' as const),
      lastSyncedAt: now,
      lastSyncUrl: params.draftUrl,
      lastSyncMessage: params.message,
    };

    const saved = this.saveArticle({
      ...article,
      title: article.title || params.title,
      baseContent: article.baseContent || params.content,
      variants: {
        ...article.variants,
        [params.platform]: nextVariant,
      },
    });
    if (params.status === 'success') {
      this.recordDailyActivity(params.platform, {
        draftsDelta: 1,
        wordsDelta: countChineseWords(params.content || ''),
        milestoneLabel: params.title.slice(0, 12),
      });
    }
    return { archivedId: saved.id, targetType: 'media_article' };
  }

  // ===== Schedules (分发日历) =====
  private getSchedulesPath(): string {
    return path.join(this.workspaceDir, 'schedules.json');
  }

  private getDailyMetricsPath(): string {
    return path.join(this.workspaceDir, 'daily-metrics.json');
  }

  private getPlatformStatsPath(): string {
    return path.join(this.workspaceDir, 'platform-stats.json');
  }

  private getAgentProfilesPath(): string {
    return path.join(this.workspaceDir, 'agent-profiles.json');
  }

  private getSwarmMissionsPath(): string {
    return path.join(this.workspaceDir, 'agent-missions.json');
  }

  private isLegacyDemoPlatformStats(list: PlatformSnapshotMetric[]): boolean {
    if (!Array.isArray(list) || list.length === 0) return false;
    const hasExplicitSource = list.some((s) => Boolean(s.dataSource));
    if (hasExplicitSource) return false;
    const byId = new Map(list.map((s) => [s.platform, s]));
    return (
      byId.get('csdn')?.followers === 4820 &&
      byId.get('zhihu')?.followers === 3640 &&
      byId.get('xiaohongshu')?.followers === 6150
    );
  }

  private isLegacyDemoDailyMetrics(list: DailyActivityMetric[]): boolean {
    if (!Array.isArray(list) || list.length === 0) return false;
    const labels = new Set(list.map((d) => d.milestoneLabel).filter(Boolean));
    return labels.has('AI 创作引擎首篇') && labels.has('青铜纪第1章') && labels.has('多平台同步上线');
  }

  private isLegacyDemoSchedules(list: ContentScheduleItem[]): boolean {
    if (!Array.isArray(list) || list.length === 0) return false;
    return list.every((s) => s.id === 'sch_starter_1' || s.id === 'sch_starter_2' || s.id === 'sch_starter_3');
  }

  /**
   * 严格 100% 真实数据初始化：
   * - 不再写入任何虚假粉丝/曝光/排期占位数字；
   * - 若检测到旧版 v1.3.0 遗留的未修改示例数据，自动清理为干净的真实状态。
   */
  private ensureAnalyticsFiles(): void {
    const emptyStats: PlatformSnapshotMetric[] = PLATFORM_LIST.map((p) => ({
      platform: p.id,
      followers: 0,
      followersDeltaToday: 0,
      followersDelta7d: 0,
      totalViews: 0,
      engagementRatePct: 0,
      updatedAt: '',
      dataSource: 'none',
    }));

    if (!fs.existsSync(this.getPlatformStatsPath())) {
      writeJsonAtomic(this.getPlatformStatsPath(), emptyStats);
    } else {
      const existing = readJsonSafe<PlatformSnapshotMetric[]>(this.getPlatformStatsPath(), []);
      if (this.isLegacyDemoPlatformStats(existing)) {
        writeJsonAtomic(this.getPlatformStatsPath(), emptyStats);
      }
    }

    if (!fs.existsSync(this.getDailyMetricsPath())) {
      writeJsonAtomic(this.getDailyMetricsPath(), []);
    } else {
      const existing = readJsonSafe<DailyActivityMetric[]>(this.getDailyMetricsPath(), []);
      if (this.isLegacyDemoDailyMetrics(existing)) {
        writeJsonAtomic(this.getDailyMetricsPath(), []);
      }
    }

    if (!fs.existsSync(this.getSchedulesPath())) {
      writeJsonAtomic(this.getSchedulesPath(), []);
    } else {
      const existing = readJsonSafe<ContentScheduleItem[]>(this.getSchedulesPath(), []);
      if (this.isLegacyDemoSchedules(existing)) {
        writeJsonAtomic(this.getSchedulesPath(), []);
      }
    }
  }

  public resetPlatformStats(): PlatformSnapshotMetric[] {
    const emptyStats: PlatformSnapshotMetric[] = PLATFORM_LIST.map((p) => ({
      platform: p.id,
      followers: 0,
      followersDeltaToday: 0,
      followersDelta7d: 0,
      totalViews: 0,
      engagementRatePct: 0,
      updatedAt: '',
      dataSource: 'none',
    }));
    writeJsonAtomic(this.getPlatformStatsPath(), emptyStats);
    return emptyStats;
  }

  public listSchedules(): ContentScheduleItem[] {
    this.ensureAnalyticsFiles();
    return readJsonSafe<ContentScheduleItem[]>(this.getSchedulesPath(), []).sort((a, b) =>
      b.scheduledAt.localeCompare(a.scheduledAt)
    );
  }

  public saveSchedule(item: ContentScheduleItem): ContentScheduleItem {
    this.ensureAnalyticsFiles();
    const list = this.listSchedules();
    const nextItem: ContentScheduleItem = {
      ...item,
      id: item.id || generateId('sch'),
      updatedAt: new Date().toISOString(),
      createdAt: item.createdAt || new Date().toISOString(),
    };
    const next = [nextItem, ...list.filter((s) => s.id !== nextItem.id)];
    writeJsonAtomic(this.getSchedulesPath(), next);
    return nextItem;
  }

  public deleteSchedule(id: string): boolean {
    const list = this.listSchedules();
    const filtered = list.filter((s) => s.id !== id);
    if (filtered.length === list.length) return false;
    writeJsonAtomic(this.getSchedulesPath(), filtered);
    return true;
  }

  public listDailyMetrics(): DailyActivityMetric[] {
    this.ensureAnalyticsFiles();
    return readJsonSafe<DailyActivityMetric[]>(this.getDailyMetricsPath(), []);
  }

  public recordDailyActivity(
    platform: PlatformId,
    delta: {
      wordsDelta?: number;
      draftsDelta?: number;
      viewsDelta?: number;
      followersDelta?: number;
      milestoneLabel?: string;
    }
  ): DailyActivityMetric {
    this.ensureAnalyticsFiles();
    const today = formatDateYmd(new Date());
    const list = this.listDailyMetrics();
    let row = list.find((d) => d.date === today);
    if (!row) {
      row = {
        date: today,
        wordsByPlatform: {},
        draftsByPlatform: {},
        viewsByPlatform: {},
        followersDeltaByPlatform: {},
      };
      list.push(row);
    }
    if (delta.wordsDelta) {
      row.wordsByPlatform[platform] = (row.wordsByPlatform[platform] || 0) + delta.wordsDelta;
    }
    if (delta.draftsDelta) {
      row.draftsByPlatform[platform] = (row.draftsByPlatform[platform] || 0) + delta.draftsDelta;
    }
    if (delta.viewsDelta) {
      row.viewsByPlatform[platform] = (row.viewsByPlatform[platform] || 0) + delta.viewsDelta;
    }
    if (delta.followersDelta) {
      row.followersDeltaByPlatform[platform] =
        (row.followersDeltaByPlatform[platform] || 0) + delta.followersDelta;
    }
    if (delta.milestoneLabel) {
      row.milestoneLabel = delta.milestoneLabel;
    }
    writeJsonAtomic(this.getDailyMetricsPath(), list.slice(-60));
    return row;
  }

  public listPlatformStats(): PlatformSnapshotMetric[] {
    this.ensureAnalyticsFiles();
    return readJsonSafe<PlatformSnapshotMetric[]>(this.getPlatformStatsPath(), []);
  }

  public updatePlatformStats(
    platform: PlatformId,
    patch: Partial<Omit<PlatformSnapshotMetric, 'platform'>>
  ): PlatformSnapshotMetric[] {
    this.ensureAnalyticsFiles();
    const list = this.listPlatformStats();
    const now = new Date().toISOString();
    const prev = list.find((p) => p.platform === platform);

    // If caller provides a new real follower total without explicit delta, compute delta vs previous real snapshot
    let computedDeltaToday = patch.followersDeltaToday;
    if (
      computedDeltaToday === undefined &&
      typeof patch.followers === 'number' &&
      prev &&
      prev.dataSource &&
      prev.dataSource !== 'none'
    ) {
      const diff = patch.followers - prev.followers;
      computedDeltaToday = (prev.followersDeltaToday || 0) + (diff !== 0 ? diff : 0);
    }

    const nextSource = patch.dataSource || 'manual';
    const exists = Boolean(prev);
    const next = exists
      ? list.map((p) =>
          p.platform === platform
            ? {
                ...p,
                ...patch,
                followersDeltaToday: computedDeltaToday ?? p.followersDeltaToday,
                dataSource: nextSource,
                updatedAt: now,
              }
            : p
        )
      : [
          ...list,
          {
            platform,
            followers: 0,
            followersDelta7d: 0,
            totalViews: 0,
            engagementRatePct: 0,
            ...patch,
            followersDeltaToday: computedDeltaToday ?? 0,
            dataSource: nextSource,
            updatedAt: now,
          },
        ];
    writeJsonAtomic(this.getPlatformStatsPath(), next);
    if ((computedDeltaToday && computedDeltaToday > 0) || (patch.totalViews && patch.totalViews > 0)) {
      const viewDiff =
        typeof patch.totalViews === 'number' && prev && prev.dataSource && prev.dataSource !== 'none'
          ? Math.max(0, patch.totalViews - prev.totalViews)
          : patch.totalViews || 0;
      this.recordDailyActivity(platform, {
        followersDelta: computedDeltaToday && computedDeltaToday > 0 ? computedDeltaToday : 0,
        viewsDelta: viewDiff > 0 ? viewDiff : 0,
      });
    }
    return next;
  }

  public updateArticleVariantMetrics(
    articleId: string,
    platform: PlatformId,
    metrics: VariantPerformanceMetrics,
    status?: 'draft' | 'ready' | 'synced' | 'published'
  ): MediaArticle | null {
    const art = this.getArticle(articleId);
    if (!art) return null;
    const existing = art.variants[platform];
    if (!existing) return null;
    return this.saveArticle({
      ...art,
      variants: {
        ...art.variants,
        [platform]: {
          ...existing,
          status: status || existing.status,
          metrics,
        },
      },
    });
  }

  public getDashboardBundle(): DashboardBundle {
    this.ensureAnalyticsFiles();
    return computeDashboardBundle({
      overview: this.getOverview(),
      novels: this.listNovels(),
      articles: this.listArticles(),
      accounts: this.listAccounts(),
      pushRecords: this.listPushRecords(),
      dailyMetrics: this.listDailyMetrics(),
      platformSnapshots: this.listPlatformStats(),
      schedules: this.listSchedules(),
    });
  }

  // ===== Multi-Agent Swarm Profiles & Missions =====
  private ensureDefaultAgentProfiles(): void {
    if (fs.existsSync(this.getAgentProfilesPath())) return;
    const now = new Date().toISOString();
    const defaults: AgentWorkerProfile[] = [
      {
        id: 'agent_picoclaw_tech',
        name: 'PicoClaw · 技术深度主笔',
        engine: 'picoclaw',
        role: '技术博客与源码架构解析专家',
        platforms: ['csdn', 'oschina', 'zhihu'],
        command: 'picoclaw',
        argsTemplate: 'agent -m "{prompt}"',
        systemPrompt:
          '你是资深全栈架构师与技术专栏作者，擅长写出结构严谨、代码可运行、直击实战痛点的高质量技术深度长文。',
        enabled: true,
        concurrency: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'agent_picoclaw_media',
        name: 'PicoClaw · 爆款自媒体主笔',
        engine: 'picoclaw',
        role: '公众号 / 小红书 / 抖音流量文案策划',
        platforms: ['wechat', 'xiaohongshu', 'douyin'],
        command: 'picoclaw',
        argsTemplate: 'agent -m "{prompt}"',
        systemPrompt:
          '你是头部新媒体内容主理人，擅长根据平台语境打造强钩子标题、清晰图文结构、小红书种草笔记与抖音黄金3秒分镜脚本。',
        enabled: true,
        concurrency: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'agent_claude_writer',
        name: 'Claude Code · 全能专栏主笔',
        engine: 'claude',
        role: '深度长文与技术评测专家',
        platforms: ['csdn', 'zhihu', 'oschina', 'wechat'],
        command: 'claude',
        argsTemplate: '-p "{prompt}"',
        systemPrompt:
          '你是逻辑极度清晰的技术与产品作家，注重实操案例、架构对比表格与读者可读性。',
        enabled: true,
        concurrency: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'agent_builtin_swarm',
        name: 'EasyWrite 内置并发 AI 子代理',
        engine: 'builtin_ai',
        role: '零外部依赖全平台并发写作引擎',
        platforms: ['csdn', 'zhihu', 'oschina', 'wechat', 'xiaohongshu', 'douyin'],
        command: 'builtin_ai',
        argsTemplate: '',
        systemPrompt:
          '根据目标平台风格自动改写高质量原生稿件，严格输出可直接发布的结构化中文 Markdown。',
        enabled: true,
        concurrency: 4,
        createdAt: now,
        updatedAt: now,
      },
    ];
    writeJsonAtomic(this.getAgentProfilesPath(), defaults);
  }

  public listAgentProfiles(): AgentWorkerProfile[] {
    this.ensureDefaultAgentProfiles();
    return readJsonSafe<AgentWorkerProfile[]>(this.getAgentProfilesPath(), []);
  }

  public saveAgentProfile(profile: AgentWorkerProfile): AgentWorkerProfile {
    this.ensureDefaultAgentProfiles();
    const list = this.listAgentProfiles();
    const now = new Date().toISOString();
    const nextItem: AgentWorkerProfile = {
      ...profile,
      id: profile.id || generateId('agent'),
      createdAt: profile.createdAt || now,
      updatedAt: now,
    };
    const next = list.some((p) => p.id === nextItem.id)
      ? list.map((p) => (p.id === nextItem.id ? nextItem : p))
      : [nextItem, ...list];
    writeJsonAtomic(this.getAgentProfilesPath(), next);
    return nextItem;
  }

  public deleteAgentProfile(id: string): boolean {
    this.ensureDefaultAgentProfiles();
    const list = this.listAgentProfiles();
    const next = list.filter((p) => p.id !== id);
    if (next.length === list.length) return false;
    writeJsonAtomic(this.getAgentProfilesPath(), next);
    return true;
  }

  public listSwarmMissions(): SwarmMission[] {
    return readJsonSafe<SwarmMission[]>(this.getSwarmMissionsPath(), []).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  public getSwarmMission(id: string): SwarmMission | null {
    return this.listSwarmMissions().find((m) => m.id === id) || null;
  }

  public saveSwarmMission(mission: SwarmMission): SwarmMission {
    const list = this.listSwarmMissions();
    const nextItem: SwarmMission = {
      ...mission,
      updatedAt: new Date().toISOString(),
    };
    const next = [nextItem, ...list.filter((m) => m.id !== nextItem.id)].slice(0, 50);
    writeJsonAtomic(this.getSwarmMissionsPath(), next);
    return nextItem;
  }

  public deleteSwarmMission(id: string): boolean {
    const list = this.listSwarmMissions();
    const next = list.filter((m) => m.id !== id);
    if (next.length === list.length) return false;
    writeJsonAtomic(this.getSwarmMissionsPath(), next);
    return true;
  }

  // ===== Overview Metrics =====
  public getOverview(): WorkspaceOverview {
    const novels = this.listNovels();
    const articles = this.listArticles();
    const projects = this.listProjects();
    const accounts = this.listAccounts();
    const pushes = this.listPushRecords();

    const chaptersCount = novels.reduce((sum, n) => sum + n.chapters.length, 0);
    const totalNovelWords = novels.reduce(
      (sum, n) => sum + n.chapters.reduce((s, c) => s + (c.wordCount || 0), 0),
      0
    );
    const screenshotsCount = articles.reduce((sum, a) => sum + a.screenshots.length, 0);
    const syncedDraftsCount = pushes.filter((p) => p.status === 'success').length;
    const connectedPlatformsCount = accounts.filter(
      (a) => a.status === 'connected' || a.status === 'api_configured'
    ).length;

    return {
      novelsCount: novels.length,
      chaptersCount,
      totalNovelWords,
      articlesCount: articles.length,
      projectsCount: projects.length,
      screenshotsCount,
      syncedDraftsCount,
      connectedPlatformsCount,
    };
  }
}
