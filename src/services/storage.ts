import { AvenStoreState, FileNode, GitChange, HostOS, LibrarySection } from '../types/aven';
import { INITIAL_STORE } from '../data/seedData';
import { resolveEditorsForOS } from '../data/editors';
import { normalizeTemplateId } from '../data/templateRegistry';
import { invokeAven, isTauriRuntime } from './tauriBridge';
import {
  adaptPathToOS,
  getDefaultProjectDir,
  getEffectiveOS,
  joinOsPath,
} from './platform';

const VALID_SECTIONS = new Set<LibrarySection>(['home', 'projects', 'drafts', 'tasks', 'settings']);

function migrateSection(value: unknown): LibrarySection {
  if (typeof value === 'string' && VALID_SECTIONS.has(value as LibrarySection)) {
    return value as LibrarySection;
  }
  return 'home';
}

const STORAGE_KEY = 'veyn_workspace_store_v2';
/** Pre-rename key — still read once for legacy import/migration. */
const LEGACY_STORAGE_KEY = 'aven_workspace_store_v2';
const TAURI_SAVE_DEBOUNCE_MS = 400;

/**
 * Storage & Native Bridge Adapter.
 * - Browser preview: localStorage (fully simulated workspace).
 * - Tauri desktop: SQLite via Rust commands — `load_workspace_state` on
 *   boot, debounced `save_workspace_state` writes, one-time legacy
 *   localStorage import.
 */
function normalizeLoadedState(parsed: Partial<AvenStoreState>): AvenStoreState {
  const osProfile = parsed.settings?.osPathProfile ?? 'auto';
  const effectiveOs = getEffectiveOS(osProfile);
  const userName = parsed.settings?.userName ?? INITIAL_STORE.settings.userName;
  const defaultProjectDir = parsed.settings?.defaultProjectDir
    ? adaptPathToOS(parsed.settings.defaultProjectDir, effectiveOs, userName)
    : getDefaultProjectDir(effectiveOs, userName);

  const projects = (parsed.projects ?? []).map((p) => ({
    ...p,
    templateId: normalizeTemplateId(p.templateId) ?? 'empty',
    path: adaptPathToOS(p.path, effectiveOs, userName),
  }));

  return {
    version: Math.max(parsed.version ?? 1, 2),
    projects,
    drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
    activities: Array.isArray(parsed.activities) ? parsed.activities : [],
    settings: {
      ...INITIAL_STORE.settings,
      ...parsed.settings,
      startupSection: migrateSection(parsed.settings?.startupSection),
      osPathProfile: osProfile,
      defaultProjectDir,
      editors: resolveEditorsForOS(parsed.settings?.editors, effectiveOs, userName),
      shortcuts: parsed.settings?.shortcuts?.length ? parsed.settings.shortcuts : INITIAL_STORE.settings.shortcuts,
    },
    lastSection: migrateSection(parsed.lastSection),
    sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
  };
}

function loadStoreBrowser(): AvenStoreState {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return INITIAL_STORE;
    const parsed = JSON.parse(raw) as Partial<AvenStoreState>;
    if (!parsed || !Array.isArray(parsed.projects) || !parsed.settings) {
      return INITIAL_STORE;
    }
    return normalizeLoadedState(parsed);
  } catch {
    return INITIAL_STORE;
  }
}

