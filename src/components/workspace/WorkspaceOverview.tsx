import { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Clock,
  FileText,
  FolderOpen,
  GitBranch,
  MoreHorizontal,
  Plus,
  SignalHigh,
  SignalLow,
  SignalMedium,
} from 'lucide-react';
import { ActivityEvent, Project, ProjectTask, WorkspaceSection } from '../../types/aven';
import {
  countTreeStats,
  flattenFiles,
  formatBytes,
  formatRelativeTime,
} from '../../services/storage';
import {
  ChartSegment,
  MiniDonutChart,
  MiniHistogram,
  ProgressRing,
  StackedCompositionBar,
  TrueScaleMeter,
  pluralize,
} from './OverviewVisuals';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface WorkspaceOverviewProps {
  project: Project;
  activities: ActivityEvent[];
  ignoredDirs: string[];
  onNavigateTab: (section: WorkspaceSection) => void;
  onUpdateDescription: (description: string) => void;
  onUpdateTask: (taskId: string, patch: Partial<ProjectTask>) => void;
  onEditProject: () => void;
}

type BreakdownMode = 'files' | 'tasks' | 'activity';

interface BreakdownCardItem {
  key: string;
  label: string;
  count: number;
  unit: string;
  meta: string;
  subDetail: string;
  pct: number; // Exact 0..100 for TrueScaleMeter
  color: string;
  isLightColor?: boolean;
  target: WorkspaceSection;
}

const CAT_COLORS = {
  lime: '#B7F452',
  graphite: '#525866',
  blue: '#3B82F6',
  amber: '#F59E0B',
  slate: '#94A3B8',
  emerald: '#10B981',
  red: '#EF4444',
};

