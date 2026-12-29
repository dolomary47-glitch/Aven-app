import { useMemo, useState } from 'react';
import { ArrowUpRight, ExternalLink, Import, Plus, Search, SlidersHorizontal, Star } from 'lucide-react';
import { ActivityEvent, EditorConfig, Project, ProjectStatus } from '../../types/aven';
import { formatRelativeTime } from '../../services/storage';
import { ProjectProfileIcon } from '../common/ProjectProfileIcon';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface HomeViewProps {
  projects: Project[];
  activities: ActivityEvent[];
  defaultEditor: EditorConfig;
  onOpenProject: (projectId: string) => void;
  onOpenEditor: (projectId: string) => void;
  onToggleFavorite: (projectId: string) => void;
  onCreateProject: () => void;
  onImportProject: () => void;
  onOpenSearch: () => void;
  onViewAllProjects: () => void;
  onOpenProjectActivity: (projectId: string) => void;
}

const FILTER_TABS: Array<'All' | ProjectStatus> = ['All', 'Active', 'Planning', 'Paused'];

function statusProgressLevel(status: ProjectStatus): number {
  switch (status) {
    case 'Completed':
      return 5;
    case 'Active':
      return 4;
    case 'Planning':
      return 2;
    case 'Paused':
      return 1;
    default:
      return 0;
  }
}

