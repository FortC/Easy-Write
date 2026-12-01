import { useEffect, useState } from 'react';
import { ExternalLink, Feather, Github, Globe, Mail, ShieldCheck, X } from 'lucide-react';

interface AboutDialogProps {
  open: boolean;
  onClose: () => void;
}

export function AboutDialog({ open, onClose }: AboutDialogProps) {
  const [meta, setMeta] = useState({
    name: 'EasyWrite（易写）',
    version: '1.0.0',
    description: 'PC 端全能 AI 创作、项目仿真截图与多平台草稿分发工作台',
    author: 'Caoyuhao',
    email: '1245507952@qq.com',
    homepage: 'https://www.clblog.online',
    githubUrl: 'https://github.com/FortC/Easy-Write',
    giteeUrl: 'https://gitee.com/caoyuhao97/Easy-Write',
    issuesUrl: 'https://github.com/FortC/Easy-Write/issues',
    license: 'MIT',
  });

  useEffect(() => {
    if (!open) return;
    window.easywrite
      .getAppMeta()
      .then((m) => setMeta(m))
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="ew-card w-full max-w-md space-y-5 rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md">
              <Feather className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold">{meta.name}</h3>
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--accent)]">
                  v{meta.version}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{meta.description}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">作者</span>
            <span className="font-semibold">{meta.author}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <Mail className="h-3.5 w-3.5" /> 联系邮箱
            </span>
            <button
              onClick={() => void window.easywrite.openPath(`mailto:${meta.email}`)}
              className="font-medium text-[var(--accent)] hover:underline"
            >
              {meta.email}
            </button>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <Globe className="h-3.5 w-3.5" /> 个人主页
            </span>
            <button
              onClick={() => void window.easywrite.openPath(meta.homepage)}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
            >
              www.clblog.online <ExternalLink className="h-3 w-3" />
            </button>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <ShieldCheck className="h-3.5 w-3.5" /> 开源协议
            </span>
            <span className="font-semibold">{meta.license} License</span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <button
            onClick={() => void window.easywrite.openPath(meta.githubUrl)}
            className="ew-btn-subtle inline-flex items-center justify-center gap-1.5 rounded-xl py-2 font-semibold"
          >
            <Github className="h-3.5 w-3.5" /> GitHub
          </button>
          <button
            onClick={() => void window.easywrite.openPath(meta.giteeUrl)}
            className="ew-btn-subtle inline-flex items-center justify-center gap-1.5 rounded-xl py-2 font-semibold"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Gitee
          </button>
          <button
            onClick={() => void window.easywrite.openPath(meta.issuesUrl)}
            className="ew-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl py-2 font-semibold"
          >
            问题反馈
          </button>
        </div>
      </div>
    </div>
  );
}
