import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { Project, ProjectTask, TaskPriority, TaskStatus } from '../../types/aven';
import { TASK_COLOR_THEMES, TaskEditorModal } from '../workspace/TaskEditorModal';
import { AvenSelect } from '../common/AvenSelect';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface GlobalTasksViewProps {
  projects: Project[];
  onOpenProject: (projectId: string) => void;
  onAddTask: (projectId: string, task: ProjectTask) => void;
  onUpdateTask: (projectId: string, taskId: string, patch: Partial<ProjectTask>) => void;
  onDeleteTask: (projectId: string, taskId: string) => void;
}

interface FlatTask {
  projectId: string;
  projectName: string;
  projectColor: string;
  task: ProjectTask;
}

const COLUMNS: Array<{ id: TaskStatus; label: string; dot: string; dotColor: string }> = [
  { id: 'todo', label: 'To do', dot: 'bg-slate-400', dotColor: '#94A3B8' },
  { id: 'in_progress', label: 'In progress', dot: 'bg-amber-500', dotColor: '#F59E0B' },
  { id: 'in_review', label: 'In review', dot: 'bg-violet-500', dotColor: '#8B5CF6' },
  { id: 'done', label: 'Done', dot: 'bg-emerald-500', dotColor: '#10B981' },
];

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  high: 'text-rose-600 dark:text-rose-300 bg-rose-500/12',
  medium: 'text-amber-600 dark:text-amber-300 bg-amber-500/12',
  low: 'text-slate-600 dark:text-slate-300 bg-slate-500/12',
};

