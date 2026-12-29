import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  DraftNoteItem,
  DraftTaskItem,
  ProjectColorId,
  ProjectDraftData,
  ProjectDraftRecord,
  ProjectTypeId,
  TaskPriority,
  TaskStatus,
  TemplateId,
} from '../../types/aven';
import {
  PROJECT_COLORS,
  PROJECT_TEMPLATES,
  PROJECT_TYPES,
  getTemplateById,
} from '../../data/templateRegistry';
import {
  buildDefaultArchitecture,
  buildDefaultReadme,
  countDraftTasks,
  createEmptyDraftData,
  makeDraftId,
  serializeProjectDraft,
  validateProjectDraft,
} from '../../services/projectDraft';
import { AvenSelect } from '../common/AvenSelect';

type EditorTab = 'info' | 'template' | 'tasks' | 'notes' | 'docs' | 'yaml';

const TASK_BUCKETS: Array<{ id: TaskStatus; label: string }> = [
  { id: 'todo', label: 'To do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'in_review', label: 'In review' },
  { id: 'done', label: 'Done' },
];

interface DraftEditorModalProps {
  open: boolean;
  draft: ProjectDraftRecord | null;
  onClose: () => void;
  onSave: (data: ProjectDraftData, existingId?: string, andGenerate?: boolean) => void;
  onExport: (data: ProjectDraftData) => void;
}

export function DraftEditorModal({
  open,
  draft,
  onClose,
  onSave,
  onExport,
}: DraftEditorModalProps) {
  const [tab, setTab] = useState<EditorTab>('info');
  const [data, setData] = useState<ProjectDraftData>(() => createEmptyDraftData());
  const [activeTaskBucket, setActiveTaskBucket] = useState<TaskStatus>('todo');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('medium');
  const [newNoteTitle, setNewNoteTitle] = useState('');

  useEffect(() => {
    if (open) {
      setTab('info');
      setData(draft ? structuredClone(draft.data) : createEmptyDraftData());
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskPriority('medium');
      setNewNoteTitle('');
    }
  }, [open, draft]);

  const validation = useMemo(() => validateProjectDraft(data), [data]);
  const serializedYaml = useMemo(
    () => (tab === 'yaml' ? serializeProjectDraft(data) : ''),
    [tab, data]
  );

  if (!open) return null;

  const selectedTemplate = getTemplateById(data.project.template);
  const totalTasks = countDraftTasks(data.tasks);

  const updateProjectField = <K extends keyof ProjectDraftData['project']>(
    key: K,
    value: ProjectDraftData['project'][K]
  ) => {
    setData((prev) => ({
      ...prev,
      project: { ...prev.project, [key]: value },
    }));
  };

  const handleSelectTemplate = (id: TemplateId) => {
    const tpl = getTemplateById(id);
    setData((prev) => ({
      ...prev,
      project: {
        ...prev.project,
        template: id,
        type: tpl.compatibleTypes.includes(prev.project.type)
          ? prev.project.type
          : tpl.suggestedTypeId,
      },
    }));
  };

  const handleAddTask = () => {
    if (!newTaskTitle.trim()) return;
    const item: DraftTaskItem = {
      id: makeDraftId('dt'),
      title: newTaskTitle.trim(),
      description: newTaskDesc.trim(),
      priority: newTaskPriority,
    };
    setData((prev) => ({
      ...prev,
      tasks: {
        ...prev.tasks,
        [activeTaskBucket]: [...prev.tasks[activeTaskBucket], item],
      },
    }));
    setNewTaskTitle('');
    setNewTaskDesc('');
  };

  const handleDeleteTask = (bucket: TaskStatus, id: string) => {
    setData((prev) => ({
      ...prev,
      tasks: {
        ...prev.tasks,
        [bucket]: prev.tasks[bucket].filter((t) => t.id !== id),
      },
    }));
  };

  const handleMoveTask = (from: TaskStatus, to: TaskStatus, item: DraftTaskItem) => {
    if (from === to) return;
    setData((prev) => ({
      ...prev,
      tasks: {
        ...prev.tasks,
        [from]: prev.tasks[from].filter((t) => t.id !== item.id),
        [to]: [...prev.tasks[to], item],
      },
    }));
  };

  const handleAddNote = () => {
    const title = newNoteTitle.trim() || `Note ${data.notes.length + 1}`;
    const note: DraftNoteItem = {
      id: makeDraftId('dn'),
      title,
      content: `# ${title}\n\n`,
      createdAt: new Date().toISOString(),
    };
    setData((prev) => ({ ...prev, notes: [...prev.notes, note] }));
    setNewNoteTitle('');
  };

  const handleUpdateNote = (id: string, patch: Partial<DraftNoteItem>) => {
    setData((prev) => ({
      ...prev,
      notes: prev.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    }));
  };

  const handleDeleteNote = (id: string) => {
    setData((prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.id !== id),
    }));
  };

  const tabs: Array<{ id: EditorTab; label: string }> = [
    { id: 'info', label: 'Project Info' },
    { id: 'template', label: `Template (${selectedTemplate.name})` },
    { id: 'tasks', label: `Tasks (${totalTasks})` },
    { id: 'notes', label: `Notes (${data.notes.length})` },
    { id: 'docs', label: 'Docs' },
    { id: 'yaml', label: 'project-draft.md' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="aven-overlay w-full max-w-4xl rounded-[24px] overflow-hidden flex flex-col max-h-[90vh] animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)]">
          <div className="min-w-0">
            <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)] truncate">
              {draft ? `Edit Draft — ${data.project.name || 'Untitled'}` : 'Create Project Draft'}
            </h2>
            <div className="mt-0.5 flex items-center gap-2 text-[11px]">
              {validation.valid ? (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Valid schema v1
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-500">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {validation.errors.length} validation {validation.errors.length === 1 ? 'error' : 'errors'}
                </span>
              )}
              {validation.warnings.length > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {validation.warnings.length} {validation.warnings.length === 1 ? 'warning' : 'warnings'}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-2 flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/30">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                tab === t.id
                  ? 'border-[var(--accent)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {tab === 'info' && (
            <div className="space-y-4 max-w-2xl">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Project name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={data.project.name}
                  onChange={(e) => updateProjectField('name', e.target.value)}
                  placeholder="e.g. Harbor Notes"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={data.project.description}
                  onChange={(e) => updateProjectField('description', e.target.value)}
                  placeholder="What does this project build and who is it for?"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Project type
                  </label>
                  <AvenSelect
                    value={data.project.type}
                    onChange={(val) => updateProjectField('type', val as ProjectTypeId)}
                    ariaLabel="Project type"
                    className="w-full"
                    options={PROJECT_TYPES.map((t) => ({ value: t.id, label: t.label }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Category
                  </label>
                  <input
                    type="text"
                    value={data.project.category}
                    onChange={(e) => updateProjectField('category', e.target.value)}
                    placeholder="Personal, Work, Tooling..."
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                  Color mark
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {PROJECT_COLORS.map((c) => {
                    const selected = data.project.color === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => updateProjectField('color', c.id as ProjectColorId)}
                        title={c.label}
                        className={`aven-press h-8 w-8 rounded-xl flex items-center justify-center ${
                          selected
                            ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--accent)] scale-105'
                            : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      >
                        {selected && <Check className="h-3.5 w-3.5 text-[#F7F9FA]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(validation.errors.length > 0 || validation.warnings.length > 0) && (
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Validation Summary
                  </div>
                  {validation.errors.map((e, idx) => (
                    <div key={idx} className="text-xs text-rose-500 flex items-start gap-2">
                      <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span>
                        <span className="font-mono">{e.field}:</span> {e.message}
                      </span>
                    </div>
                  ))}
                  {validation.warnings.map((w, idx) => (
                    <div key={idx} className="text-xs text-amber-600 dark:text-amber-400 flex items-start gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span>
                        <span className="font-mono">{w.field}:</span> {w.message}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'template' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {PROJECT_TEMPLATES.map((tpl) => {
                  const active = tpl.id === data.project.template;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl.id)}
                      className={`aven-press text-left rounded-2xl p-4 border ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {tpl.name}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                          v{tpl.version}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                        {tpl.description}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] text-[var(--text-secondary)]">
                        <span>{tpl.defaultType}</span>
                        {tpl.requiresNetworkForInstall && (
                          <span className="text-amber-600 dark:text-amber-400">· Internet for install</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] p-4 text-xs space-y-1.5">
                <div className="font-medium text-[var(--text-primary)]">
                  Selected: {selectedTemplate.name} ({selectedTemplate.id})
                </div>
                <p className="text-[var(--text-secondary)]">{selectedTemplate.installNote}</p>
                {selectedTemplate.requiredTools.length > 0 && (
                  <p className="text-[var(--text-muted)]">
                    Required tools: {selectedTemplate.requiredTools.join(', ')}
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === 'tasks' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {TASK_BUCKETS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setActiveTaskBucket(b.id)}
                    className={`aven-press px-3.5 py-1.5 rounded-full text-xs font-medium border ${
                      activeTaskBucket === b.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {b.label} ({data.tasks[b.id].length})
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTask())}
                  placeholder="Task title..."
                  className="sm:col-span-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <input
                  type="text"
                  value={newTaskDesc}
                  onChange={(e) => setNewTaskDesc(e.target.value)}
                  placeholder="Short description (optional)"
                  className="sm:col-span-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <AvenSelect
                  value={newTaskPriority}
                  onChange={(val) => setNewTaskPriority(val as TaskPriority)}
                  ariaLabel="New task priority"
                  className="sm:col-span-2 w-full"
                  options={[
                    { value: 'low', label: 'Low', dotColor: '#64748B' },
                    { value: 'medium', label: 'Medium', dotColor: '#F59E0B' },
                    { value: 'high', label: 'High', dotColor: '#F43F5E' },
                  ]}
                />
                <button
                  type="button"
                  onClick={handleAddTask}
                  className="sm:col-span-1 btn-primary rounded-xl px-3 py-2 text-xs font-medium flex items-center justify-center"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2">
                {data.tasks[activeTaskBucket].length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] py-8 text-center text-xs text-[var(--text-muted)]">
                    No tasks in {TASK_BUCKETS.find((b) => b.id === activeTaskBucket)?.label}.
                  </div>
                ) : (
                  data.tasks[activeTaskBucket].map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {item.title}
                        </div>
                        {item.description && (
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {item.description}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <AvenSelect
                          value={activeTaskBucket}
                          onChange={(val) =>
                            handleMoveTask(activeTaskBucket, val as TaskStatus, item)
                          }
                          variant="compact"
                          align="right"
                          ariaLabel={`Move ${item.title} status`}
                          options={TASK_BUCKETS.map((b) => ({
                            value: b.id,
                            label: b.label,
                            dotColor:
                              b.id === 'done'
                                ? '#10B981'
                                : b.id === 'in_review'
                                  ? '#8B5CF6'
                                  : b.id === 'in_progress'
                                    ? '#F59E0B'
                                    : '#64748B',
                          }))}
                        />
                        <span className="text-[10px] uppercase font-mono text-[var(--text-muted)]">
                          {item.priority}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteTask(activeTaskBucket, item.id)}
                          className="p-1 text-[var(--text-muted)] hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'notes' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 max-w-md">
                <input
                  type="text"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddNote())}
                  placeholder="New note title..."
                  className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={handleAddNote}
                  className="btn-primary rounded-xl px-3.5 py-2 text-xs font-medium inline-flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Note
                </button>
              </div>

              {data.notes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] py-8 text-center text-xs text-[var(--text-muted)]">
                  Add design decisions, open questions, or technical specs to carry into `.aven/notes/`.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.notes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={note.title}
                          onChange={(e) => handleUpdateNote(note.id, { title: e.target.value })}
                          className="flex-1 bg-transparent text-sm font-medium text-[var(--text-primary)] focus:outline-none"
                          placeholder="Note title"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(note.id)}
                          className="p-1 text-[var(--text-muted)] hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <textarea
                        rows={4}
                        value={note.content}
                        onChange={(e) => handleUpdateNote(note.id, { content: e.target.value })}
                        placeholder="Markdown content..."
                        className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'docs' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[var(--text-primary)]">
                    README.md
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setData((prev) => ({
                        ...prev,
                        documents: {
                          ...prev.documents,
                          readme: buildDefaultReadme(
                            prev.project.name,
                            prev.project.description,
                            prev.project.template
                          ),
                        },
                      }))
                    }
                    className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline"
                  >
                    Fill default template
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={data.documents.readme}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      documents: { ...prev.documents, readme: e.target.value },
                    }))
                  }
                  placeholder="Leave blank to generate a clean starter README.md with placeholders."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[var(--text-primary)]">
                    ARCHITECTURE.md
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setData((prev) => ({
                        ...prev,
                        documents: {
                          ...prev.documents,
                          architecture: buildDefaultArchitecture(
                            prev.project.name,
                            prev.project.type,
                            prev.project.template
                          ),
                        },
                      }))
                    }
                    className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline"
                  >
                    Fill default template
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={data.documents.architecture}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      documents: { ...prev.documents, architecture: e.target.value },
                    }))
                  }
                  placeholder="Leave blank to generate a structured ARCHITECTURE.md with placeholders."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {tab === 'yaml' && (
            <div className="space-y-2">
              <p className="text-xs text-[var(--text-muted)]">
                Live preview of the canonical <span className="font-mono">project-draft.md</span> output (YAML front matter + Markdown body).
              </p>
              <pre className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[11px] font-mono text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap leading-relaxed">
                {serializedYaml}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/30">
          <button
            type="button"
            onClick={() => onExport(data)}
            className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            Export .md
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="aven-press px-4 py-2 text-xs font-medium rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(data, draft?.id, false);
                onClose();
              }}
              className="aven-press px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={!validation.valid}
              onClick={() => {
                onSave(data, draft?.id, true);
                onClose();
              }}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl disabled:opacity-50"
            >
              <Play className="h-3 w-3 fill-current" />
              Save & Generate
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
