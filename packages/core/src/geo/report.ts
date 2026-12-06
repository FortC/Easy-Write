import { computeShareOfVoice } from './analyzer.js';
import type {
  GeoCitationDomainItem,
  GeoEngineBreakdownItem,
  GeoHistoryItem,
  GeoReportData,
  GeoReportDelta,
  GeoRun,
  GeoSentimentDistribution,
} from './types.js';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function summarizeRunCore(run: GeoRun): {
  totalChecks: number;
  succeededChecks: number;
  failedChecks: number;
  mentionCount: number;
  mentionRatePct: number;
  primaryShareOfVoicePct: number;
  sentimentDistribution: GeoSentimentDistribution;
  totalCitations: number;
} {
  const totalChecks = run.prompts.length;
  const validEntries = run.prompts.filter((p) => !p.error);
  const succeededChecks = validEntries.length;
  const failedChecks = totalChecks - succeededChecks;

  const mentionCount = validEntries.filter((p) => p.mentions.some((m) => m.isPrimary)).length;
  const mentionRatePct =
    succeededChecks > 0 ? round1((mentionCount / succeededChecks) * 100) : 0;

  const sov = computeShareOfVoice(
    run.prompts,
    run.brandSnapshot,
    run.competitorsSnapshot || []
  );
  const primaryShareOfVoicePct = sov.find((s) => s.isPrimary)?.shareOfVoicePct ?? 0;

  let positive = 0;
  let neutral = 0;
  let negative = 0;
  let unknown = 0;

  let totalCitations = 0;
  for (const entry of validEntries) {
    if (entry.sentiment === 'positive') positive += 1;
    else if (entry.sentiment === 'neutral') neutral += 1;
    else if (entry.sentiment === 'negative') negative += 1;
    else unknown += 1;
    totalCitations += entry.citations.length;
  }

  const sentimentScored = positive + neutral + negative;
  const sentimentDistribution: GeoSentimentDistribution = {
    positive,
    neutral,
    negative,
    unknown,
    positiveRatePct: sentimentScored > 0 ? round1((positive / sentimentScored) * 100) : 0,
    neutralRatePct: sentimentScored > 0 ? round1((neutral / sentimentScored) * 100) : 0,
    negativeRatePct: sentimentScored > 0 ? round1((negative / sentimentScored) * 100) : 0,
  };

  return {
    totalChecks,
    succeededChecks,
    failedChecks,
    mentionCount,
    mentionRatePct,
    primaryShareOfVoicePct,
    sentimentDistribution,
    totalCitations,
  };
}

