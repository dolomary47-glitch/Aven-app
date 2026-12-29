import { useMemo, useState } from 'react';
import { ActivityCategory, ActivityEvent, Project } from '../../types/aven';
import { formatRelativeTime } from '../../services/storage';
import { AvenSelect } from '../common/AvenSelect';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface ActivityViewProps {
  activities: ActivityEvent[];
  projects: Project[];
  onOpenProject: (projectId: string) => void;
  scopedProjectId?: string;
}

const CATEGORIES: Array<{ id: 'all' | ActivityCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'file', label: 'Files' },
  { id: 'editor', label: 'Editor' },
  { id: 'git', label: 'Git' },
  { id: 'task', label: 'Tasks' },
  { id: 'note', label: 'Notes' },
];

export function ActivityView({ activities, projects, onOpenProject, scopedProjectId }: ActivityViewProps) {
  const [category, setCategory] = useState<'all' | ActivityCategory>('all');
  const [projectFilter, setProjectFilter] = useState<string>(scopedProjectId ?? 'all');

  const filtered = useMemo(() => {
    const activeProject = scopedProjectId ?? projectFilter;
    return activities.filter((evt) => {
      if (activeProject !== 'all' && evt.projectId !== activeProject) return false;
      if (category !== 'all' && evt.category !== category) return false;
      return true;
    });
  }, [activities, category, projectFilter, scopedProjectId]);

  return (
    <div className={scopedProjectId ? 'max-w-3xl mx-auto px-8 py-8 space-y-6' : 'max-w-6xl mx-auto px-6 sm:px-8 pt-4 pb-12 space-y-6'}>
      {!scopedProjectId && (
        <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-[-0.025em] text-[var(--text-primary)]">
          Activity
        </h1>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`aven-press px-3 py-1.5 text-xs rounded-lg whitespace-nowrap shrink-0 ${
                category === cat.id
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {!scopedProjectId && (
          <AvenSelect
            value={projectFilter}
            onChange={setProjectFilter}
            variant="pill"
            align="right"
            minMenuWidth={200}
            ariaLabel="Filter by project"
            className="h-9 px-3.5"
            options={[
              { value: 'all', label: 'All projects' },
              ...projects.map((p) => ({
                value: p.id,
                label: p.name,
                dotColor: p.accentColor,
              })),
            ]}
          />
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] py-14 px-6 text-center space-y-2.5">
          <EmptyStateIllustration kind="activity" size="md" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {activities.length === 0 ? 'No activity recorded yet' : 'No activity matches this filter'}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Changes to files, tasks, Git commits, and editor launches appear here automatically.
          </p>
        </div>
      ) : (
        <div key={`${category}-${projectFilter}`} className={`aven-card-swap ${scopedProjectId ? 'border-t border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]' : 'rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-6 py-2 divide-y divide-[var(--border-hairline)]'}`}>
          {filtered.map((evt) => (
            <div key={evt.id} className="flex items-baseline justify-between gap-4 py-3">
              <p className="text-[13px] text-[var(--text-secondary)] min-w-0 leading-relaxed">
                {!scopedProjectId && (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenProject(evt.projectId)}
                      className="font-medium text-[var(--text-primary)] hover:underline"
                    >
                      {evt.projectName}
                    </button>{' '}
                  </>
                )}
                <span>{evt.action}</span>
                {evt.target && (
                  <>
                    {' '}
                    <span className="font-mono text-xs text-[var(--text-primary)] break-all">
                      {evt.target}
                    </span>
                  </>
                )}
              </p>
              <span className="text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                {formatRelativeTime(evt.timestamp)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
