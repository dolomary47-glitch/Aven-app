import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  GitBranch,
  GitCommitHorizontal,
  Minus,
  Plus,
  Rows3,
} from 'lucide-react';
import { GitChange, GitCommit, GitCommitFile, Project } from '../../types/aven';
import { computeLineDiff, DiffLine, formatRelativeTime } from '../../services/storage';
import { FileExtBadge } from './FileTreeIcons';
import { AvenSelect } from '../common/AvenSelect';

interface WorkspaceGitProps {
  project: Project;
  onInitRepo: () => void;
  onToggleStage: (path: string, staged: boolean) => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
  onCommit: (message: string) => void;
  onSwitchBranch: (branch: string) => void;
  onCreateBranch: (name: string) => void;
}

type Selection =
  | { kind: 'working'; path: string }
  | { kind: 'commit'; hash: string; filePath?: string };

type DiffMode = 'unified' | 'split';

function splitPath(fullPath: string): { name: string; dir: string } {
  const idx = fullPath.lastIndexOf('/');
  if (idx === -1) return { name: fullPath, dir: '' };
  return { name: fullPath.slice(idx + 1), dir: fullPath.slice(0, idx) };
}

function statusLetter(s: 'modified' | 'added' | 'deleted'): string {
  return s === 'added' ? 'A' : s === 'deleted' ? 'D' : 'M';
}

function statusBadgeStyle(s: 'modified' | 'added' | 'deleted'): string {
  if (s === 'added') return 'text-emerald-600 dark:text-emerald-400';
  if (s === 'deleted') return 'text-red-500';
  return 'text-amber-600 dark:text-amber-400';
}

function countDiffDelta(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (l.kind === 'added') added += 1;
    else if (l.kind === 'removed') removed += 1;
  }
  return { added, removed };
}

interface DiffFileCardProps {
  path: string;
  status: 'modified' | 'added' | 'deleted';
  previousContent: string;
  currentContent: string;
  diffMode: DiffMode;
  staged?: boolean;
  onToggleStage?: () => void;
  defaultExpanded?: boolean;
}

