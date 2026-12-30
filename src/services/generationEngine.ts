import {
  FileNode,
  GenerationManifest,
  GenerationProgressEvent,
  GenerationStageId,
  Project,
  ProjectDraftRecord,
  ProjectNote,
  ProjectSetupMode,
  ProjectTask,
  DraftValidationResult,
  GenerationLogKind,
} from '../types/aven';
import {
  colorIdToHex,
  getTemplateById,
  projectTypeIdToLabel,
  resolveTemplateScaffoldCommand,
  templateSupportsCliSetup,
} from '../data/templateRegistry';
import {
  buildDefaultArchitecture,
  buildDefaultReadme,
  DRAFT_SCHEMA_VERSION,
  draftNotesToProjectNotes,
  draftTasksToProjectTasks,
  serializeProjectDraft,
  validateProjectDraft,
} from './projectDraft';
import type { GitState } from '../types/aven';
import { isTauriRuntime } from './tauriBridge';
import {
  deleteAbsolutePath,
  probeDirectory,
  scaffoldProject,
  scanProjectTree,
  writeProjectFile,
} from './fsBridge';
import { flattenFileMap } from './storage';
import { runCliSetup } from './cliSetup';

function createInitialGitState(initialMessage: string): GitState {
  return {
    initialized: true,
    branch: 'main',
    branches: ['main'],
    changes: [],
    commits: [
      {
        hash: Math.random().toString(16).slice(2, 9),
        message: initialMessage,
        author: 'Veyn',
        createdAt: new Date().toISOString(),
        filesChanged: 0,
      },
    ],
    lastCommittedSnapshot: {},
  };
}

export interface PathCheckResult {
  valid: boolean;
  error?: string;
  normalizedPath: string;
}

const FORBIDDEN_SYSTEM_ROOTS = new Set([
  '/',
  '/etc',
  '/usr',
  '/bin',
  '/sbin',
  '/var',
  '/system',
  '/library',
  '/windows',
  'c:\\windows',
  'c:\\program files',
]);

export function slugifyProjectName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

export function validateRelativeFilePath(relativePath: string): PathCheckResult {
  const cleaned = relativePath.replace(/\\/g, '/').trim();
  if (!cleaned) {
    return { valid: false, error: 'File path cannot be empty.', normalizedPath: '' };
  }
  if (cleaned.includes('\0')) {
    return { valid: false, error: 'File path contains invalid null byte.', normalizedPath: cleaned };
  }
  if (cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) {
    return { valid: false, error: `Absolute paths are not allowed inside project output: "${cleaned}".`, normalizedPath: cleaned };
  }
  const segments = cleaned.split('/').filter((s) => s.length > 0);
  if (segments.some((s) => s === '..')) {
    return { valid: false, error: `Path traversal ("..") is not allowed: "${cleaned}".`, normalizedPath: cleaned };
  }
  return { valid: true, normalizedPath: segments.join('/') };
}

export function validateTargetPath(rawPath: string): PathCheckResult {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { valid: false, error: 'Destination directory path is required.', normalizedPath: '' };
  }
  if (trimmed.includes('\0')) {
    return { valid: false, error: 'Destination path contains invalid characters.', normalizedPath: trimmed };
  }
  const slashNormalized = trimmed.replace(/\\/g, '/');
  const segments = slashNormalized.split('/');
  if (segments.some((s) => s === '..')) {
    return {
      valid: false,
      error: 'Destination path cannot contain parent directory traversal ("..").',
      normalizedPath: trimmed,
    };
  }
  const lower = trimmed.replace(/\/+$/, '').toLowerCase() || '/';
  if (FORBIDDEN_SYSTEM_ROOTS.has(lower)) {
    return {
      valid: false,
      error: `Cannot generate a project directly into protected system directory "${trimmed}".`,
      normalizedPath: trimmed,
    };
  }
  const isAbsUnix = slashNormalized.startsWith('/');
  const isAbsWin = /^[a-zA-Z]:[\\/]/.test(trimmed);
  const isHomeRelative = trimmed.startsWith('~/') || trimmed === '~';
  if (!isAbsUnix && !isAbsWin && !isHomeRelative) {
    return {
      valid: false,
      error: 'Please enter an absolute folder path (e.g. /Users/you/Projects/my-app or ~/Projects/my-app).',
      normalizedPath: trimmed,
    };
  }
  const normalizedPath = trimmed.replace(/[\\/]+$/, '');
  return { valid: true, normalizedPath };
}

