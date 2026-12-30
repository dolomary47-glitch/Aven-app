import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Folder, Info, Package, Terminal, X } from 'lucide-react';
import {
  FileNode,
  GenerationLogKind,
  HostOS,
  Project,
  ProjectSetupMode,
  ProjectType,
  TemplateId,
} from '../../types/aven';
import {
  ACCENT_SWATCHES,
  PROJECT_TEMPLATES,
  resolveTemplateScaffoldCommand,
  templateSupportsCliSetup,
} from '../../data/templates';
import { buildFrameworkCliSteps } from '../../services/generationEngine';
import { flattenFileMap, joinPath, makeId, slugify } from '../../services/storage';
import { getDefaultProjectDir } from '../../services/platform';
import { isTauriRuntime } from '../../services/tauriBridge';
import {
  deleteAbsolutePath,
  pickFolderDialog,
  probeDirectory,
  scanProjectTree,
  scaffoldProject,
  writeProjectFile,
} from '../../services/fsBridge';
import { runCliSetup } from '../../services/cliSetup';
import { ProjectGlyph } from '../common/BrandMark';
import { AvenSelect } from '../common/AvenSelect';

interface CreateProjectModalProps {
  open: boolean;
  defaultProjectDir: string;
  effectiveOs: HostOS;
  ignoredDirs?: string[];
  onClose: () => void;
  onCreate: (project: Project) => void;
}

interface LogEntry {
  id: number;
  text: string;
  kind: GenerationLogKind;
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

function waitAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException('Cancelled', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal.aborted) reject(new DOMException('Cancelled', 'AbortError'));
      else resolve();
    }, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Cancelled', 'AbortError'));
      },
      { once: true }
    );
  });
}