export function HomeView({
  projects,
  activities,
  defaultEditor,
  onOpenProject,
  onOpenEditor,
  onToggleFavorite,
  onCreateProject,
  onImportProject,
  onOpenSearch,
  onViewAllProjects,
  onOpenProjectActivity,
}: HomeViewProps) {
  const [filter, setFilter] = useState<'All' | ProjectStatus>('All');
  const [showFilters, setShowFilters] = useState(false);

  const nonArchived = useMemo(
    () => projects.filter((p) => p.status !== 'Archived'),
    [projects]
  );

  const activeCount = nonArchived.filter((p) => p.status === 'Active').length;
  const pinnedCount = nonArchived.filter((p) => p.favorite).length;

  const displayed = useMemo(() => {
    return [...nonArchived]
      .filter((p) => (filter === 'All' ? true : p.status === filter))
      .sort((a, b) => new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime())
      .slice(0, 6);
  }, [nonArchived, filter]);

  const recentActivities = useMemo(() => activities.slice(0, 4), [activities]);

  return (
    <div className="max-w-6xl mx-auto px-6 sm:px-8 pt-4 pb-12 space-y-8">
      {/* Bold Architectural Display Header */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <h1 className="font-display text-[36px] sm:text-[52px] font-medium tracking-[0.04em] leading-none text-[var(--text-primary)] select-none">
            W
            <span className="relative inline-block">
              O
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--lime)] absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
              />
            </span>
            RKSPACE
          </h1>

          <button
            type="button"
            onClick={onCreateProject}
            className="btn-primary h-12 pl-3 pr-5 rounded-full inline-flex items-center gap-2.5 text-[13px] font-medium whitespace-nowrap shrink-0"
          >
            <span className="h-7 w-7 rounded-full border border-current/25 flex items-center justify-center">
              <Plus className="h-3.5 w-3.5" />
            </span>
            New Project
          </button>
        </div>

        {/* Quiet High-Contrast Display Counters */}
        <div className="flex items-end gap-10 shrink-0 tabular-nums">
          <div className="flex items-baseline gap-2 relative">
            <span className="font-display text-[40px] sm:text-[48px] font-normal tracking-[-0.03em] leading-none text-[var(--text-primary)]">
              {nonArchived.length}
            </span>
            <span className="text-sm text-[var(--text-muted)]">Projects</span>
            {activeCount > 0 && (
              <span className="ml-0.5 self-start -mt-1 px-2 py-0.5 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] text-[11px] font-semibold">
                {activeCount} live
              </span>
            )}
          </div>

          <div className="flex items-baseline gap-2">
            <span className="font-display text-[40px] sm:text-[48px] font-normal tracking-[-0.03em] leading-none text-[var(--text-primary)]">
              {pinnedCount}
            </span>
            <span className="text-sm text-[var(--text-muted)]">Pinned</span>
          </div>
        </div>
      </section>

      {/* Section Header + Circular Action Buttons */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-baseline gap-4">
            <h2 className="font-display text-2xl font-medium tracking-[-0.025em] text-[var(--text-primary)]">
              Recent Projects
            </h2>
            <button
              type="button"
              onClick={onViewAllProjects}
              className="text-xs font-medium text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)] tabular-nums"
            >
              {nonArchived.length} Projects
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={onOpenSearch}
              title="Search (Ctrl + K)"
              aria-label="Search projects"
              className="aven-press h-10 w-10 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              title="Toggle filters"
              aria-label="Toggle filters"
              aria-expanded={showFilters || filter !== 'All'}
              className={`aven-press h-10 w-10 rounded-full border flex items-center justify-center shrink-0 ${
                showFilters || filter !== 'All'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <SlidersHorizontal
                className={`h-4 w-4 transition-transform duration-[260ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${
                  showFilters || filter !== 'All' ? 'rotate-90' : 'rotate-0'
                }`}
              />
            </button>
            <div
              className="aven-reveal-x shrink-0"
              data-open={showFilters || filter !== 'All' ? 'true' : 'false'}
              aria-hidden={!(showFilters || filter !== 'All')}
            >
              <div className="aven-reveal-x-inner flex items-center gap-1.5 pr-1">
                {FILTER_TABS.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    tabIndex={showFilters || filter !== 'All' ? 0 : -1}
                    onClick={() => setFilter(tab)}
                    className={`aven-press h-10 px-4 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 ${
                      filter === tab
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={onImportProject}
              title="Import existing folder"
              aria-label="Import folder"
              className="aven-press h-10 px-4 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0"
            >
              <Import className="h-3.5 w-3.5" />
              Import
            </button>
          </div>
        </div>

        {/* Sculpted Hairline Cards Grid with Concentric Cutout Notch */}
        {displayed.length === 0 ? (
          <div className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] py-14 px-6 text-center space-y-3">
            <EmptyStateIllustration kind="projects" size="md" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {projects.length === 0 ? 'Your workspace is ready' : 'No projects match this filter'}
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                {projects.length === 0
                  ? 'Create a fresh local project or import an existing folder to get started.'
                  : 'Try another filter or spin up a new project.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onCreateProject}
              className="btn-primary mt-1 px-5 py-2.5 rounded-full text-xs font-medium"
            >
              Create Project
            </button>
          </div>
        ) : (
          <div key={filter} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 aven-card-swap">
            {displayed.map((project) => {
              const level = statusProgressLevel(project.status);
              return (
                <div
                  key={project.id}
                  onClick={() => onOpenProject(project.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && onOpenProject(project.id)}
                  className="card-notch aven-press group relative flex flex-col justify-between p-6 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] cursor-pointer hover:-translate-y-0.5 min-h-[212px]"
                >
                  {/* Signature Cutout Corner Arrow Button */}
                  <div className="absolute top-0 right-0 h-14 w-14 rounded-bl-[24px] bg-[var(--bg-canvas)] flex items-start justify-end p-1">
                    <span className="h-11 w-11 rounded-full bg-[var(--bg-subtle)] group-hover:bg-[var(--lime)] text-[var(--text-primary)] group-hover:text-[var(--lime-ink)] flex items-center justify-center transition-colors duration-[160ms]">
                      <ArrowUpRight className="h-4 w-4 transition-transform duration-[160ms] group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </span>
                  </div>

                  {/* Top glyph & hover quick icons */}
                  <div>
                    <div className="flex items-center gap-2">
                      <ProjectProfileIcon project={project} />
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-[160ms]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(project.id);
                          }}
                          aria-label={project.favorite ? `Unpin ${project.name}` : `Pin ${project.name}`}
                          className={`aven-press h-8 w-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] ${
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
                          title={`Open in ${defaultEditor.name}`}
                          aria-label={`Open ${project.name} in ${defaultEditor.name}`}
                          className="aven-press h-8 w-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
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

                  {/* Bottom row: quiet source + status progression dots */}
                  <div className="mt-6 flex items-end justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-[var(--text-muted)] mb-1">Stack</div>
                      <div className="text-xs font-medium text-[var(--text-secondary)] truncate max-w-[160px]">
                        {project.technologies[0] ?? project.type}
                        {project.technologies[1] ? ` · ${project.technologies[1]}` : ''}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[11px] text-[var(--text-muted)] mb-1.5">{project.status}</div>
                      <div className="flex items-center gap-1" aria-label={`Status ${project.status}`}>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <span
                            key={n}
                            className="h-2.5 w-2.5 rounded-full"
                            style={{
                              backgroundColor:
                                n <= level
                                  ? n === 5
                                    ? '#65D34C'
                                    : n >= 4
                                      ? '#B7F452'
                                      : n >= 2
                                        ? '#F8C146'
                                        : '#F26A4B'
                                  : 'var(--bg-subtle)',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact Recent Activity */}
      {recentActivities.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="aven-label text-[var(--text-muted)]">Recent Activity</h2>
            <span className="text-[11px] text-[var(--text-muted)]">
              Select an item to open project activity
            </span>
          </div>
          <div className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
            {recentActivities.map((item) => {
              const exists = projects.some((p) => p.id === item.projectId);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!exists}
                  onClick={() => exists && onOpenProjectActivity(item.projectId)}
                  className="w-full flex items-center justify-between gap-4 px-5 py-3 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-60 disabled:cursor-default transition-colors"
                >
                  <span className="truncate min-w-0">
                    <span className="font-medium text-[var(--text-primary)]">{item.projectName}</span>{' '}
                    {item.action}{' '}
                    {item.target && (
                      <span className="font-mono text-[var(--text-primary)]">{item.target}</span>
                    )}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                    {formatRelativeTime(item.timestamp)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