export interface DestinationConflict {
  hasConflict: boolean;
  reason?: string;
  conflictingProjectName?: string;
}

export function checkDestinationConflict(
  targetPath: string,
  existingProjects: Project[]
): DestinationConflict {
  const normalized = targetPath.trim().replace(/[\\/]+$/, '').toLowerCase();
  const match = existingProjects.find(
    (p) => p.path.trim().replace(/[\\/]+$/, '').toLowerCase() === normalized
  );
  if (match) {
    return {
      hasConflict: true,
      reason: `A registered Veyn project ("${match.name}") already uses this path.`,
      conflictingProjectName: match.name,
    };
  }
  return { hasConflict: false };
}

export interface EnvironmentHint {
  runtime: 'browser_preview' | 'tauri_desktop';
  canWriteDiskDirectly: boolean;
  summary: string;
  note: string;
}

export function detectEnvironmentHints(): EnvironmentHint {
  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);

  if (isTauri) {
    return {
      runtime: 'tauri_desktop',
      canWriteDiskDirectly: true,
      summary: 'Desktop runtime detected (Tauri 2).',
      note: 'Local filesystem writes and external CLI checks are available through the desktop bridge.',
    };
  }

  return {
    runtime: 'browser_preview',
    canWriteDiskDirectly: false,
    summary: 'Browser preview mode (local-first virtual workspace).',
    note: 'Projects are created immediately in Veyn with full template files, `.veyn/` metadata, docs, tasks, and notes. Native disk writes and external CLI installs run when connected to the Tauri 2 desktop runtime.',
  };
}

function makeFileNode(relPath: string, content: string, updatedAt: string): FileNode {
  const parts = relPath.split('/');
  const name = parts[parts.length - 1];
  return {
    id: `f_${relPath.replace(/[^a-zA-Z0-9]/g, '_')}_${Math.random().toString(36).slice(2, 5)}`,
    name,
    type: 'file',
    path: relPath,
    content,
    size: new TextEncoder().encode(content).length,
    updatedAt,
  };
}

function makeFolderNode(relPath: string, children: FileNode[], updatedAt: string): FileNode {
  const parts = relPath.split('/');
  const name = parts[parts.length - 1];
  return {
    id: `d_${relPath.replace(/[^a-zA-Z0-9]/g, '_')}`,
    name,
    type: 'folder',
    path: relPath,
    size: children.reduce((acc, c) => acc + c.size, 0),
    updatedAt,
    children,
  };
}

export function flattenFilePaths(nodes: FileNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === 'file') {
      out.push(node.path);
    } else if (node.children) {
      flattenFilePaths(node.children, out);
    }
  }
  return out;
}

function upsertFileInTree(tree: FileNode[], relPath: string, content: string, updatedAt: string): FileNode[] {
  const check = validateRelativeFilePath(relPath);
  if (!check.valid) return tree;
  const parts = check.normalizedPath.split('/');

  const insertAt = (nodes: FileNode[], idx: number, prefix: string): FileNode[] => {
    const seg = parts[idx];
    const currentPath = prefix ? `${prefix}/${seg}` : seg;
    const isLeaf = idx === parts.length - 1;

    if (isLeaf) {
      const existing = nodes.find((n) => n.name === seg && n.type === 'file');
      if (existing) {
        return nodes.map((n) =>
          n.id === existing.id
            ? {
                ...n,
                content,
                size: new TextEncoder().encode(content).length,
                updatedAt,
              }
            : n
        );
      }
      return [...nodes, makeFileNode(currentPath, content, updatedAt)];
    }

    const existingFolder = nodes.find((n) => n.name === seg && n.type === 'folder');
    if (existingFolder) {
      const nextChildren = insertAt(existingFolder.children ?? [], idx + 1, currentPath);
      return nodes.map((n) =>
        n.id === existingFolder.id
          ? {
              ...n,
              children: nextChildren,
              size: nextChildren.reduce((acc, c) => acc + c.size, 0),
              updatedAt,
            }
          : n
      );
    }

    const newChildren = insertAt([], idx + 1, currentPath);
    return [...nodes, makeFolderNode(currentPath, newChildren, updatedAt)];
  };

  return insertAt(tree, 0, '');
}

