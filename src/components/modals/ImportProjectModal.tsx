import { useState, useEffect } from 'react';
import { FolderOpen, Info, Loader2, X } from 'lucide-react';
import { HostOS, Project, ProjectType } from '../../types/aven';
import { ACCENT_SWATCHES } from '../../data/templates';
import { flattenFileMap, makeId, slugify } from '../../services/storage';
import { getPathSeparator, getSampleImportFolders } from '../../services/platform';
import { isTauriRuntime } from '../../services/tauriBridge';
import {
  fsErrorMessage,
  importExistingFolder,
  pickFolderDialog,
} from '../../services/fsBridge';
import { AvenSelect } from '../common/AvenSelect';

interface ImportProjectModalProps {
  open: boolean;
  defaultProjectDir: string;
  effectiveOs: HostOS;
  userName: string;
  ignoredDirs?: string[];
  onClose: () => void;
  onImport: (project: Project) => void;
}

export function ImportProjectModal({
  open,
  defaultProjectDir,
  effectiveOs,
  userName,
  ignoredDirs,
  onClose,
  onImport,
}: ImportProjectModalProps) {
  const [folderPath, setFolderPath] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<ProjectType>('Web App');
  const [techInput, setTechInput] = useState('');
  const [detectGit, setDetectGit] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const sep = getPathSeparator(effectiveOs);
  const sampleFolders = getSampleImportFolders(effectiveOs, userName);

  useEffect(() => {
    if (open) {
      const cleanDefault = defaultProjectDir.replace(/[\\/]+$/, '');
      setFolderPath(`${cleanDefault}${sep}`);
      setName('');
      setDescription('');
      setType('Web App');
      setTechInput('');
      setDetectGit(true);
      setError('');
      setBusy(false);
    }
  }, [open, defaultProjectDir, sep]);

  const handleBrowse = async () => {
    try {
      const picked = await pickFolderDialog();
      if (picked) {
        setFolderPath(picked);
        if (error) setError('');
      }
    } catch (err) {
      setError(fsErrorMessage(err));
    }
  };

  if (!open) return null;

  const handleUseSample = (sample: (typeof sampleFolders)[number]) => {
    setFolderPath(sample.path);
    setName(sample.name);
    setType(sample.type);
    setTechInput(sample.techs);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPath = folderPath.trim().replace(/[\\/]+$/, '');
    const cleanDefault = defaultProjectDir.trim().replace(/[\\/]+$/, '');
    if (!cleanPath || cleanPath === cleanDefault) {
      setError('Enter the full path to an existing project folder.');
      return;
    }

    if (isTauriRuntime()) {
      setBusy(true);
      setError('');
      try {
        const info = await importExistingFolder(cleanPath, ignoredDirs ?? []);
        const now = new Date().toISOString();
        const inferredName =
          name.trim() || info.packageName || info.name || cleanPath.split(/[\\/]/).pop() || 'Imported Project';
        const project: Project = {
          id: makeId('proj'),
          name: inferredName,
          slug: slugify(inferredName),
          description:
            description.trim() || `Existing local folder registered from ${info.path}.`,
          path: info.path,
          type,
          category: 'Imported',
          templateId: 'empty',
          status: 'Active',
          favorite: false,
          technologies: techInput
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          accentColor: ACCENT_SWATCHES[Math.floor(Math.random() * ACCENT_SWATCHES.length)],
          createdAt: now,
          lastOpenedAt: now,
          folderAvailable: true,
          files: info.files,
          tasks: [],
          notes: [],
          git: {
            initialized: detectGit && info.hasGit,
            branch: 'main',
            branches: ['main'],
            changes: [],
            commits: [],
            lastCommittedSnapshot: {},
          },
        };
        onImport(project);
        onClose();
      } catch (err) {
        setError(fsErrorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    const inferredName = name.trim() || cleanPath.split(/[\\/]/).pop() || 'Imported Project';
    const now = new Date().toISOString();
    const files = [
      {
        id: makeId('file'),
        name: 'README.md',
        type: 'file' as const,
        path: 'README.md',
        content: `# ${inferredName}\n\nRegistered in Veyn from \`${cleanPath}\`.\n`,
        size: 64 + inferredName.length + cleanPath.length,
        updatedAt: now,
      },
      {
        id: makeId('folder'),
        name: 'src',
        type: 'folder' as const,
        path: 'src',
        size: 0,
        updatedAt: now,
        children: [],
      },
    ];

    const project: Project = {
      id: makeId('proj'),
      name: inferredName,
      slug: slugify(inferredName),
      description: description.trim() || `Existing local folder registered from ${cleanPath}.`,
      path: cleanPath,
      type,
      category: 'Imported',
      templateId: 'empty',
      status: 'Active',
      favorite: false,
      technologies: techInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      accentColor: ACCENT_SWATCHES[Math.floor(Math.random() * ACCENT_SWATCHES.length)],
      createdAt: now,
      lastOpenedAt: now,
      folderAvailable: true,
      files,
      tasks: [],
      notes: [],
      git: {
        initialized: detectGit,
        branch: 'main',
        branches: ['main'],
        changes: [],
        commits: detectGit
          ? [
              {
                hash: Math.random().toString(16).slice(2, 9),
                message: 'chore: detected existing HEAD commit',
                author: 'Local Repo',
                createdAt: now,
                filesChanged: 1,
              },
            ]
          : [],
        lastCommittedSnapshot: detectGit ? flattenFileMap(files) : {},
      },
    };

    onImport(project);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-project-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="aven-overlay w-full max-w-lg rounded-[24px] animate-modal-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-hairline)]">
          <div>
            <h2 id="import-project-title" className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
              Import Existing Folder
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Register a folder on your computer without moving or copying files.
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

        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Folder path
            </label>
            <div className="flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 focus-within:border-[var(--accent)]">
              <FolderOpen className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              <input
                type="text"
                value={folderPath}
                onChange={(e) => {
                  setFolderPath(e.target.value);
                  if (error) setError('');
                }}
                placeholder={`${defaultProjectDir.replace(/[\\/]+$/, '')}${sep}my-app`}
                autoFocus
                className="w-full bg-transparent text-sm font-mono text-[var(--text-primary)] focus:outline-none"
              />
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={handleBrowse}
                  disabled={busy}
                  className="aven-press shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  Browse…
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span>Quick fill:</span>
              {sampleFolders.map((sample) => (
                <button
                  key={sample.path}
                  type="button"
                  onClick={() => handleUseSample(sample)}
                  className="aven-press font-mono text-[var(--accent-text)] hover:underline"
                >
                  {sample.path}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Display name <span className="text-[var(--text-muted)] font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Defaults to folder name"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Project type
              </label>
              <AvenSelect
                value={type}
                onChange={(val) => setType(val as ProjectType)}
                ariaLabel="Project type"
                className="w-full"
                options={[
                  { value: 'Web App', label: 'Web App' },
                  { value: 'Desktop App', label: 'Desktop App' },
                  { value: 'Mobile App', label: 'Mobile App' },
                  { value: 'API / Backend', label: 'API / Backend' },
                  { value: 'CLI Tool', label: 'CLI Tool' },
                  { value: 'Library', label: 'Library' },
                  { value: 'General', label: 'General' },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Description <span className="text-[var(--text-muted)] font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief overview of this project"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={detectGit}
              onChange={(e) => setDetectGit(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent)]"
            />
            Detect existing Git repository if present
          </label>

          <div className="flex items-start gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[var(--text-muted)]" />
            <span>
              Removing an imported project from Veyn later only unregisters it—your files stay intact on disk.
            </span>
          </div>

          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}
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
            disabled={busy}
            className="btn-primary px-4 py-2 text-xs font-medium rounded-xl whitespace-nowrap shrink-0 disabled:opacity-60 inline-flex items-center gap-1.5"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {busy ? 'Scanning…' : 'Import Folder'}
          </button>
        </div>
      </form>
    </div>
  );
}
