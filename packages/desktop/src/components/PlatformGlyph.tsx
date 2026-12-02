import { PLATFORMS, type PlatformId, type ScheduleStatus } from '@easywrite/core/shared';

const GLYPH_MAP: Record<PlatformId, { label: string; bg: string; darkRing?: boolean }> = {
  csdn: { label: 'C', bg: '#FC5531' },
  zhihu: { label: '知', bg: '#0066FF' },
  oschina: { label: 'OS', bg: '#21B351' },
  wechat: { label: '公', bg: '#07C160' },
  xiaohongshu: { label: '红', bg: '#FF2442' },
  douyin: { label: '抖', bg: '#1D1D1F', darkRing: true },
  fanqie: { label: '番', bg: '#FF5E3A' },
  qidian: { label: '起', bg: '#C8252C' },
};

export function PlatformGlyph({
  platform,
  size = 22,
  className = '',
}: {
  platform: PlatformId;
  size?: number;
  className?: string;
}) {
  const g = GLYPH_MAP[platform] || { label: '?', bg: '#0071e3' };
  const fontSize = Math.max(9, Math.round(size * (g.label.length > 1 ? 0.42 : 0.52)));
  return (
    <span
      title={PLATFORMS[platform]?.name || platform}
      style={{
        width: size,
        height: size,
        backgroundColor: g.bg,
        fontSize,
        boxShadow: '0 1px 2px rgba(0,0,0,0.14), inset 0 1px 0 rgba(255,255,255,0.28)',
      }}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-[28%] font-bold leading-none text-white ${
        g.darkRing ? 'dark:ring-1 dark:ring-white/25' : ''
      } ${className}`}
    >
      {g.label}
    </span>
  );
}

export function formatCompactNum(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000000) return `${(n / 100000000).toFixed(2).replace(/\.00$/, '')}亿`;
  if (abs >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return Math.round(n).toLocaleString();
}

export const SCHEDULE_STATUS_META: Record<
  ScheduleStatus,
  { label: string; dotColor: string; chipClass: string }
> = {
  published: { label: '已发布', dotColor: '#30d158', chipClass: 'published' },
  draft_synced: { label: '已存草稿', dotColor: '#0a84ff', chipClass: 'draft_synced' },
  awaiting_publish: { label: '等你点发布', dotColor: '#ff9f0a', chipClass: 'awaiting_publish' },
  planned: { label: '计划中', dotColor: '#8e8e93', chipClass: 'planned' },
  failed: { label: '需处理', dotColor: '#ff3b30', chipClass: 'failed' },
};

export const VARIANT_STATUS_META: Record<
  'draft' | 'ready' | 'synced' | 'published',
  { label: string; chipClass: string }
> = {
  published: { label: '已发布', chipClass: 'published' },
  synced: { label: '已存草稿', chipClass: 'synced' },
  ready: { label: '待推送', chipClass: 'ready' },
  draft: { label: '本地草稿', chipClass: 'draft' },
};
