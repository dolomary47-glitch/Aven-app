import { invokeAven, isTauriRuntime } from './tauriBridge';

/**
 * Typed wrappers for the Rust encrypted-workspace commands
 * (`commands/backup.rs`). The `.veyn` envelope is byte-compatible with
 * `avenArchive.ts` — archives made in the browser still import here.
 */

export interface BackupProgress {
  stage: 'packing' | 'encrypting' | 'writing' | 'reading' | 'decrypting' | 'verifying' | 'restoring-media' | 'restoring-state' | 'done';
  detail: string;
}

export interface ExportArchiveResult {
  cancelled: boolean;
  path?: string;
  fileName?: string;
  removedDirsCount: number;
  reclaimedBytes: number;
  mediaCount: number;
}

export interface ImportArchiveResult {
  importedAt: string;
  projectCount: number;
  draftCount: number;
  mediaCount: number;
}

export function backupSupported(): boolean {
  return isTauriRuntime();
}

/** Runs the native Save dialog, then packs + encrypts + writes. */
export async function exportWorkspaceArchiveRust(pin: string): Promise<ExportArchiveResult> {
  return invokeAven<ExportArchiveResult>('export_workspace_archive', { pin });
}

export async function importWorkspaceArchiveRust(
  filePath: string,
  pin: string
): Promise<ImportArchiveResult> {
  return invokeAven<ImportArchiveResult>('import_workspace_archive', {
    filePath,
    pin,
  });
}
