import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  GripVertical,
  ListChecks,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  Project,
  ProjectTask,
  TaskColor,
  TaskPriority,
  TaskStatus,
} from '../../types/aven';
import { TASK_COLOR_THEMES, TaskEditorModal } from './TaskEditorModal';
import { AvenSelect } from '../common/AvenSelect';
import { AvenMenu, AvenMenuAnchor, AvenMenuEntry } from '../common/AvenMenu';

interface WorkspaceTasksProps {
  project: Project;
  onAddTask: (task: ProjectTask) => void;
  onUpdateTask: (taskId: string, patch: Partial<ProjectTask>) => void;
  onDeleteTask: (taskId: string) => void;
  onReorderTasks: (
    nextTasks: ProjectTask[],
    movedTask?: ProjectTask,
    newStatus?: TaskStatus
  ) => void;
}

const COLUMNS: Array<{ id: TaskStatus; label: string; dotColor: string }> = [
  { id: 'todo', label: 'Todo list', dotColor: '#3B82F6' },
  { id: 'in_progress', label: 'In Progress', dotColor: '#F59E0B' },
  { id: 'in_review', label: 'In Review', dotColor: '#EC4899' },
  { id: 'done', label: 'Done', dotColor: '#10B981' },
];

const FALLBACK_COLORS: TaskColor[] = [
  'blue',
  'violet',
  'amber',
  'emerald',
  'pink',
  'rose',
  'cyan',
];