function serializeMetadataJson(project: Project): string {
  return (
    JSON.stringify(
      {
        schema_version: DRAFT_SCHEMA_VERSION,
        id: project.id,
        name: project.name,
        slug: project.slug,
        description: project.description,
        type: project.type,
        category: project.category,
        templateId: project.templateId,
        status: project.status,
        accentColor: project.accentColor,
        technologies: project.technologies,
        originDraftId: project.originDraftId ?? null,
        createdAt: project.createdAt,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    ) + '\n'
  );
}

function serializeTasksJson(tasks: ProjectTask[]): string {
  const grouped = {
    schema_version: DRAFT_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    todo: tasks.filter((t) => t.status === 'todo'),
    in_progress: tasks.filter((t) => t.status === 'in_progress'),
    in_review: tasks.filter((t) => t.status === 'in_review'),
    done: tasks.filter((t) => t.status === 'done'),
  };
  return JSON.stringify(grouped, null, 2) + '\n';
}

function noteToFilename(note: { title: string }, index: number): string {
  const slug = slugifyProjectName(note.title || `note-${index + 1}`);
  return `${String(index + 1).padStart(2, '0')}-${slug}.md`;
}

function serializeNoteMarkdown(note: ProjectNote): string {
  return [
    '---',
    `id: ${JSON.stringify(note.id)}`,
    `title: ${JSON.stringify(note.title)}`,
    `createdAt: ${JSON.stringify(note.createdAt)}`,
    `updatedAt: ${JSON.stringify(note.updatedAt)}`,
    '---',
    '',
    note.content ?? '',
    '',
  ].join('\n');
}

function hasAvenFolder(files: FileNode[]): boolean {
  return files.some((n) => n.type === 'folder' && (n.name === '.veyn' || n.name === '.aven'));
}

/**
 * Keeps `.veyn/metadata.json`, `.veyn/tasks.json`, and `.veyn/notes/*.md` synced
 * for projects managed by Veyn (created from a draft or containing `.veyn/`).
 * Never overwrites `.veyn/project-draft.md`, `.veyn/generation-manifest.json`, or `.gitignore`.
 */
export function syncAvenDirectory(project: Project): FileNode[] {
  if (!project.originDraftId && !hasAvenFolder(project.files)) {
    return project.files;
  }
  const now = new Date().toISOString();
  let files = project.files;
  files = upsertFileInTree(files, '.veyn/metadata.json', serializeMetadataJson(project), now);
  files = upsertFileInTree(files, '.veyn/tasks.json', serializeTasksJson(project.tasks), now);

  // Replace .veyn/notes contents cleanly so deleted notes don't linger
  const syncNotesFolder = (nodes: FileNode[]): FileNode[] =>
    nodes.map((node) => {
      if (node.type === 'folder' && node.path === '.veyn') {
        const noteNodes = project.notes.map((n, idx) =>
          makeFileNode(`.veyn/notes/${noteToFilename(n, idx)}`, serializeNoteMarkdown(n), now)
        );
        const others = (node.children ?? []).filter(
          (c) => !(c.type === 'folder' && c.name === 'notes')
        );
        const nextChildren = [
          ...others,
          makeFolderNode('.veyn/notes', noteNodes, now),
        ];
        return {
          ...node,
          children: nextChildren,
          size: nextChildren.reduce((acc, c) => acc + c.size, 0),
          updatedAt: now,
        };
      }
      return node;
    });

  return syncNotesFolder(files);
}

export interface CliSetupStep {
  label: string;
  command: string;
  outputLines: string[];
}

export function buildFrameworkCliSteps(
  templateId: ProjectDraftRecord['data']['project']['template'],
  projectSlug: string
): CliSetupStep[] {
  const tpl = getTemplateById(templateId);
  const steps: CliSetupStep[] = [];
  const scaffoldCmd = resolveTemplateScaffoldCommand(tpl, projectSlug);

  if (scaffoldCmd) {
    steps.push({
      label: `Scaffolding ${tpl.name} with official CLI`,
      command: scaffoldCmd,
      outputLines: [
        `Creating a new ${tpl.name} app in ./`,
        `Applying official ${tpl.name} template structure...`,
        `Prepared ${tpl.expectedEntryFiles.slice(0, 4).join(', ')}${tpl.expectedEntryFiles.length > 4 ? ', ...' : ''}`,
      ],
    });
  }

  if (tpl.installCommand) {
    const isMaven = tpl.installCommand.startsWith('mvn ');
    steps.push({
      label: `Installing ${tpl.name} dependencies`,
      command: tpl.installCommand,
      outputLines: isMaven
        ? [
            'Resolving Maven artifacts from pom.xml...',
            'Downloaded project dependencies and plugin descriptors.',
            'BUILD SUCCESS',
          ]
        : [
            'Resolving packages and peer dependencies...',
            'Writing package lockfile...',
            `Installed ${tpl.name} dependencies successfully.`,
          ],
    });
  }

  return steps;
}

export interface GenerationPreview {
  validation: DraftValidationResult;
  pathCheck: PathCheckResult;
  conflict: DestinationConflict;
  environment: EnvironmentHint;
  templateName: string;
  templateVersion: string;
  requiredTools: string[];
  installNote: string;
  requiresNetworkForInstall: boolean;
  supportsCliSetup: boolean;
  scaffoldCommand?: string;
  installCommand?: string;
  runCommand?: string;
  cliSteps: CliSetupStep[];
  templateFiles: string[];
  avenFiles: string[];
  docFiles: string[];
  taskCounts: { todo: number; in_progress: number; in_review: number; done: number; total: number };
  noteCount: number;
  canProceed: boolean;
}

export function previewGeneration(
  draft: ProjectDraftRecord,
  targetPath: string,
  existingProjects: Project[]
): GenerationPreview {
  const validation = validateProjectDraft(draft.data);
  const pathCheck = validateTargetPath(targetPath);
  const conflict = pathCheck.valid
    ? checkDestinationConflict(pathCheck.normalizedPath, existingProjects)
    : { hasConflict: false };
  const environment = detectEnvironmentHints();
  const tpl = getTemplateById(draft.data.project.template);
  const slug = slugifyProjectName(draft.data.project.name || 'new-project');
  const scaffoldCommand = resolveTemplateScaffoldCommand(tpl, slug);
  const cliSteps = buildFrameworkCliSteps(tpl.id, slug);
  const supportsCliSetup = templateSupportsCliSetup(tpl);

  const builtFiles = tpl.buildFiles(
    draft.data.project.name.trim() || 'Untitled Project',
    draft.data.project.description.trim()
  );
  const templateFiles = flattenFilePaths(builtFiles).filter(
    (p) => p !== 'README.md' && p !== 'ARCHITECTURE.md'
  );

  const avenFiles = [
    '.veyn/project-draft.md',
    '.veyn/metadata.json',
    '.veyn/tasks.json',
    '.veyn/generation-manifest.json',
    ...draft.data.notes.map((n, idx) => `.veyn/notes/${noteToFilename(n, idx)}`),
  ];

  const docFiles = ['README.md', 'ARCHITECTURE.md'];
  const taskCounts = {
    todo: draft.data.tasks.todo.length,
    in_progress: draft.data.tasks.in_progress.length,
    in_review: draft.data.tasks.in_review.length,
    done: draft.data.tasks.done.length,
    total:
      draft.data.tasks.todo.length +
      draft.data.tasks.in_progress.length +
      draft.data.tasks.in_review.length +
      draft.data.tasks.done.length,
  };

  return {
    validation,
    pathCheck,
    conflict,
    environment,
    templateName: tpl.name,
    templateVersion: tpl.version,
    requiredTools: tpl.requiredTools,
    installNote: tpl.installNote,
    requiresNetworkForInstall: tpl.requiresNetworkForInstall,
    supportsCliSetup,
    scaffoldCommand,
    installCommand: tpl.installCommand,
    runCommand: tpl.runCommand,
    cliSteps,
    templateFiles,
    avenFiles,
    docFiles,
    taskCounts,
    noteCount: draft.data.notes.length,
    canProceed: validation.valid && pathCheck.valid && !conflict.hasConflict,
  };
}

export interface RunGenerationOptions {
  draft: ProjectDraftRecord;
  targetPath: string;
  existingProjects: Project[];
  setupMode?: ProjectSetupMode;
  signal?: AbortSignal;
  onProgress?: (event: GenerationProgressEvent) => void;
  /** Extra dirs to prune from the post-scaffold tree (Tauri only). */
  ignoredDirs?: string[];
}

export interface RunGenerationResult {
  ok: boolean;
  cancelled?: boolean;
  project?: Project;
  manifest?: GenerationManifest;
  executedCommands: string[];
  warnings: string[];
  error?: string;
}

function stageTick(
  stage: GenerationStageId,
  label: string,
  percent: number,
  detail: string | undefined,
  onProgress?: (e: GenerationProgressEvent) => void,
  signal?: AbortSignal,
  extra?: { command?: string; logLine?: string; logKind?: GenerationLogKind; delayMs?: number }
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Generation cancelled by user.', 'AbortError'));
  }
  onProgress?.({
    stage,
    label,
    percent,
    detail,
    command: extra?.command,
    logLine: extra?.logLine,
    logKind: extra?.logKind,
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal?.aborted) {
        reject(new DOMException('Generation cancelled by user.', 'AbortError'));
      } else {
        resolve();
      }
    }, extra?.delayMs ?? 120);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new DOMException('Generation cancelled by user.', 'AbortError'));
        },
        { once: true }
      );
    }
  });
}