export function GlobalTasksView({
  projects,
  onOpenProject,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
}: GlobalTasksViewProps) {
  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [dragItem, setDragItem] = useState<{ projectId: string; taskId: string } | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);

  const [creatingStatus, setCreatingStatus] = useState<TaskStatus | null>(null);
  const [createProjectId, setCreateProjectId] = useState<string>(projects[0]?.id ?? '');
  const [editing, setEditing] = useState<FlatTask | null>(null);

  const allTasks = useMemo<FlatTask[]>(() => {
    const out: FlatTask[] = [];
    for (const p of projects) {
      if (p.status === 'Archived') continue;
      for (const task of p.tasks) {
        out.push({
          projectId: p.id,
          projectName: p.name,
          projectColor: p.accentColor,
          task,
        });
      }
    }
    return out;
  }, [projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTasks.filter(({ projectId, projectName, task }) => {
      if (projectFilter !== 'all' && projectId !== projectFilter) return false;
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        task.description.toLowerCase().includes(q) ||
        projectName.toLowerCase().includes(q) ||
        task.category.toLowerCase().includes(q)
      );
    });
  }, [allTasks, query, projectFilter, statusFilter, priorityFilter]);

  const activeProjects = useMemo(
    () => projects.filter((p) => p.status !== 'Archived'),
    [projects]
  );

  const openCount = allTasks.filter((t) => t.task.status !== 'done').length;
  const doneCount = allTasks.filter((t) => t.task.status === 'done').length;

  const handleOpenCreate = (status: TaskStatus = 'todo') => {
    if (activeProjects.length === 0) return;
    setCreateProjectId(projectFilter !== 'all' ? projectFilter : activeProjects[0].id);
    setCreatingStatus(status);
  };

  const handleDropOnColumn = (targetStatus: TaskStatus) => {
    if (dragItem) {
      onUpdateTask(dragItem.projectId, dragItem.taskId, {
        status: targetStatus,
        updatedAt: new Date().toISOString(),
      });
    }
    setDragItem(null);
    setDragOverCol(null);
  };

  const renderCard = (item: FlatTask) => {
    const { projectId, projectName, projectColor, task } = item;
    const theme = task.color ? TASK_COLOR_THEMES[task.color] : null;
    const subtasksDone = task.subtasks?.filter((s) => s.done).length ?? 0;
    const subtasksTotal = task.subtasks?.length ?? 0;

    return (
      <div
        key={`${projectId}-${task.id}`}
        draggable
        onDragStart={() => setDragItem({ projectId, taskId: task.id })}
        onDragEnd={() => {
          setDragItem(null);
          setDragOverCol(null);
        }}
        className={`group rounded-2xl p-3.5 border transition-all cursor-grab active:cursor-grabbing ${
          theme
            ? `${theme.cardBg} ${theme.border}`
            : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenProject(projectId)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] truncate max-w-[175px]"
            title={`Open ${projectName}`}
          >
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: projectColor }}
            />
            <span className="truncate">{projectName}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60" />
          </button>

          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
            <button
              type="button"
              onClick={() => setEditing(item)}
              aria-label={`Edit ${task.title}`}
              className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteTask(projectId, task.id)}
              aria-label={`Delete ${task.title}`}
              className="p-1 rounded-md text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        <h3
          className={`mt-2 text-[13px] font-medium leading-snug ${
            task.status === 'done'
              ? 'line-through text-[var(--text-muted)]'
              : theme
                ? theme.title
                : 'text-[var(--text-primary)]'
          }`}
        >
          {task.title}
        </h3>

        {task.description && (
          <p className="mt-1 text-[11px] text-[var(--text-secondary)] line-clamp-2">
            {task.description}
          </p>
        )}

        <div className="mt-3 flex items-center justify-between gap-2 text-[10px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`px-1.5 py-0.5 rounded font-medium capitalize ${PRIORITY_BADGE[task.priority]}`}>
              {task.priority}
            </span>
            {subtasksTotal > 0 && (
              <span className="font-mono text-[var(--text-muted)] tabular-nums">
                {subtasksDone}/{subtasksTotal}
              </span>
            )}
          </div>
          {task.dueDate && (
            <span className="font-mono text-[var(--text-muted)] tabular-nums">
              {task.dueDate}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-6 sm:px-8 pt-4 pb-12 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-[-0.025em] text-[var(--text-primary)]">
            Tasks
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {openCount} open · {doneCount} done across {activeProjects.length} projects
          </p>
        </div>

        <button
          type="button"
          disabled={activeProjects.length === 0}
          onClick={() => handleOpenCreate('todo')}
          className="btn-primary h-10 pl-2.5 pr-4 rounded-full inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap disabled:opacity-50"
        >
          <span className="h-6 w-6 rounded-full border border-current/25 flex items-center justify-center">
            <Plus className="h-3 w-3" />
          </span>
          New Task
        </button>
      </header>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks or projects..."
            className="w-full h-10 pl-10 pr-4 text-xs rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
          />
        </div>

        <AvenSelect
          value={projectFilter}
          onChange={setProjectFilter}
          variant="pill"
          minMenuWidth={200}
          ariaLabel="Filter by project"
          options={[
            { value: 'all', label: 'All projects' },
            ...activeProjects.map((p) => ({
              value: p.id,
              label: p.name,
              dotColor: p.accentColor,
            })),
          ]}
        />

        <AvenSelect<'all' | TaskStatus>
          value={statusFilter}
          onChange={setStatusFilter}
          variant="pill"
          minMenuWidth={172}
          ariaLabel="Filter by status"
          options={[
            { value: 'all', label: 'All statuses' },
            ...COLUMNS.map((c) => ({
              value: c.id,
              label: c.label,
              dotColor: c.dotColor,
            })),
          ]}
        />

        <AvenSelect<'all' | TaskPriority>
          value={priorityFilter}
          onChange={setPriorityFilter}
          variant="pill"
          minMenuWidth={164}
          ariaLabel="Filter by priority"
          options={[
            { value: 'all', label: 'All priorities' },
            { value: 'high', label: 'High', dotColor: '#F43F5E' },
            { value: 'medium', label: 'Medium', dotColor: '#F59E0B' },
            { value: 'low', label: 'Low', dotColor: '#94A3B8' },
          ]}
        />

        <button
          type="button"
          onClick={() => setViewMode((m) => (m === 'board' ? 'list' : 'board'))}
          aria-label={viewMode === 'board' ? 'Switch to list view' : 'Switch to board view'}
          className="aven-press h-10 w-10 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0 ml-auto"
        >
          {viewMode === 'board' ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] py-14 px-6 text-center space-y-3">
          <EmptyStateIllustration kind={allTasks.length === 0 ? 'tasks' : 'search'} size="md" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {allTasks.length === 0 ? 'No tasks across your projects yet' : 'No tasks match your filters'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Tasks created here stay synced directly inside their originating project.
            </p>
          </div>
          {activeProjects.length > 0 && (
            <button
              type="button"
              onClick={() => handleOpenCreate('todo')}
              className="btn-primary mt-1 px-5 py-2.5 rounded-full text-xs font-medium"
            >
              Add First Task
            </button>
          )}
        </div>
      ) : viewMode === 'board' ? (
        <div key={`board-${projectFilter}-${statusFilter}-${priorityFilter}`} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start aven-card-swap">
          {COLUMNS.map((col) => {
            const colItems = filtered.filter((i) => i.task.status === col.id);
            const isOver = dragOverCol === col.id;
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(col.id);
                }}
                onDragLeave={() => setDragOverCol((cur) => (cur === col.id ? null : cur))}
                onDrop={() => handleDropOnColumn(col.id)}
                className={`rounded-[24px] p-4 bg-[var(--bg-surface)] border transition-colors min-h-[260px] flex flex-col gap-3 ${
                  isOver ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/30' : 'border-[var(--border-hairline)]'
                }`}
              >
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                    <h2 className="text-xs font-semibold text-[var(--text-primary)]">{col.label}</h2>
                    <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                      {colItems.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={activeProjects.length === 0}
                    onClick={() => handleOpenCreate(col.id)}
                    aria-label={`Add task to ${col.label}`}
                    className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-2.5 flex-1">
                  {colItems.map(renderCard)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div key={`list-${projectFilter}-${statusFilter}-${priorityFilter}`} className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden aven-card-swap">
          {filtered.map((item) => {
            const { projectId, projectName, projectColor, task } = item;
            const isDone = task.status === 'done';
            return (
              <div
                key={`${projectId}-${task.id}`}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-5 py-3 hover:bg-[var(--bg-hover)] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTask(projectId, task.id, {
                        status: isDone ? 'todo' : 'done',
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    aria-label={isDone ? 'Mark as to do' : 'Mark as done'}
                    className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                      isDone
                        ? 'bg-emerald-500 border-emerald-500 text-[#F7F9FA]'
                        : 'border-[var(--border-strong)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {isDone && <Check className="h-3 w-3" />}
                  </button>
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium truncate ${
                        isDone ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {task.title}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenProject(projectId)}
                      className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: projectColor }}
                      />
                      {projectName}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <AvenSelect<TaskStatus>
                    value={task.status}
                    onChange={(status) =>
                      onUpdateTask(projectId, task.id, {
                        status,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    variant="compact"
                    align="right"
                    minMenuWidth={152}
                    ariaLabel={`Status for ${task.title}`}
                    options={COLUMNS.map((c) => ({
                      value: c.id,
                      label: c.label,
                      dotColor: c.dotColor,
                    }))}
                  />
                  <span className={`px-2 py-0.5 rounded text-[10px] font-medium capitalize ${PRIORITY_BADGE[task.priority]}`}>
                    {task.priority}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditing(item)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-active)]"
                    aria-label={`Edit ${task.title}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTask(projectId, task.id)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10"
                    aria-label={`Delete ${task.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Task (with project selector) */}
      {creatingStatus && (
        <div className="relative">
          <TaskEditorModal
            initialStatus={creatingStatus}
            onClose={() => setCreatingStatus(null)}
            onSave={(task) => {
              if (createProjectId) {
                onAddTask(createProjectId, task);
              }
            }}
          />
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 px-4 py-2 rounded-full aven-overlay text-xs">
            <span className="text-[var(--text-muted)]">Project:</span>
            <AvenSelect
              value={createProjectId}
              onChange={setCreateProjectId}
              variant="ghost"
              minMenuWidth={200}
              ariaLabel="Target project"
              className="font-medium text-[var(--text-primary)] px-2 py-0.5 rounded-full"
              options={activeProjects.map((p) => ({
                value: p.id,
                label: p.name,
                dotColor: p.accentColor,
              }))}
            />
          </div>
        </div>
      )}

      {/* Edit existing task */}
      {editing && (
        <TaskEditorModal
          initialStatus={editing.task.status}
          editingTask={editing.task}
          onClose={() => setEditing(null)}
          onSave={(updated) => {
            onUpdateTask(editing.projectId, editing.task.id, updated);
          }}
        />
      )}
    </div>
  );
}
