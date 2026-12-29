import {
  Activity,
  ArrowLeft,
  BookOpen,
  FileText,
  FolderGit2,
  FolderTree,
  GitBranch,
  Home,
  LayoutDashboard,
  NotebookPen,
  Search,
  Settings,
  SquareCheck,
  Terminal,
} from 'lucide-react';
import { LibrarySection, Project, WorkspaceSection } from '../../types/aven';

interface SidebarProps {
  activeSection: LibrarySection;
  activeProject: Project | null;
  activeWorkspaceTab: WorkspaceSection;
  collapsed: boolean;
  onSelectSection: (section: LibrarySection) => void;
  onChangeWorkspaceTab: (tab: WorkspaceSection) => void;
  onBackToLibrary: () => void;
  onOpenSearch: () => void;
}

const LIBRARY_NAV: Array<{ id: LibrarySection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'projects', label: 'Projects', icon: FolderGit2 },
  { id: 'drafts', label: 'Drafts', icon: FileText },
  { id: 'tasks', label: 'Tasks', icon: SquareCheck },
];

const WORKSPACE_NAV: Array<{ id: WorkspaceSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'files', label: 'Files', icon: FolderTree },
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'tasks', label: 'Tasks', icon: SquareCheck },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'git', label: 'Git', icon: GitBranch },
  { id: 'docs', label: 'Docs', icon: BookOpen },
  { id: 'activity', label: 'Activity', icon: Activity },
];

export function Sidebar({
  activeSection,
  activeProject,
  activeWorkspaceTab,
  collapsed,
  onSelectSection,
  onChangeWorkspaceTab,
  onBackToLibrary,
  onOpenSearch,
}: SidebarProps) {
  const inWorkspace = Boolean(activeProject);

  const renderRailButton = (
    key: string,
    label: string,
    Icon: React.ComponentType<{ className?: string }>,
    active: boolean,
    onClick: () => void,
    count = 0
  ) => (
    <div key={key} className="relative group/rail">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={`aven-press flex items-center border ${
          collapsed
            ? 'h-11 w-11 justify-center rounded-full'
            : 'h-10 w-full px-3.5 justify-between rounded-full'
        } ${
          active
            ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
            : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="h-[17px] w-[17px] shrink-0" />
          {!collapsed && <span className="text-[13px] font-medium truncate">{label}</span>}
        </span>
        {!collapsed && count > 0 && (
          <span
            className={`text-[11px] font-mono tabular-nums ${
              active ? 'text-[var(--lime)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {count}
          </span>
        )}
      </button>

      {/* Tiny lime count dot when collapsed & nonzero */}
      {collapsed && count > 0 && !active && (
        <span className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-[var(--lime)] ring-2 ring-[var(--bg-canvas)]" />
      )}

      {/* Label appears only on hover when collapsed */}
      {collapsed && (
        <span className="pointer-events-none opacity-0 group-hover/rail:opacity-100 transition-opacity duration-[160ms] absolute left-[54px] top-1/2 -translate-y-1/2 z-40 px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-overlay)] text-[11px] font-medium whitespace-nowrap">
          {label}
          {count > 0 ? ` · ${count}` : ''}
        </span>
      )}
    </div>
  );

  return (
    <aside
      className={`h-full shrink-0 flex flex-col justify-between py-4 px-4 select-none bg-transparent transition-[width] duration-[200ms] ${
        collapsed ? 'w-[76px]' : 'w-[208px]'
      }`}
    >
      {/* Top: Back to library circle when inside workspace, otherwise Search circle */}
      <div className="space-y-3">
        {inWorkspace
          ? renderRailButton('back', 'Library', ArrowLeft, false, onBackToLibrary)
          : renderRailButton('search', 'Search', Search, false, onOpenSearch)}
      </div>

      {/* Center: Floating adaptive circle navigation */}
      <nav
        aria-label="Primary navigation"
        className="flex flex-col gap-3 my-auto py-4"
      >
        {inWorkspace && activeProject
          ? WORKSPACE_NAV.map((item) => {
              const count =
                item.id === 'git'
                  ? activeProject.git.changes.length
                  : item.id === 'tasks'
                    ? activeProject.tasks.filter((t) => t.status !== 'done').length
                    : 0;
              return renderRailButton(
                item.id,
                item.label,
                item.icon,
                activeWorkspaceTab === item.id,
                () => onChangeWorkspaceTab(item.id),
                count
              );
            })
          : LIBRARY_NAV.map((item) =>
              renderRailButton(
                item.id,
                item.label,
                item.icon,
                activeSection === item.id,
                () => onSelectSection(item.id)
              )
            )}
      </nav>

      {/* Bottom: Settings circle */}
      <div>
        {renderRailButton(
          'settings',
          'Settings',
          Settings,
          !inWorkspace && activeSection === 'settings',
          () => onSelectSection('settings')
        )}
      </div>
    </aside>
  );
}
