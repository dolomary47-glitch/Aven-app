import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Folder,
  FolderOpen,
  Info,
  Package,
  Play,
  Terminal,
  X,
} from 'lucide-react';
import {
  GenerationLogKind,
  GenerationProgressEvent,
  GenerationStageId,
  HostOS,
  Project,
  ProjectDraftRecord,
  ProjectSetupMode,
} from '../../types/aven';
import { joinOsPath } from '../../services/platform';
import { isTauriRuntime } from '../../services/tauriBridge';
import { pickFolderDialog } from '../../services/fsBridge';
import {
  previewGeneration,
  runProjectGeneration,
  slugifyProjectName,
} from '../../services/generationEngine';
import { getTemplateById, templateSupportsCliSetup } from '../../data/templateRegistry';

type WizardStep = 'location' | 'preview' | 'generating' | 'done';

interface LogEntry {
  id: number;
  text: string;
  kind: GenerationLogKind;
}

const PROGRESS_STEPS: Array<{ id: string; label: string; stages: GenerationStageId[] }> = [
  { id: 'validate', label: 'Validate', stages: ['validating', 'preparing'] },
  { id: 'scaffold', label: 'Scaffold', stages: ['template'] },
  { id: 'install', label: 'Install', stages: ['installing'] },
  { id: 'docs', label: 'Docs', stages: ['docs', 'tasks_notes'] },
  { id: 'metadata', label: 'Metadata', stages: ['metadata', 'registering'] },
  { id: 'ready', label: 'Ready', stages: ['finalizing'] },
];

const STAGE_ORDER: Record<GenerationStageId, number> = {
  validating: 0,
  preparing: 0,
  template: 1,
  installing: 2,
  docs: 3,
  tasks_notes: 3,
  metadata: 4,
  registering: 4,
  finalizing: 5,
};

interface GenerateProjectModalProps {
  open: boolean;
  draft: ProjectDraftRecord | null;
  existingProjects: Project[];
  defaultProjectDir: string;
  effectiveOs: HostOS;
  ignoredDirs?: string[];
  onClose: () => void;
  onGenerated: (draftId: string, project: Project) => void;
  onGenerationFailed: (draftId: string, error: string) => void;
  onOpenProject: (projectId: string) => void;
  onOpenEditor: (projectId: string) => void;
  onOpenTerminal: (projectId: string) => void;
  onRevealFolder: (path: string) => void;
}