function readLegacyLocalStorage(): Partial<AvenStoreState> | null {
  try {
    const raw =
      localStorage.getItem(LEGACY_STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AvenStoreState>;
    return parsed && Array.isArray(parsed.projects) ? parsed : null;
  } catch {
    return null;
  }
}

function isEmptyRemoteState(remote: Partial<AvenStoreState> | null | undefined): boolean {
  if (!remote) return true;
  const noProjects = !Array.isArray(remote.projects) || remote.projects.length === 0;
  const noDrafts = !Array.isArray(remote.drafts) || remote.drafts.length === 0;
  const noSettings =
    !remote.settings || typeof remote.settings !== 'object' || Object.keys(remote.settings).length === 0;
  return noProjects && noDrafts && noSettings;
}

/**
 * Async store load. In Tauri this reads SQLite; on first launch with an
 * empty DB it performs a one-time safe import of any legacy
 * `localStorage` export, then clears the key.
 */
export async function loadStoreAsync(): Promise<AvenStoreState> {
  if (!isTauriRuntime()) {
    return loadStoreBrowser();
  }
  try {
    let remote = await invokeAven<Partial<AvenStoreState> | null>('load_workspace_state');

    const legacy = readLegacyLocalStorage();
    if (legacy && isEmptyRemoteState(remote)) {
      try {
        await invokeAven('import_legacy_store', { stateJson: legacy });
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        remote = await invokeAven<Partial<AvenStoreState> | null>('load_workspace_state');
      } catch {
        // Import is best-effort; fall through to whatever the DB holds.
      }
    }

    if (!remote) return INITIAL_STORE;
    return normalizeLoadedState(remote);
  } catch {
    return INITIAL_STORE;
  }
}

/** Synchronous browser-preview load (unchanged localStorage path). */
export function loadStoreSync(): AvenStoreState {
  return loadStoreBrowser();
}

let tauriSaveTimer: ReturnType<typeof setTimeout> | null = null;
let tauriSavePending: AvenStoreState | null = null;
let flushListenerArmed = false;

function armFlushListener() {
  if (flushListenerArmed || typeof window === 'undefined') return;
  flushListenerArmed = true;
  window.addEventListener('pagehide', () => {
    if (tauriSaveTimer) {
      clearTimeout(tauriSaveTimer);
      tauriSaveTimer = null;
    }
    if (tauriSavePending) {
      const pending = tauriSavePending;
      tauriSavePending = null;
      void invokeAven('save_workspace_state', { stateJson: pending }).catch(() => {});
    }
  });
}

/**
 * Drop any queued debounced SQLite write without flushing it. Used by
 * workspace import: a pending save of the OLD state must not land after
 * the archive commit and clobber the freshly imported data.
 */
export function cancelPendingSave(): void {
  if (tauriSaveTimer) {
    clearTimeout(tauriSaveTimer);
    tauriSaveTimer = null;
  }
  tauriSavePending = null;
}

export function saveStore(state: AvenStoreState): void {
  if (isTauriRuntime()) {
    // Debounce high-frequency writes (typing, drags, toggles) into one
    // transactional SQLite rewrite.
    tauriSavePending = state;
    armFlushListener();
    if (tauriSaveTimer) clearTimeout(tauriSaveTimer);
    tauriSaveTimer = setTimeout(() => {
      tauriSaveTimer = null;
      const pending = tauriSavePending;
      tauriSavePending = null;
      if (pending) {
        void invokeAven('save_workspace_state', { stateJson: pending }).catch(() => {});
      }
    }, TAURI_SAVE_DEBOUNCE_MS);
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    // One-time cleanup of the pre-rename key once the new one exists.
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function createEmptyStore(): AvenStoreState {
  const effectiveOs = getEffectiveOS('auto');
  return {
    version: 2,
    projects: [],
    drafts: [],
    activities: [],
    settings: {
      ...structuredClone(INITIAL_STORE.settings),
      userName: 'dev',
      osPathProfile: 'auto',
      defaultProjectDir: getDefaultProjectDir(effectiveOs, 'dev'),
      editors: resolveEditorsForOS(undefined, effectiveOs, 'dev', true),
      backgroundImageId: undefined,
      backgroundPresetId: undefined,
      backgroundBlur: 24,
    },
    lastSection: 'home',
    sidebarCollapsed: true,
  };
}

export function resetStore(): AvenStoreState {
  const empty = createEmptyStore();
  if (isTauriRuntime()) {
    // Clears all SQLite tables + stored media; the debounced
    // saveStore(empty) that follows keeps the two paths consistent.
    void invokeAven('reset_workspace_to_empty').catch(() => {});
  } else {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(empty));
    } catch {
      // Ignore
    }
  }
  return empty;
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function slugify(input: string): string {
  return (
    input
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

export function joinPath(base: string, name: string, os?: HostOS): string {
  return joinOsPath(base, name, os);
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const sec = Math.floor(diffMs / 1000);
  if (sec < 45) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day === 1) return 'Yesterday';
  if (day < 7) return `${day}d ago`;
  const date = new Date(iso);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function countTreeStats(nodes: FileNode[], ignoredDirs: string[] = []): { files: number; folders: number; size: number } {
  let files = 0;
  let folders = 0;
  let size = 0;
  for (const node of nodes) {
    if (node.type === 'folder') {
      if (ignoredDirs.includes(node.name)) continue;
      folders += 1;
      if (node.children) {
        const sub = countTreeStats(node.children, ignoredDirs);
        files += sub.files;
        folders += sub.folders;
        size += sub.size;
      }
    } else {
      files += 1;
      size += node.size;
    }
  }
  return { files, folders, size };
}

export function flattenFiles(nodes: FileNode[], ignoredDirs: string[] = []): FileNode[] {
  const out: FileNode[] = [];
  for (const node of nodes) {
    if (node.type === 'folder') {
      if (ignoredDirs.includes(node.name)) continue;
      if (node.children) out.push(...flattenFiles(node.children, ignoredDirs));
    } else {
      out.push(node);
    }
  }
  return out;
}

export function flattenFileMap(nodes: FileNode[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const node of nodes) {
    if (node.type === 'file') {
      map[node.path] = node.content ?? '';
    } else if (node.children) {
      Object.assign(map, flattenFileMap(node.children));
    }
  }
  return map;
}

export function findNodeByPath(nodes: FileNode[], targetPath: string): FileNode | null {
  if (!targetPath) return null;
  for (const node of nodes) {
    if (node.path === targetPath) return node;
    if (node.type === 'folder' && node.children) {
      const found = findNodeByPath(node.children, targetPath);
      if (found) return found;
    }
  }
  return null;
}

export function sortNodes(nodes: FileNode[]): FileNode[] {
  return [...nodes].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function insertNode(nodes: FileNode[], parentPath: string, newNode: FileNode): FileNode[] {
  if (!parentPath) {
    return sortNodes([...nodes, newNode]);
  }
  return nodes.map((node) => {
    if (node.type === 'folder' && node.path === parentPath) {
      const children = sortNodes([...(node.children ?? []), newNode]);
      return {
        ...node,
        updatedAt: new Date().toISOString(),
        size: children.reduce((acc, c) => acc + c.size, 0),
        children,
      };
    }
    if (node.type === 'folder' && node.children) {
      return {
        ...node,
        children: insertNode(node.children, parentPath, newNode),
      };
    }
    return node;
  });
}

export function updateFileContent(nodes: FileNode[], filePath: string, content: string): FileNode[] {
  const now = new Date().toISOString();
  const size = new TextEncoder().encode(content).length;
  return nodes.map((node) => {
    if (node.type === 'file' && node.path === filePath) {
      return { ...node, content, size, updatedAt: now };
    }
    if (node.type === 'folder' && node.children) {
      const children = updateFileContent(node.children, filePath, content);
      return {
        ...node,
        children,
        size: children.reduce((acc, c) => acc + c.size, 0),
      };
    }
    return node;
  });
}

function rewritePrefix(node: FileNode, oldPrefix: string, newPrefix: string): FileNode {
  const updatedPath = node.path === oldPrefix ? newPrefix : node.path.replace(`${oldPrefix}/`, `${newPrefix}/`);
  const name = updatedPath.split('/').pop() || node.name;
  return {
    ...node,
    name,
    path: updatedPath,
    children: node.children?.map((child) => rewritePrefix(child, oldPrefix, newPrefix)),
  };
}

export function renameNode(nodes: FileNode[], targetPath: string, newName: string): FileNode[] {
  const parts = targetPath.split('/');
  parts[parts.length - 1] = newName;
  const newPath = parts.join('/');
  return sortNodes(
    nodes.map((node) => {
      if (node.path === targetPath) {
        return {
          ...rewritePrefix(node, targetPath, newPath),
          updatedAt: new Date().toISOString(),
        };
      }
      if (node.type === 'folder' && node.children) {
        return { ...node, children: renameNode(node.children, targetPath, newName) };
      }
      return node;
    })
  );
}

export function deleteNode(nodes: FileNode[], targetPath: string): FileNode[] {
  return nodes
    .filter((node) => node.path !== targetPath)
    .map((node) => {
      if (node.type === 'folder' && node.children) {
        const children = deleteNode(node.children, targetPath);
        return {
          ...node,
          children,
          size: children.reduce((acc, c) => acc + c.size, 0),
        };
      }
      return node;
    });
}

export function reconcileGitChanges(
  nodes: FileNode[],
  snapshot: Record<string, string>,
  existingChanges: GitChange[]
): GitChange[] {
  const stagedSet = new Set(existingChanges.filter((c) => c.staged).map((c) => c.path));
  const currentMap = flattenFileMap(nodes);
  const allPaths = new Set([...Object.keys(snapshot), ...Object.keys(currentMap)]);
  const changes: GitChange[] = [];

  for (const path of Array.from(allPaths).sort()) {
    const inSnap = path in snapshot;
    const inCur = path in currentMap;
    if (inCur && !inSnap) {
      changes.push({
        path,
        status: 'added',
        staged: stagedSet.has(path),
        previousContent: '',
        currentContent: currentMap[path],
      });
    } else if (!inCur && inSnap) {
      changes.push({
        path,
        status: 'deleted',
        staged: stagedSet.has(path),
        previousContent: snapshot[path],
        currentContent: '',
      });
    } else if (inCur && inSnap && snapshot[path] !== currentMap[path]) {
      changes.push({
        path,
        status: 'modified',
        staged: stagedSet.has(path),
        previousContent: snapshot[path],
        currentContent: currentMap[path],
      });
    }
  }
  return changes;
}

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
  oldNum?: number;
  newNum?: number;
}

export function computeLineDiff(before = '', after = ''): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const max = Math.max(a.length, b.length);
  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      result.push({ kind: 'same', text: a[i], oldNum: i + 1, newNum: j + 1 });
      i++;
      j++;
    } else if (i + 1 < a.length && a[i + 1] === b[j]) {
      result.push({ kind: 'removed', text: a[i], oldNum: i + 1 });
      i++;
    } else if (j + 1 < b.length && a[i] === b[j + 1]) {
      result.push({ kind: 'added', text: b[j], newNum: j + 1 });
      j++;
    } else {
      result.push({ kind: 'removed', text: a[i], oldNum: i + 1 });
      result.push({ kind: 'added', text: b[j], newNum: j + 1 });
      i++;
      j++;
    }
    if (result.length > max + 120) break;
  }

  while (i < a.length) {
    result.push({ kind: 'removed', text: a[i], oldNum: i + 1 });
    i++;
  }
  while (j < b.length) {
    result.push({ kind: 'added', text: b[j], newNum: j + 1 });
    j++;
  }

  return result;
}