function resolveCardColor(task: ProjectTask, index: number): TaskColor {
  if (task.color && TASK_COLOR_THEMES[task.color]) return task.color;
  if (task.status === 'done') return 'cyan';
  if (task.status === 'in_progress') return 'amber';
  if (task.status === 'in_review') return 'pink';
  return FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

function computeProgress(task: ProjectTask): number {
  if (task.status === 'done') return 100;
  if (task.subtasks && task.subtasks.length > 0) {
    const done = task.subtasks.filter((s) => s.done).length;
    return Math.round((done / task.subtasks.length) * 100);
  }
  return Math.max(0, Math.min(100, task.progress ?? 0));
}

function formatBoardDate(): { month: string; subtitle: string } {
  const now = new Date();
  const month = now.toLocaleDateString('en-US', { month: 'long' });
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
  const shortMonth = now.toLocaleDateString('en-US', { month: 'short' });
  const day = now.getDate();
  const year = now.getFullYear();
  const suffix =
    day % 10 === 1 && day !== 11
      ? 'st'
      : day % 10 === 2 && day !== 12
        ? 'nd'
        : day % 10 === 3 && day !== 13
          ? 'rd'
          : 'th';
  return { month, subtitle: `Today is ${weekday}, ${shortMonth} ${day}${suffix}, ${year}` };
}

interface DropIndicator {
  status: TaskStatus;
  targetTaskId: string | null;
  position: 'before' | 'after' | 'end';
}

export function WorkspaceTasks({
  project,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  onReorderTasks,
}: WorkspaceTasksProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [modalInitialStatus, setModalInitialStatus] = useState<TaskStatus>('todo');
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null);

  const [cardMenu, setCardMenu] = useState<{
    task: ProjectTask;
    anchor: AvenMenuAnchor;
    triggerEl?: HTMLElement | null;
  } | null>(null);
  const [colMenu, setColMenu] = useState<{
    colId: TaskStatus;
    hasTasks: boolean;
    anchor: AvenMenuAnchor;
    triggerEl?: HTMLElement | null;
  } | null>(null);
  const openCardMenu = cardMenu?.task.id ?? null;
  const openColMenu = colMenu?.colId ?? null;

  // Drag-and-drop state
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);

  const dateInfo = useMemo(() => formatBoardDate(), []);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const t of project.tasks) {
      if (t.category) set.add(t.category);
      for (const tg of t.tags ?? []) set.add(tg);
    }
    return Array.from(set).sort();
  }, [project.tasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return project.tasks.filter((task) => {
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      if (tagFilter !== 'all') {
        const matchesCat = task.category === tagFilter;
        const matchesTag = (task.tags ?? []).includes(tagFilter);
        if (!matchesCat && !matchesTag) return false;
      }
      if (q) {
        const hay = `${task.title} ${task.description} ${task.category} ${(task.tags ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [project.tasks, priorityFilter, tagFilter, searchQuery]);

  const activeFilterCount =
    (priorityFilter !== 'all' ? 1 : 0) +
    (tagFilter !== 'all' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const openCreateModal = (col: TaskStatus) => {
    setEditingTask(null);
    setModalInitialStatus(col);
    setModalOpen(true);
  };

  const openEditModal = (task: ProjectTask) => {
    setEditingTask(task);
    setModalInitialStatus(task.status);
    setModalOpen(true);
    setCardMenu(null);
  };

  const handleSaveTask = (task: ProjectTask, isEdit: boolean) => {
    if (isEdit) {
      onUpdateTask(task.id, task);
    } else {
      onAddTask(task);
    }
  };

  const toggleCardSubtask = (task: ProjectTask, subtaskId: string) => {
    if (!task.subtasks) return;
    const nextSubtasks = task.subtasks.map((s) =>
      s.id === subtaskId ? { ...s, done: !s.done } : s
    );
    const allDone = nextSubtasks.every((s) => s.done);
    onUpdateTask(task.id, {
      subtasks: nextSubtasks,
      status: allDone ? 'done' : task.status === 'done' ? 'in_progress' : task.status,
      updatedAt: new Date().toISOString(),
    });
  };

  const setManualProgress = (task: ProjectTask, pct: number) => {
    if (task.subtasks && task.subtasks.length > 0) return;
    onUpdateTask(task.id, {
      progress: pct,
      status: pct === 100 ? 'done' : task.status === 'done' ? 'in_progress' : task.status,
      updatedAt: new Date().toISOString(),
    });
  };

  // Exact drag-and-drop reordering across or within columns
  const executeDrop = (target: DropIndicator) => {
    if (!draggedId) return;
    const source = project.tasks.find((t) => t.id === draggedId);
    if (!source) return;

    const updatedSource: ProjectTask = {
      ...source,
      status: target.status,
      progress:
        target.status === 'done' && (!source.subtasks || source.subtasks.length === 0)
          ? 100
          : source.progress,
      updatedAt: new Date().toISOString(),
    };

    // Remove dragged item
    const withoutDragged = project.tasks.filter((t) => t.id !== draggedId);

    if (target.targetTaskId && target.targetTaskId !== draggedId) {
      const targetIdx = withoutDragged.findIndex((t) => t.id === target.targetTaskId);
      if (targetIdx !== -1) {
        const insertAt = target.position === 'before' ? targetIdx : targetIdx + 1;
        const nextTasks = [
          ...withoutDragged.slice(0, insertAt),
          updatedSource,
          ...withoutDragged.slice(insertAt),
        ];
        onReorderTasks(nextTasks, updatedSource, target.status);
        setDraggedId(null);
        setDropIndicator(null);
        return;
      }
    }

    // Fallback: append after the last task in the target column
    let lastInCol = -1;
    withoutDragged.forEach((t, idx) => {
      if (t.status === target.status) lastInCol = idx;
    });
    const insertAt = lastInCol >= 0 ? lastInCol + 1 : withoutDragged.length;
    const nextTasks = [
      ...withoutDragged.slice(0, insertAt),
      updatedSource,
      ...withoutDragged.slice(insertAt),
    ];
    onReorderTasks(nextTasks, updatedSource, target.status);
    setDraggedId(null);
    setDropIndicator(null);
  };

  const sortColumnByPriority = (col: TaskStatus) => {
    const rank: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };
    const colTasks = project.tasks
      .filter((t) => t.status === col)
      .sort((a, b) => rank[a.priority] - rank[b.priority]);
    const otherTasks = project.tasks.filter((t) => t.status !== col);
    onReorderTasks([...otherTasks, ...colTasks]);
    setColMenu(null);
  };

  const clearDoneTasks = () => {
    onReorderTasks(project.tasks.filter((t) => t.status !== 'done'));
    setColMenu(null);
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      {/* Top Board Toolbar (matching reference header layout) */}
      <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] shrink-0">
        <div className="min-w-0">
          <div className="font-display text-lg font-semibold leading-tight tracking-[-0.025em] text-[var(--text-primary)]">
            {dateInfo.month}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-0.5">
            {dateInfo.subtitle}
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 text-sm">
          <span className="font-display font-semibold text-[var(--text-primary)]">Board</span>
          <span className="text-[var(--text-muted)]">—</span>
          <span className="text-[var(--text-secondary)]">{project.name}</span>
          <span className="ml-1 px-2 py-0.5 rounded-full bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
            {project.tasks.length}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              className={`aven-press inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                filtersOpen || activeFilterCount > 0
                  ? 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] text-[10px] font-bold leading-none tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {filtersOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setFiltersOpen(false)} />
                <div className="aven-overlay absolute right-0 top-11 z-30 w-64 p-4 rounded-2xl space-y-3 animate-modal-in">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search tasks..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">Priority</span>
                    <div className="flex flex-wrap gap-1">
                      {(['all', 'high', 'medium', 'low'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPriorityFilter(p)}
                          className={`px-2.5 py-1 rounded-full text-[11px] capitalize font-medium transition-colors ${
                            priorityFilter === p
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {allTags.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-[var(--text-muted)]">Tag</span>
                      <AvenSelect
                        value={tagFilter}
                        onChange={setTagFilter}
                        variant="compact"
                        ariaLabel="Filter by tag"
                        className="w-full"
                        options={[
                          { value: 'all', label: 'All tags' },
                          ...allTags.map((tag) => ({
                            value: tag,
                            label: `#${tag}`,
                          })),
                        ]}
                      />
                    </div>
                  )}

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setPriorityFilter('all');
                        setTagFilter('all');
                      }}
                      className="w-full pt-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => openCreateModal('todo')}
            className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Create task
          </button>
        </div>
      </div>

      {/* 4-Column Drag-and-Drop Pastel Kanban Board */}
      <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 min-h-full items-start">
          {COLUMNS.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col.id);
            const isColDropActive = dropIndicator?.status === col.id;

            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  // Only mark empty column area if not already hovering over a specific card
                  if (dropIndicator?.status !== col.id || dropIndicator.targetTaskId === null) {
                    setDropIndicator({ status: col.id, targetTaskId: null, position: 'end' });
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDropIndicator((prev) => (prev?.status === col.id ? null : prev));
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  executeDrop(
                    dropIndicator && dropIndicator.status === col.id
                      ? dropIndicator
                      : { status: col.id, targetTaskId: null, position: 'end' }
                  );
                }}
                className={`rounded-[24px] border p-3 flex flex-col gap-3 min-h-[260px] transition-all ${
                  isColDropActive
                    ? 'border-[var(--lime)] bg-[var(--lime)]/6 ring-2 ring-[var(--lime)]/35'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60'
                }`}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-0 w-0 border-y-[4px] border-y-transparent border-l-[6px] shrink-0"
                      style={{ borderLeftColor: col.dotColor }}
                      aria-hidden="true"
                    />
                    <h3 className="font-display text-[14px] font-semibold text-[var(--text-primary)] truncate">
                      {col.label}
                    </h3>
                    <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                      {colTasks.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5 relative">
                    <button
                      type="button"
                      onClick={() => openCreateModal(col.id)}
                      aria-label={`Add task to ${col.label}`}
                      title={`Add task to ${col.label}`}
                      className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={openColMenu === col.id}
                      onClick={(e) => {
                        const btn = e.currentTarget;
                        setColMenu((cur) =>
                          cur?.colId === col.id
                            ? null
                            : {
                                colId: col.id,
                                hasTasks: colTasks.length > 0,
                                anchor: { rect: btn.getBoundingClientRect() },
                                triggerEl: btn,
                              }
                        );
                      }}
                      aria-label={`Options for ${col.label}`}
                      className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <MoreVertical className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Cards Stack */}
                <div className="space-y-3 flex-1">
                  {colTasks.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => openCreateModal(col.id)}
                      className={`aven-press w-full py-10 px-4 rounded-xl border border-dashed text-center text-xs transition-colors ${
                        isColDropActive
                          ? 'border-[var(--lime)] text-[var(--text-primary)] bg-[var(--lime)]/10'
                          : 'border-[var(--border-strong)]/60 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]'
                      }`}
                    >
                      {draggedId ? 'Drop task here' : 'No tasks · Click to add'}
                    </button>
                  ) : (
                    colTasks.map((task, idx) => {
                      const theme = TASK_COLOR_THEMES[resolveCardColor(task, idx)];
                      const pct = computeProgress(task);
                      const filledDots = Math.round(pct / 10);
                      const hasSubtasks = Boolean(task.subtasks && task.subtasks.length > 0);
                      const doneSubCount = (task.subtasks ?? []).filter((s) => s.done).length;
                      const isDragging = draggedId === task.id;
                      const showInsertBefore =
                        dropIndicator?.status === col.id &&
                        dropIndicator.targetTaskId === task.id &&
                        dropIndicator.position === 'before' &&
                        draggedId !== task.id;
                      const showInsertAfter =
                        dropIndicator?.status === col.id &&
                        dropIndicator.targetTaskId === task.id &&
                        dropIndicator.position === 'after' &&
                        draggedId !== task.id;

                      const tags = [
                        task.category,
                        ...(task.tags ?? []),
                      ]
                        .filter((v, i, arr) => v && arr.indexOf(v) === i)
                        .slice(0, 3);

                      return (
                        <div key={task.id} className="relative">
                          {showInsertBefore && (
                            <div className="h-[3px] rounded-full bg-[var(--lime)] shadow-sm mb-2 transition-all" />
                          )}

                          <article
                            draggable
                            onDragStart={(e) => {
                              setDraggedId(task.id);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', task.id);
                            }}
                            onDragEnd={() => {
                              setDraggedId(null);
                              setDropIndicator(null);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (draggedId === task.id) return;
                              const rect = e.currentTarget.getBoundingClientRect();
                              const pos =
                                e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                              setDropIndicator({
                                status: col.id,
                                targetTaskId: task.id,
                                position: pos,
                              });
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const pos =
                                e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                              executeDrop({
                                status: col.id,
                                targetTaskId: task.id,
                                position: pos,
                              });
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setCardMenu({
                                task,
                                anchor: { point: { x: e.clientX, y: e.clientY } },
                                triggerEl: null,
                              });
                            }}
                            className={`aven-press group/card relative rounded-xl border p-4 space-y-3 cursor-grab active:cursor-grabbing transition-all select-none ${
                              theme.cardBg
                            } ${theme.border} ${
                              isDragging
                                ? 'opacity-40 scale-[0.97]'
                                : 'hover:-translate-y-0.5'
                            }`}
                          >
                            {/* Top Row: Tags + Drag Hint + Actions Menu */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                {tags.map((tg) => (
                                  <span
                                    key={tg}
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium leading-tight ${theme.chip}`}
                                  >
                                    #{tg}
                                  </span>
                                ))}
                                {task.priority === 'high' && (
                                  <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-700 dark:text-red-300 text-[11px] font-semibold leading-tight">
                                    #urgent
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0 relative">
                                <span
                                  className="opacity-0 group-hover/card:opacity-45 transition-opacity p-0.5 text-[var(--text-primary)]"
                                  aria-hidden="true"
                                >
                                  <GripVertical className="h-3.5 w-3.5" />
                                </span>
                                <button
                                  type="button"
                                  aria-haspopup="menu"
                                  aria-expanded={openCardMenu === task.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const btn = e.currentTarget;
                                    setCardMenu((cur) =>
                                      cur?.task.id === task.id
                                        ? null
                                        : {
                                            task,
                                            anchor: { rect: btn.getBoundingClientRect() },
                                            triggerEl: btn,
                                          }
                                    );
                                  }}
                                  aria-label={`Actions for ${task.title}`}
                                  className="aven-press p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                                >
                                  <MoreVertical className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Title & Note */}
                            <div
                              onClick={() => openEditModal(task)}
                              className="space-y-1.5 cursor-pointer"
                            >
                              <h4
                                className={`text-[14px] font-semibold leading-snug tracking-[-0.01em] ${theme.title}`}
                              >
                                {task.title}
                              </h4>
                              {task.description && (
                                <p className="text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                                  {task.description}
                                </p>
                              )}
                            </div>

                            {/* Interactive Subtask Checklist */}
                            {hasSubtasks && (
                              <div className="space-y-1.5 pt-0.5">
                                {task.subtasks!.map((st) => (
                                  <button
                                    key={st.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleCardSubtask(task, st.id);
                                    }}
                                    className="w-full flex items-center gap-2 text-left group/sub"
                                  >
                                    <span
                                      className={`h-4 w-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                        st.done
                                          ? `${theme.accentBg} text-[var(--bg-surface)] dark:text-[var(--lime-ink)]`
                                          : `border border-current/25 ${theme.title} bg-[var(--bg-surface)]/70`
                                      }`}
                                    >
                                      {st.done && <Check className="h-2.5 w-2.5" />}
                                    </span>
                                    <span
                                      className={`text-xs truncate transition-colors ${
                                        st.done
                                          ? 'line-through text-[var(--text-muted)]'
                                          : 'text-[var(--text-primary)]'
                                      }`}
                                    >
                                      {st.title}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}

                            {/* Signature 10-Dot Progress Bar (clickable when no subtasks!) */}
                            <div className="space-y-1.5 pt-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className={`font-medium ${theme.title}`}>Progress</span>
                                <span className={`font-semibold tabular-nums ${theme.title}`}>
                                  {pct}%
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {Array.from({ length: 10 }).map((_, dotIdx) => {
                                  const isFilled = dotIdx < filledDots;
                                  const targetPct = (dotIdx + 1) * 10;
                                  return (
                                    <button
                                      key={dotIdx}
                                      type="button"
                                      disabled={hasSubtasks}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setManualProgress(
                                          task,
                                          targetPct === pct ? dotIdx * 10 : targetPct
                                        );
                                      }}
                                      title={
                                        hasSubtasks
                                          ? 'Progress updates automatically from checklist'
                                          : `Set progress to ${targetPct}%`
                                      }
                                      aria-label={`Progress ${targetPct}%`}
                                      className={`h-2.5 flex-1 max-w-[14px] aspect-square rounded-full transition-transform ${
                                        isFilled ? theme.accentBg : theme.dotEmpty
                                      } ${!hasSubtasks ? 'cursor-pointer hover:scale-125' : 'cursor-default'}`}
                                    />
                                  );
                                })}
                              </div>
                            </div>

                            {/* Card Footer: Real due date, subtask count & priority */}
                            <div className="pt-1 flex items-center justify-between gap-2 text-[11px]">
                              <span className="inline-flex items-center gap-1 text-[var(--text-secondary)] capitalize font-medium">
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    task.priority === 'high'
                                      ? 'bg-red-500'
                                      : task.priority === 'medium'
                                        ? 'bg-amber-500'
                                        : 'bg-slate-400'
                                  }`}
                                />
                                {task.priority}
                              </span>

                              <div className="flex items-center gap-1.5">
                                {hasSubtasks && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium tabular-nums ${theme.chip}`}
                                  >
                                    <ListChecks className="h-3 w-3" />
                                    {doneSubCount}/{task.subtasks!.length}
                                  </span>
                                )}
                                {task.dueDate && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium tabular-nums ${theme.chip}`}
                                  >
                                    <Calendar className="h-3 w-3" />
                                    {task.dueDate.slice(5)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </article>

                          {showInsertAfter && (
                            <div className="h-[3px] rounded-full bg-[var(--lime)] shadow-sm mt-2 transition-all" />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <AvenMenu
        open={Boolean(colMenu)}
        anchor={colMenu?.anchor ?? null}
        onClose={() => setColMenu(null)}
        align="right"
        width={184}
        returnFocusEl={colMenu?.triggerEl ?? null}
        ariaLabel="Column actions"
        items={
          colMenu
            ? ([
                {
                  id: 'add-here',
                  label: 'Add task here',
                  icon: <Plus className="h-3.5 w-3.5" />,
                  onSelect: () => openCreateModal(colMenu.colId),
                },
                {
                  id: 'sort-priority',
                  label: 'Sort by priority',
                  onSelect: () => sortColumnByPriority(colMenu.colId),
                },
                ...(colMenu.colId === 'done' && colMenu.hasTasks
                  ? [
                      { type: 'separator' as const, id: 'sep-done' },
                      {
                        id: 'clear-done',
                        label: 'Clear completed',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        onSelect: clearDoneTasks,
                      },
                    ]
                  : []),
              ] satisfies AvenMenuEntry[])
            : []
        }
      />

      <AvenMenu
        open={Boolean(cardMenu)}
        anchor={cardMenu?.anchor ?? null}
        onClose={() => setCardMenu(null)}
        align="right"
        width={188}
        returnFocusEl={cardMenu?.triggerEl ?? null}
        ariaLabel={cardMenu ? `Actions for ${cardMenu.task.title}` : 'Task actions'}
        items={
          cardMenu
            ? ([
                {
                  id: 'edit',
                  label: 'Edit task',
                  icon: <Pencil className="h-3.5 w-3.5" />,
                  onSelect: () => openEditModal(cardMenu.task),
                },
                { type: 'separator', id: 'sep-move' },
                { type: 'label', id: 'lbl-move', label: 'Move to' },
                ...COLUMNS.filter((c) => c.id !== cardMenu.task.status).map((dest) => ({
                  id: `move-${dest.id}`,
                  label: dest.label,
                  icon: <ArrowRight className="h-3.5 w-3.5" />,
                  onSelect: () =>
                    onUpdateTask(cardMenu.task.id, {
                      status: dest.id,
                      updatedAt: new Date().toISOString(),
                    }),
                })),
                { type: 'separator', id: 'sep-del' },
                {
                  id: 'delete',
                  label: 'Delete',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  onSelect: () => onDeleteTask(cardMenu.task.id),
                },
              ] satisfies AvenMenuEntry[])
            : []
        }
      />

      {modalOpen && (
        <TaskEditorModal
          initialStatus={modalInitialStatus}
          editingTask={editingTask}
          onClose={() => {
            setModalOpen(false);
            setEditingTask(null);
          }}
          onSave={handleSaveTask}
        />
      )}
    </div>
  );
}