export function CreateProjectModal({ open, defaultProjectDir, effectiveOs, ignoredDirs = [], onClose, onCreate }: CreateProjectModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Developer Tools');
  const [type, setType] = useState<ProjectType>('Web App');
  const [location, setLocation] = useState(defaultProjectDir);
  const [templateId, setTemplateId] = useState<TemplateId>('react_vite');
  const [setupMode, setSetupMode] = useState<ProjectSetupMode>('cli_install');
  const [techInput, setTechInput] = useState('React, TypeScript, Vite');
  const [accentColor, setAccentColor] = useState(ACCENT_SWATCHES[0]);
  const [initGit, setInitGit] = useState(true);
  const [error, setError] = useState('');

  // Live CLI setup progress state
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [activeCommand, setActiveCommand] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const logSeqRef = useRef(0);
  const logBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setStep(1);
      setName('');
      setDescription('');
      setCategory('Developer Tools');
      setType('Web App');
      setLocation(defaultProjectDir);
      setTemplateId('react_vite');
      setSetupMode('cli_install');
      setTechInput('React, TypeScript, Vite, Tailwind CSS');
      setAccentColor(ACCENT_SWATCHES[0]);
      setInitGit(true);
      setError('');
      setIsGenerating(false);
      setProgressLabel('');
      setProgressPercent(0);
      setActiveCommand(null);
      setLogs([]);
    }
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [open, defaultProjectDir]);

  useEffect(() => {
    if (isGenerating) {
      logBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, isGenerating]);

  const selectedTemplate = PROJECT_TEMPLATES.find((t) => t.id === templateId) || PROJECT_TEMPLATES[0];
  const computedSlug = slugify(name || 'my-project');
  const computedPath = joinPath(location || getDefaultProjectDir(effectiveOs), computedSlug, effectiveOs);
  const supportsCliSetup = templateSupportsCliSetup(selectedTemplate);
  const cliSteps = useMemo(
    () => buildFrameworkCliSteps(templateId, computedSlug),
    [templateId, computedSlug]
  );

  if (!open) return null;

  const effectiveSetupMode: ProjectSetupMode = supportsCliSetup ? setupMode : 'offline_builtin';

  const handleSelectTemplate = (id: TemplateId) => {
    setTemplateId(id);
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === id);
    if (tpl) {
      setType(tpl.defaultType);
      setTechInput(tpl.technologies.join(', '));
      setSetupMode(templateSupportsCliSetup(tpl) ? 'cli_install' : 'offline_builtin');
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

  const buildProjectObject = (
    executedCommands: string[],
    opts?: {
      files?: FileNode[];
      diskMaterialized?: boolean;
      setupMode?: ProjectSetupMode;
      warnings?: string[];
    }
  ): Project => {
    const now = new Date().toISOString();
    const files = opts?.files ?? selectedTemplate.buildFiles(name.trim(), description.trim());
    const manifestSetupMode = opts?.setupMode ?? effectiveSetupMode;
    const technologies = techInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    return {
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
      diskMaterialized: opts?.diskMaterialized ?? false,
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
      avenManifest: {
        draftId: '',
        draftSchemaVersion: 1,
        templateId: selectedTemplate.id,
        templateName: selectedTemplate.name,
        templateVersion: selectedTemplate.version,
        generatedAt: now,
        generatedFiles: [],
        result: 'success',
        warnings: opts?.warnings ?? [],
        environmentNote:
          manifestSetupMode === 'cli_install'
            ? 'Framework CLI setup & dependency installation'
            : 'Offline built-in starter files',
        setupMode: manifestSetupMode,
        executedCommands,
      },
    };
  };

  const pushLog = (text: string, kind: GenerationLogKind) => {
    const id = ++logSeqRef.current;
    setLogs((prev) => [...prev, { id, text, kind }]);
  };

  const handleSubmit = async () => {
    if (isGenerating) return;

    if (effectiveSetupMode !== 'cli_install' || cliSteps.length === 0) {
      onCreate(buildProjectObject([]));
      onClose();
      return;
    }

    setIsGenerating(true);
    setError('');
    setLogs([]);
    setProgressPercent(8);
    setProgressLabel(`Preparing ${computedPath}`);
    setActiveCommand(null);

    const controller = new AbortController();
    abortRef.current = controller;

    // ── Desktop: real CLI execution off the UI thread ──────────────────
    if (isTauriRuntime()) {
      const executedCommands: string[] = [];
      const fallbackWarnings: string[] = [];
      const hasScaffold = Boolean(
        resolveTemplateScaffoldCommand(selectedTemplate, computedSlug)
      );
      let fellBack = false;
      // Only remove the target dir on failure if it didn't exist or was
      // empty before we touched it — never delete user files.
      let mayCleanup = false;
      try {
        const probe = await probeDirectory(computedPath);
        mayCleanup = !probe.exists || probe.empty;
      } catch {
        mayCleanup = false;
      }
      let diskTouched = false;
      const cleanupFailedTarget = async () => {
        if (!mayCleanup || !diskTouched) return;
        try {
          await deleteAbsolutePath(computedPath);
        } catch {
          // best-effort — never mask the original failure
        }
      };
      try {
        diskTouched = true;
        pushLog(`mkdir -p ${computedPath}`, 'command');
        await waitAbortable(120, controller.signal);

        if (!hasScaffold) {
          // Install-only templates: built-in files ARE the project —
          // write them first so `npm install`/`mvn …` has a manifest.
          pushLog('Writing built-in starter files…', 'muted');
          const built = flattenFileMap(
            selectedTemplate.buildFiles(name.trim(), description.trim())
          );
          try {
            await scaffoldProject(computedPath, built);
          } catch {
            for (const [rel, content] of Object.entries(built)) {
              await writeProjectFile(computedPath, rel, content);
            }
          }
          pushLog('Starter files written.', 'success');
        }

        // Rust emits percent in the 38→72 band; rescale into the
        // modal's 10→95 progress range.
        const mapPct = (p: number) => Math.min(95, Math.max(10, 10 + Math.round(((p - 38) / 34) * 85)));
        const res = await runCliSetup({
          jobId: `create_${makeId('job')}`,
          projectPath: computedPath,
          steps: cliSteps.map((s) => ({ label: s.label, command: s.command })),
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.command) setActiveCommand(ev.command);
            if (ev.label) setProgressLabel(ev.label);
            if (typeof ev.percent === 'number') setProgressPercent(mapPct(ev.percent));
            if (ev.logLine) pushLog(ev.logLine, ev.logKind ?? 'output');
          },
        });

        if (res.cancelled) {
          await cleanupFailedTarget();
          setIsGenerating(false);
          setActiveCommand(null);
          setError('Setup cancelled.');
          return;
        }

        if (!res.ok) {
          // Clean fallback — merge built-in starter files over whatever
          // the CLI partially wrote, then register as offline project.
          fellBack = true;
          const reason = res.error ?? 'setup command failed';
          fallbackWarnings.push(
            `CLI setup unavailable (${reason}). Generated offline starter files instead.`
          );
          pushLog(`${reason} — falling back to built-in starter files.`, 'muted');
          const built = flattenFileMap(
            selectedTemplate.buildFiles(name.trim(), description.trim())
          );
          for (const [rel, content] of Object.entries(built)) {
            await writeProjectFile(computedPath, rel, content);
          }
          pushLog('Offline starter files written.', 'success');
        } else {
          executedCommands.push(...res.executedCommands);
        }

        const scanned = await scanProjectTree(computedPath, ignoredDirs);
        setProgressLabel(`${name.trim()} is ready`);
        setActiveCommand(null);
        setProgressPercent(100);
        pushLog(`Project ${name.trim()} created successfully.`, 'success');
        await waitAbortable(200, controller.signal);

        const project = buildProjectObject(executedCommands, {
          files: scanned,
          diskMaterialized: true,
          setupMode: fellBack ? 'offline_builtin' : 'cli_install',
          warnings: fallbackWarnings,
        });
        onCreate(project);
        onClose();
      } catch (err) {
        await cleanupFailedTarget();
        if (err instanceof DOMException && err.name === 'AbortError') {
          setIsGenerating(false);
          setActiveCommand(null);
          setError('Setup cancelled.');
          return;
        }
        setIsGenerating(false);
        setError(err instanceof Error ? err.message : 'Project setup failed.');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
      return;
    }

    const executedCommands: string[] = [];

    try {
      pushLog(`mkdir -p ${computedPath}`, 'command');
      await waitAbortable(180, controller.signal);

      const totalTicks = cliSteps.reduce((acc, s) => acc + 1 + s.outputLines.length, 0);
      let completedTicks = 0;
      const pctFor = (tick: number) => 16 + Math.round((tick / Math.max(totalTicks, 1)) * 72);

      for (const cliStep of cliSteps) {
        executedCommands.push(cliStep.command);
        setProgressLabel(cliStep.label);
        setActiveCommand(cliStep.command);
        setProgressPercent(pctFor(completedTicks));
        pushLog(cliStep.command, 'command');
        await waitAbortable(250, controller.signal);
        completedTicks++;

        for (const outLine of cliStep.outputLines) {
          setProgressPercent(pctFor(completedTicks));
          pushLog(outLine, outLine === 'BUILD SUCCESS' ? 'success' : 'output');
          await waitAbortable(210, controller.signal);
          completedTicks++;
        }
      }

      if (initGit) {
        setProgressLabel('Initializing Git repository');
        setActiveCommand('git init');
        setProgressPercent(93);
        pushLog('git init && git commit -m "chore: initial project scaffold"', 'command');
        await waitAbortable(180, controller.signal);
      }

      setProgressLabel(`${name.trim()} is ready`);
      setActiveCommand(null);
      setProgressPercent(100);
      pushLog(
        'Preview mode simulated CLI output — desktop Tauri 2 executes these commands directly.',
        'muted'
      );
      pushLog(`Project ${name.trim()} created successfully.`, 'success');
      await waitAbortable(260, controller.signal);

      const project = buildProjectObject(executedCommands);
      onCreate(project);
      onClose();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsGenerating(false);
        setActiveCommand(null);
        setError('Setup cancelled.');
        return;
      }
      setIsGenerating(false);
      setError(err instanceof Error ? err.message : 'Project setup failed.');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-project-title"
      onClick={() => !isGenerating && onClose()}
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
              {isGenerating
                ? `Setting up ${name.trim() || 'project'}…`
                : `Step ${step} of 3 · ${step === 1 ? 'Project details' : step === 2 ? 'Location & template' : 'Review configuration'}`}
            </p>
          </div>
          {!isGenerating && (
            <button
              type="button"
              onClick={onClose}
              className="aven-press rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Step progress line */}
        <div className="h-0.5 bg-[var(--bg-subtle)] w-full">
          <div
            className="h-full bg-[var(--lime)] transition-all duration-200"
            style={{ width: `${isGenerating ? progressPercent : (step / 3) * 100}%` }}
          />
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {isGenerating ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">{progressLabel}</span>
                  <span className="font-mono text-[var(--text-muted)] tabular-nums">{progressPercent}%</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--lime)] transition-all duration-200 ease-out"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                {activeCommand && (
                  <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--text-secondary)] truncate">
                    <span className="text-[var(--lime)] shrink-0">$</span>
                    <span className="truncate">{activeCommand}</span>
                  </div>
                )}
              </div>

              <div className="rounded-2xl overflow-hidden border border-[var(--terminal-border)] bg-[var(--terminal-bg)]">
                <div className="h-8 px-3.5 flex items-center justify-between bg-[var(--terminal-header)] border-b border-[var(--terminal-border)] text-[11px] font-mono text-[#8B95A7]">
                  <span className="inline-flex items-center gap-1.5">
                    <Terminal className="h-3 w-3" />
                    Setup Output
                  </span>
                  <span>{selectedTemplate.name}</span>
                </div>
                <div className="h-44 overflow-y-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-relaxed space-y-1">
                  {logs.map((entry) => {
                    if (entry.kind === 'command') {
                      return (
                        <div key={entry.id} className="flex items-start gap-2">
                          <span className="text-[var(--lime)] shrink-0">$</span>
                          <span className="text-[var(--terminal-text)] break-all">{entry.text}</span>
                        </div>
                      );
                    }
                    const colorClass =
                      entry.kind === 'success'
                        ? 'text-emerald-400'
                        : entry.kind === 'error'
                          ? 'text-red-400'
                          : entry.kind === 'muted'
                            ? 'text-[#7C8698]'
                            : 'text-[#D6DCE6]';
                    return (
                      <div key={entry.id} className={`break-words ${colorClass}`}>
                        {entry.text}
                      </div>
                    );
                  })}
                  <div ref={logBottomRef} />
                </div>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="aven-press px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel Setup
                </button>
              </div>
            </div>
          ) : (
            <>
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
                          onClick={() => {
                            void pickFolderDialog().then((dir) => {
                              if (dir) setLocation(dir);
                            });
                          }}
                          className="aven-press shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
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

                    {supportsCliSetup && (
                      <div className="mt-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                            <Package className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                            Setup mode
                          </span>
                          <div className="inline-flex rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setSetupMode('cli_install')}
                              className={`px-2.5 py-1 rounded-[10px] font-medium transition-colors ${
                                effectiveSetupMode === 'cli_install'
                                  ? 'bg-[var(--accent)] text-white'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              CLI Setup & Install
                            </button>
                            <button
                              type="button"
                              onClick={() => setSetupMode('offline_builtin')}
                              className={`px-2.5 py-1 rounded-[10px] font-medium transition-colors ${
                                effectiveSetupMode === 'offline_builtin'
                                  ? 'bg-[var(--accent)] text-white'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              Offline Starter Files
                            </button>
                          </div>
                        </div>

                        {effectiveSetupMode === 'cli_install' ? (
                          <div className="rounded-xl bg-[var(--terminal-bg)] border border-[var(--terminal-border)] px-3 py-2 font-mono text-[11px] text-[var(--terminal-text)] space-y-1 overflow-x-auto">
                            {cliSteps.map((cliStep, i) => (
                              <div key={i} className="flex items-start gap-2 whitespace-pre">
                                <span className="text-[var(--lime)] shrink-0">$</span>
                                <span>{cliStep.command}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Instant offline starter files with no network or CLI commands required.
                          </p>
                        )}
                      </div>
                    )}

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
                      <dt className="text-[var(--text-muted)]">Setup Mode</dt>
                      <dd className="text-[var(--text-primary)]">
                        {effectiveSetupMode === 'cli_install'
                          ? `CLI Setup (${cliSteps.length} step${cliSteps.length === 1 ? '' : 's'})`
                          : 'Offline Starter Files'}
                      </dd>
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
            </>
          )}
        </div>

        {/* Footer */}
        {!isGenerating && (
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
                onClick={() => void handleSubmit()}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5" />
                {effectiveSetupMode === 'cli_install' ? 'Create & Setup' : 'Create Project'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
