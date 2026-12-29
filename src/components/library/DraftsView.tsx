import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  FilePlus2,
  FileText,
  Pencil,
  Play,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DraftLifecycleStatus,
  Project,
  ProjectDraftRecord,
} from '../../types/aven';
import {
  colorIdToHex,
  getTemplateById,
  projectTypeIdToLabel,
} from '../../data/templateRegistry';
import {
  countDraftTasks,
  validateProjectDraft,
} from '../../services/projectDraft';
import { formatRelativeTime } from '../../services/storage';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface DraftsViewProps {
  drafts: ProjectDraftRecord[];
  projects: Project[];
  onCreateDraft: () => void;
  onImportDraft: () => void;
  onOpenAiPrompt: () => void;
  onEditDraft: (draft: ProjectDraftRecord) => void;
  onExportDraft: (draft: ProjectDraftRecord) => void;
  onGenerateDraft: (draft: ProjectDraftRecord) => void;
  onDeleteDraft: (draft: ProjectDraftRecord) => void;
  onOpenProject: (projectId: string) => void;
}

const STATUS_META: Record<
  DraftLifecycleStatus,
  { label: string; badge: string }
> = {
  draft: {
    label: 'Draft',
    badge: 'bg-slate-500/12 text-slate-600 dark:text-slate-300',
  },
  ready: {
    label: 'Ready',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  generating: {
    label: 'Generating',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  generated: {
    label: 'Generated',
    badge: 'bg-[var(--lime)]/25 text-[var(--text-primary)]',
  },
  failed: {
    label: 'Failed',
    badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  },
};

const FILTER_OPTIONS: Array<'all' | DraftLifecycleStatus> = [
  'all',
  'draft',
  'ready',
  'generated',
  'failed',
];

export function DraftsView({
  drafts,
  projects,
  onCreateDraft,
  onImportDraft,
  onOpenAiPrompt,
  onEditDraft,
  onExportDraft,
  onGenerateDraft,
  onDeleteDraft,
  onOpenProject,
}: DraftsViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DraftLifecycleStatus>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...drafts]
      .filter((d) => (statusFilter === 'all' ? true : d.status === statusFilter))
      .filter((d) => {
        if (!q) return true;
        return (
          d.data.project.name.toLowerCase().includes(q) ||
          d.data.project.description.toLowerCase().includes(q) ||
          d.data.project.template.toLowerCase().includes(q) ||
          d.data.project.category.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
  }, [drafts, query, statusFilter]);

  return (
    <div className="max-w-6xl mx-auto px-6 sm:px-8 pt-4 pb-12 space-y-6">
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-[-0.025em] text-[var(--text-primary)]">
            Drafts
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Plan projects with structured <span className="font-mono">project-draft.md</span> blueprints before generating workspaces.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenAiPrompt}
            className="aven-press h-10 px-4 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            Create with AI Prompt
          </button>
          <button
            type="button"
            onClick={onImportDraft}
            className="aven-press h-10 px-4 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Draft
          </button>
          <button
            type="button"
            onClick={onCreateDraft}
            className="btn-primary h-10 pl-2.5 pr-4 rounded-full inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap"
          >
            <span className="h-6 w-6 rounded-full border border-current/25 flex items-center justify-center">
              <FilePlus2 className="h-3 w-3" />
            </span>
            Create Draft
          </button>
        </div>
      </header>

      {/* Search & Status Filters */}
      {drafts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search blueprints..."
              className="w-full h-10 pl-10 pr-4 text-xs rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setStatusFilter(opt)}
                className={`aven-press h-9 px-3.5 rounded-full text-xs font-medium border whitespace-nowrap capitalize ${
                  statusFilter === opt
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                {opt === 'all' ? 'All' : STATUS_META[opt].label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Content */}
      {drafts.length === 0 ? (
        <div className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-8 sm:p-12">
          <div className="max-w-xl mx-auto text-center space-y-3">
            <EmptyStateIllustration kind="drafts" size="lg" />
            <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-[var(--text-primary)]">
              No project drafts yet
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Drafts let you define structure, tasks, notes, and docs before scaffolding files. Create a blueprint manually, import a <span className="font-mono">.md</span> file, or copy a structured prompt into your preferred AI assistant.
            </p>
            <div className="pt-3 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onCreateDraft}
                className="btn-primary h-10 px-5 rounded-full text-xs font-medium inline-flex items-center gap-1.5"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Create Draft
              </button>
              <button
                type="button"
                onClick={onImportDraft}
                className="aven-press h-10 px-5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5"
              >
                <Upload className="h-3.5 w-3.5" />
                Import .md
              </button>
              <button
                type="button"
                onClick={onOpenAiPrompt}
                className="aven-press h-10 px-5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                Copy AI Prompt
              </button>
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div key={`empty-${statusFilter}`} className="rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] py-14 px-6 text-center space-y-2.5 aven-card-swap">
          <EmptyStateIllustration kind="search" size="md" />
          <p className="text-sm font-medium text-[var(--text-primary)]">No drafts match your current filter</p>
          <p className="text-xs text-[var(--text-muted)]">Try clearing your search or choosing another status tab.</p>
        </div>
      ) : (
        <div key={statusFilter} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 aven-card-swap">
          {filtered.map((draft) => {
            const tpl = getTemplateById(draft.data.project.template);
            const taskCount = countDraftTasks(draft.data.tasks);
            const noteCount = draft.data.notes.length;
            const validation = validateProjectDraft(draft.data);
            const meta = STATUS_META[draft.status];
            const colorHex = colorIdToHex(draft.data.project.color);
            const linkedProject = draft.generatedProjectId
              ? projects.find((p) => p.id === draft.generatedProjectId)
              : undefined;

            return (
              <div
                key={draft.id}
                className="flex flex-col justify-between p-6 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors min-h-[228px]"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: colorHex }}
                      />
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${meta.badge}`}>
                        {meta.label}
                      </span>
                      {!validation.valid && (
                        <span className="text-[10px] font-medium text-rose-500">
                          {validation.errors.length} {validation.errors.length === 1 ? 'issue' : 'issues'}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                      {formatRelativeTime(draft.updatedAt)}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-medium tracking-[-0.02em] text-[var(--text-primary)] truncate">
                      {draft.data.project.name || 'Untitled Draft'}
                    </h3>
                    <p className="mt-1 text-xs text-[var(--text-muted)] line-clamp-2 min-h-[2.25rem]">
                      {draft.data.project.description || 'No description added yet.'}
                    </p>
                  </div>

                  <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-[var(--text-primary)]">{tpl.name}</span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span>{projectTypeIdToLabel(draft.data.project.type)}</span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="tabular-nums">{taskCount} tasks</span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="tabular-nums">{noteCount} notes</span>
                  </div>

                  {draft.lastError && draft.status === 'failed' && (
                    <p className="text-[11px] text-rose-500 line-clamp-2 bg-rose-500/10 rounded-xl px-3 py-1.5">
                      {draft.lastError}
                    </p>
                  )}

                  {linkedProject && (
                    <button
                      type="button"
                      onClick={() => onOpenProject(linkedProject.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-primary)] hover:underline"
                    >
                      Open generated project: {linkedProject.name}
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="mt-5 pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onEditDraft(draft)}
                      title="Edit draft"
                      className="aven-press p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportDraft(draft)}
                      title="Export project-draft.md"
                      className="aven-press p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDraft(draft)}
                      title="Delete draft"
                      className="aven-press p-2 rounded-xl text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onGenerateDraft(draft)}
                    className="btn-primary h-8 px-3.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    {linkedProject ? 'Generate Copy' : 'Generate Project'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
