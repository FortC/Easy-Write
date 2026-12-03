import { BookOpen, Bot, Camera, Sparkles } from 'lucide-react';
import { useAppStore, type CreateSubTab } from '../store/useAppStore';
import { AgentSwarmView } from './AgentSwarmView';
import { MediaStudioView } from './MediaStudioView';
import { NovelStudioView } from './NovelStudioView';
import { ProjectStudioView } from './ProjectStudioView';

const SUB_TABS: Array<{
  id: CreateSubTab;
  label: string;
  hint: string;
  icon: typeof Sparkles;
}> = [
  { id: 'media', label: '自媒体写作', hint: '6 平台一稿多态 + 云端审稿', icon: Sparkles },
  { id: 'agents', label: '多 Agent 派单', hint: 'PicoClaw / 并发 AI 自动写稿存草稿', icon: Bot },
  { id: 'studio', label: '项目仿真截图', hint: 'GitHub / 本地项目自动运行配图', icon: Camera },
  { id: 'novel', label: '网文小说', hint: '番茄 / 起点世界观与连载推进', icon: BookOpen },
];

export function CreateWorkspaceView() {
  const createSubTab = useAppStore((s) => s.createSubTab);
  const setCreateSubTab = useAppStore((s) => s.setCreateSubTab);
  const zenMode = useAppStore((s) => s.zenMode);
  const runningSwarmCount = useAppStore(
    (s) => s.swarmMissions.filter((m) => m.status === 'running').length
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Unified Compact Secondary Segmented Switcher */}
      {!zenMode && (
        <div className="shrink-0 px-5 pb-1.5 pt-1">
          <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2">
            <div className="ew-nav-track">
              {SUB_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = createSubTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setCreateSubTab(tab.id)}
                    className={`ew-nav-pill ${active ? 'active' : ''}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                    {tab.id === 'agents' && runningSwarmCount > 0 && (
                      <span className="h-2 w-2 animate-pulse rounded-full bg-[#30d158]" />
                    )}
                  </button>
                );
              })}
            </div>
            <span className="hidden text-[11.5px] text-[var(--text-muted)] md:inline">
              {SUB_TABS.find((t) => t.id === createSubTab)?.hint}
            </span>
          </div>
        </div>
      )}

      {/* Active Creation Studio */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {createSubTab === 'media' && <MediaStudioView />}
        {createSubTab === 'agents' && <AgentSwarmView />}
        {createSubTab === 'studio' && <ProjectStudioView />}
        {createSubTab === 'novel' && <NovelStudioView />}
      </div>
    </div>
  );
}
