import { EditorConfig } from '../types/aven';
import { invokeAven } from './tauriBridge';

/**
 * Typed wrappers for the Rust editor commands (`commands/editors.rs`).
 * Callers must check `isTauriRuntime()` first.
 */

export interface EditorProbeInput {
  id: string;
  name: string;
  command: string;
  executablePath: string;
  category?: string;
  isCustom?: boolean;
  isCustomPath?: boolean;
}

export interface EditorDetection {
  id: string;
  detected: boolean;
  resolvedPath?: string;
}

export interface LaunchEditorResult {
  launched: boolean;
  via: 'direct' | 'terminal' | 'open' | 'packaged';
  exe?: string;
}

function toProbe(editor: EditorConfig | EditorProbeInput): EditorProbeInput {
  return {
    id: editor.id,
    name: editor.name,
    command: editor.command,
    executablePath: editor.executablePath,
    category: editor.category,
    isCustom: 'isCustom' in editor ? editor.isCustom : undefined,
    isCustomPath: 'isCustomPath' in editor ? editor.isCustomPath : undefined,
  };
}

/**
 * Probe all editors concurrently in Rust (custom path → OS defaults →
 * PATH → snap/flatpak). Results are cached by the caller — re-invoke
 * only on demand (startup / Settings "Re-scan").
 */
export async function detectInstalledEditors(
  editors: EditorConfig[]
): Promise<EditorDetection[]> {
  return invokeAven<EditorDetection[]>('detect_installed_editors', {
    editors: editors.map(toProbe),
  });
}

/**
 * Launch `editor` detached. `targetPath` is an absolute file or folder
 * path (already joined by the caller). `resolvedPath` may carry the
 * detection result so the launch skips re-probing.
 */
export async function launchEditor(
  editor: EditorConfig | EditorProbeInput,
  targetPath?: string,
  resolvedPath?: string
): Promise<LaunchEditorResult> {
  return invokeAven<LaunchEditorResult>('launch_editor', {
    editor: toProbe(editor),
    targetPath: targetPath ?? null,
    resolvedPath: resolvedPath ?? null,
  });
}