export function WorkspaceOverview({
  project,
  activities,
  ignoredDirs,
  onNavigateTab,
  onUpdateDescription,
  onUpdateTask,
  onEditProject,
}: WorkspaceOverviewProps) {
  const [breakdownMode, setBreakdownMode] = useState<BreakdownMode>('files');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState(project.description);

  const stats = useMemo(
    () => countTreeStats(project.files, ignoredDirs),
    [project.files, ignoredDirs]
  );

  const allFiles = useMemo(
    () => flattenFiles(project.files, ignoredDirs),
    [project.files, ignoredDirs]
  );

  const projectActivities = useMemo(
    () => activities.filter((a) => a.projectId === project.id),
    [activities, project.id]
  );

  // Real file category buckets (count + byte size)
  const fileCategories = useMemo(() => {
    const bucket = {
      source: { count: 0, size: 0 },
      config: { count: 0, size: 0 },
      docs: { count: 0, size: 0 },
      assets: { count: 0, size: 0 },
      other: { count: 0, size: 0 },
    };

    for (const f of allFiles) {
      if (/\.(tsx|ts|jsx|js|py|rs|go)$/i.test(f.name)) {
        bucket.source.count += 1;
        bucket.source.size += f.size;
      } else if (/\.(css|scss|svg|png|jpg|jpeg|webp|ico)$/i.test(f.name)) {
        bucket.assets.count += 1;
        bucket.assets.size += f.size;
      } else if (/\.md$/i.test(f.name)) {
        bucket.docs.count += 1;
        bucket.docs.size += f.size;
      } else if (/\.(json|toml|yaml|yml|html|env)$/i.test(f.name)) {
        bucket.config.count += 1;
        bucket.config.size += f.size;
      } else {
        bucket.other.count += 1;
        bucket.other.size += f.size;
      }
    }
    return bucket;
  }, [allFiles]);

  const fileCompositionSegments = useMemo<ChartSegment[]>(
    () => [
      { key: 'source', label: 'Source', value: fileCategories.source.count, color: CAT_COLORS.lime, displayValue: `${fileCategories.source.count} ${pluralize(fileCategories.source.count, 'file')}` },
      { key: 'config', label: 'Config', value: fileCategories.config.count, color: CAT_COLORS.graphite, displayValue: `${fileCategories.config.count} ${pluralize(fileCategories.config.count, 'file')}` },
      { key: 'docs', label: 'Docs', value: fileCategories.docs.count, color: CAT_COLORS.blue, displayValue: `${fileCategories.docs.count} ${pluralize(fileCategories.docs.count, 'file')}` },
      { key: 'assets', label: 'Assets', value: fileCategories.assets.count, color: CAT_COLORS.amber, displayValue: `${fileCategories.assets.count} ${pluralize(fileCategories.assets.count, 'file')}` },
      { key: 'other', label: 'Other', value: fileCategories.other.count, color: CAT_COLORS.slate, displayValue: `${fileCategories.other.count} ${pluralize(fileCategories.other.count, 'file')}` },
    ],
    [fileCategories]
  );

  // Byte size share segments for the Directory Size KPI card
  const sizeBreakdown = useMemo(() => {
    const entries = [
      { key: 'source', label: 'Source', size: fileCategories.source.size, color: CAT_COLORS.lime },
      { key: 'config', label: 'Config', size: fileCategories.config.size, color: CAT_COLORS.graphite },
      { key: 'docs', label: 'Docs', size: fileCategories.docs.size, color: CAT_COLORS.blue },
      { key: 'assets', label: 'Assets', size: fileCategories.assets.size, color: CAT_COLORS.amber },
      { key: 'other', label: 'Other', size: fileCategories.other.size, color: CAT_COLORS.slate },
    ];
    const totalBytes = entries.reduce((sum, e) => sum + e.size, 0);
    const largest = [...entries].sort((a, b) => b.size - a.size)[0];
    const largestPct = totalBytes > 0 && largest ? Math.round((largest.size / totalBytes) * 100) : 0;
    const segments: ChartSegment[] = entries.map((e) => ({
      key: e.key,
      label: e.label,
      value: e.size,
      color: e.color,
      displayValue: formatBytes(e.size),
    }));
    return { totalBytes, largest, largestPct, segments };
  }, [fileCategories]);

  // Task aggregates
  const openTasks = project.tasks.filter((t) => t.status !== 'done');
  const todoTasks = project.tasks.filter((t) => t.status === 'todo');
  const inProgressTasks = project.tasks.filter((t) => t.status === 'in_progress');
  const doneTasks = project.tasks.filter((t) => t.status === 'done');
  const highPriorityTasks = openTasks.filter((t) => t.priority === 'high');
  const inProgressHigh = inProgressTasks.filter((t) => t.priority === 'high').length;
  const completionPct =
    project.tasks.length > 0
      ? Math.round((doneTasks.length / project.tasks.length) * 100)
      : 0;

  const taskCompositionSegments = useMemo<ChartSegment[]>(
    () => [
      { key: 'done', label: 'Done', value: doneTasks.length, color: CAT_COLORS.emerald, displayValue: `${doneTasks.length} ${pluralize(doneTasks.length, 'task')}` },
      { key: 'in_progress', label: 'In progress', value: inProgressTasks.length, color: CAT_COLORS.lime, displayValue: `${inProgressTasks.length} ${pluralize(inProgressTasks.length, 'task')}` },
      { key: 'todo', label: 'To do', value: todoTasks.length, color: CAT_COLORS.slate, displayValue: `${todoTasks.length} ${pluralize(todoTasks.length, 'task')}` },
    ],
    [doneTasks.length, inProgressTasks.length, todoTasks.length]
  );

  // Git aggregates
  const gitAdded = project.git.changes.filter((c) => c.status === 'added').length;
  const gitModified = project.git.changes.filter((c) => c.status === 'modified').length;
  const gitDeleted = project.git.changes.filter((c) => c.status === 'deleted').length;
  const gitSegments = useMemo<ChartSegment[]>(
    () => [
      { key: 'added', label: 'Added', value: gitAdded, color: CAT_COLORS.emerald },
      { key: 'modified', label: 'Modified', value: gitModified, color: CAT_COLORS.amber },
      { key: 'deleted', label: 'Deleted', value: gitDeleted, color: CAT_COLORS.red },
    ],
    [gitAdded, gitModified, gitDeleted]
  );
  const commitHistogram = useMemo(() => {
    const recent = [...project.git.commits].slice(0, 8).reverse();
    return recent.map((c) => Math.max(1, c.filesChanged));
  }, [project.git.commits]);

  // Activity aggregates
  const activityCounts = useMemo(() => {
    const countCat = (cat: ActivityEvent['category']) =>
      projectActivities.filter((a) => a.category === cat).length;
    return {
      file: countCat('file'),
      editor: countCat('editor'),
      git: countCat('git'),
      task: countCat('task'),
      note: countCat('note'),
    };
  }, [projectActivities]);

  const activityCompositionSegments = useMemo<ChartSegment[]>(
    () => [
      { key: 'file', label: 'Files', value: activityCounts.file, color: CAT_COLORS.lime, displayValue: `${activityCounts.file} ${pluralize(activityCounts.file, 'event')}` },
      { key: 'editor', label: 'Editor', value: activityCounts.editor, color: CAT_COLORS.blue, displayValue: `${activityCounts.editor} ${pluralize(activityCounts.editor, 'launch', 'launches')}` },
      { key: 'git', label: 'Git', value: activityCounts.git, color: CAT_COLORS.amber, displayValue: `${activityCounts.git} ${pluralize(activityCounts.git, 'event')}` },
      { key: 'task', label: 'Tasks', value: activityCounts.task, color: CAT_COLORS.emerald, displayValue: `${activityCounts.task} ${pluralize(activityCounts.task, 'update')}` },
      { key: 'note', label: 'Notes', value: activityCounts.note, color: CAT_COLORS.slate, displayValue: `${activityCounts.note} ${pluralize(activityCounts.note, 'edit')}` },
    ],
    [activityCounts]
  );

  // Active mode composition bar & 5 category cards + summary card config
  const breakdownConfig = useMemo(() => {
    if (breakdownMode === 'tasks') {
      const total = project.tasks.length;
      const denom = Math.max(total, 1);
      const withDue = project.tasks.filter((t) => Boolean(t.dueDate)).length;
      const pct = (n: number) => (total === 0 ? 0 : Math.round((n / denom) * 100));

      const cards: BreakdownCardItem[] = [
        { key: 'todo', label: 'To do', count: todoTasks.length, unit: pluralize(todoTasks.length, 'task'), meta: `${pct(todoTasks.length)}%`, subDetail: 'queued', pct: pct(todoTasks.length), color: CAT_COLORS.slate, target: 'tasks' },
        { key: 'in_progress', label: 'In progress', count: inProgressTasks.length, unit: pluralize(inProgressTasks.length, 'task'), meta: `${pct(inProgressTasks.length)}%`, subDetail: 'active now', pct: pct(inProgressTasks.length), color: CAT_COLORS.lime, isLightColor: true, target: 'tasks' },
        { key: 'high', label: 'High priority', count: highPriorityTasks.length, unit: pluralize(highPriorityTasks.length, 'task'), meta: `${pct(highPriorityTasks.length)}%`, subDetail: 'of all tasks', pct: pct(highPriorityTasks.length), color: CAT_COLORS.amber, target: 'tasks' },
        { key: 'scheduled', label: 'Scheduled', count: withDue, unit: pluralize(withDue, 'task'), meta: `${pct(withDue)}%`, subDetail: 'with due date', pct: pct(withDue), color: CAT_COLORS.blue, target: 'tasks' },
        { key: 'done', label: 'Done', count: doneTasks.length, unit: pluralize(doneTasks.length, 'task'), meta: `${pct(doneTasks.length)}%`, subDetail: 'completed', pct: pct(doneTasks.length), color: CAT_COLORS.emerald, target: 'tasks' },
      ];

      return {
        segments: taskCompositionSegments,
        cards,
        barCaption: total > 0 ? 'Task status distribution' : 'No tasks added yet',
        summaryLabel: 'Completion',
        summaryMeta: `${doneTasks.length} of ${total}`,
        summaryValue: `${completionPct}%`,
        summaryUnit: total > 0 ? `${openTasks.length} open` : 'no tasks',
        summaryTarget: 'tasks' as WorkspaceSection,
      };
    }

    if (breakdownMode === 'activity') {
      const total = activityCounts.file + activityCounts.editor + activityCounts.git + activityCounts.task + activityCounts.note;
      const denom = Math.max(total, 1);
      const pct = (n: number) => (total === 0 ? 0 : Math.round((n / denom) * 100));

      const cards: BreakdownCardItem[] = [
        { key: 'file', label: 'Files', count: activityCounts.file, unit: pluralize(activityCounts.file, 'event'), meta: `${pct(activityCounts.file)}%`, subDetail: 'edits & ops', pct: pct(activityCounts.file), color: CAT_COLORS.lime, isLightColor: true, target: 'activity' },
        { key: 'editor', label: 'Editor', count: activityCounts.editor, unit: pluralize(activityCounts.editor, 'launch', 'launches'), meta: `${pct(activityCounts.editor)}%`, subDetail: 'workspace opens', pct: pct(activityCounts.editor), color: CAT_COLORS.blue, target: 'activity' },
        { key: 'git', label: 'Git', count: activityCounts.git, unit: pluralize(activityCounts.git, 'event'), meta: `${pct(activityCounts.git)}%`, subDetail: 'commits & stage', pct: pct(activityCounts.git), color: CAT_COLORS.amber, target: 'git' },
        { key: 'task', label: 'Tasks', count: activityCounts.task, unit: pluralize(activityCounts.task, 'update'), meta: `${pct(activityCounts.task)}%`, subDetail: 'status changes', pct: pct(activityCounts.task), color: CAT_COLORS.emerald, target: 'tasks' },
        { key: 'note', label: 'Notes', count: activityCounts.note, unit: pluralize(activityCounts.note, 'edit'), meta: `${pct(activityCounts.note)}%`, subDetail: 'doc updates', pct: pct(activityCounts.note), color: CAT_COLORS.slate, target: 'notes' },
      ];

      return {
        segments: activityCompositionSegments,
        cards,
        barCaption: total > 0 ? 'Activity mix by category' : 'No activity recorded yet',
        summaryLabel: 'Recorded',
        summaryMeta: 'all time',
        summaryValue: `${projectActivities.length}`,
        summaryUnit: pluralize(projectActivities.length, 'event'),
        summaryTarget: 'activity' as WorkspaceSection,
      };
    }

    // Default: Files mode
    const total = allFiles.length;
    const denom = Math.max(total, 1);
    const pct = (n: number) => (total === 0 ? 0 : Math.round((n / denom) * 100));

    const cards: BreakdownCardItem[] = [
      { key: 'source', label: 'Source', count: fileCategories.source.count, unit: pluralize(fileCategories.source.count, 'file'), meta: `${pct(fileCategories.source.count)}%`, subDetail: fileCategories.source.count > 0 ? formatBytes(fileCategories.source.size) : 'none', pct: pct(fileCategories.source.count), color: CAT_COLORS.lime, isLightColor: true, target: 'files' },
      { key: 'config', label: 'Config', count: fileCategories.config.count, unit: pluralize(fileCategories.config.count, 'file'), meta: `${pct(fileCategories.config.count)}%`, subDetail: fileCategories.config.count > 0 ? formatBytes(fileCategories.config.size) : 'none', pct: pct(fileCategories.config.count), color: CAT_COLORS.graphite, target: 'files' },
      { key: 'docs', label: 'Docs', count: fileCategories.docs.count, unit: pluralize(fileCategories.docs.count, 'file'), meta: `${pct(fileCategories.docs.count)}%`, subDetail: fileCategories.docs.count > 0 ? formatBytes(fileCategories.docs.size) : 'none', pct: pct(fileCategories.docs.count), color: CAT_COLORS.blue, target: 'docs' },
      { key: 'assets', label: 'Assets', count: fileCategories.assets.count, unit: pluralize(fileCategories.assets.count, 'file'), meta: `${pct(fileCategories.assets.count)}%`, subDetail: fileCategories.assets.count > 0 ? formatBytes(fileCategories.assets.size) : 'none', pct: pct(fileCategories.assets.count), color: CAT_COLORS.amber, target: 'files' },
      { key: 'other', label: 'Other', count: fileCategories.other.count, unit: pluralize(fileCategories.other.count, 'file'), meta: `${pct(fileCategories.other.count)}%`, subDetail: fileCategories.other.count > 0 ? formatBytes(fileCategories.other.size) : 'none', pct: pct(fileCategories.other.count), color: CAT_COLORS.slate, target: 'files' },
    ];

    return {
      segments: fileCompositionSegments,
      cards,
      barCaption: total > 0 ? 'File composition across workspace' : 'No files indexed yet',
      summaryLabel: 'Indexed',
      summaryMeta: `${stats.folders} ${pluralize(stats.folders, 'folder')}`,
      summaryValue: `${total}`,
      summaryUnit: formatBytes(stats.size),
      summaryTarget: 'files' as WorkspaceSection,
    };
  }, [
    breakdownMode,
    allFiles.length,
    fileCategories,
    fileCompositionSegments,
    stats.folders,
    stats.size,
    project.tasks,
    todoTasks.length,
    inProgressTasks.length,
    highPriorityTasks.length,
    doneTasks.length,
    openTasks.length,
    completionPct,
    taskCompositionSegments,
    activityCounts,
    activityCompositionSegments,
    projectActivities.length,
  ]);

  const saveDescription = () => {
    onUpdateDescription(descDraft.trim());
    setEditingDesc(false);
  };

  const priorityMeta = (p: ProjectTask['priority']) => {
    if (p === 'high') return { label: 'High priority', icon: SignalHigh, cls: 'text-[var(--text-primary)]' };
    if (p === 'medium') return { label: 'Medium priority', icon: SignalMedium, cls: 'text-[var(--text-secondary)]' };
    return { label: 'Low priority', icon: SignalLow, cls: 'text-[var(--text-muted)]' };
  };

  const shortTime = (iso: string) => {
    const label = formatRelativeTime(iso);
    if (label === 'Just now') return { main: 'Now', sub: '' };
    const parts = label.split(' ');
    return { main: parts[0], sub: parts[1] ?? '' };
  };

  const activityTone = (cat: ActivityEvent['category']) => {
    switch (cat) {
      case 'file':
        return { label: 'File', bg: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300', dot: 'bg-emerald-500' };
      case 'git':
        return { label: 'Git', bg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', dot: 'bg-amber-500' };
      case 'editor':
        return { label: 'Editor', bg: 'bg-blue-500/12 text-blue-700 dark:text-blue-300', dot: 'bg-blue-500' };
      case 'task':
        return { label: 'Task', bg: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]', dot: 'bg-[var(--text-muted)]' };
      default:
        return { label: 'Project', bg: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]', dot: 'bg-[var(--text-muted)]' };
    }
  };

  const gitSummaryLabel = !project.git.initialized
    ? 'no git'
    : project.git.changes.length === 0
      ? 'clean tree'
      : [
          gitModified > 0 ? `${gitModified}M` : '',
          gitAdded > 0 ? `${gitAdded}A` : '',
          gitDeleted > 0 ? `${gitDeleted}D` : '',
        ]
          .filter(Boolean)
          .join(' · ');

  return (
    <div className="max-w-[1360px] mx-auto space-y-4 pb-8">
      {/* Row 1: 7 Instant-Read KPI Cards with Truthful Micro-Visuals */}
      <section className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {/* Files */}
        <button
          type="button"
          onClick={() => onNavigateTab('files')}
          className="aven-press text-left p-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-2 min-h-[120px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">Files</span>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {stats.folders} {pluralize(stats.folders, 'dir')}
            </span>
          </div>
          <span className="font-display text-[28px] font-medium leading-none text-[var(--text-primary)] tabular-nums">
            {stats.files}
          </span>
          <div className="space-y-1">
            <StackedCompositionBar
              segments={fileCompositionSegments}
              heightClass="h-1.5"
              gapClass="gap-[2px]"
              emptyLabel="No files"
            />
            <span className="block text-[11px] text-[var(--text-muted)] truncate">
              {stats.files > 0
                ? `${fileCategories.source.count} src · ${fileCategories.docs.count} docs`
                : 'Empty workspace'}
            </span>
          </div>
        </button>

        {/* Directory size */}
        <button
          type="button"
          onClick={() => onNavigateTab('files')}
          className="aven-press text-left p-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-2 min-h-[120px]"
        >
          <span className="text-xs font-medium text-[var(--text-muted)]">Directory size</span>
          <span className="font-display text-[24px] font-medium leading-none text-[var(--text-primary)] tabular-nums truncate">
            {formatBytes(stats.size)}
          </span>
          <div className="space-y-1">
            <StackedCompositionBar
              segments={sizeBreakdown.segments}
              heightClass="h-1.5"
              gapClass="gap-[2px]"
              emptyLabel="0 B"
            />
            <span className="block text-[11px] text-[var(--text-muted)] truncate tabular-nums">
              {sizeBreakdown.totalBytes > 0 && sizeBreakdown.largest
                ? `${sizeBreakdown.largest.label} ${sizeBreakdown.largestPct}% of size`
                : 'No bytes stored'}
            </span>
          </div>
        </button>

        {/* Open tasks */}
        <button
          type="button"
          onClick={() => onNavigateTab('tasks')}
          className="aven-press text-left p-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-2 min-h-[120px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">Open tasks</span>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              of {project.tasks.length}
            </span>
          </div>
          <span className="font-display text-[28px] font-medium leading-none text-[var(--text-primary)] tabular-nums">
            {openTasks.length}
          </span>
          <div className="space-y-1">
            <StackedCompositionBar
              segments={taskCompositionSegments}
              heightClass="h-1.5"
              gapClass="gap-[2px]"
              emptyLabel="No tasks"
            />
            <span className="block text-[11px] text-[var(--text-muted)] truncate tabular-nums">
              {project.tasks.length > 0
                ? `${doneTasks.length} done · ${todoTasks.length} queued`
                : 'No tasks tracked'}
            </span>
          </div>
        </button>

        {/* In progress */}
        <button
          type="button"
          onClick={() => onNavigateTab('tasks')}
          className="aven-press text-left p-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-2 min-h-[120px]"
        >
          <span className="text-xs font-medium text-[var(--text-muted)]">In progress</span>
          <span className="font-display text-[28px] font-medium leading-none text-[var(--text-primary)] tabular-nums">
            {inProgressTasks.length}
          </span>
          <div className="space-y-1">
            {/* Discrete slot dots representing open tasks: amber=high active, lime=active, muted=queued */}
            <div className="flex items-center gap-1 h-1.5" aria-hidden="true">
              {openTasks.length === 0 ? (
                <span className="w-full h-full rounded-full border border-dashed border-[var(--border-strong)]" />
              ) : (
                openTasks.slice(0, 8).map((t) => {
                  const bg =
                    t.status === 'in_progress'
                      ? t.priority === 'high'
                        ? CAT_COLORS.amber
                        : CAT_COLORS.lime
                      : 'var(--border-strong)';
                  return (
                    <span
                      key={t.id}
                      style={{ backgroundColor: bg }}
                      className="flex-1 h-full rounded-full"
                    />
                  );
                })
              )}
            </div>
            <span className="block text-[11px] text-[var(--text-muted)] truncate tabular-nums">
              {inProgressTasks.length === 0
                ? 'Nothing active'
                : inProgressHigh > 0
                  ? `${inProgressHigh} high priority`
                  : `${highPriorityTasks.length} high queued`}
            </span>
          </div>
        </button>

        {/* Git changes */}
        <button
          type="button"
          onClick={() => onNavigateTab('git')}
          className="aven-press text-left p-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-2 min-h-[120px]"
        >
          <span className="text-xs font-medium text-[var(--text-muted)]">Git changes</span>
          <span className="font-display text-[28px] font-medium leading-none text-[var(--text-primary)] tabular-nums">
            {project.git.changes.length}
          </span>
          <div className="space-y-1">
            {project.git.initialized && project.git.changes.length === 0 ? (
              <div className="flex items-center gap-1.5 h-1.5">
                <span className="flex-1 h-full rounded-full bg-emerald-500/80" />
                <Check className="h-3 w-3 text-emerald-500 shrink-0" />
              </div>
            ) : (
              <StackedCompositionBar
                segments={gitSegments}
                heightClass="h-1.5"
                gapClass="gap-[2px]"
                emptyLabel="Clean working tree"
              />
            )}
            <span className="block text-[11px] text-[var(--text-muted)] truncate tabular-nums">
              {gitSummaryLabel}
            </span>
          </div>
        </button>

        {/* Local commits */}
        <button
          type="button"
          onClick={() => onNavigateTab('git')}
          className="aven-press text-left p-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-2 min-h-[120px]"
        >
          <span className="text-xs font-medium text-[var(--text-muted)]">Local commits</span>
          <div className="flex items-end justify-between gap-2">
            <span className="font-display text-[28px] font-medium leading-none text-[var(--text-primary)] tabular-nums">
              {project.git.commits.length}
            </span>
            <div className="w-12 pb-0.5 shrink-0">
              <MiniHistogram values={commitHistogram} height={22} emptyBars={5} />
            </div>
          </div>
          <span className="block text-[11px] font-mono text-[var(--text-muted)] truncate">
            {project.git.initialized ? project.git.branch : 'not initialized'}
          </span>
        </button>

        {/* Highlight Electric Lime Completion Card with Crisp SVG Progress Ring */}
        <button
          type="button"
          onClick={() => onNavigateTab('tasks')}
          style={{ backgroundImage: 'var(--lime-gradient)' }}
          className="aven-press col-span-2 sm:col-span-1 text-left p-4 rounded-[24px] border border-[var(--border-hairline)] text-[var(--lime-ink)] hover:brightness-[0.98] transition-all flex flex-col justify-between gap-2 min-h-[120px]"
        >
          <span className="text-xs font-medium text-[var(--lime-ink)]/75">Task progress</span>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[28px] font-semibold leading-none tabular-nums">
              {completionPct}%
            </span>
            <ProgressRing
              pct={completionPct}
              size={40}
              strokeWidth={4.5}
              trackColor="rgba(17, 20, 24, 0.16)"
              fillColor="var(--lime-ink)"
            />
          </div>
          <span className="text-[11px] font-medium text-[var(--lime-ink)]/70 tabular-nums">
            {doneTasks.length}/{project.tasks.length} {pluralize(project.tasks.length, 'task')} done
          </span>
        </button>
      </section>

      {/* Row 2: Visual Project Breakdown Panel */}
      <section className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <h2 className="font-display text-lg font-medium tracking-[-0.025em] text-[var(--text-primary)]">
              Project breakdown
            </h2>
            {editingDesc ? (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveDescription()}
                  autoFocus
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={saveDescription}
                  className="btn-primary px-3 py-1.5 text-xs font-medium rounded-lg"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDescDraft(project.description);
                    setEditingDesc(false);
                  }}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <p
                onClick={() => {
                  setDescDraft(project.description);
                  setEditingDesc(true);
                }}
                title="Click to edit description"
                className="text-xs text-[var(--text-muted)] mt-0.5 truncate cursor-text hover:text-[var(--text-secondary)]"
              >
                {project.description || `${project.path} · Click to add description`}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center p-1 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
              {(['files', 'tasks', 'activity'] as BreakdownMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setBreakdownMode(m);
                    setHoveredKey(null);
                  }}
                  className={`aven-press px-4 py-1.5 rounded-full text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    breakdownMode === m
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onEditProject}
              title="Edit project details"
              aria-label="Edit project details"
              className="aven-press h-9 w-9 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Full-Width Proportional Overview Strip + Interactive Legend */}
        <div className="space-y-3 p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-[var(--text-secondary)]">
              {breakdownConfig.barCaption}
            </span>
            <span className="text-[var(--text-muted)] tabular-nums">
              {breakdownMode === 'files'
                ? `${allFiles.length} ${pluralize(allFiles.length, 'file')} · ${formatBytes(stats.size)}`
                : breakdownMode === 'tasks'
                  ? `${doneTasks.length}/${project.tasks.length} done · ${openTasks.length} open`
                  : `${breakdownConfig.segments.reduce((s, seg) => s + seg.value, 0)} categorized`}
            </span>
          </div>

          <StackedCompositionBar
            segments={breakdownConfig.segments}
            heightClass="h-3"
            gapClass="gap-[3px]"
            hoveredKey={hoveredKey}
            onHoverKey={setHoveredKey}
            emptyLabel="No data yet"
          />

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {(() => {
              const total = breakdownConfig.segments.reduce((s, seg) => s + seg.value, 0);
              return breakdownConfig.segments.map((seg) => {
                const segPct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
                const isActive = hoveredKey === seg.key;
                return (
                  <button
                    key={seg.key}
                    type="button"
                    onMouseEnter={() => setHoveredKey(seg.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    className={`inline-flex items-center gap-1.5 text-[11px] transition-opacity ${
                      hoveredKey && !isActive ? 'opacity-40' : 'opacity-100'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="font-medium text-[var(--text-primary)]">{seg.label}</span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {seg.value} ({segPct}%)
                    </span>
                  </button>
                );
              });
            })()}
          </div>
        </div>

        {/* 6 True-Scale Visual Metric Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {breakdownConfig.cards.map((stage) => {
            const isDimmed = hoveredKey != null && hoveredKey !== stage.key;
            const isHighlighted = hoveredKey === stage.key;
            return (
              <button
                key={stage.key}
                type="button"
                onClick={() => onNavigateTab(stage.target)}
                onMouseEnter={() => setHoveredKey(stage.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={`aven-press group text-left p-3 rounded-[20px] bg-[var(--bg-canvas)] border transition-all flex flex-col justify-between gap-3 min-h-[168px] ${
                  isHighlighted
                    ? 'border-[var(--text-primary)]/45'
                    : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                } ${isDimmed ? 'opacity-55' : 'opacity-100'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] truncate">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: stage.color }}
                    />
                    {stage.label}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0 inline-flex items-center">
                    {stage.meta}
                    <ChevronRight className="h-3 w-3 opacity-45 group-hover:opacity-90 transition-opacity" />
                  </span>
                </div>

                <TrueScaleMeter
                  pct={stage.pct}
                  color={stage.color}
                  isLightColor={stage.isLightColor}
                />

                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1 min-w-0">
                    <span className="font-display text-[24px] font-medium leading-none text-[var(--text-primary)] tabular-nums">
                      {stage.count}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] truncate">
                      {stage.unit}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                    {stage.subDetail}
                  </span>
                </div>
              </button>
            );
          })}

          {/* 6th Summary Visual Card: Donut (Files) / Ring (Tasks) / Histogram (Activity) */}
          <button
            type="button"
            onClick={() => onNavigateTab(breakdownConfig.summaryTarget)}
            className="aven-press group text-left p-3 rounded-[20px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-3 min-h-[168px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium whitespace-nowrap">
                {breakdownConfig.summaryLabel}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                {breakdownConfig.summaryMeta}
              </span>
            </div>

            <div className="flex items-center justify-center h-[76px]">
              {breakdownMode === 'files' && (
                <MiniDonutChart
                  segments={fileCompositionSegments}
                  size={68}
                  strokeWidth={10}
                  centerLabel={`${allFiles.length}`}
                />
              )}

              {breakdownMode === 'tasks' && (
                <div className="relative inline-flex items-center justify-center">
                  <ProgressRing
                    pct={completionPct}
                    size={68}
                    strokeWidth={9}
                    trackColor="var(--bg-subtle)"
                    fillColor={CAT_COLORS.lime}
                  />
                  <span className="absolute inset-0 flex items-center justify-center font-display text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
                    {completionPct}%
                  </span>
                </div>
              )}

              {breakdownMode === 'activity' && (
                <div className="w-full px-1">
                  <MiniHistogram
                    values={activityCompositionSegments.map((s) => s.value)}
                    colors={activityCompositionSegments.map((s) => s.color)}
                    height={56}
                    emptyBars={5}
                    highlightLast={false}
                  />
                </div>
              )}
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-[24px] font-medium leading-none text-[var(--text-primary)] tabular-nums">
                {breakdownConfig.summaryValue}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
                {breakdownConfig.summaryUnit}
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* Row 3: 3-Column Bento Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Recent Activity */}
        <div className="lg:col-span-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                Recent activity
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('activity')}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
              >
                All activity
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {projectActivities.length === 0 ? (
              <p className="py-10 text-center text-xs text-[var(--text-muted)]">
                No observable events yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {projectActivities.slice(0, 4).map((evt) => {
                  const t = shortTime(evt.timestamp);
                  const tone = activityTone(evt.category);
                  return (
                    <div key={evt.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 shrink-0 tabular-nums">
                          <div className="text-xs font-semibold text-[var(--text-primary)] leading-tight">
                            {t.main}
                          </div>
                          {t.sub && (
                            <div className="text-[11px] text-[var(--text-muted)] uppercase leading-tight">
                              {t.sub}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {evt.target || evt.action}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate capitalize">
                            {evt.action}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 ${tone.bg}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                        {tone.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2">
            <div className="text-[11px] text-[var(--text-muted)]">Quick actions</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('terminal')}
                className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <Plus className="h-3 w-3" />
                Terminal
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('tasks')}
                className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <Plus className="h-3 w-3" />
                New task
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('notes')}
                className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <Plus className="h-3 w-3" />
                New note
              </button>
            </div>
          </div>
        </div>

        {/* Middle: Open Tasks to Review */}
        <div className="lg:col-span-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                Tasks to review
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Active work tracked locally for this project
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] text-[11px] font-semibold whitespace-nowrap tabular-nums">
              {openTasks.length} waiting
            </span>
          </div>

          {openTasks.length === 0 ? (
            <div className="py-8 text-center space-y-2.5">
              <EmptyStateIllustration kind="tasks" size="sm" />
              <p className="text-xs text-[var(--text-muted)]">All caught up. No open tasks.</p>
              <button
                type="button"
                onClick={() => onNavigateTab('tasks')}
                className="text-xs font-medium text-[var(--text-primary)] underline underline-offset-4"
              >
                Add a task
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {openTasks.slice(0, 3).map((task) => {
                const prio = priorityMeta(task.priority);
                const PrioIcon = prio.icon;
                const initials =
                  task.category
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((s) => s[0]?.toUpperCase() || '')
                    .join('') || 'TK';

                return (
                  <div
                    key={task.id}
                    className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="h-8 w-8 rounded-full bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                          {initials}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                            {task.title}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                            {task.description ||
                              `${task.category} · ${
                                task.status === 'in_progress'
                                  ? 'In progress'
                                  : task.status === 'in_review'
                                    ? 'In review'
                                    : 'To do'
                              }`}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTask(task.id, {
                            status: 'done',
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className="aven-press px-3 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] transition-colors shrink-0"
                      >
                        Done
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] font-medium truncate">
                          {task.status === 'in_progress'
                            ? 'In progress'
                            : task.status === 'in_review'
                              ? 'In review'
                              : task.category}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${prio.cls}`}
                        >
                          <PrioIcon className="h-3 w-3" />
                          {prio.label}
                        </span>
                      </div>
                      <span className="text-[var(--text-muted)] tabular-nums shrink-0">
                        {task.dueDate ?? formatRelativeTime(task.updatedAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: 3 Stacked Attention Cards */}
        <div className="lg:col-span-4 flex flex-col gap-3">
          {/* Card 1: Uncommitted Git Changes */}
          <button
            type="button"
            onClick={() => onNavigateTab('git')}
            className="aven-press flex-1 text-left rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 hover:border-[var(--border-strong)] transition-all space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-7 w-7 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <GitBranch className="h-3.5 w-3.5" />
                </span>
                <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  Uncommitted changes
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                {project.git.changes.length}
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </div>

            {project.git.changes.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {project.git.initialized
                  ? 'Working tree is clean.'
                  : 'Initialize Git to track changes.'}
              </p>
            ) : (
              <div className="space-y-1.5">
                {project.git.changes.slice(0, 2).map((chg) => (
                  <div key={chg.path} className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-mono text-[var(--text-primary)] truncate">
                      {chg.path}
                    </span>
                    <span
                      className={`capitalize shrink-0 font-medium ${
                        chg.status === 'added'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : chg.status === 'deleted'
                            ? 'text-red-500'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {chg.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </button>

          {/* Card 2: Recent Notes */}
          <button
            type="button"
            onClick={() => onNavigateTab('notes')}
            className="aven-press flex-1 text-left rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 hover:border-[var(--border-strong)] transition-all space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-7 w-7 rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                  <FileText className="h-3.5 w-3.5" />
                </span>
                <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  Project notes
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                {project.notes.length}
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </div>

            {project.notes.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No Markdown notes saved yet.</p>
            ) : (
              <div className="space-y-1.5">
                {project.notes.slice(0, 2).map((note) => (
                  <div key={note.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {note.title}
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums shrink-0">
                      {formatRelativeTime(note.updatedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </button>

          {/* Card 3: Project Info */}
          <button
            type="button"
            onClick={onEditProject}
            className="aven-press flex-1 text-left rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 hover:border-[var(--border-strong)] transition-all space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-7 w-7 rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                  <FolderOpen className="h-3.5 w-3.5" />
                </span>
                <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  Workspace info
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] shrink-0">
                Edit
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[var(--text-primary)] truncate">
                  {project.path}
                </span>
                <span className="text-[var(--text-muted)] shrink-0">{project.status}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)] truncate">
                  {project.technologies.slice(0, 3).join(' · ') || project.type}
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--text-muted)] tabular-nums shrink-0">
                  <Clock className="h-3 w-3" />
                  {formatRelativeTime(project.lastOpenedAt)}
                </span>
              </div>
            </div>
          </button>
        </div>
      </section>
    </div>
  );
}