export function buildGeoReport(
  currentRun: GeoRun,
  previousRun?: GeoRun | null
): GeoReportData {
  const core = summarizeRunCore(currentRun);
  const shareOfVoice = computeShareOfVoice(
    currentRun.prompts,
    currentRun.brandSnapshot,
    currentRun.competitorsSnapshot || []
  );

  // Per-engine breakdown
  const snapshotMap = new Map(
    (currentRun.engineSnapshots || []).map((s) => [s.id, s])
  );
  const engineIds = Array.from(
    new Set([
      ...(currentRun.engineIds || []),
      ...currentRun.prompts.map((p) => p.engineId),
    ])
  );

  const engineBreakdown: GeoEngineBreakdownItem[] = engineIds.map((engineId) => {
    const rows = currentRun.prompts.filter((p) => p.engineId === engineId);
    const valid = rows.filter((p) => !p.error);
    const mentions = valid.filter((p) => p.mentions.some((m) => m.isPrimary)).length;
    const snap = snapshotMap.get(engineId);

    return {
      engineId,
      label: snap?.label || engineId,
      model: snap?.model || 'unknown',
      totalPrompts: rows.length,
      succeededPrompts: valid.length,
      failedPrompts: rows.length - valid.length,
      mentionCount: mentions,
      mentionRatePct: valid.length > 0 ? round1((mentions / valid.length) * 100) : 0,
      positiveCount: valid.filter((p) => p.sentiment === 'positive').length,
      neutralCount: valid.filter((p) => p.sentiment === 'neutral').length,
      negativeCount: valid.filter((p) => p.sentiment === 'negative').length,
      unknownCount: valid.filter((p) => p.sentiment === 'unknown').length,
    };
  });

  // Top citation domains
  const domainMap = new Map<string, { count: number; sampleUrls: Set<string> }>();
  let totalCitations = 0;
  for (const entry of currentRun.prompts) {
    if (entry.error) continue;
    for (const c of entry.citations || []) {
      const domain = (c.domain || '').toLowerCase();
      if (!domain) continue;
      totalCitations += 1;
      const bucket = domainMap.get(domain) || { count: 0, sampleUrls: new Set<string>() };
      bucket.count += 1;
      if (bucket.sampleUrls.size < 3) {
        bucket.sampleUrls.add(c.url);
      }
      domainMap.set(domain, bucket);
    }
  }

  const topCitationDomains: GeoCitationDomainItem[] = Array.from(domainMap.entries())
    .map(([domain, info]) => ({
      domain,
      count: info.count,
      sharePct: totalCitations > 0 ? round1((info.count / totalCitations) * 100) : 0,
      sampleUrls: Array.from(info.sampleUrls),
    }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, 15);

  // Period-over-period delta vs previous run
  let delta: GeoReportDelta | null = null;
  if (previousRun) {
    const prev = summarizeRunCore(previousRun);
    delta = {
      previousRunId: previousRun.id,
      previousCreatedAt: previousRun.createdAt,
      mentionRateDeltaPct: round1(core.mentionRatePct - prev.mentionRatePct),
      shareOfVoiceDeltaPct: round1(core.primaryShareOfVoicePct - prev.primaryShareOfVoicePct),
      positiveSentimentDeltaPct: round1(
        core.sentimentDistribution.positiveRatePct - prev.sentimentDistribution.positiveRatePct
      ),
      citationsCountDelta: core.totalCitations - prev.totalCitations,
    };
  }

  return {
    runId: currentRun.id,
    createdAt: currentRun.createdAt,
    brand: currentRun.brandSnapshot.name,
    totalChecks: core.totalChecks,
    succeededChecks: core.succeededChecks,
    failedChecks: core.failedChecks,
    mentionCount: core.mentionCount,
    mentionRatePct: core.mentionRatePct,
    primaryShareOfVoicePct: core.primaryShareOfVoicePct,
    shareOfVoice,
    engineBreakdown,
    sentimentDistribution: core.sentimentDistribution,
    topCitationDomains,
    delta,
  };
}

function formatDeltaArrow(value: number, unit = '%'): string {
  if (value > 0) return `↑ +${value}${unit}`;
  if (value < 0) return `↓ ${value}${unit}`;
  return `→ 0${unit}`;
}

export function formatGeoReportMarkdown(report: GeoReportData): string {
  const lines: string[] = [];

  lines.push(`# GEO 可见度监控报告 — ${report.brand}`);
  lines.push('');
  lines.push(`- **Run ID**：\`${report.runId}\``);
  lines.push(`- **采集时间**：${report.createdAt}`);
  lines.push(
    `- **样本完成度**：${report.succeededChecks}/${report.totalChecks} 成功${report.failedChecks > 0 ? `（${report.failedChecks} 条失败）` : ''}`
  );
  lines.push(
    `- **品牌提及率（Mention Rate）**：**${report.mentionRatePct}%**（${report.mentionCount}/${report.succeededChecks}）${
      report.delta ? ` · 环比 ${formatDeltaArrow(report.delta.mentionRateDeltaPct)}` : ''
    }`
  );
  lines.push(
    `- **主品牌声量份额（Share of Voice）**：**${report.primaryShareOfVoicePct}%**${
      report.delta ? ` · 环比 ${formatDeltaArrow(report.delta.shareOfVoiceDeltaPct)}` : ''
    }`
  );

  if (report.delta) {
    lines.push('');
    lines.push(`## 1. 环比变化（对比上一轮 \`${report.delta.previousRunId}\`）`);
    lines.push('');
    lines.push('| 指标 | 环比变化 |');
    lines.push('| :--- | :--- |');
    lines.push(`| 品牌提及率 | ${formatDeltaArrow(report.delta.mentionRateDeltaPct)} |`);
    lines.push(`| 主品牌 Share of Voice | ${formatDeltaArrow(report.delta.shareOfVoiceDeltaPct)} |`);
    lines.push(`| 正面情感占比 | ${formatDeltaArrow(report.delta.positiveSentimentDeltaPct)} |`);
    lines.push(`| 引用来源总数 | ${formatDeltaArrow(report.delta.citationsCountDelta, ' 条')} |`);
  }

  lines.push('');
  lines.push(`## ${report.delta ? '2' : '1'}. 品牌与竞品 Share of Voice（SoV）`);
  lines.push('');
  if (report.shareOfVoice.length === 0) {
    lines.push('_暂无品牌提及数据_');
  } else {
    lines.push('| 品牌 | 角色 | 提及次数 | 提及率 | SoV 份额 | 平均首次位置 |');
    lines.push('| :--- | :--- | :---: | :---: | :---: | :---: |');
    for (const item of report.shareOfVoice) {
      lines.push(
        `| ${item.brand} | ${item.isPrimary ? '主品牌' : '竞品'} | ${item.mentionCount} | ${item.mentionRatePct}% | ${item.shareOfVoicePct}% | ${
          item.avgFirstPosition !== null ? item.avgFirstPosition : '—'
        } |`
      );
    }
  }

  lines.push('');
  lines.push(`## ${report.delta ? '3' : '2'}. 分引擎明细`);
  lines.push('');
  lines.push('| 引擎 | 模型 | 成功/总数 | 提及次数 | 提及率 | 情感分布（正/中/负/未知） |');
  lines.push('| :--- | :--- | :---: | :---: | :---: | :---: |');
  for (const eng of report.engineBreakdown) {
    lines.push(
      `| ${eng.label} (\`${eng.engineId}\`) | \`${eng.model}\` | ${eng.succeededPrompts}/${eng.totalPrompts} | ${eng.mentionCount} | ${eng.mentionRatePct}% | ${eng.positiveCount}/${eng.neutralCount}/${eng.negativeCount}/${eng.unknownCount} |`
    );
  }

  lines.push('');
  lines.push(`## ${report.delta ? '4' : '3'}. 情感分布（Sentiment）`);
  lines.push('');
  const sd = report.sentimentDistribution;
  lines.push('| 情感倾向 | 次数 | 占比（已提及样本） |');
  lines.push('| :--- | :---: | :---: |');
  lines.push(`| 正面 (positive) | ${sd.positive} | ${sd.positiveRatePct}% |`);
  lines.push(`| 中性 (neutral) | ${sd.neutral} | ${sd.neutralRatePct}% |`);
  lines.push(`| 负面 (negative) | ${sd.negative} | ${sd.negativeRatePct}% |`);
  lines.push(`| 未提及/未知 (unknown) | ${sd.unknown} | — |`);

  lines.push('');
  lines.push(`## ${report.delta ? '5' : '4'}. 引用来源域名 Top（Citations）`);
  lines.push('');
  if (report.topCitationDomains.length === 0) {
    lines.push('_本轮回答中未检测到外部引用链接_');
  } else {
    lines.push('| 排名 | 域名 | 引用次数 | 占比 | 示例链接 |');
    lines.push('| :---: | :--- | :---: | :---: | :--- |');
    report.topCitationDomains.forEach((item, idx) => {
      const sample = item.sampleUrls[0] || '';
      lines.push(
        `| ${idx + 1} | ${item.domain} | ${item.count} | ${item.sharePct}% | ${sample} |`
      );
    });
  }

  return lines.join('\n') + '\n';
}

export function buildGeoHistory(runs: GeoRun[], limit?: number): GeoHistoryItem[] {
  const sorted = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sliced = typeof limit === 'number' && limit > 0 ? sorted.slice(0, limit) : sorted;

  return sliced.map((run) => {
    const core = summarizeRunCore(run);
    return {
      id: run.id,
      createdAt: run.createdAt,
      engineIds: [...(run.engineIds || [])],
      totalChecks: core.totalChecks,
      succeededChecks: core.succeededChecks,
      failedChecks: core.failedChecks,
      mentionRatePct: core.mentionRatePct,
      shareOfVoicePct: core.primaryShareOfVoicePct,
    };
  });
}