export async function runProjectGeneration(
  options: RunGenerationOptions
): Promise<RunGenerationResult> {
  const { draft, targetPath, existingProjects, signal, onProgress, ignoredDirs } = options;
  const warnings: string[] = [];
  const executedCommands: string[] = [];

  // Failure cleanup state — hoisted so the catch block can reach it.
  // `cleanupPath`/`mayCleanupTarget`/`diskTouched` are set inside try
  // once the target path is known; cleanup only fires if the run
  // actually touched a directory it was allowed to own.
  let cleanupPath = '';
  let mayCleanupTarget = false;
  let diskTouched = false;
  const cleanupFailedTarget = async () => {
    if (!mayCleanupTarget || !diskTouched || !cleanupPath) return;
    try {
      await deleteAbsolutePath(cleanupPath);
    } catch {
      // best-effort — never mask the original failure
    }
  };

  try {
    // 1. Validate draft & destination path
    await stageTick(
      'validating',
      'Validating blueprint & destination',
      10,
      'Checking schema v1 and path safety',
      onProgress,
      signal,
      { logLine: 'Validating draft schema and target folder...', logKind: 'muted' }
    );
    const validation = validateProjectDraft(draft.data);
    if (!validation.valid) {
      return {
        ok: false,
        executedCommands,
        warnings,
        error: validation.errors.map((e) => e.message).join(' '),
      };
    }
    for (const w of validation.warnings) {
      warnings.push(w.message);
    }

    const pathCheck = validateTargetPath(targetPath);
    if (!pathCheck.valid) {
      return { ok: false, executedCommands, warnings, error: pathCheck.error };
    }

    const conflict = checkDestinationConflict(pathCheck.normalizedPath, existingProjects);
    if (conflict.hasConflict) {
      return { ok: false, executedCommands, warnings, error: conflict.reason };
    }

    // Probe the target dir once: if it doesn't exist or is empty, a
    // failed/cancelled run may safely remove whatever it created. A
    // pre-existing non-empty directory is never touched.
    cleanupPath = pathCheck.normalizedPath;
    if (isTauriRuntime()) {
      try {
        const probe = await probeDirectory(cleanupPath);
        mayCleanupTarget = !probe.exists || probe.empty;
      } catch {
        mayCleanupTarget = false;
      }
    }

    // 2. Prepare project directory
    await stageTick(
      'preparing',
      'Preparing workspace folder',
      22,
      pathCheck.normalizedPath,
      onProgress,
      signal,
      { logLine: `mkdir -p ${pathCheck.normalizedPath}`, logKind: 'command' }
    );
    const now = new Date().toISOString();
    const projectName = draft.data.project.name.trim();
    const projectSlug = slugifyProjectName(projectName);
    const projectId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const tpl = getTemplateById(draft.data.project.template);
    const env = detectEnvironmentHints();
    const cliSteps = buildFrameworkCliSteps(tpl.id, projectSlug);
    const effectiveSetupMode: ProjectSetupMode =
      options.setupMode === 'cli_install' && cliSteps.length > 0
        ? 'cli_install'
        : options.setupMode === 'offline_builtin'
          ? 'offline_builtin'
          : cliSteps.length > 0
            ? 'cli_install'
            : 'offline_builtin';

    // 3. Apply template starter files & validate expected outputs
    await stageTick(
      'template',
      effectiveSetupMode === 'cli_install'
        ? `Preparing ${tpl.name} base structure`
        : `Generating ${tpl.name} offline starter files`,
      34,
      `Template v${tpl.version}`,
      onProgress,
      signal,
      { logLine: `Prepared ${tpl.name} blueprint (v${tpl.version})`, logKind: 'muted' }
    );
    let files = tpl.buildFiles(projectName, draft.data.project.description.trim());
    const templateErrors = tpl.validateOutput(files);
    if (templateErrors.length > 0) {
      return {
        ok: false,
        executedCommands,
        warnings,
        error: `Template output validation failed: ${templateErrors.join('; ')}`,
      };
    }

    // Safety check every generated relative file path
    for (const p of flattenFilePaths(files)) {
      const relCheck = validateRelativeFilePath(p);
      if (!relCheck.valid) {
        return { ok: false, executedCommands, warnings, error: relCheck.error };
      }
    }

    // Paths produced by the built-in template files — used to skip
    // re-writing them over real CLI output in cli_install mode.
    const builtinPaths = new Set(flattenFilePaths(files));
    builtinPaths.delete('README.md');
    builtinPaths.delete('ARCHITECTURE.md');
    const hasScaffoldCommand = Boolean(
      resolveTemplateScaffoldCommand(tpl, projectSlug)
    );
    let cliRanOnDisk = false;
    let cliBuiltinsWritten = false;
    let setupFellBack = false;

    // 4. Run framework CLI scaffold & dependency install inside the project terminal
    if (effectiveSetupMode === 'cli_install' && cliSteps.length > 0) {
      if (isTauriRuntime()) {
        diskTouched = true;
        // REAL execution: scaffold/install commands run off the UI
        // thread in Rust with streamed output; missing tools or a failed
        // command falls back cleanly to offline starter files.
        const jobId = `gen_${projectId}`;
        let setupRes;
        try {
          if (!hasScaffoldCommand) {
            // Install-only templates (nodejs/express/java/…): the
            // built-in files ARE the project — write them first so the
            // install command has a manifest to work with.
            try {
              await scaffoldProject(pathCheck.normalizedPath, flattenFileMap(files));
            } catch {
              const map = flattenFileMap(files);
              for (const [rel, content] of Object.entries(map)) {
                await writeProjectFile(pathCheck.normalizedPath, rel, content);
              }
            }
            cliBuiltinsWritten = true;
          }
          setupRes = await runCliSetup({
            jobId,
            projectPath: pathCheck.normalizedPath,
            steps: cliSteps.map((st) => ({ label: st.label, command: st.command })),
            signal,
            onEvent: (ev) => {
              onProgress?.({
                stage: 'installing',
                label: ev.label ?? 'Running setup command',
                percent: ev.percent ?? 38,
                detail: ev.command,
                command: ev.command,
                logLine: ev.logLine,
                logKind: ev.logKind,
              });
            },
          });
        } catch (err) {
          setupRes = {
            ok: false,
            executedCommands: [],
            error: err instanceof Error ? err.message : String(err),
          };
        }

        if (setupRes.cancelled) {
          throw new DOMException('Generation cancelled by user.', 'AbortError');
        }
        if (setupRes.ok) {
          cliRanOnDisk = true;
          executedCommands.push(...setupRes.executedCommands);
          onProgress?.({
            stage: 'installing',
            label: 'Framework setup complete',
            percent: 72,
            logLine: 'All setup commands finished successfully.',
            logKind: 'success',
          });
        } else {
          // Clean fallback: merge built-in starter files over whatever
          // the CLI may have partially written, then continue offline.
          setupFellBack = true;
          const reason = setupRes.error ?? 'setup command failed';
          warnings.push(
            `CLI setup unavailable (${reason}). Generated offline starter files instead.`
          );
          onProgress?.({
            stage: 'installing',
            label: 'Falling back to offline starter files',
            percent: 72,
            logLine: `${reason} — falling back to built-in starter files.`,
            logKind: 'muted',
          });
          const map = flattenFileMap(files);
          for (const [rel, content] of Object.entries(map)) {
            await writeProjectFile(pathCheck.normalizedPath, rel, content);
          }
          cliBuiltinsWritten = true;
        }
      } else {
      const totalTicks = cliSteps.reduce((acc, s) => acc + 1 + s.outputLines.length, 0);
      let completedTicks = 0;
      const pctFor = (tick: number) => 38 + Math.round((tick / Math.max(totalTicks, 1)) * 34);

      for (const step of cliSteps) {
        executedCommands.push(step.command);
        await stageTick(
          'installing',
          step.label,
          pctFor(completedTicks),
          step.command,
          onProgress,
          signal,
          {
            command: step.command,
            logLine: step.command,
            logKind: 'command',
            delayMs: 260,
          }
        );
        completedTicks++;

        for (const outLine of step.outputLines) {
          await stageTick(
            'installing',
            step.label,
            pctFor(completedTicks),
            step.command,
            onProgress,
            signal,
            {
              command: step.command,
              logLine: outLine,
              logKind: outLine === 'BUILD SUCCESS' ? 'success' : 'output',
              delayMs: 220,
            }
          );
          completedTicks++;
        }
      }

      if (!env.canWriteDiskDirectly) {
        await stageTick(
          'installing',
          'Framework setup simulated (browser preview)',
          72,
          'Real CLI commands execute inside your shell in Tauri 2 desktop mode',
          onProgress,
          signal,
          {
            logLine: 'Preview mode simulated CLI output — desktop Tauri 2 executes these commands directly.',
            logKind: 'muted',
            delayMs: 140,
          }
        );
      }
      }
    }

    // 5. Write docs (README.md & ARCHITECTURE.md)
    await stageTick(
      'docs',
      'Writing README.md and ARCHITECTURE.md',
      78,
      'Applying blueprint documents',
      onProgress,
      signal,
      { logLine: 'Writing README.md and ARCHITECTURE.md', logKind: 'muted' }
    );
    const readmeContent =
      draft.data.documents.readme.trim().length > 0
        ? draft.data.documents.readme.trimEnd() + '\n'
        : buildDefaultReadme(projectName, draft.data.project.description, tpl.id);
    const architectureContent =
      draft.data.documents.architecture.trim().length > 0
        ? draft.data.documents.architecture.trimEnd() + '\n'
        : buildDefaultArchitecture(projectName, draft.data.project.type, tpl.id);

    files = upsertFileInTree(files, 'README.md', readmeContent, now);
    files = upsertFileInTree(files, 'ARCHITECTURE.md', architectureContent, now);

    // 6. Convert tasks & notes
    await stageTick(
      'tasks_notes',
      'Importing blueprint tasks & notes',
      84,
      `${draft.data.notes.length} notes`,
      onProgress,
      signal,
      { logLine: `Importing ${draft.data.notes.length} blueprint note(s) & task board`, logKind: 'muted' }
    );
    const projectTasks = draftTasksToProjectTasks(draft.data.tasks);
    const projectNotes = draftNotesToProjectNotes(draft.data.notes);

    // 7. Build project object & .veyn metadata directory
    await stageTick(
      'metadata',
      'Writing .veyn/ workspace metadata',
      90,
      'project-draft.md, metadata.json, tasks.json, notes/',
      onProgress,
      signal,
      { logLine: 'Syncing .veyn/ metadata folder', logKind: 'muted' }
    );
    const draftMarkdown = serializeProjectDraft(draft.data);
    files = upsertFileInTree(files, '.veyn/project-draft.md', draftMarkdown, now);

    const project: Project = {
      id: projectId,
      name: projectName,
      slug: projectSlug,
      description: draft.data.project.description.trim(),
      path: pathCheck.normalizedPath,
      type: projectTypeIdToLabel(draft.data.project.type),
      category: draft.data.project.category.trim() || 'Personal',
      templateId: tpl.id,
      status: 'Planning',
      favorite: false,
      technologies: [...tpl.technologies],
      accentColor: colorIdToHex(draft.data.project.color),
      createdAt: now,
      lastOpenedAt: now,
      folderAvailable: true,
      files,
      tasks: projectTasks,
      notes: projectNotes,
      git: createInitialGitState(`Initial Veyn scaffold (${tpl.name})`),
      originDraftId: draft.id,
    };

    project.files = syncAvenDirectory(project);

    // 8. Write generation manifest
    await stageTick(
      'registering',
      'Recording generation manifest',
      95,
      '.veyn/generation-manifest.json',
      onProgress,
      signal,
      { logLine: 'Saved .veyn/generation-manifest.json', logKind: 'muted' }
    );
    const plannedList = [...flattenFilePaths(project.files), '.veyn/generation-manifest.json'];
    const manifest: GenerationManifest = {
      draftId: draft.id,
      draftSchemaVersion: DRAFT_SCHEMA_VERSION,
      templateId: tpl.id,
      templateName: tpl.name,
      templateVersion: tpl.version,
      generatedAt: now,
      generatedFiles: plannedList,
      result: warnings.length > 0 ? 'partial' : 'success',
      warnings,
      environmentNote: env.note,
      setupMode: setupFellBack ? 'offline_builtin' : effectiveSetupMode,
      executedCommands,
    };
    project.avenManifest = manifest;
    project.files = upsertFileInTree(
      project.files,
      '.veyn/generation-manifest.json',
      JSON.stringify(manifest, null, 2) + '\n',
      now
    );

    if (effectiveSetupMode === 'offline_builtin' && tpl.requiresNetworkForInstall) {
      warnings.push(
        `Offline starter mode skipped dependency installation. Run \`${tpl.installCommand ?? 'npm install'}\` when ready.`
      );
    }

    // 9. Finalize — in the desktop runtime the project is materialized
    // on disk, then re-scanned so `project.files` is metadata-only
    // (contents lazy-load via `read_file_text`).
    if (isTauriRuntime()) {
      diskTouched = true;
      const cliDiskMode =
        effectiveSetupMode === 'cli_install' && cliSteps.length > 0;
      try {
        if (cliDiskMode) {
          // Real CLI output (or merged fallback files) is already on
          // disk — write only docs, .veyn/ metadata and the manifest so
          // CLI-generated files are never overwritten.
          const fileMap = flattenFileMap(project.files);
          for (const [rel, content] of Object.entries(fileMap)) {
            if (builtinPaths.has(rel)) continue;
            await writeProjectFile(pathCheck.normalizedPath, rel, content);
          }
          // Refresh the tree from disk so CLI-generated files appear,
          // then rewrite the manifest with the real file list.
          const scanned = await scanProjectTree(
            pathCheck.normalizedPath,
            ignoredDirs ?? []
          );
          manifest.generatedFiles = [
            ...flattenFilePaths(scanned),
            '.veyn/generation-manifest.json',
          ];
          project.avenManifest = manifest;
          await writeProjectFile(
            pathCheck.normalizedPath,
            '.veyn/generation-manifest.json',
            JSON.stringify(manifest, null, 2) + '\n'
          );
          project.files = await scanProjectTree(
            pathCheck.normalizedPath,
            ignoredDirs ?? []
          );
        } else {
          await scaffoldProject(
            pathCheck.normalizedPath,
            flattenFileMap(project.files)
          );
          project.files = await scanProjectTree(
            pathCheck.normalizedPath,
            ignoredDirs ?? []
          );
        }
      } catch (err) {
        await cleanupFailedTarget();
        return {
          ok: false,
          executedCommands,
          warnings,
          error: `Failed to write project files to disk: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    await stageTick(
      'finalizing',
      'Project registered in Veyn',
      100,
      project.name,
      onProgress,
      signal,
      { logLine: `${project.name} is ready in Veyn.`, logKind: 'success' }
    );
    return {
      ok: true,
      project,
      manifest,
      executedCommands,
      warnings,
    };
  } catch (err) {
    await cleanupFailedTarget();
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        cancelled: true,
        executedCommands,
        warnings,
        error: 'Generation was cancelled. No project was registered.',
      };
    }
    return {
      ok: false,
      executedCommands,
      warnings,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
