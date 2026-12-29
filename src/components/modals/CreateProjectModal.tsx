import { useState, useEffect } from 'react';
import { ArrowLeft, ArrowRight, Check, Folder, Info, X } from 'lucide-react';
import { HostOS, Project, ProjectType, TemplateId } from '../../types/aven';
import { ACCENT_SWATCHES, PROJECT_TEMPLATES } from '../../data/templates';
import { flattenFileMap, joinPath, makeId, slugify } from '../../services/storage';
import { getDefaultProjectDir } from '../../services/platform';
import { isTauriRuntime } from '../../services/tauriBridge';
import { pickFolderDialog } from '../../services/fsBridge';
import { ProjectGlyph } from '../common/BrandMark';
import { AvenSelect } from '../common/AvenSelect';

interface CreateProjectModalProps {
  open: boolean;
  defaultProjectDir: string;
  effectiveOs: HostOS;
  onClose: () => void;
  onCreate: (project: Project) => void;
}

const PROJECT_TYPES: ProjectType[] = [
  'Web App',
  'Desktop App',
  'Mobile App',
  'API / Backend',
  'CLI Tool',
  'Library',
  'General',
];

export function CreateProjectModal({ open, defaultProjectDir, effectiveOs, onClose, onCreate }: CreateProjectModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Developer Tools');
  const [type, setType] = useState<ProjectType>('Web App');
  const [location, setLocation] = useState(defaultProjectDir);
  const [templateId, setTemplateId] = useState<TemplateId>('react_vite');
  const [techInput, setTechInput] = useState('React, TypeScript, Vite');
  const [accentColor, setAccentColor] = useState(ACCENT_SWATCHES[0]);
  const [initGit, setInitGit] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setStep(1);
      setName('');
      setDescription('');
      setCategory('Developer Tools');
      setType('Web App');
      setLocation(defaultProjectDir);
      setTemplateId('react_vite');
      setTechInput('React, TypeScript, Vite, Tailwind CSS');
      setAccentColor(ACCENT_SWATCHES[0]);
      setInitGit(true);
      setError('');
    }
  }, [open, defaultProjectDir]);

  if (!open) return null;

  const selectedTemplate = PROJECT_TEMPLATES.find((t) => t.id === templateId) || PROJECT_TEMPLATES[0];
  const computedSlug = slugify(name || 'my-project');
  const computedPath = joinPath(location || getDefaultProjectDir(effectiveOs), computedSlug, effectiveOs);

  const handleSelectTemplate = (id: TemplateId) => {
    setTemplateId(id);
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === id);
    if (tpl) {
      setType(tpl.defaultType);
      setTechInput(tpl.technologies.join(', '));
    }
  };

  const handleBrowseLocation = async () => {
    try {
      const picked = await pickFolderDialog();
      if (picked) {
        setLocation(picked);
        if (error) setError('');
      }
    } catch {
      // Dialog dismissed or unavailable — keep the current location.
    }
  };

  const handleNext = () => {
    if (step === 1) {
      if (!name.trim()) {
        setError('Enter a project name to continue.');
        return;
      }
      setError('');
      setStep(2);
    } else if (step === 2) {
      if (!location.trim()) {
        setError('Choose a storage location.');
        return;
      }
      setError('');
      setStep(3);
    }
  };

  const handleSubmit = () => {
    const now = new Date().toISOString();
    const files = selectedTemplate.buildFiles(name.trim(), description.trim());
    const technologies = techInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const project: Project = {
      id: makeId('proj'),
      name: name.trim(),
      slug: computedSlug,
      description: description.trim(),
      path: computedPath,
      type,
      category: category.trim() || 'General',
      templateId,
      status: 'Active',
      favorite: false,
      technologies,
      accentColor,
      createdAt: now,
      lastOpenedAt: now,
      folderAvailable: true,
      files,
      tasks: [],
      notes: [],
      git: initGit
        ? {
            initialized: true,
            branch: 'main',
            branches: ['main'],
            changes: [],
            commits: [
              {
                hash: Math.random().toString(16).slice(2, 9),
                message: 'chore: initial project scaffold',
                author: 'You',
                createdAt: now,
                filesChanged: files.length,
              },
            ],
            lastCommittedSnapshot: flattenFileMap(files),
          }
        : {
            initialized: false,
            branch: 'main',
            branches: ['main'],
            changes: [],
            commits: [],
            lastCommittedSnapshot: {},
          },
    };
    onCreate(project);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-project-title"
      onClick={onClose}
    >
      <div
        className="aven-overlay w-full max-w-xl rounded-[24px] animate-modal-in overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-hairline)]">
          <div>
            <h2 id="create-project-title" className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
              Create New Project
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
              Step {step} of 3 · {step === 1 ? 'Project details' : step === 2 ? 'Location & template' : 'Review configuration'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="aven-press rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step progress line */}
        <div className="h-0.5 bg-[var(--bg-subtle)] w-full">
          <div
            className="h-full bg-[var(--lime)] transition-all duration-200"
            style={{ width: `${(step / 3) * 100}%` }}
          />
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {step === 1 && (
            <>
              <div className="flex items-center gap-4">
                <ProjectGlyph name={name || 'New'} accentColor={accentColor} size="lg" />
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Project name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="e.g. Harbor CLI"
                    autoFocus
                    onKeyDown={(e) => e.key === 'Enter' && handleNext()}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Description <span className="text-[var(--text-muted)] font-normal">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short note about what this project builds"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Project type
                  </label>
                  <AvenSelect
                    value={type}
                    onChange={(val) => setType(val as ProjectType)}
                    ariaLabel="Project type"
                    className="w-full"
                    options={PROJECT_TYPES.map((t) => ({ value: t, label: t }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Developer Tools"
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Color mark
                </label>
                <div className="flex items-center gap-2">
                  {ACCENT_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setAccentColor(swatch)}
                      className={`aven-press h-7 w-7 rounded-lg flex items-center justify-center ${
                        accentColor === swatch ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-[var(--accent)] scale-105' : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch }}
                      aria-label={`Select color ${swatch}`}
                    >
                      {accentColor === swatch && <Check className="h-3.5 w-3.5 text-[#F7F9FA]" />}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Storage location
                </label>
                <div className="flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 focus-within:border-[var(--accent)]">
                  <Folder className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full bg-transparent text-sm font-mono text-[var(--text-primary)] focus:outline-none"
                  />
                  {isTauriRuntime() && (
                    <button
                      type="button"
                      onClick={() => void handleBrowseLocation()}
                      className="aven-press shrink-0 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
                    >
                      Browse…
                    </button>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-[var(--text-muted)] font-mono truncate">
                  Target path: <span className="text-[var(--text-secondary)]">{computedPath}</span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                  Starter template
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {PROJECT_TEMPLATES.map((tpl) => {
                    const active = tpl.id === templateId;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSelectTemplate(tpl.id)}
                        className={`aven-press text-left rounded-xl p-3 border ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[var(--text-primary)]">{tpl.name}</div>
                        <div className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                          {tpl.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-start gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                  <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[var(--text-muted)]" />
                  <span>{selectedTemplate.installNote}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Technologies <span className="text-[var(--text-muted)] font-normal">(comma-separated, optional)</span>
                </label>
                <input
                  type="text"
                  value={techInput}
                  onChange={(e) => setTechInput(e.target.value)}
                  placeholder="React, TypeScript, Tailwind CSS"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={initGit}
                  onChange={(e) => setInitGit(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--accent)]"
                />
                Initialize a local Git repository with an initial commit
              </label>
            </>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center gap-4 pb-4 border-b border-[var(--border-hairline)]">
                <ProjectGlyph name={name} accentColor={accentColor} size="lg" />
                <div className="min-w-0">
                  <h3 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)] truncate">{name}</h3>
                  <p className="text-xs font-mono text-[var(--text-muted)] truncate">{computedPath}</p>
                </div>
              </div>

              <dl className="divide-y divide-[var(--border-hairline)] text-sm">
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Template</dt>
                  <dd className="text-[var(--text-primary)] font-medium">{selectedTemplate.name}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Type & Category</dt>
                  <dd className="text-[var(--text-primary)]">
                    {type} · {category || 'General'}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Technologies</dt>
                  <dd className="text-[var(--text-primary)] text-right">
                    {techInput.trim() || 'None specified'}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Local Git</dt>
                  <dd className="text-[var(--text-primary)]">{initGit ? 'Initialize main branch' : 'Skip for now'}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Description</dt>
                  <dd className="text-[var(--text-secondary)] text-right max-w-xs truncate">
                    {description.trim() || 'No description'}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
          <button
            type="button"
            onClick={() => (step === 1 ? onClose() : setStep((s) => (s - 1) as 1 | 2))}
            className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0"
          >
            {step > 1 && <ArrowLeft className="h-3.5 w-3.5" />}
            {step === 1 ? 'Cancel' : 'Back'}
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={handleNext}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl whitespace-nowrap shrink-0"
            >
              Continue
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl whitespace-nowrap shrink-0"
            >
              <Check className="h-3.5 w-3.5" />
              Create Project
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
