import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  ExternalLink,
  Import,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Unlink,
} from 'lucide-react';
import { EditorConfig, Project, ProjectStatus } from '../../types/aven';
import { countTreeStats, formatBytes, formatRelativeTime } from '../../services/storage';
import { ProjectProfileIcon } from '../common/ProjectProfileIcon';
import { EditorIcon } from '../common/EditorIcon';
import { AvenSelect } from '../common/AvenSelect';
import { AvenMenu, AvenMenuAnchor, AvenMenuEntry } from '../common/AvenMenu';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface ProjectsViewProps {
  projects: Project[];
  ignoredDirs: string[];
  defaultEditor: EditorConfig;
  onOpenProject: (projectId: string) => void;
  onOpenEditor: (projectId: string) => void;
  onToggleFavorite: (projectId: string) => void;
  onEditProject: (project: Project) => void;
  onToggleArchive: (projectId: string) => void;
  onUnregisterProject: (project: Project) => void;
  onDeleteProjectFiles: (project: Project) => void;
  onCreateProject: () => void;
  onImportProject: () => void;
}

const STATUS_FILTERS: Array<'All' | ProjectStatus> = ['All', 'Active', 'Planning', 'Paused', 'Completed', 'Archived'];

export function ProjectsView({
  projects,
  ignoredDirs,
  defaultEditor,
  onOpenProject,
  onOpenEditor,
  onToggleFavorite,
  onEditProject,
  onToggleArchive,
  onUnregisterProject,
  onDeleteProjectFiles,
  onCreateProject,
  onImportProject,
}: ProjectsViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | ProjectStatus>('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'name' | 'created' | 'size'>('recent');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showFilters, setShowFilters] = useState(false);
  const [menuState, setMenuState] = useState<{
    project: Project;
    anchor: AvenMenuAnchor;
    triggerEl?: HTMLElement | null;
  } | null>(null);
  const openMenuId = menuState?.project.id ?? null;

  const hasActiveFilter = statusFilter !== 'All' || sortBy !== 'recent' || favoritesOnly;
  const pinnedCount = useMemo(
    () => projects.filter((p) => p.favorite && p.status !== 'Archived').length,
    [projects]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects
      .filter((p) => (statusFilter === 'All' ? p.status !== 'Archived' : p.status === statusFilter))
      .filter((p) => (favoritesOnly ? p.favorite : true))
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.path.toLowerCase().includes(q) ||
          p.technologies.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'created') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        if (sortBy === 'size') {
          return countTreeStats(b.files, ignoredDirs).size - countTreeStats(a.files, ignoredDirs).size;
        }
        return new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime();
      });
  }, [projects, query, statusFilter, favoritesOnly, sortBy, ignoredDirs]);

  const openButtonMenu = (e: React.MouseEvent<HTMLButtonElement>, project: Project) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    if (menuState?.project.id === project.id && menuState.anchor.rect) {
      setMenuState(null);
      return;
    }
    setMenuState({
      project,
      anchor: { rect: btn.getBoundingClientRect() },
      triggerEl: btn,
    });
  };

  const openContextMenu = (e: React.MouseEvent, project: Project) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuState({
      project,
      anchor: { point: { x: e.clientX, y: e.clientY } },
      triggerEl: null,
    });
  };

  const menuItems: AvenMenuEntry[] = useMemo(() => {
    if (!menuState) return [];
    const project = menuState.project;
    return [
      {
        id: 'open-editor',
        label: `Open in ${defaultEditor.name}`,
        icon: <EditorIcon editor={defaultEditor} size="xs" />,
        onSelect: () => onOpenEditor(project.id),
      },
      {
        id: 'edit',
        label: 'Edit details',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onSelect: () => onEditProject(project),
      },
      {
        id: 'archive',
        label: project.status === 'Archived' ? 'Restore' : 'Archive',
        icon: <Archive className="h-3.5 w-3.5" />,
        onSelect: () => onToggleArchive(project.id),
      },
      { type: 'separator', id: 'sep-danger' },
      {
        id: 'unregister',
        label: 'Remove from Veyn',
        icon: <Unlink className="h-3.5 w-3.5" />,
        onSelect: () => onUnregisterProject(project),
      },
      {
        id: 'delete-files',
        label: 'Delete files',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onSelect: () => onDeleteProjectFiles(project),
      },
    ];
  }, [
    menuState,
    defaultEditor,
    onOpenEditor,
    onEditProject,
    onToggleArchive,
    onUnregisterProject,
    onDeleteProjectFiles,
  ]);

  return (
    <div className="max-w-6xl mx-auto px-6 sm:px-8 pt-4 pb-12 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-[-0.025em] text-[var(--text-primary)]">
            Projects
          </h1>
          <span className="text-xs font-medium text-[var(--text-secondary)] underline underline-offset-4 tabular-nums">
            {filtered.length} Total
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onImportProject}
            className="aven-press h-10 px-4 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
          >
            <Import className="h-3.5 w-3.5" />
            Import
          </button>
          <button
            type="button"
            onClick={onCreateProject}
            className="btn-primary h-10 pl-2.5 pr-4 rounded-full inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap"
          >
            <span className="h-6 w-6 rounded-full border border-current/25 flex items-center justify-center">
              <Plus className="h-3 w-3" />
            </span>
            New Project
          </button>
        </div>
      </header>

      {/* Rounded Search + Filter Bar */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects..."
              className="w-full h-10 pl-10 pr-4 text-xs rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`aven-press h-10 px-4 rounded-full border inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
              favoritesOnly
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/40'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-amber-500 text-amber-500' : ''}`} />
            Pinned
            {pinnedCount > 0 && <span className="font-mono text-[11px] opacity-80">{pinnedCount}</span>}
          </button>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters || hasActiveFilter}
            className={`aven-press h-10 px-4 rounded-full border inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
              showFilters || hasActiveFilter
                ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <SlidersHorizontal
              className={`h-3.5 w-3.5 transition-transform duration-[260ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${
                showFilters || hasActiveFilter ? 'rotate-90' : 'rotate-0'
              }`}
            />
            Filter
          </button>

          <div
            className="hidden xl:grid aven-reveal-x shrink-0"
            data-open={showFilters || hasActiveFilter ? 'true' : 'false'}
            aria-hidden={!(showFilters || hasActiveFilter)}
          >
            <div className="aven-reveal-x-inner flex items-center gap-1">
              {STATUS_FILTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  tabIndex={showFilters || hasActiveFilter ? 0 : -1}
                  onClick={() => setStatusFilter(s)}
                  className={`aven-press h-9 px-3 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 ${
                    statusFilter === s
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
            aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
            className="aven-press h-10 w-10 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0 ml-auto"
          >
            <span className="transition-transform duration-[200ms] ease-[cubic-bezier(0.4,0,0.2,1)]">
              {viewMode === 'grid' ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
            </span>
          </button>
        </div>

        <div
          className="aven-reveal-y"
          data-open={showFilters || hasActiveFilter ? 'true' : 'false'}
          aria-hidden={!(showFilters || hasActiveFilter)}
        >
          <div className="aven-reveal-y-inner">
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
              <div className="flex xl:hidden items-center gap-1.5 overflow-x-auto">
                {STATUS_FILTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    tabIndex={showFilters || hasActiveFilter ? 0 : -1}
                    onClick={() => setStatusFilter(s)}
                    className={`aven-press h-9 px-3.5 rounded-full text-xs font-medium border whitespace-nowrap ${
                      statusFilter === s
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="xl:ml-auto">
                <AvenSelect
                  value={sortBy}
                  onChange={(v) => setSortBy(v as typeof sortBy)}
                  variant="pill"
                  align="right"
                  minMenuWidth={184}
                  ariaLabel="Sort projects"
                  className="h-9 px-3.5"
                  options={[
                    { value: 'recent', label: 'Sort: Last opened' },
                    { value: 'name', label: 'Sort: Name' },
                    { value: 'created', label: 'Sort: Created' },
                    { value: 'size', label: 'Sort: Size' },
                  ]}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] py-14 px-6 text-center space-y-3">
          <EmptyStateIllustration kind={projects.length === 0 ? 'projects' : 'search'} size="md" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {projects.length === 0 ? 'No projects yet' : 'No matching projects'}
          </p>
          <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
            {projects.length === 0
              ? 'Create a new project or import an existing repository folder to organize everything here.'
              : 'Adjust your search or status filter to see more projects.'}
          </p>
          {projects.length === 0 ? (
            <button
              type="button"
              onClick={onCreateProject}
              className="btn-primary mt-1 px-5 py-2.5 rounded-full text-xs font-medium"
            >
              Create Project
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setStatusFilter('All');
                setFavoritesOnly(false);
                setSortBy('recent');
              }}
              className="mt-1 text-xs font-medium text-[var(--text-primary)] underline underline-offset-4"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div key={`grid-${statusFilter}-${favoritesOnly}`} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 aven-card-swap">
          {filtered.map((project) => {
            const stats = countTreeStats(project.files, ignoredDirs);
            return (
              <div
                key={project.id}
                onClick={() => onOpenProject(project.id)}
                onContextMenu={(e) => openContextMenu(e, project)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onOpenProject(project.id)}
                className="card-notch aven-press group relative flex flex-col justify-between p-6 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] cursor-pointer hover:-translate-y-0.5 min-h-[200px]"
              >
                <div className="absolute top-0 right-0 h-14 w-14 rounded-bl-[24px] bg-[var(--bg-canvas)] flex items-start justify-end p-1">
                  <span className="h-11 w-11 rounded-full bg-[var(--bg-subtle)] group-hover:bg-[var(--lime)] text-[var(--text-primary)] group-hover:text-[var(--lime-ink)] flex items-center justify-center transition-colors duration-[160ms]">
                    <ArrowUpRight className="h-4 w-4 transition-transform duration-[160ms] group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <ProjectProfileIcon project={project} />
                    <div
                      className={`relative flex items-center gap-1 transition-opacity duration-[160ms] ${
                        openMenuId === project.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(project.id);
                        }}
                        className={`aven-press h-8 w-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] ${
                          project.favorite ? 'text-amber-500' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${project.favorite ? 'fill-amber-500' : ''}`} />
                      </button>
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={openMenuId === project.id}
                        aria-label={`More actions for ${project.name}`}
                        onClick={(e) => openButtonMenu(e, project)}
                        className={`aven-press h-8 w-8 rounded-full flex items-center justify-center transition-colors ${
                          openMenuId === project.id
                            ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <h3 className="mt-4 font-display text-xl font-medium tracking-[-0.025em] text-[var(--text-primary)] truncate pr-6">
                    {project.name}
                  </h3>
                  <p className="mt-1 text-xs font-mono text-[var(--text-muted)] truncate">
                    {project.path}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between text-xs text-[var(--text-muted)] tabular-nums">
                  <span className="truncate">
                    {project.status} · {stats.files} files · {formatBytes(stats.size)}
                    {project.originDraftId ? ' · Draft' : ''}
                  </span>
                  <span className="shrink-0">{formatRelativeTime(project.lastOpenedAt)}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div key={`list-${statusFilter}-${favoritesOnly}`} className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden aven-card-swap">
          {filtered.map((project) => {
            const stats = countTreeStats(project.files, ignoredDirs);
            return (
              <div
                key={project.id}
                onClick={() => onOpenProject(project.id)}
                onContextMenu={(e) => openContextMenu(e, project)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onOpenProject(project.id)}
                className="group relative flex items-center justify-between gap-4 px-5 py-3 hover:bg-[var(--bg-hover)] transition-colors duration-[160ms] cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ProjectProfileIcon project={project} size="sm" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--text-primary)] truncate">{project.name}</div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">{project.path}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="hidden sm:inline text-xs text-[var(--text-muted)] tabular-nums group-hover:opacity-0 transition-opacity duration-[160ms]">
                    {project.status} · {stats.files} files · {formatRelativeTime(project.lastOpenedAt)}
                  </span>
                  <div
                    className={`absolute right-4 flex items-center gap-1 transition-opacity duration-[160ms] ${
                      openMenuId === project.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(project.id);
                      }}
                      aria-label={project.favorite ? `Unpin ${project.name}` : `Pin ${project.name}`}
                      className={`aven-press h-8 w-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-active)] ${
                        project.favorite ? 'text-amber-500' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <Star className={`h-3.5 w-3.5 ${project.favorite ? 'fill-amber-500' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenEditor(project.id);
                      }}
                      className="aven-press h-8 w-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-active)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={openMenuId === project.id}
                      aria-label={`More actions for ${project.name}`}
                      onClick={(e) => openButtonMenu(e, project)}
                      className={`aven-press h-8 w-8 rounded-full flex items-center justify-center transition-colors ${
                        openMenuId === project.id
                          ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-active)]'
                      }`}
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AvenMenu
        open={Boolean(menuState)}
        anchor={menuState?.anchor ?? null}
        items={menuItems}
        onClose={() => setMenuState(null)}
        align="left"
        width={196}
        ariaLabel={menuState ? `Actions for ${menuState.project.name}` : 'Project actions'}
        returnFocusEl={menuState?.triggerEl ?? null}
      />
    </div>
  );
}
