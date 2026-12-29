import { useState, useEffect } from 'react';
import { Check, X } from 'lucide-react';
import { EditorConfig, Project, ProjectStatus, ProjectType } from '../../types/aven';
import { ACCENT_SWATCHES } from '../../data/templates';
import { EditorIcon } from '../common/EditorIcon';
import { AvenSelect } from '../common/AvenSelect';

interface EditProjectModalProps {
  project: Project | null;
  editors: EditorConfig[];
  onClose: () => void;
  onSave: (projectId: string, patch: Partial<Project>) => void;
}

const STATUSES: ProjectStatus[] = ['Active', 'Planning', 'Paused', 'Completed', 'Archived'];
const TYPES: ProjectType[] = ['Desktop App', 'Web App', 'Mobile App', 'API / Backend', 'CLI Tool', 'Library', 'General'];

export function EditProjectModal({ project, editors, onClose, onSave }: EditProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [type, setType] = useState<ProjectType>('Web App');
  const [status, setStatus] = useState<ProjectStatus>('Active');
  const [techInput, setTechInput] = useState('');
  const [preferredEditorId, setPreferredEditorId] = useState('');
  const [accentColor, setAccentColor] = useState(ACCENT_SWATCHES[0]);

  useEffect(() => {
    if (project) {
      setName(project.name);
      setDescription(project.description);
      setCategory(project.category);
      setType(project.type);
      setStatus(project.status);
      setTechInput(project.technologies.join(', '));
      setPreferredEditorId(project.preferredEditorId ?? '');
      setAccentColor(project.accentColor);
    }
  }, [project]);

  if (!project) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave(project.id, {
      name: name.trim(),
      description: description.trim(),
      category: category.trim() || 'General',
      type,
      status,
      technologies: techInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      preferredEditorId: preferredEditorId || undefined,
      accentColor,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-project-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="aven-overlay w-full max-w-lg rounded-[24px] animate-modal-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-hairline)]">
          <h2 id="edit-project-title" className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Edit Project Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="aven-press rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Display name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Status</label>
              <AvenSelect
                value={status}
                onChange={(val) => setStatus(val as ProjectStatus)}
                ariaLabel="Project status"
                className="w-full"
                options={STATUSES.map((s) => ({
                  value: s,
                  label: s,
                  dotColor:
                    s === 'Active'
                      ? '#B7F452'
                      : s === 'Completed'
                        ? '#10B981'
                        : s === 'Planning'
                          ? '#F59E0B'
                          : s === 'Paused'
                            ? '#F26A4B'
                            : '#6B7484',
                }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Type</label>
              <AvenSelect
                value={type}
                onChange={(val) => setType(val as ProjectType)}
                ariaLabel="Project type"
                className="w-full"
                options={TYPES.map((t) => ({ value: t, label: t }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Preferred editor</label>
              <AvenSelect
                value={preferredEditorId}
                onChange={setPreferredEditorId}
                ariaLabel="Preferred editor"
                searchable
                searchPlaceholder="Find editor…"
                align="right"
                className="w-full"
                options={[
                  { value: '', label: 'Use default editor' },
                  ...editors.map((ed) => ({
                    value: ed.id,
                    label: ed.name,
                    leading: <EditorIcon editor={ed} size="xs" />,
                  })),
                ]}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Technologies <span className="text-[var(--text-muted)] font-normal">(comma-separated)</span>
            </label>
            <input
              type="text"
              value={techInput}
              onChange={(e) => setTechInput(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Color mark</label>
            <div className="flex items-center gap-2">
              {ACCENT_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setAccentColor(swatch)}
                  className={`aven-press h-6 w-6 rounded-lg flex items-center justify-center ${
                    accentColor === swatch ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--accent)] scale-105' : ''
                  }`}
                  style={{ backgroundColor: swatch }}
                  aria-label={`Color ${swatch}`}
                >
                  {accentColor === swatch && <Check className="h-3 w-3 text-[#F7F9FA]" />}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
          <button
            type="button"
            onClick={onClose}
            className="aven-press px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary px-4 py-2 text-xs font-medium rounded-xl whitespace-nowrap shrink-0"
          >
            Save Changes
          </button>
        </div>
      </form>
    </div>
  );
}
