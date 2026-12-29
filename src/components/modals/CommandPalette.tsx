import { useEffect, useMemo, useState } from 'react';
import {
  FileCode2,
  FilePlus2,
  FileText,
  FolderGit2,
  FolderPlus,
  Home,
  Import,
  NotebookPen,
  Search,
  Settings,
  SquareCheck,
  SunMoon,
  Terminal,
  CornerDownLeft,
} from 'lucide-react';
import { LibrarySection, Project, WorkspaceSection } from '../../types/aven';
import { flattenFiles } from '../../services/storage';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  meta?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  projects: Project[];
  ignoredDirs: string[];
  activeProjectId: string | null;
  onClose: () => void;
  onNavigateLibrary: (section: LibrarySection) => void;
  onOpenProject: (projectId: string, section?: WorkspaceSection) => void;
  onCreateProject: () => void;
  onCreateDraft?: () => void;
  onImportProject: () => void;
  onToggleTheme: () => void;
  onOpenEditor: (projectId: string) => void;
}

export function CommandPalette({
  open,
  projects,
  ignoredDirs,
  activeProjectId,
  onClose,
  onNavigateLibrary,
  onOpenProject,
  onCreateProject,
  onCreateDraft,
  onImportProject,
  onToggleTheme,
  onOpenEditor,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [];

    // Actions
    list.push(
      {
        id: 'act-new',
        group: 'Actions',
        label: 'Create new project',
        meta: 'Ctrl + N',
        icon: FolderPlus,
        onSelect: () => {
          onClose();
          onCreateProject();
        },
      },
      ...(onCreateDraft
        ? [
            {
              id: 'act-new-draft',
              group: 'Actions',
              label: 'New project draft',
              meta: 'Blueprint',
              icon: FilePlus2,
              onSelect: () => {
                onClose();
                onCreateDraft();
              },
            },
          ]
        : []),
      {
        id: 'act-import',
        group: 'Actions',
        label: 'Import existing folder',
        meta: 'Ctrl + O',
        icon: Import,
        onSelect: () => {
          onClose();
          onImportProject();
        },
      },
      {
        id: 'act-theme',
        group: 'Actions',
        label: 'Toggle color theme',
        meta: 'Appearance',
        icon: SunMoon,
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      }
    );

    if (activeProjectId) {
      const current = projects.find((p) => p.id === activeProjectId);
      if (current) {
        list.push(
          {
            id: 'act-term',
            group: 'Actions',
            label: `Open terminal in ${current.name}`,
            meta: 'Ctrl + `',
            icon: Terminal,
            onSelect: () => {
              onOpenProject(current.id, 'terminal');
              onClose();
            },
          },
          {
            id: 'act-editor',
            group: 'Actions',
            label: `Launch external editor for ${current.name}`,
            meta: current.path,
            icon: FileCode2,
            onSelect: () => {
              onOpenEditor(current.id);
              onClose();
            },
          }
        );
      }
    }

    // Projects
    for (const p of projects) {
      if (p.status === 'Archived' && !q) continue;
      list.push({
        id: `proj-${p.id}`,
        group: 'Projects',
        label: p.name,
        meta: p.path,
        icon: FolderGit2,
        onSelect: () => {
          onOpenProject(p.id, 'overview');
          onClose();
        },
      });
    }

    // Files, tasks, notes (show when searching so palette stays crisp)
    if (q.length >= 1) {
      for (const p of projects) {
        const files = flattenFiles(p.files, ignoredDirs);
        for (const f of files) {
          if (f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)) {
            list.push({
              id: `file-${p.id}-${f.id}`,
              group: 'Files',
              label: f.name,
              meta: `${p.name} · ${f.path}`,
              icon: FileCode2,
              onSelect: () => {
                onOpenProject(p.id, 'files');
                onClose();
              },
            });
          }
        }
        for (const t of p.tasks) {
          if (t.title.toLowerCase().includes(q)) {
            list.push({
              id: `task-${p.id}-${t.id}`,
              group: 'Tasks',
              label: t.title,
              meta: `${p.name} · Task`,
              icon: SquareCheck,
              onSelect: () => {
                onOpenProject(p.id, 'tasks');
                onClose();
              },
            });
          }
        }
        for (const n of p.notes) {
          if (n.title.toLowerCase().includes(q)) {
            list.push({
              id: `note-${p.id}-${n.id}`,
              group: 'Notes',
              label: n.title,
              meta: `${p.name} · Note`,
              icon: NotebookPen,
              onSelect: () => {
                onOpenProject(p.id, 'notes');
                onClose();
              },
            });
          }
        }
      }
    }

    // Navigation
    const navs: Array<{ id: LibrarySection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
      { id: 'home', label: 'Go to Home', icon: Home },
      { id: 'projects', label: 'Go to Projects', icon: FolderGit2 },
      { id: 'drafts', label: 'Go to Drafts', icon: FileText },
      { id: 'tasks', label: 'Go to Tasks', icon: SquareCheck },
      { id: 'settings', label: 'Go to Settings', icon: Settings },
    ];
    for (const nav of navs) {
      list.push({
        id: `nav-${nav.id}`,
        group: 'Navigation',
        label: nav.label,
        icon: nav.icon,
        onSelect: () => {
          onNavigateLibrary(nav.id);
          onClose();
        },
      });
    }

    if (!q) return list.slice(0, 14);
    return list
      .filter((item) => item.label.toLowerCase().includes(q) || item.meta?.toLowerCase().includes(q) || item.group.toLowerCase().includes(q))
      .slice(0, 20);
  }, [query, projects, ignoredDirs, activeProjectId, onClose, onNavigateLibrary, onOpenProject, onCreateProject, onCreateDraft, onImportProject, onToggleTheme, onOpenEditor]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  let lastGroup = '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Global command palette"
      onClick={onClose}
    >
      <div
        className="aven-overlay w-full max-w-xl rounded-[24px] overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-[var(--border-hairline)]">
          <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects, files, tasks, notes, or run a command..."
            autoFocus
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="text-[11px] font-mono text-[var(--text-muted)] px-1.5 py-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] shrink-0">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {items.length === 0 ? (
            <div className="px-5 py-8 text-center space-y-2">
              <EmptyStateIllustration kind="search" size="sm" />
              <p className="text-sm text-[var(--text-muted)]">
                No matching projects, files, or commands for &ldquo;{query}&rdquo;.
              </p>
            </div>
          ) : (
            items.map((item, idx) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const Icon = item.icon;
              const active = idx === activeIndex;

              return (
                <div key={item.id}>
                  {showGroup && (
                    <div className="aven-label px-5 pt-3 pb-1 text-[var(--text-muted)]">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.onSelect}
                    className={`w-full flex items-center justify-between gap-3 px-5 py-2 text-left transition-colors ${
                      active ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      <span className="text-sm font-medium truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      {item.meta && (
                        <span className="text-[11px] font-mono text-[var(--text-muted)] truncate max-w-[180px]">
                          {item.meta}
                        </span>
                      )}
                      {active && <CornerDownLeft className="h-3.5 w-3.5 text-[var(--text-muted)]" />}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
