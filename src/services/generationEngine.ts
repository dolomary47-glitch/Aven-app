import {
  FileNode,
  GenerationManifest,
  GenerationProgressEvent,
  GenerationStageId,
  Project,
  ProjectDraftRecord,
  ProjectNote,
  ProjectTask,
  DraftValidationResult,
} from '../types/aven';
import {
  colorIdToHex,
  getTemplateById,
  projectTypeIdToLabel,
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
import { scaffoldProject, scanProjectTree } from './fsBridge';
import { flattenFileMap } from './storage';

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
  const isTauri = isTauriRuntime();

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
  installCommand?: string;
  runCommand?: string;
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
    installCommand: tpl.installCommand,
    runCommand: tpl.runCommand,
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
  warnings: string[];
  error?: string;
}

function stageTick(
  stage: GenerationStageId,
  label: string,
  percent: number,
  detail: string | undefined,
  onProgress?: (e: GenerationProgressEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Generation cancelled by user.', 'AbortError'));
  }
  onProgress?.({ stage, label, percent, detail });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal?.aborted) {
        reject(new DOMException('Generation cancelled by user.', 'AbortError'));
      } else {
        resolve();
      }
    }, 110);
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

  try {
    // 1. Validate draft & destination path
    await stageTick('validating', 'Validating blueprint & destination', 12, 'Checking schema v1 and path safety', onProgress, signal);
    const validation = validateProjectDraft(draft.data);
    if (!validation.valid) {
      return {
        ok: false,
        warnings,
        error: validation.errors.map((e) => e.message).join(' '),
      };
    }
    for (const w of validation.warnings) {
      warnings.push(w.message);
    }

    const pathCheck = validateTargetPath(targetPath);
    if (!pathCheck.valid) {
      return { ok: false, warnings, error: pathCheck.error };
    }

    const conflict = checkDestinationConflict(pathCheck.normalizedPath, existingProjects);
    if (conflict.hasConflict) {
      return { ok: false, warnings, error: conflict.reason };
    }

    // 2. Prepare project directory
    await stageTick('preparing', 'Preparing workspace folder', 26, pathCheck.normalizedPath, onProgress, signal);
    const now = new Date().toISOString();
    const projectName = draft.data.project.name.trim();
    const projectSlug = slugifyProjectName(projectName);
    const projectId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const tpl = getTemplateById(draft.data.project.template);
    const env = detectEnvironmentHints();

    // 3. Apply template files & validate expected outputs
    await stageTick('template', `Generating ${tpl.name} starter files`, 42, `Template v${tpl.version}`, onProgress, signal);
    let files = tpl.buildFiles(projectName, draft.data.project.description.trim());
    const templateErrors = tpl.validateOutput(files);
    if (templateErrors.length > 0) {
      return {
        ok: false,
        warnings,
        error: `Template output validation failed: ${templateErrors.join('; ')}`,
      };
    }

    // Safety check every generated relative file path
    for (const p of flattenFilePaths(files)) {
      const relCheck = validateRelativeFilePath(p);
      if (!relCheck.valid) {
        return { ok: false, warnings, error: relCheck.error };
      }
    }

    // 4. Write docs (README.md & ARCHITECTURE.md)
    await stageTick('docs', 'Writing README.md and ARCHITECTURE.md', 56, 'Applying blueprint documents', onProgress, signal);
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

    // 5. Convert tasks & notes
    await stageTick('tasks_notes', 'Importing blueprint tasks & notes', 70, `${draft.data.notes.length} notes`, onProgress, signal);
    const projectTasks = draftTasksToProjectTasks(draft.data.tasks);
    const projectNotes = draftNotesToProjectNotes(draft.data.notes);

    // 6. Build project object & .veyn metadata directory
    await stageTick('metadata', 'Writing .veyn/ workspace metadata', 82, 'project-draft.md, metadata.json, tasks.json, notes/', onProgress, signal);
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

    // 7. Write generation manifest
    await stageTick('registering', 'Recording generation manifest', 92, '.veyn/generation-manifest.json', onProgress, signal);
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
    };
    project.avenManifest = manifest;
    project.files = upsertFileInTree(
      project.files,
      '.veyn/generation-manifest.json',
      JSON.stringify(manifest, null, 2) + '\n',
      now
    );

    if (tpl.requiresNetworkForInstall) {
      warnings.push(
        `Dependencies were not installed automatically. ${tpl.installNote}`
      );
    }

    // 8. Finalize — in the desktop runtime the file tree is materialized
    // on disk first, then re-scanned so `project.files` is metadata-only
    // (contents lazy-load via `read_file_text`).
    await stageTick('finalizing', 'Project registered in Veyn', 100, project.name, onProgress, signal);
    if (isTauriRuntime()) {
      try {
        await scaffoldProject(pathCheck.normalizedPath, flattenFileMap(project.files));
        project.files = await scanProjectTree(pathCheck.normalizedPath, ignoredDirs ?? []);
      } catch (err) {
        return {
          ok: false,
          warnings,
          error: `Failed to write project files to disk: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
    return {
      ok: true,
      project,
      manifest,
      warnings,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        cancelled: true,
        warnings,
        error: 'Generation was cancelled. No project was registered.',
      };
    }
    return {
      ok: false,
      warnings,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