function DiffFileCard({
  path,
  status,
  previousContent,
  currentContent,
  diffMode,
  staged,
  onToggleStage,
  defaultExpanded = true,
}: DiffFileCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const lines = useMemo(
    () => computeLineDiff(previousContent, currentContent),
    [previousContent, currentContent]
  );
  const delta = useMemo(() => countDiffDelta(lines), [lines]);
  const { name, dir } = splitPath(path);

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] overflow-hidden bg-[var(--editor-bg)]">
      {/* File diff header */}
      <div
        onClick={() => setExpanded((e) => !e)}
        className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] cursor-pointer select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
          )}
          <FileExtBadge fileName={name} active inline />
          <span className="text-xs font-mono font-medium text-[var(--text-primary)] truncate">
            {dir ? `${dir}/` : ''}
            {name}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
            status === 'added'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : status === 'deleted'
                ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          }`}>
            {status}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
            {delta.added > 0 && (
              <span className="text-emerald-600 dark:text-emerald-400">+{delta.added}</span>
            )}
            {delta.removed > 0 && (
              <span className="text-red-500">-{delta.removed}</span>
            )}
            {delta.added === 0 && delta.removed === 0 && (
              <span className="text-[var(--text-muted)]">no text diff</span>
            )}
          </div>

          {onToggleStage && typeof staged === 'boolean' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStage();
              }}
              className={`aven-press px-3 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                staged
                  ? 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  : 'bg-[var(--lime)] text-[var(--lime-ink)] hover:bg-[var(--lime-hover)]'
              }`}
            >
              {staged ? 'Unstage' : 'Stage'}
            </button>
          )}
        </div>
      </div>

      {/* Diff Body */}
      {expanded && (
        <div className="overflow-x-auto">
          {diffMode === 'unified' ? (
            <div className="font-mono text-[12px] leading-[21px] py-1.5 min-w-max">
              {lines.map((ln, idx) => (
                <div
                  key={idx}
                  className={`flex items-stretch px-2 whitespace-pre ${
                    ln.kind === 'added'
                      ? 'bg-emerald-500/14 text-emerald-800 dark:text-emerald-200'
                      : ln.kind === 'removed'
                        ? 'bg-red-500/14 text-red-800 dark:text-red-200'
                        : 'text-[var(--editor-text)]'
                  }`}
                >
                  <span className="w-8 shrink-0 text-right pr-2 text-[var(--editor-gutter-text)] select-none tabular-nums">
                    {ln.oldNum ?? ''}
                  </span>
                  <span className="w-8 shrink-0 text-right pr-2 text-[var(--editor-gutter-text)] select-none tabular-nums">
                    {ln.newNum ?? ''}
                  </span>
                  <span
                    className={`w-5 shrink-0 text-center select-none font-semibold ${
                      ln.kind === 'added'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : ln.kind === 'removed'
                          ? 'text-red-500'
                          : 'text-[var(--editor-gutter-text)]'
                    }`}
                  >
                    {ln.kind === 'added' ? '+' : ln.kind === 'removed' ? '-' : ' '}
                  </span>
                  <span className="pr-4">{ln.text || ' '}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 divide-x divide-[var(--border-hairline)] font-mono text-[12px] leading-[21px] min-w-[680px]">
              {/* Left (Before) */}
              <div className="py-1.5">
                {lines.map((ln, idx) => {
                  if (ln.kind === 'added') {
                    return (
                      <div key={idx} className="flex px-2 bg-[var(--bg-canvas)]/45 text-transparent select-none">
                        <span className="w-8 shrink-0 pr-2">&nbsp;</span>
                        <span>&nbsp;</span>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={idx}
                      className={`flex px-2 whitespace-pre ${
                        ln.kind === 'removed'
                          ? 'bg-red-500/14 text-red-800 dark:text-red-200'
                          : 'text-[var(--editor-text)]'
                      }`}
                    >
                      <span className="w-8 shrink-0 text-right pr-2 text-[var(--editor-gutter-text)] select-none tabular-nums">
                        {ln.oldNum ?? ''}
                      </span>
                      <span className="truncate pr-2">{ln.text || ' '}</span>
                    </div>
                  );
                })}
              </div>

              {/* Right (After) */}
              <div className="py-1.5">
                {lines.map((ln, idx) => {
                  if (ln.kind === 'removed') {
                    return (
                      <div key={idx} className="flex px-2 bg-[var(--bg-canvas)]/45 text-transparent select-none">
                        <span className="w-8 shrink-0 pr-2">&nbsp;</span>
                        <span>&nbsp;</span>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={idx}
                      className={`flex px-2 whitespace-pre ${
                        ln.kind === 'added'
                          ? 'bg-emerald-500/14 text-emerald-800 dark:text-emerald-200'
                          : 'text-[var(--editor-text)]'
                      }`}
                    >
                      <span className="w-8 shrink-0 text-right pr-2 text-[var(--editor-gutter-text)] select-none tabular-nums">
                        {ln.newNum ?? ''}
                      </span>
                      <span className="truncate pr-2">{ln.text || ' '}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function WorkspaceGit({
  project,
  onInitRepo,
  onToggleStage,
  onStageAll,
  onUnstageAll,
  onCommit,
  onSwitchBranch,
  onCreateBranch,
}: WorkspaceGitProps) {
  const [commitMsg, setCommitMsg] = useState('');
  const [newBranch, setNewBranch] = useState('');
  const [showBranchInput, setShowBranchInput] = useState(false);
  const [diffMode, setDiffMode] = useState<DiffMode>('unified');

  const [stagedOpen, setStagedOpen] = useState(true);
  const [unstagedOpen, setUnstagedOpen] = useState(true);
  const [commitsOpen, setCommitsOpen] = useState(true);
  const [expandedCommits, setExpandedCommits] = useState<Set<string>>(() =>
    new Set(project.git.commits[0] ? [project.git.commits[0].hash] : [])
  );

  const [selection, setSelection] = useState<Selection | null>(() => {
    if (project.git.changes[0]) {
      return { kind: 'working', path: project.git.changes[0].path };
    }
    if (project.git.commits[0]) {
      return { kind: 'commit', hash: project.git.commits[0].hash };
    }
    return null;
  });

  const stagedChanges = useMemo(
    () => project.git.changes.filter((c) => c.staged),
    [project.git.changes]
  );
  const unstagedChanges = useMemo(
    () => project.git.changes.filter((c) => !c.staged),
    [project.git.changes]
  );

  // Resolve current selection safely if changes or commits updated
  const resolvedSelection: Selection | null = useMemo(() => {
    if (selection?.kind === 'working') {
      const exists = project.git.changes.find((c) => c.path === selection.path);
      if (exists) return selection;
    }
    if (selection?.kind === 'commit') {
      const exists = project.git.commits.find((c) => c.hash === selection.hash);
      if (exists) return selection;
    }
    if (project.git.changes[0]) {
      return { kind: 'working', path: project.git.changes[0].path };
    }
    if (project.git.commits[0]) {
      return { kind: 'commit', hash: project.git.commits[0].hash };
    }
    return null;
  }, [selection, project.git.changes, project.git.commits]);

  const activeWorkingChange: GitChange | null = useMemo(() => {
    if (resolvedSelection?.kind !== 'working') return null;
    return project.git.changes.find((c) => c.path === resolvedSelection.path) ?? null;
  }, [resolvedSelection, project.git.changes]);

  const activeCommit: GitCommit | null = useMemo(() => {
    if (resolvedSelection?.kind !== 'commit') return null;
    return project.git.commits.find((c) => c.hash === resolvedSelection.hash) ?? null;
  }, [resolvedSelection, project.git.commits]);

  const commitFilesToRender: GitCommitFile[] = useMemo(() => {
    if (!activeCommit) return [];
    const all = activeCommit.files ?? [];
    if (resolvedSelection?.kind === 'commit' && resolvedSelection.filePath) {
      return all.filter((f) => f.path === resolvedSelection.filePath);
    }
    return all;
  }, [activeCommit, resolvedSelection]);

  if (!project.git.initialized) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="max-w-md text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-canvas)] text-[var(--text-muted)]">
            <GitBranch className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              No local Git repository detected
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
              Initialize Git locally to view staged/unstaged trees, create commits, and inspect commit diffs inside {project.name}.
            </p>
          </div>
          <button
            type="button"
            onClick={onInitRepo}
            className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-xl transition-colors"
          >
            <GitBranch className="h-3.5 w-3.5" />
            Initialize Repository
          </button>
        </div>
      </div>
    );
  }

  const handleCommit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!commitMsg.trim() || stagedChanges.length === 0) return;
    onCommit(commitMsg.trim());
    setCommitMsg('');
  };

  const handleBranchCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newBranch.trim().replace(/\s+/g, '-');
    if (!clean) return;
    onCreateBranch(clean);
    setNewBranch('');
    setShowBranchInput(false);
  };

  const toggleCommitExpanded = (hash: string) => {
    setExpandedCommits((prev) => {
      const next = new Set(prev);
      if (next.has(hash)) next.delete(hash);
      else next.add(hash);
      return next;
    });
  };

  const renderWorkingTreeRow = (chg: GitChange) => {
    const isActive =
      resolvedSelection?.kind === 'working' && resolvedSelection.path === chg.path;
    const { name, dir } = splitPath(chg.path);

    return (
      <div
        key={chg.path}
        onClick={() => setSelection({ kind: 'working', path: chg.path })}
        className={`group/row flex items-center justify-between gap-2 px-2 h-8 rounded-lg cursor-pointer transition-colors ${
          isActive
            ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-medium'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <FileExtBadge fileName={name} active={isActive} onLime={isActive} inline />
          <div className="min-w-0 flex items-baseline gap-1.5">
            <span className="text-xs truncate">{name}</span>
            {dir && (
              <span
                className={`text-[11px] font-mono truncate ${
                  isActive ? 'text-[var(--lime-ink)]/65' : 'text-[var(--text-muted)]'
                }`}
              >
                {dir}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleStage(chg.path, chg.staged);
            }}
            title={chg.staged ? 'Unstage file' : 'Stage file'}
            aria-label={chg.staged ? `Unstage ${chg.path}` : `Stage ${chg.path}`}
            className={`opacity-0 group-hover/row:opacity-100 p-1 rounded-md transition-opacity ${
              isActive
                ? 'hover:bg-[var(--lime-ink)]/10 text-[var(--lime-ink)]'
                : 'hover:bg-[var(--bg-surface)] text-[var(--text-primary)]'
            }`}
          >
            {chg.staged ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
          </button>

          <span
            className={`w-4 text-center font-mono text-[11px] font-bold shrink-0 ${
              isActive ? 'text-[var(--lime-ink)]' : statusBadgeStyle(chg.status)
            }`}
            title={chg.status}
          >
            {statusLetter(chg.status)}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* LEFT SIDEBAR: Git Tree (Branch + Commit Box + Staged + Unstaged + Commits Tree) */}
      <aside className="w-full lg:w-[330px] shrink-0 flex flex-col border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] min-h-[260px] max-h-[48vh] lg:max-h-none">
        {/* Branch Bar */}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="h-6 w-6 rounded-lg bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <GitBranch className="h-3.5 w-3.5" />
            </span>
            <AvenSelect
              value={project.git.branch}
              onChange={onSwitchBranch}
              variant="compact"
              mono
              searchable={project.git.branches.length > 6}
              searchPlaceholder="Switch branch…"
              ariaLabel="Current branch"
              minMenuWidth={200}
              className="flex-1 min-w-0 font-medium border-sky-500/25 bg-sky-500/6 hover:border-sky-500/45 text-[var(--text-primary)]"
              options={project.git.branches.map((b) => ({
                value: b,
                label: b,
              }))}
            />
          </div>

          <button
            type="button"
            onClick={() => setShowBranchInput((s) => !s)}
            title="New branch"
            className="aven-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
          >
            <Plus className="h-3 w-3" />
            Branch
          </button>
        </div>

        {showBranchInput && (
          <form
            onSubmit={handleBranchCreate}
            className="px-3.5 py-2 flex items-center gap-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50"
          >
            <input
              type="text"
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
              placeholder="feat/new-branch"
              autoFocus
              className="flex-1 min-w-0 px-2.5 py-1 text-xs font-mono rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none"
            />
            <button type="submit" className="btn-primary px-2.5 py-1 text-[11px] rounded-lg font-medium">
              Create
            </button>
          </form>
        )}

        {/* Commit Box (Cursor / IntelliJ Style) */}
        <form
          onSubmit={handleCommit}
          className="p-3.5 space-y-2 border-b border-[var(--border-hairline)] shrink-0"
        >
          <textarea
            rows={2}
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleCommit();
              }
            }}
            placeholder={
              stagedChanges.length > 0
                ? `Commit message (Ctrl+Enter to commit to ${project.git.branch})`
                : 'Stage changes below to commit...'
            }
            className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)] resize-none"
          />

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={stagedChanges.length === 0 || !commitMsg.trim()}
              className="btn-primary flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-xl transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Check className="h-3.5 w-3.5" />
              Commit {stagedChanges.length > 0 ? `(${stagedChanges.length})` : ''}
            </button>

            {project.git.changes.length > 0 && (
              <button
                type="button"
                onClick={unstagedChanges.length > 0 ? onStageAll : onUnstageAll}
                className="aven-press px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                {unstagedChanges.length > 0 ? 'Stage all' : 'Unstage all'}
              </button>
            )}
          </div>
        </form>

        {/* Scrollable Git Tree: Staged, Unstaged, Commits */}
        <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3">
          {/* 1. Staged Changes */}
          <div>
            <div className="group/sec flex items-center justify-between px-1.5 py-1">
              <button
                type="button"
                onClick={() => setStagedOpen((o) => !o)}
                className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 hover:opacity-85"
              >
                {stagedOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>Staged Changes</span>
                <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-[10px] tabular-nums text-emerald-700 dark:text-emerald-300">
                  {stagedChanges.length}
                </span>
              </button>

              {stagedChanges.length > 0 && (
                <button
                  type="button"
                  onClick={onUnstageAll}
                  title="Unstage all"
                  className="opacity-0 group-hover/sec:opacity-100 p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <Minus className="h-3 w-3" />
                </button>
              )}
            </div>

            {stagedOpen && (
              <div className="mt-1 space-y-0.5 pl-1">
                {stagedChanges.length === 0 ? (
                  <p className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">
                    No staged changes
                  </p>
                ) : (
                  stagedChanges.map(renderWorkingTreeRow)
                )}
              </div>
            )}
          </div>

          {/* 2. Unstaged Changes */}
          <div>
            <div className="group/sec flex items-center justify-between px-1.5 py-1">
              <button
                type="button"
                onClick={() => setUnstagedOpen((o) => !o)}
                className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300 hover:opacity-85"
              >
                {unstagedOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                <span>Changes</span>
                <span className="px-1.5 py-0.2 rounded-full bg-amber-500/15 text-[10px] tabular-nums text-amber-700 dark:text-amber-300">
                  {unstagedChanges.length}
                </span>
              </button>

              {unstagedChanges.length > 0 && (
                <button
                  type="button"
                  onClick={onStageAll}
                  title="Stage all"
                  className="opacity-0 group-hover/sec:opacity-100 p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <Plus className="h-3 w-3" />
                </button>
              )}
            </div>

            {unstagedOpen && (
              <div className="mt-1 space-y-0.5 pl-1">
                {unstagedChanges.length === 0 ? (
                  <p className="px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">
                    Working tree clean
                  </p>
                ) : (
                  unstagedChanges.map(renderWorkingTreeRow)
                )}
              </div>
            )}
          </div>

          {/* 3. Commits Tree (expandable commit nodes with per-commit files) */}
          <div className="pt-1 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setCommitsOpen((o) => !o)}
              className="w-full flex items-center justify-between px-1.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-300 hover:opacity-85"
            >
              <span className="flex items-center gap-1.5">
                {commitsOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
                <span>Commits</span>
                <span className="px-1.5 py-0.2 rounded-full bg-violet-500/15 text-[10px] tabular-nums text-violet-700 dark:text-violet-300">
                  {project.git.commits.length}
                </span>
              </span>
            </button>

            {commitsOpen && (
              <div className="mt-1 space-y-1">
                {project.git.commits.length === 0 ? (
                  <p className="px-2.5 py-2 text-[11px] text-[var(--text-muted)]">No commits yet.</p>
                ) : (
                  project.git.commits.map((commit, idx) => {
                    const isExpanded = expandedCommits.has(commit.hash);
                    const isCommitSelected =
                      resolvedSelection?.kind === 'commit' &&
                      resolvedSelection.hash === commit.hash &&
                      !resolvedSelection.filePath;
                    const commitFiles = commit.files ?? [];
                    const isLast = idx === project.git.commits.length - 1;

                    return (
                      <div key={commit.hash} className="relative">
                        {/* Vertical commit graph rail */}
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className="absolute left-[13px] top-6 bottom-0 w-[1.5px] bg-violet-500/35"
                          />
                        )}

                        <div
                          onClick={() => {
                            setSelection({ kind: 'commit', hash: commit.hash });
                            if (!isExpanded) toggleCommitExpanded(commit.hash);
                          }}
                          className={`group/commit flex items-start gap-2 px-2 py-2 rounded-xl cursor-pointer transition-colors ${
                            isCommitSelected
                              ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
                              : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleCommitExpanded(commit.hash);
                            }}
                            aria-label={isExpanded ? 'Collapse commit' : 'Expand commit'}
                            className={`mt-0.5 h-4 w-4 rounded-full flex items-center justify-center shrink-0 relative z-10 border ${
                              isCommitSelected
                                ? 'bg-[var(--lime-ink)] border-[var(--lime-ink)]'
                                : idx === 0
                                  ? 'bg-[var(--bg-surface)] border-emerald-500'
                                  : 'bg-[var(--bg-surface)] border-violet-500/60'
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                isCommitSelected
                                  ? 'bg-[var(--lime)]'
                                  : idx === 0
                                    ? 'bg-emerald-500'
                                    : 'bg-violet-500'
                              }`}
                            />
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium leading-snug truncate">
                              {commit.message}
                            </div>
                            <div
                              className={`text-[11px] mt-0.5 flex items-center gap-1.5 tabular-nums ${
                                isCommitSelected ? 'text-[var(--lime-ink)]/70' : 'text-[var(--text-muted)]'
                              }`}
                            >
                              <span className="font-mono">{commit.hash}</span>
                              <span>·</span>
                              <span>{commitFiles.length || commit.filesChanged}f</span>
                              <span>·</span>
                              <span className="truncate">{formatRelativeTime(commit.createdAt)}</span>
                            </div>
                          </div>

                          <span
                            className={`mt-1 shrink-0 ${
                              isCommitSelected ? 'text-[var(--lime-ink)]/70' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                          </span>
                        </div>

                        {/* Files inside this specific commit */}
                        {isExpanded && (
                          <div className="ml-[22px] pl-2.5 border-l border-[var(--border-hairline)] space-y-0.5 my-1">
                            {commitFiles.length === 0 ? (
                              <div className="px-2 py-1 text-[11px] text-[var(--text-muted)]">
                                {commit.filesChanged} file{commit.filesChanged === 1 ? '' : 's'} recorded
                              </div>
                            ) : (
                              commitFiles.map((cf) => {
                                const { name, dir } = splitPath(cf.path);
                                const isFileActive =
                                  resolvedSelection?.kind === 'commit' &&
                                  resolvedSelection.hash === commit.hash &&
                                  resolvedSelection.filePath === cf.path;

                                return (
                                  <button
                                    key={cf.path}
                                    type="button"
                                    onClick={() =>
                                      setSelection({
                                        kind: 'commit',
                                        hash: commit.hash,
                                        filePath: cf.path,
                                      })
                                    }
                                    className={`w-full flex items-center justify-between gap-2 px-2 h-7 rounded-lg text-left transition-colors ${
                                      isFileActive
                                        ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-medium'
                                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    <span className="flex items-center gap-1.5 min-w-0">
                                      <FileExtBadge
                                        fileName={name}
                                        active={isFileActive}
                                        onLime={isFileActive}
                                        inline
                                      />
                                      <span className="text-xs truncate">{name}</span>
                                      {dir && (
                                        <span
                                          className={`text-[10px] font-mono truncate ${
                                            isFileActive ? 'text-[var(--lime-ink)]/65' : 'text-[var(--text-muted)]'
                                          }`}
                                        >
                                          {dir}
                                        </span>
                                      )}
                                    </span>
                                    <span
                                      className={`font-mono text-[10px] font-bold shrink-0 ${
                                        isFileActive ? 'text-[var(--lime-ink)]' : statusBadgeStyle(cf.status)
                                      }`}
                                    >
                                      {statusLetter(cf.status)}
                                    </span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* RIGHT PANE: Diff Preview for Selected Working File OR Every File of Selected Commit */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Diff Header Bar */}
        <div className="h-12 px-5 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] shrink-0">
          {resolvedSelection?.kind === 'working' && activeWorkingChange ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                  activeWorkingChange.staged
                    ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
                    : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                }`}
              >
                {activeWorkingChange.staged ? 'Staged' : 'Unstaged'}
              </span>
              <span className="text-xs font-mono text-[var(--text-primary)] truncate">
                {activeWorkingChange.path}
              </span>
            </div>
          ) : activeCommit ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-500/12 text-violet-700 dark:text-violet-300 font-mono text-[11px] font-semibold shrink-0">
                <GitCommitHorizontal className="h-3 w-3" />
                {activeCommit.hash}
              </span>
              <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                {activeCommit.message}
              </span>
              {resolvedSelection?.kind === 'commit' && resolvedSelection.filePath && (
                <button
                  type="button"
                  onClick={() => setSelection({ kind: 'commit', hash: activeCommit.hash })}
                  className="aven-press px-2.5 py-0.5 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] text-[11px] font-semibold shrink-0 hover:bg-[var(--lime-hover)]"
                >
                  Show all {activeCommit.files?.length ?? 0} files
                </button>
              )}
            </div>
          ) : (
            <span className="text-xs text-[var(--text-muted)]">Diff preview</span>
          )}

          {/* Unified / Side-by-Side Diff Mode Toggle */}
          <div className="flex items-center p-0.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] shrink-0">
            <button
              type="button"
              onClick={() => setDiffMode('unified')}
              title="Unified diff"
              className={`aven-press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                diffMode === 'unified'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Rows3 className="h-3 w-3" />
              <span className="hidden sm:inline">Unified</span>
            </button>
            <button
              type="button"
              onClick={() => setDiffMode('split')}
              title="Side-by-side diff"
              className={`aven-press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                diffMode === 'split'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Columns2 className="h-3 w-3" />
              <span className="hidden sm:inline">Split</span>
            </button>
          </div>
        </div>

        {/* Scrollable Diff Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[var(--bg-canvas)]/45">
          {resolvedSelection?.kind === 'working' && activeWorkingChange ? (
            <DiffFileCard
              key={`work-${activeWorkingChange.path}`}
              path={activeWorkingChange.path}
              status={activeWorkingChange.status}
              previousContent={activeWorkingChange.previousContent ?? ''}
              currentContent={activeWorkingChange.currentContent ?? ''}
              diffMode={diffMode}
              staged={activeWorkingChange.staged}
              onToggleStage={() => onToggleStage(activeWorkingChange.path, activeWorkingChange.staged)}
            />
          ) : activeCommit ? (
            <>
              {/* Commit summary banner */}
              <div className="px-4 py-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {activeCommit.message}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                    Commit <span className="font-mono text-[var(--text-secondary)]">{activeCommit.hash}</span> ·{' '}
                    {activeCommit.author} · {formatRelativeTime(activeCommit.createdAt)}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                  {commitFilesToRender.length}{' '}
                  {commitFilesToRender.length === 1 ? 'file' : 'files'} shown
                </span>
              </div>

              {commitFilesToRender.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-strong)] p-10 text-center text-xs text-[var(--text-muted)]">
                  No per-file diff snapshots stored for this commit.
                </div>
              ) : (
                commitFilesToRender.map((cf) => (
                  <DiffFileCard
                    key={`${activeCommit.hash}-${cf.path}`}
                    path={cf.path}
                    status={cf.status}
                    previousContent={cf.previousContent}
                    currentContent={cf.currentContent}
                    diffMode={diffMode}
                  />
                ))
              )}
            </>
          ) : (
            <div className="h-full flex items-center justify-center p-10 text-xs text-[var(--text-muted)]">
              Select a modified file or a commit from the Git tree to inspect its diff.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