export function GenerateProjectModal({
  open,
  draft,
  existingProjects,
  defaultProjectDir,
  effectiveOs,
  ignoredDirs,
  onClose,
  onGenerated,
  onGenerationFailed,
  onOpenProject,
  onOpenEditor,
  onOpenTerminal,
  onRevealFolder,
}: GenerateProjectModalProps) {
  const [step, setStep] = useState<WizardStep>('location');
  const [targetPath, setTargetPath] = useState('');
  const [setupMode, setSetupMode] = useState<ProjectSetupMode>('cli_install');
  const [progress, setProgress] = useState<GenerationProgressEvent | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [resultProject, setResultProject] = useState<Project | null>(null);
  const [resultWarnings, setResultWarnings] = useState<string[]>([]);
  const [executedCommands, setExecutedCommands] = useState<string[]>([]);
  const [resultError, setResultError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const logSeqRef = useRef(0);
  const logBottomRef = useRef<HTMLDivElement>(null);
  const lastSessionKeyRef = useRef<string | null>(null);

  // Refs keep initialization strictly keyed to open/draft.id so store updates after
  // onGenerated() never reset the modal back to step 1 and trigger a duplicate-path error.
  const draftRef = useRef(draft);
  const existingProjectsRef = useRef(existingProjects);
  const defaultProjectDirRef = useRef(defaultProjectDir);
  const effectiveOsRef = useRef(effectiveOs);
  draftRef.current = draft;
  existingProjectsRef.current = existingProjects;
  defaultProjectDirRef.current = defaultProjectDir;
  effectiveOsRef.current = effectiveOs;

  const handleBrowseTarget = async () => {
    try {
      const picked = await pickFolderDialog();
      if (picked) setTargetPath(picked);
    } catch {
      // Dialog dismissed or unavailable — keep the current path.
    }
  };

  const sessionKey = open && draft ? draft.id : null;

  useEffect(() => {
    if (sessionKey === lastSessionKeyRef.current) return;
    lastSessionKeyRef.current = sessionKey;

    if (!sessionKey) {
      abortRef.current?.abort();
      abortRef.current = null;
      inFlightRef.current = false;
      return;
    }

    const currentDraft = draftRef.current;
    if (!currentDraft) return;

    const projects = existingProjectsRef.current;
    const baseDir = defaultProjectDirRef.current;
    const os = effectiveOsRef.current;

    const slug = slugifyProjectName(currentDraft.data.project.name || 'new-project');
    const suggested =
      currentDraft.targetPath && !projects.some((p) => p.path === currentDraft.targetPath)
        ? currentDraft.targetPath
        : joinOsPath(baseDir, slug, os);
    const tpl = getTemplateById(currentDraft.data.project.template);

    setStep('location');
    setTargetPath(suggested);
    setSetupMode(templateSupportsCliSetup(tpl) ? 'cli_install' : 'offline_builtin');
    setProgress(null);
    setLogs([]);
    setResultProject(null);
    setResultWarnings([]);
    setExecutedCommands([]);
    setResultError(null);
    inFlightRef.current = false;
  }, [sessionKey]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (step === 'generating') {
      logBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, step]);

  const preview = useMemo(() => {
    if (!draft) return null;
    return previewGeneration(draft, targetPath, existingProjects);
  }, [draft, targetPath, existingProjects]);

  if (!open || !draft || !preview) return null;

  const effectiveSetupMode: ProjectSetupMode = preview.supportsCliSetup
    ? setupMode
    : 'offline_builtin';

  const handleStartGeneration = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    setStep('generating');
    setResultError(null);
    setResultWarnings([]);
    setExecutedCommands([]);
    setLogs([]);
    setProgress({
      stage: 'validating',
      label: 'Validating blueprint & destination',
      percent: 5,
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await runProjectGeneration({
        draft,
        targetPath,
        existingProjects,
        setupMode: effectiveSetupMode,
        signal: controller.signal,
        ignoredDirs,
        onProgress: (ev) => {
          setProgress(ev);
          if (ev.logLine) {
            const id = ++logSeqRef.current;
            setLogs((prev) => [
              ...prev,
              { id, text: ev.logLine!, kind: ev.logKind ?? 'output' },
            ]);
          }
        },
      });

      if (res.ok && res.project) {
        setResultProject(res.project);
        setResultWarnings(res.warnings);
        setExecutedCommands(res.executedCommands);
        setStep('done');
        onGenerated(draft.id, res.project);
      } else if (res.cancelled) {
        setResultError(res.error ?? 'Generation cancelled.');
        setStep('preview');
      } else {
        const msg = res.error ?? 'Project generation failed.';
        setResultError(msg);
        setStep('done');
        onGenerationFailed(draft.id, msg);
      }
    } finally {
      inFlightRef.current = false;
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleCancelGeneration = () => {
    abortRef.current?.abort();
  };

  const activeStageIndex = progress ? (STAGE_ORDER[progress.stage] ?? 0) : 0;
  const visibleProgressSteps =
    effectiveSetupMode === 'cli_install' && preview.supportsCliSetup
      ? PROGRESS_STEPS
      : PROGRESS_STEPS.filter((s) => s.id !== 'install');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={() => step !== 'generating' && onClose()}
    >
      <div
        className="aven-overlay w-full max-w-2xl rounded-[24px] overflow-hidden flex flex-col max-h-[88vh] animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 flex items-center justify-between border-b border-[var(--border-hairline)]">
          <div>
            <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
              Generate Project — {draft.data.project.name || 'Untitled'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {step === 'location' && 'Step 1 of 3 · Validate blueprint & destination'}
              {step === 'preview' && 'Step 2 of 3 · Preview output & framework setup'}
              {step === 'generating' && 'Generating project workspace…'}
              {step === 'done' && (resultProject ? 'Project ready in Veyn' : 'Generation did not complete')}
            </p>
          </div>
          {step !== 'generating' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {step === 'location' && (
            <>
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 flex items-start gap-3 text-xs">
                <Info className="h-4 w-4 mt-0.5 shrink-0 text-[var(--text-secondary)]" />
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {preview.environment.summary}
                  </div>
                  <p className="text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    {preview.environment.note}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Target project folder
                </label>
                <div className="flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 focus-within:border-[var(--accent)]">
                  <Folder className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                  <input
                    type="text"
                    value={targetPath}
                    onChange={(e) => setTargetPath(e.target.value)}
                    className="w-full bg-transparent text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                  />
                  {isTauriRuntime() && (
                    <button
                      type="button"
                      onClick={() => void handleBrowseTarget()}
                      className="aven-press shrink-0 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
                    >
                      Browse…
                    </button>
                  )}
                </div>
                {!preview.pathCheck.valid && (
                  <p className="mt-1.5 text-xs text-rose-500 flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    {preview.pathCheck.error}
                  </p>
                )}
                {preview.conflict.hasConflict && (
                  <p className="mt-1.5 text-xs text-rose-500 flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    {preview.conflict.reason} Choose an empty folder path instead.
                  </p>
                )}
              </div>

              {!preview.validation.valid && (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-rose-500">
                    Draft validation failed
                  </div>
                  {preview.validation.errors.map((err, i) => (
                    <div key={i} className="text-xs text-rose-500">
                      · {err.field}: {err.message}
                    </div>
                  ))}
                </div>
              )}

              {preview.validation.warnings.length > 0 && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                    Warnings
                  </div>
                  {preview.validation.warnings.map((w, i) => (
                    <div key={i} className="text-xs text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {step === 'preview' && (
            <div className="space-y-4">
              {resultError && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
                  {resultError}
                </div>
              )}

              <dl className="divide-y divide-[var(--border-hairline)] text-xs border-y border-[var(--border-hairline)]">
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Template</dt>
                  <dd className="text-[var(--text-primary)] font-medium">
                    {preview.templateName} v{preview.templateVersion}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Destination</dt>
                  <dd className="font-mono text-[var(--text-primary)] truncate max-w-sm">
                    {preview.pathCheck.normalizedPath}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[var(--text-muted)]">Tasks & Notes</dt>
                  <dd className="text-[var(--text-primary)] tabular-nums">
                    {preview.taskCounts.total} tasks ({preview.taskCounts.todo} todo · {preview.taskCounts.in_progress} in progress · {preview.taskCounts.in_review} review · {preview.taskCounts.done} done) · {preview.noteCount} notes
                  </dd>
                </div>
              </dl>

              {preview.supportsCliSetup && (
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <Package className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      Setup mode
                    </div>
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
                    <div className="rounded-xl bg-[var(--terminal-bg)] border border-[var(--terminal-border)] px-3.5 py-2.5 font-mono text-[11px] text-[var(--terminal-text)] space-y-1.5 overflow-x-auto">
                      {preview.cliSteps.map((cliStep, i) => (
                        <div key={i} className="flex items-start gap-2 whitespace-pre">
                          <span className="text-[var(--lime)] shrink-0">$</span>
                          <span className="text-[var(--terminal-text)]">{cliStep.command}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                      Creates built-in starter files immediately with no network or CLI commands.
                      {preview.installCommand ? ` You can run \`${preview.installCommand}\` later inside the project terminal.` : ''}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-1.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Template & Doc Files ({preview.templateFiles.length + preview.docFiles.length})
                  </div>
                  <ul className="font-mono text-[11px] text-[var(--text-muted)] space-y-0.5 max-h-36 overflow-y-auto">
                    {preview.docFiles.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                    {preview.templateFiles.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-1.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Veyn Metadata ({preview.avenFiles.length})
                  </div>
                  <ul className="font-mono text-[11px] text-[var(--text-muted)] space-y-0.5 max-h-36 overflow-y-auto">
                    {preview.avenFiles.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)] space-y-1">
                <div>{preview.installNote}</div>
                {preview.requiredTools.length > 0 && (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Required tools: {preview.requiredTools.join(', ')}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 'generating' && (
            <div className="py-2 space-y-4">
              {/* Stage stepper */}
              <div className="flex flex-wrap items-center gap-1.5">
                {visibleProgressSteps.map((s) => {
                  const stageIdx = STAGE_ORDER[s.stages[0]];
                  const isDone = stageIdx < activeStageIndex || (progress?.percent ?? 0) >= 100;
                  const isCurrent = !isDone && stageIdx === activeStageIndex;
                  return (
                    <div
                      key={s.id}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                        isDone
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : isCurrent
                            ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {isDone && <Check className="h-3 w-3" />}
                      {s.label}
                    </div>
                  );
                })}
              </div>

              {/* Active stage label & progress bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">
                    {progress?.label ?? 'Initializing…'}
                  </span>
                  <span className="font-mono text-[var(--text-muted)] tabular-nums">
                    {progress?.percent ?? 0}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--lime)] transition-all duration-200 ease-out"
                    style={{ width: `${progress?.percent ?? 5}%` }}
                  />
                </div>
                {progress?.command ? (
                  <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--text-secondary)] truncate">
                    <span className="text-[var(--lime)] shrink-0">$</span>
                    <span className="truncate">{progress.command}</span>
                  </div>
                ) : (
                  progress?.detail && (
                    <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                      {progress.detail}
                    </p>
                  )
                )}
              </div>

              {/* Live streaming setup console */}
              <div className="rounded-2xl overflow-hidden border border-[var(--terminal-border)] bg-[var(--terminal-bg)]">
                <div className="h-8 px-3.5 flex items-center justify-between bg-[var(--terminal-header)] border-b border-[var(--terminal-border)] text-[11px] font-mono text-[#8B95A7]">
                  <span className="inline-flex items-center gap-1.5">
                    <Terminal className="h-3 w-3" />
                    Setup Output
                  </span>
                  <span>
                    {effectiveSetupMode === 'cli_install' && preview.supportsCliSetup
                      ? 'CLI Install'
                      : 'Starter Files'}
                  </span>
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

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={handleCancelGeneration}
                  className="aven-press px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel Generation
                </button>
              </div>
            </div>
          )}

          {step === 'done' && (
            <div className="space-y-4 py-2">
              {resultProject ? (
                <>
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="h-6 w-6 text-emerald-500 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="font-display text-lg font-medium text-[var(--text-primary)]">
                        {resultProject.name} generated successfully
                      </h3>
                      <p className="text-xs font-mono text-[var(--text-muted)] mt-0.5">
                        {resultProject.path}
                      </p>
                    </div>
                  </div>

                  {executedCommands.length > 0 && (
                    <div className="rounded-2xl border border-[var(--terminal-border)] bg-[var(--terminal-bg)] px-3.5 py-3 space-y-1.5">
                      <div className="text-[11px] font-medium text-[#8B95A7] flex items-center gap-1.5">
                        <Terminal className="h-3 w-3" />
                        Setup commands executed ({executedCommands.length})
                      </div>
                      <div className="font-mono text-[11px] text-[var(--terminal-text)] space-y-1 overflow-x-auto">
                        {executedCommands.map((cmd, idx) => (
                          <div key={idx} className="flex items-start gap-2 whitespace-pre">
                            <span className="text-emerald-400 shrink-0">✓</span>
                            <span>{cmd}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {resultWarnings.length > 0 && (
                    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-1">
                      <div className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                        Notes & Warnings
                      </div>
                      {resultWarnings.map((w, i) => (
                        <p key={i} className="text-xs text-amber-700 dark:text-amber-300">
                          · {w}
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenProject(resultProject.id);
                        onClose();
                      }}
                      className="btn-primary px-3 py-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Open Project
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenEditor(resultProject.id);
                        onClose();
                      }}
                      className="aven-press px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Editor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenTerminal(resultProject.id);
                        onClose();
                      }}
                      className="aven-press px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center gap-1.5"
                    >
                      <Terminal className="h-3.5 w-3.5" />
                      Terminal
                    </button>
                    <button
                      type="button"
                      onClick={() => onRevealFolder(resultProject.path)}
                      className="aven-press px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center gap-1.5"
                    >
                      <Folder className="h-3.5 w-3.5" />
                      Reveal Folder
                    </button>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-start gap-3">
                  <AlertCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-medium text-rose-500">Generation Failed</div>
                    <p className="text-xs text-rose-500/90 mt-1">{resultError}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {step !== 'generating' && (
          <div className="px-6 py-4 flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/30">
            {step === 'location' && (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="aven-press px-4 py-2 text-xs font-medium rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!preview.canProceed}
                  onClick={() => setStep('preview')}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl disabled:opacity-50"
                >
                  Preview Output
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            {step === 'preview' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('location')}
                  className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartGeneration()}
                  className="btn-primary inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium rounded-xl"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Generate Project
                </button>
              </>
            )}

            {step === 'done' && (
              <div className="ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="aven-press px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
