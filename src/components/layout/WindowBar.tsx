import { useState } from 'react';
import { ArrowUpRight, Calendar, Copy, ExternalLink, Menu, Minus, Square, X } from 'lucide-react';
import { EditorConfig, Project } from '../../types/aven';
import { BrandMark } from '../common/BrandMark';
import { EditorIcon } from '../common/EditorIcon';
import { ProjectProfileIcon } from '../common/ProjectProfileIcon';
import { formatRelativeTime } from '../../services/storage';

interface WindowBarProps {
  activeProject: Project | null;
  latestProject: Project | null;
  defaultEditor: EditorConfig;
  onGoHome: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenEditor: (projectId: string) => void;
  onOpenMobileMenu: () => void;
  onWindowAction: (action: 'minimize' | 'maximize' | 'close') => void;
}

export function WindowBar({
  activeProject,
  latestProject,
  defaultEditor,
  onGoHome,
  onOpenProject,
  onOpenEditor,
  onOpenMobileMenu,
  onWindowAction,
}: WindowBarProps) {
  const [maximized, setMaximized] = useState(false);

  const today = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
  });

  const handleToggleMaximize = () => {
    setMaximized((m) => !m);
    onWindowAction('maximize');
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={(e) => {
        // Double-click on empty drag-region space toggles maximize,
        // matching native titlebar behavior. Interactive children are exempt.
        const el = e.target as HTMLElement;
        if (el.closest('button, a, input, select, textarea, [role="button"]')) return;
        onWindowAction('maximize');
      }}
      className="h-16 px-4 md:px-6 flex items-center justify-between gap-4 shrink-0 select-none bg-transparent"
    >
      {/* Left: Mobile menu + Minimal Brand Mark */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="aven-press md:hidden h-9 w-9 flex items-center justify-center rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onGoHome}
          className="aven-press flex items-center justify-center h-10 w-10 rounded-full hover:bg-[var(--bg-hover)]"
          title="AVEN Home"
          aria-label="AVEN Home"
        >
          <BrandMark size={24} />
        </button>
      </div>

      {/* Center: Signature Ink & Electric-Lime Context Ribbon (draggable in Tauri) */}
      <div
        data-tauri-drag-region
        className="hidden sm:flex flex-1 max-w-3xl h-12 rounded-full bg-[var(--ink-bar)] text-[var(--ink-bar-fg)] border border-[var(--border-hairline)] p-1.5 items-center justify-between gap-2 overflow-hidden"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-3 pl-4 pr-2 min-w-0"
        >
          <span className="font-display text-[14px] font-medium tracking-[-0.01em] whitespace-nowrap truncate">
            {activeProject ? activeProject.name : 'Your Workspace'}
          </span>
          <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-current/15 text-[11px] opacity-80 whitespace-nowrap tabular-nums">
            <Calendar className="h-3 w-3 opacity-75" />
            {today}
          </span>
        </div>

        {/* Lime quick-action segment */}
        {activeProject ? (
          <button
            type="button"
            onClick={() => onOpenEditor(activeProject.id)}
            className="aven-press h-9 pl-2.5 pr-1.5 rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[var(--lime-ink)] flex items-center gap-2 shrink-0"
          >
            <EditorIcon editor={defaultEditor} size="xs" />
            <span className="text-xs font-medium whitespace-nowrap">
              Open in {defaultEditor.name}
            </span>
            <span className="h-6 w-6 rounded-full bg-[var(--lime-ink)]/10 flex items-center justify-center">
              <ExternalLink className="h-3 w-3" />
            </span>
          </button>
        ) : latestProject ? (
          <button
            type="button"
            onClick={() => onOpenProject(latestProject.id)}
            className="aven-press h-9 pl-1.5 pr-1.5 rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[var(--lime-ink)] flex items-center gap-2.5 shrink-0"
          >
            <ProjectProfileIcon project={latestProject} size="xs" />
            <span className="text-xs font-medium whitespace-nowrap max-w-[140px] truncate">
              {latestProject.name}
            </span>
            <span className="hidden lg:inline text-[11px] opacity-70 whitespace-nowrap tabular-nums">
              {formatRelativeTime(latestProject.lastOpenedAt)}
            </span>
            <span className="h-6 w-6 rounded-full bg-[var(--lime-ink)]/10 flex items-center justify-center">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </button>
        ) : null}
      </div>

      {/* Right: Frameless Tauri Window Controls */}
      <div
        className="flex items-center gap-1 p-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] shrink-0"
        aria-label="Window controls"
      >
        <button
          type="button"
          onClick={() => onWindowAction('minimize')}
          title="Minimize window"
          aria-label="Minimize window"
          className="aven-press h-7 w-7 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMaximize}
          title={maximized ? 'Restore window' : 'Maximize window'}
          aria-label={maximized ? 'Restore window' : 'Maximize window'}
          className="aven-press h-7 w-7 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={() => onWindowAction('close')}
          title="Close window"
          aria-label="Close window"
          className="aven-press h-7 w-7 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-red-500 hover:text-[#F7F9FA]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
