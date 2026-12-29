import { useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import {
  ProjectTask,
  TaskColor,
  TaskPriority,
  TaskStatus,
  TaskSubtask,
} from '../../types/aven';
import { makeId } from '../../services/storage';
import { AvenSelect } from '../common/AvenSelect';
import { AvenDatePicker } from '../common/AvenDatePicker';

export const TASK_COLOR_THEMES: Record<
  TaskColor,
  {
    label: string;
    cardBg: string;
    border: string;
    title: string;
    accentBg: string;
    dotEmpty: string;
    chip: string;
    swatch: string;
  }
> = {
  blue: {
    label: 'Sky',
    cardBg: 'bg-[#DDEAFF] dark:bg-blue-500/15',
    border: 'border-[#C7DCFA] dark:border-blue-400/20',
    title: 'text-[#2459C2] dark:text-blue-300',
    accentBg: 'bg-[#2C64D8] dark:bg-blue-400',
    dotEmpty: 'bg-[#2C64D8]/18 dark:bg-blue-400/20',
    chip: 'bg-white/75 text-[#2459C2] dark:bg-blue-400/15 dark:text-blue-200',
    swatch: '#93C5FD',
  },
  violet: {
    label: 'Lavender',
    cardBg: 'bg-[#E8DFFD] dark:bg-violet-500/15',
    border: 'border-[#D6C8F8] dark:border-violet-400/20',
    title: 'text-[#5B2FB6] dark:text-violet-300',
    accentBg: 'bg-[#5F33BA] dark:bg-violet-400',
    dotEmpty: 'bg-[#5F33BA]/18 dark:bg-violet-400/20',
    chip: 'bg-white/75 text-[#5B2FB6] dark:bg-violet-400/15 dark:text-violet-200',
    swatch: '#C4B5FD',
  },
  amber: {
    label: 'Peach',
    cardBg: 'bg-[#FDEBD6] dark:bg-amber-500/15',
    border: 'border-[#F7D7B2] dark:border-amber-400/20',
    title: 'text-[#A85A0A] dark:text-amber-300',
    accentBg: 'bg-[#C46B10] dark:bg-amber-400',
    dotEmpty: 'bg-[#C46B10]/18 dark:bg-amber-400/20',
    chip: 'bg-white/75 text-[#A85A0A] dark:bg-amber-400/15 dark:text-amber-200',
    swatch: '#FCD34D',
  },
  emerald: {
    label: 'Mint',
    cardBg: 'bg-[#D7F5EA] dark:bg-emerald-500/15',
    border: 'border-[#BAE8D6] dark:border-emerald-400/20',
    title: 'text-[#0F7657] dark:text-emerald-300',
    accentBg: 'bg-[#158A67] dark:bg-emerald-400',
    dotEmpty: 'bg-[#158A67]/18 dark:bg-emerald-400/20',
    chip: 'bg-white/75 text-[#0F7657] dark:bg-emerald-400/15 dark:text-emerald-200',
    swatch: '#6EE7B7',
  },
  pink: {
    label: 'Blush',
    cardBg: 'bg-[#FBE2F4] dark:bg-pink-500/15',
    border: 'border-[#F3C6E6] dark:border-pink-400/20',
    title: 'text-[#B22577] dark:text-pink-300',
    accentBg: 'bg-[#C92C89] dark:bg-pink-400',
    dotEmpty: 'bg-[#C92C89]/18 dark:bg-pink-400/20',
    chip: 'bg-white/75 text-[#B22577] dark:bg-pink-400/15 dark:text-pink-200',
    swatch: '#F9A8D4',
  },
  rose: {
    label: 'Coral',
    cardBg: 'bg-[#FDE0E0] dark:bg-rose-500/15',
    border: 'border-[#F6C4C4] dark:border-rose-400/20',
    title: 'text-[#B72A38] dark:text-rose-300',
    accentBg: 'bg-[#CC3342] dark:bg-rose-400',
    dotEmpty: 'bg-[#CC3342]/18 dark:bg-rose-400/20',
    chip: 'bg-white/75 text-[#B72A38] dark:bg-rose-400/15 dark:text-rose-200',
    swatch: '#FDA4AF',
  },
  cyan: {
    label: 'Aqua',
    cardBg: 'bg-[#D5F0F7] dark:bg-cyan-500/15',
    border: 'border-[#B6E2EE] dark:border-cyan-400/20',
    title: 'text-[#0E7490] dark:text-cyan-300',
    accentBg: 'bg-[#0F88A8] dark:bg-cyan-400',
    dotEmpty: 'bg-[#0F88A8]/18 dark:bg-cyan-400/20',
    chip: 'bg-white/75 text-[#0E7490] dark:bg-cyan-400/15 dark:text-cyan-200',
    swatch: '#67E8F9',
  },
  lime: {
    label: 'Lime',
    cardBg: 'bg-[#ECFCCB] dark:bg-[#B7F452]/14',
    border: 'border-[#D5F296] dark:border-[#B7F452]/25',
    title: 'text-[#3B620E] dark:text-[#C9FA72]',
    accentBg: 'bg-[#5A9216] dark:bg-[#B7F452]',
    dotEmpty: 'bg-[#5A9216]/18 dark:bg-[#B7F452]/20',
    chip: 'bg-white/75 text-[#3B620E] dark:bg-[#B7F452]/18 dark:text-[#D5FC8D]',
    swatch: '#B7F452',
  },
};

const COLOR_KEYS = Object.keys(TASK_COLOR_THEMES) as TaskColor[];

interface TaskEditorModalProps {
  initialStatus: TaskStatus;
  editingTask?: ProjectTask | null;
  onClose: () => void;
  onSave: (task: ProjectTask, isEdit: boolean) => void;
}

export function TaskEditorModal({
  initialStatus,
  editingTask,
  onClose,
  onSave,
}: TaskEditorModalProps) {
  const [title, setTitle] = useState(editingTask?.title ?? '');
  const [description, setDescription] = useState(editingTask?.description ?? '');
  const [status, setStatus] = useState<TaskStatus>(editingTask?.status ?? initialStatus);
  const [priority, setPriority] = useState<TaskPriority>(editingTask?.priority ?? 'medium');
  const [category, setCategory] = useState(editingTask?.category ?? 'Feature');
  const [tagsInput, setTagsInput] = useState((editingTask?.tags ?? []).join(', '));
  const [dueDate, setDueDate] = useState(editingTask?.dueDate ?? '');
  const [color, setColor] = useState<TaskColor>(
    editingTask?.color ?? (initialStatus === 'in_progress' ? 'amber' : initialStatus === 'in_review' ? 'pink' : initialStatus === 'done' ? 'cyan' : 'blue')
  );
  const [progress, setProgress] = useState<number>(editingTask?.progress ?? (status === 'done' ? 100 : 0));
  const [subtasks, setSubtasks] = useState<TaskSubtask[]>(editingTask?.subtasks ?? []);
  const [newSubtask, setNewSubtask] = useState('');

  const addSubtask = () => {
    const trimmed = newSubtask.trim();
    if (!trimmed) return;
    setSubtasks((prev) => [...prev, { id: makeId('sub'), title: trimmed, done: false }]);
    setNewSubtask('');
  };

  const toggleSubtask = (id: string) => {
    setSubtasks((prev) => prev.map((s) => (s.id === id ? { ...s, done: !s.done } : s)));
  };

  const removeSubtask = (id: string) => {
    setSubtasks((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = new Date().toISOString();
    const parsedTags = tagsInput
      .split(',')
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean)
      .slice(0, 4);

    const task: ProjectTask = {
      id: editingTask?.id ?? makeId('task'),
      title: title.trim(),
      description: description.trim(),
      status,
      priority,
      category: category.trim() || 'General',
      tags: parsedTags.length > 0 ? parsedTags : undefined,
      color,
      progress: subtasks.length === 0 ? progress : undefined,
      subtasks: subtasks.length > 0 ? subtasks : undefined,
      dueDate: dueDate || undefined,
      createdAt: editingTask?.createdAt ?? now,
      updatedAt: now,
    };
    onSave(task, Boolean(editingTask));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
    >
      <div
        className="aven-overlay w-full max-w-lg rounded-[24px] overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 flex items-center justify-between border-b border-[var(--border-hairline)]">
          <h3 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            {editingTask ? 'Edit task' : 'Create task'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Implement drag and drop reordering"
              autoFocus
              required
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Note <span className="text-[var(--text-muted)] font-normal">(optional)</span>
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short context or acceptance note..."
              rows={2}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)] resize-none"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Column</label>
              <AvenSelect
                value={status}
                onChange={(val) => setStatus(val as TaskStatus)}
                ariaLabel="Task column"
                className="w-full"
                options={[
                  { value: 'todo', label: 'To do', dotColor: '#64748B' },
                  { value: 'in_progress', label: 'In progress', dotColor: '#F59E0B' },
                  { value: 'in_review', label: 'In review', dotColor: '#8B5CF6' },
                  { value: 'done', label: 'Done', dotColor: '#10B981' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Priority</label>
              <AvenSelect
                value={priority}
                onChange={(val) => setPriority(val as TaskPriority)}
                ariaLabel="Task priority"
                className="w-full"
                options={[
                  { value: 'low', label: 'Low', dotColor: '#64748B' },
                  { value: 'medium', label: 'Medium', dotColor: '#F59E0B' },
                  { value: 'high', label: 'High', dotColor: '#F43F5E' },
                ]}
              />
            </div>

            <div className="space-y-1.5 col-span-2 sm:col-span-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Due date</label>
              <AvenDatePicker
                value={dueDate}
                onChange={setDueDate}
                placeholder="Set date"
                ariaLabel="Due date"
                align="right"
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Feature, Bug, Design..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Tags <span className="text-[var(--text-muted)] font-normal">(comma separated)</span>
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="ui, tauri, v1"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none"
              />
            </div>
          </div>

          {/* Card tint picker */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Card color</label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_KEYS.map((key) => {
                const theme = TASK_COLOR_THEMES[key];
                const selected = color === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setColor(key)}
                    title={theme.label}
                    aria-label={`Color ${theme.label}`}
                    style={{ backgroundColor: theme.swatch }}
                    className={`aven-press h-7 w-7 rounded-full flex items-center justify-center transition-transform ${
                      selected
                        ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--text-primary)] scale-105'
                        : 'hover:scale-105'
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5 text-[var(--lime-ink)]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Checklist subtasks */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Checklist <span className="text-[var(--text-muted)] font-normal">(auto-calculates progress)</span>
            </label>
            {subtasks.length > 0 && (
              <div className="space-y-1.5">
                {subtasks.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSubtask(st.id)}
                      className="flex items-center gap-2 min-w-0 text-left"
                    >
                      <span
                        className={`h-4 w-4 rounded-full flex items-center justify-center shrink-0 border ${
                          st.done
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'border-[var(--border-strong)]'
                        }`}
                      >
                        {st.done && <Check className="h-2.5 w-2.5" />}
                      </span>
                      <span
                        className={`truncate ${
                          st.done
                            ? 'line-through text-[var(--text-muted)]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {st.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSubtask(st.id)}
                      className="p-0.5 text-[var(--text-muted)] hover:text-red-500"
                      aria-label="Remove checklist item"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSubtask();
                  }
                }}
                placeholder="Add a step..."
                className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={addSubtask}
                className="aven-press inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-active)]"
              >
                <Plus className="h-3 w-3" />
                Add
              </button>
            </div>
          </div>

          {/* Manual progress slider when there are no subtasks */}
          {subtasks.length === 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-[var(--text-secondary)]">Progress</label>
                <span className="font-mono text-[var(--text-primary)] tabular-nums">{progress}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={10}
                value={progress}
                onChange={(e) => setProgress(Number(e.target.value))}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
            </div>
          )}

          <div className="pt-4 flex items-center justify-end gap-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={onClose}
              className="aven-press px-4 py-2 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary px-4 py-2 rounded-xl text-xs font-medium"
            >
              {editingTask ? 'Save changes' : 'Create task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
