import { FileNode } from '../types/aven';
import { invokeAven } from './tauriBridge';

/**
 * Typed wrappers for the Rust filesystem commands (`commands/fs.rs`).
 * Every function assumes the caller already checked `isTauriRuntime()`
 * — they throw the bridge error otherwise.
 *
 * Conventions:
 * - `projectRoot` is the absolute project directory (`Project.path`).
 * - `relativePath` uses `/` separators, no `..`, no leading `/`.
 * - Scans return metadata-only `FileNode[]` (no `content`); file bodies
 *   come from `readProjectFile`.
 */

export interface FsScanResult {
  files: FileNode[];
  truncated: boolean;
}

export interface FsChangedPayload {
  root: string;
  paths: string[];
}

export interface ImportExistingResult {
  path: string;
  name: string;
  hasGit: boolean;
  packageName?: string | null;
  files: FileNode[];
  truncated: boolean;
}

interface AvenCommandError {
  code?: string;
  message?: string;
}

/** Extract a human-readable message from a serialized `AvenError`. */
export function fsErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as AvenCommandError;
    if (typeof e.message === 'string' && e.message) return e.message;
  }
  return err instanceof Error ? err.message : String(err);
}

export async function pickFolderDialog(): Promise<string | null> {
  return invokeAven<string | null>('pick_folder_dialog');
}

export async function pickFileDialog(
  filterName?: string,
  extensions?: string[]
): Promise<string | null> {
  return invokeAven<string | null>('pick_file_dialog', {
    filterName: filterName ?? null,
    extensions: extensions ?? null,
  });
}

/** Read a text file at an absolute path (e.g. a file chosen via the
 *  native picker outside any project root). */
export async function readTextFileAbsolute(path: string): Promise<string> {
  const res = await invokeAven<{ content: string; size: number }>('read_text_file_absolute', {
    fileRef: { path, maxBytes: null },
  });
  return res.content;
}

/** Native image-only picker (extensions match the media vault's sniffed formats). */
export async function pickImageDialog(): Promise<string | null> {
  return invokeAven<string | null>('pick_image_dialog');
}

export async function scanProjectTree(
  projectRoot: string,
  ignoredDirs: string[] = [],
  maxDepth?: number
): Promise<FileNode[]> {
  const res = await invokeAven<FsScanResult>('list_project_tree', {
    scan: { rootPath: projectRoot, ignoredDirs, maxDepth: maxDepth ?? null },
  });
  return res.files ?? [];
}

export async function readProjectFile(
  projectRoot: string,
  relativePath: string,
  maxBytes?: number
): Promise<string> {
  const res = await invokeAven<{ content: string; size: number }>('read_file_text', {
    fileRef: {
      projectRoot,
      relativePath,
      maxBytes: maxBytes ?? null,
    },
  });
  return res.content;
}

export async function writeProjectFile(
  projectRoot: string,
  relativePath: string,
  content: string
): Promise<void> {
  await invokeAven('write_file_atomic', {
    writeFile: { projectRoot, relativePath, content },
  });
}

export async function createProjectEntry(
  projectRoot: string,
  relativePath: string,
  kind: 'file' | 'folder'
): Promise<void> {
  await invokeAven('create_entry', {
    entryOp: { projectRoot, relativePath, kind },
  });
}

export async function renameProjectEntry(
  projectRoot: string,
  relativePath: string,
  newName: string
): Promise<string> {
  return invokeAven<string>('rename_entry', {
    entryOp: { projectRoot, relativePath, newName },
  });
}

export async function deleteProjectEntry(
  projectRoot: string,
  relativePath: string,
  useTrash = true
): Promise<void> {
  await invokeAven('delete_entry', {
    entryOp: { projectRoot, relativePath, useTrash },
  });
}

/** Materialize a whole project directory in one Rust call. */
export async function scaffoldProject(
  targetDir: string,
  files: Record<string, string>
): Promise<void> {
  await invokeAven('scaffold_project', {
    scaffoldRequest: {
      targetDir,
      files: Object.entries(files).map(([path, content]) => ({ path, content })),
    },
  });
}

export async function importExistingFolder(
  folderPath: string,
  ignoredDirs: string[] = []
): Promise<ImportExistingResult> {
  return invokeAven<ImportExistingResult>('import_existing_folder', {
    importRequest: { folderPath, ignoredDirs },
  });
}

export async function revealInFileManager(path: string): Promise<void> {
  await invokeAven('reveal_in_file_manager', { absPath: { path } });
}

export async function deleteAbsolutePath(path: string): Promise<void> {
  await invokeAven('delete_absolute_path', { absPath: { path } });
}

export interface DirProbe {
  exists: boolean;
  empty: boolean;
  isDir?: boolean;
}

/** Check whether an absolute path exists and is an empty directory —
 *  used to decide if a failed generation may remove its target dir. */
export async function probeDirectory(path: string): Promise<DirProbe> {
  return invokeAven<DirProbe>('probe_directory', { absPath: { path } });
}

export async function watchProject(
  rootPath: string,
  ignoredDirs: string[] = [],
  debounceMs?: number
): Promise<void> {
  await invokeAven('watch_project', {
    watchRequest: { rootPath, ignoredDirs, debounceMs: debounceMs ?? null },
  });
}

export async function unwatchProject(): Promise<void> {
  await invokeAven('unwatch_project');
}

// ── Archiving ──────────────────────────────────────────────────────────

export interface ArchivePreview {
  destination: string;
  prunedDirs: { path: string; bytes: number }[];
  totalBytes: number;
  hasGit: boolean;
}

export interface ArchiveProgressPayload {
  projectId: string;
  stage: 'scanning' | 'pruning' | 'moving' | 'done' | 'error';
  message?: string;
  reclaimedBytes?: number;
  prunedCount?: number;
  destination?: string;
}

export interface ArchiveResult {
  project: import('../types/aven').Project;
  destination: string;
  prunedDirs: string[];
  reclaimedBytes: number;
}

export async function previewArchiveProject(
  projectPath: string,
  slug: string,
  extraIgnoredDirs: string[] = []
): Promise<ArchivePreview> {
  return invokeAven<ArchivePreview>('preview_archive_project', {
    preview: { projectPath, slug, extraIgnoredDirs },
  });
}

export async function archiveProject(
  projectId: string,
  projectPath: string,
  slug: string,
  extraIgnoredDirs: string[] = []
): Promise<ArchiveResult> {
  return invokeAven<ArchiveResult>('archive_project', {
    archiveRequest: { projectId, projectPath, slug, extraIgnoredDirs },
  });
}

export async function restoreProject(projectId: string): Promise<{
  project: import('../types/aven').Project;
  destination: string;
}> {
  return invokeAven('restore_project', { projectId });
}
