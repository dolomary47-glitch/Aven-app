import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityEvent,
  AppSettings,
  AvenStoreState,
  FileNode,
  LibrarySection,
  Project,
  ProjectDraftData,
  ProjectDraftRecord,
  ProjectNote,
  ProjectTask,
  ToastItem,
  WorkspaceSection,
} from './types/aven';
import {
  cancelPendingSave,
  createEmptyStore,
  deleteNode,
  flattenFileMap,
  formatBytes,
  insertNode,
  loadStoreAsync,
  loadStoreSync,
  makeId,
  reconcileGitChanges,
  renameNode,
  resetStore,
  saveStore,
  updateFileContent,
} from './services/storage';
import {
  makeDraftId,
  serializeProjectDraft,
  validateProjectDraft,
} from './services/projectDraft';
import { syncAvenDirectory } from './services/generationEngine';
import {
  adaptPathToOS,
  getArchivedProjectPath,
  getDefaultProjectDir,
  getDefaultShellForOS,
  getEffectiveOS,
  joinOsPath,
  pruneBuildArtifacts,
} from './services/platform';
import {
  clearAllNoteMedia,
  deleteNoteMedia,
  getNoteMediaUrl,
  saveNoteMedia,
  saveNoteMediaFromPath,
} from './services/noteMedia';
import {
  decryptWorkspaceArchive,
  exportWorkspaceArchive,
  hasAvenMagic,
  InvalidPinError,
  triggerBlobDownload,
} from './services/avenArchive';
import { getWallpaperPresetUrl } from './data/wallpapers';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import {
  AppUpdateInfo,
  checkForAppUpdate,
  installAppUpdate,
} from './services/updater';
import { invokeAven, isTauriRuntime, WindowChromeState } from './services/tauriBridge';
import {
  createProjectEntry,
  deleteAbsolutePath,
  deleteProjectEntry,
  fsErrorMessage,
  importExistingFolder,
  pickFileDialog,
  readProjectFile,
  renameProjectEntry,
  revealInFileManager,
  scaffoldProject,
  archiveProject,
  previewArchiveProject,
  restoreProject,
  scanProjectTree,
  unwatchProject,
  watchProject,
  writeProjectFile,
} from './services/fsBridge';
import type { ArchivePreview, FsChangedPayload } from './services/fsBridge';
import {
  gitCommit,
  gitCreateBranch,
  gitInit,
  gitStage,
  gitStageAll,
  gitStatus,
  gitSwitchBranch,
  gitUnstage,
  gitUnstageAll,
} from './services/gitBridge';
import type { GitStatusResult } from './services/gitBridge';
import {
  exportWorkspaceArchiveRust,
  importWorkspaceArchiveRust,
} from './services/backupBridge';
import { getSystemProfile } from './services/systemBridge';
import { launchEditor } from './services/editorBridge';
import { resolveEditorsForOS } from './data/editors';
import { Sidebar } from './components/layout/Sidebar';
import { WindowBar } from './components/layout/WindowBar';
import { HomeView } from './components/library/HomeView';
import { ProjectsView } from './components/library/ProjectsView';
import { DraftsView } from './components/library/DraftsView';
import { GlobalTasksView } from './components/library/GlobalTasksView';
import { SettingsView } from './components/library/SettingsView';
import { ProjectWorkspace } from './components/workspace/ProjectWorkspace';
import { CreateProjectModal } from './components/modals/CreateProjectModal';
import { ImportProjectModal } from './components/modals/ImportProjectModal';
import { EditProjectModal } from './components/modals/EditProjectModal';
import { DraftEditorModal } from './components/modals/DraftEditorModal';
import { DraftImportModal } from './components/modals/DraftImportModal';
import { AiPromptModal } from './components/modals/AiPromptModal';
import { GenerateProjectModal } from './components/modals/GenerateProjectModal';
import { CommandPalette } from './components/modals/CommandPalette';
import { WorkspacePinModal } from './components/modals/WorkspacePinModal';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { ToastStack } from './components/common/ToastStack';
import { LaunchReveal } from './components/common/LaunchReveal';
import { UpdateBanner } from './components/common/UpdateBanner';

/**
 * Merge a freshly scanned metadata-only tree with the in-memory tree,
 * preserving lazily-loaded file `content` for paths that still exist.
 */
function mergeScannedFiles(existing: FileNode[], scanned: FileNode[]): FileNode[] {
  const contentByPath = new Map<string, string>();
  const collect = (nodes: FileNode[]) =>
    nodes.forEach((n) => {
      if (n.type === 'file' && n.content !== undefined) contentByPath.set(n.path, n.content);
      if (n.children) collect(n.children);
    });
  collect(existing);
  const merge = (nodes: FileNode[]): FileNode[] =>
    nodes.map((n) => {
      const content = contentByPath.get(n.path);
      const merged: FileNode = content !== undefined ? { ...n, content } : n;
      return n.children ? { ...merged, children: merge(n.children) } : merged;
    });
  return merge(scanned);
}

export default function App() {
  const isDesktopRuntime = isTauriRuntime();
  const [store, setStore] = useState<AvenStoreState>(() => {
    // Tauri hydrates asynchronously from SQLite below; browser preview
    // keeps its synchronous localStorage fast path.
    const loaded = isDesktopRuntime ? createEmptyStore() : loadStoreSync();
    return {
      ...loaded,
      lastSection: loaded.settings.startupSection || loaded.lastSection || 'home',
      sidebarCollapsed: true,
    };
  });
  const [storeReady, setStoreReady] = useState(!isDesktopRuntime);

  const [section, setSection] = useState<LibrarySection>(store.lastSection);

  // Tauri: hydrate the workspace store from SQLite (with one-time legacy
  // localStorage import) before revealing the window.
  useEffect(() => {
    if (!isDesktopRuntime) return;
    let live = true;
    loadStoreAsync()
      .then((loaded) => {
        if (!live) return;
        const merged: AvenStoreState = {
          ...loaded,
          lastSection: loaded.settings.startupSection || loaded.lastSection || 'home',
        };
        setStore(merged);
        setSection(merged.lastSection);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setStoreReady(true);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktopRuntime]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [showPalette, setShowPalette] = useState(false);

  const [unregisterTarget, setUnregisterTarget] = useState<Project | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Project | null>(null);
  const [archivePreview, setArchivePreview] = useState<ArchivePreview | null>(null);
  const [deleteFilesTarget, setDeleteFilesTarget] = useState<Project | null>(null);
  const [deleteDraftTarget, setDeleteDraftTarget] = useState<ProjectDraftRecord | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const [pinModal, setPinModal] = useState<{
    mode: 'export' | 'import';
    fileName?: string;
    buffer?: ArrayBuffer;
    filePath?: string;
  } | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const [backgroundImageUrl, setBackgroundImageUrl] = useState<string | null>(null);

  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);

  const [draftEditorOpen, setDraftEditorOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<ProjectDraftRecord | null>(null);
  const [showDraftImport, setShowDraftImport] = useState(false);
  const [showAiPrompt, setShowAiPrompt] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState<ProjectDraftRecord | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showLaunch, setShowLaunch] = useState<boolean>(
    () => store.settings.playLaunchAnimation !== false
  );
  const [shellRevealed, setShellRevealed] = useState<boolean>(
    () => store.settings.playLaunchAnimation === false
  );
  const [launchRunId, setLaunchRunId] = useState(0);

  useEffect(() => {
    if (!showLaunch) {
      const bootShell = document.getElementById('veyn-boot-shell');
      if (bootShell) {
        bootShell.style.opacity = '0';
        window.setTimeout(() => bootShell.remove(), 220);
      }
    }
  }, [showLaunch]);

  // Load persisted custom background image from IndexedDB, or fall back to selected preset
  useEffect(() => {
    let active = true;
    const id = store.settings.backgroundImageId;
    if (!id) {
      setBackgroundImageUrl(getWallpaperPresetUrl(store.settings.backgroundPresetId));
      return;
    }
    getNoteMediaUrl(id).then((url) => {
      if (active) setBackgroundImageUrl(url ?? getWallpaperPresetUrl(store.settings.backgroundPresetId));
    });
    return () => {
      active = false;
    };
  }, [store.settings.backgroundImageId, store.settings.backgroundPresetId]);

  // Check for Tauri v2 desktop updates once on startup when enabled
  useEffect(() => {
    if (!store.settings.autoCheckUpdates || showLaunch) return;
    let cancelled = false;
    checkForAppUpdate().then((info) => {
      if (!cancelled && info?.available) {
        setAvailableUpdate(info);
        setUpdateBannerDismissed(false);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.settings.autoCheckUpdates, showLaunch]);

  // Persist store (localStorage in browser, debounced SQLite write in
  // Tauri). Gated on hydration so the empty placeholder never overwrites
  // the real database before load completes.
  useEffect(() => {
    if (!storeReady) return;
    saveStore(store);
  }, [store, storeReady]);

  // Apply dual theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const mode = store.settings.theme;
      const isDark =
        mode === 'dark' ||
        (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', isDark);
    };
    apply();
    if (store.settings.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [store.settings.theme]);

  const notify = useCallback((title: string, description?: string, tone: ToastItem['tone'] = 'info') => {
    const id = makeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const logActivity = useCallback((event: Omit<ActivityEvent, 'id' | 'timestamp'>) => {
    const entry: ActivityEvent = {
      ...event,
      id: makeId('act'),
      timestamp: new Date().toISOString(),
    };
    setStore((prev) => ({
      ...prev,
      activities: [entry, ...prev.activities].slice(0, 200),
    }));
  }, []);

  const effectiveOs = useMemo(
    () => getEffectiveOS(store.settings.osPathProfile),
    [store.settings.osPathProfile]
  );

  // Tauri: swap placeholder account defaults for the real OS profile.
  // `userName` ships as 'dev' and `defaultProjectDir` as
  // /home/dev/Projects — once, after hydration, rewrite them to the
  // actual account (e.g. /home/marydolo/Projects) — but ONLY when the
  // stored value still equals the untouched auto-default, so a
  // user-customized directory is never clobbered.
  const systemProfileApplied = useRef(false);
  useEffect(() => {
    if (!isDesktopRuntime || !storeReady || systemProfileApplied.current) return;
    systemProfileApplied.current = true;
    void getSystemProfile().then((profile) => {
      if (!profile?.userName) return;
      setStore((prev) => {
        const s = prev.settings;
        const storedUser = s.userName || 'dev';
        const realUser = profile.userName;
        if (storedUser === realUser) return prev;
        const isDefaultDir =
          s.defaultProjectDir === getDefaultProjectDir(effectiveOs, storedUser);
        return {
          ...prev,
          settings: {
            ...s,
            userName: realUser,
            ...(isDefaultDir
              ? { defaultProjectDir: getDefaultProjectDir(effectiveOs, realUser) }
              : {}),
          },
        };
      });
    });
  }, [isDesktopRuntime, storeReady, effectiveOs]);

  const defaultEditor = useMemo(
    () =>
      store.settings.editors.find((e) => e.id === store.settings.defaultEditorId) ??
      store.settings.editors[0],
    [store.settings.editors, store.settings.defaultEditorId]
  );

  const activeProject = useMemo(
    () => (activeProjectId ? store.projects.find((p) => p.id === activeProjectId) ?? null : null),
    [activeProjectId, store.projects]
  );

  // Refs keep long-lived callbacks (fs watcher, tree refresh) reading the
  // latest store without retriggering effects on every keystroke.
  const projectsRef = useRef<Project[]>(store.projects);
  projectsRef.current = store.projects;
  const activeProjectRef = useRef<Project | null>(activeProject);
  activeProjectRef.current = activeProject;

  const latestProject = useMemo(() => {
    const active = store.projects.filter((p) => p.status !== 'Archived');
    if (active.length === 0) return null;
    return [...active].sort(
      (a, b) => new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime()
    )[0];
  }, [store.projects]);

  // Native window chrome state: rounded corners only while unmaximized.
  const [windowFramed, setWindowFramed] = useState(true);
  const [windowMaximized, setWindowMaximized] = useState(false);

  // Tauri: reveal the initially-hidden window once React has mounted, and
  // subscribe to chrome-state pushes (resize/maximize/fullscreen/DPI).
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    const apply = (s: WindowChromeState | undefined) => {
      if (!s) return;
      const framed = !(s.maximized || s.fullscreen);
      // Set the attribute synchronously so a restored-maximized window
      // never flashes rounded corners before React re-renders.
      document.documentElement.setAttribute('data-veyn-window', framed ? 'framed' : 'flush');
      setWindowFramed(framed);
      setWindowMaximized(s.maximized && !s.fullscreen);
    };
    void (async () => {
      try {
        apply(await invokeAven<WindowChromeState>('get_window_state'));
      } catch {
        // keep default framed state
      }
    })();
    void listen<WindowChromeState>('veyn-window-state', (e) => apply(e.payload))
      .then((u) => {
        unlisten = u;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, []);

  // Reveal the hidden native window only after the store has hydrated —
  // prevents an empty-workspace flash on first paint. The Rust-side
  // 15s fallback covers hydration failures.
  useEffect(() => {
    if (!isDesktopRuntime || !storeReady) return;
    void invokeAven('window_ready').catch(() => {});
  }, [isDesktopRuntime, storeReady]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-veyn-window',
      windowFramed ? 'framed' : 'flush'
    );
  }, [windowFramed]);

  const handleWindowAction = useCallback(
    (action: 'minimize' | 'maximize' | 'close') => {
      if (!isTauriRuntime()) {
        const label =
          action === 'minimize' ? 'Minimize' : action === 'maximize' ? 'Toggle Maximize' : 'Close';
        notify(`Window: ${label}`, 'Active when packaged as a frameless Tauri 2 window.', 'info');
        return;
      }
      const win = getCurrentWindow();
      const op =
        action === 'minimize'
          ? win.minimize()
          : action === 'maximize'
            ? win.toggleMaximize()
            : win.close();
      void op.catch(() => {
        notify('Window action failed', 'The desktop window did not respond.', 'error');
      });
    },
    [notify]
  );

  // Auto-adapt sidebar on narrower desktop viewports
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1024px)');
    const handleResize = () => {
      if (mq.matches) {
        setStore((prev) => (prev.sidebarCollapsed ? prev : { ...prev, sidebarCollapsed: true }));
      }
    };
    mq.addEventListener('change', handleResize);
    return () => mq.removeEventListener('change', handleResize);
  }, []);

  // Debounced writer that mirrors `.veyn/` metadata files to disk for
  // Veyn-managed projects (draft-generated or projects that already have
  // a `.veyn`/`.aven` folder). Hash-gated so unrelated project updates don't
  // rewrite files, which also prevents watcher echo loops.
  const avenSyncTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const avenSyncHashes = useRef(new Map<string, string>());

  const scheduleAvenDiskSync = useCallback(
    (project: Project) => {
      if (!isDesktopRuntime || !project.path) return;
      const managed =
        Boolean(project.originDraftId) ||
        project.files.some(
          (n) => n.type === 'folder' && (n.name === '.veyn' || n.name === '.aven')
        );
      if (!managed) return;

      const payload: { path: string; content: string }[] = [];
      const walk = (nodes: FileNode[]) =>
        nodes.forEach((n) => {
          if (
            n.type === 'file' &&
            (n.path.startsWith('.veyn/') || n.path.startsWith('.aven/')) &&
            typeof n.content === 'string'
          ) {
            payload.push({ path: n.path, content: n.content });
          }
          if (n.children) walk(n.children);
        });
      walk(project.files);

      const hash = JSON.stringify(payload);
      if (avenSyncHashes.current.get(project.id) === hash) return;
      avenSyncHashes.current.set(project.id, hash);

      const pending = avenSyncTimers.current.get(project.id);
      if (pending) clearTimeout(pending);
      const pid = project.id;
      const root = project.path;
      const files = payload;
      avenSyncTimers.current.set(
        pid,
        setTimeout(() => {
          avenSyncTimers.current.delete(pid);
          void (async () => {
            try {
              // `.veyn/notes/` (and legacy `.aven/notes/`) is fully
              // Veyn-managed: clear it so deleted notes don't linger,
              // then rewrite the current set.
              await deleteProjectEntry(root, '.veyn/notes', false).catch(() => {});
              await deleteProjectEntry(root, '.aven/notes', false).catch(() => {});
              for (const f of files) {
                await writeProjectFile(root, f.path, f.content);
              }
            } catch {
              // Retry on the next project update.
              avenSyncHashes.current.delete(pid);
            }
          })();
        }, 800)
      );
    },
    [isDesktopRuntime]
  );

  const updateProject = useCallback((projectId: string, updater: (p: Project) => Project) => {
    setStore((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== projectId) return p;
        const next = updater(p);
        // Keep .veyn metadata/tasks/notes synchronized for Veyn-managed projects
        const syncedFiles = syncAvenDirectory(next);
        const withFiles = syncedFiles === next.files ? next : { ...next, files: syncedFiles };
        scheduleAvenDiskSync(withFiles);
        return withFiles;
      }),
    }));
  }, [scheduleAvenDiskSync]);

  const handleSaveDraft = useCallback(
    (data: ProjectDraftData, existingId?: string, andGenerate = false) => {
      const now = new Date().toISOString();
      const validation = validateProjectDraft(data);
      const nextStatus: ProjectDraftRecord['status'] = validation.valid ? 'ready' : 'draft';
      let savedRecord: ProjectDraftRecord;

      if (existingId) {
        const prev = store.drafts.find((d) => d.id === existingId);
        savedRecord = {
          ...(prev ?? {
            id: existingId,
            createdAt: now,
            status: nextStatus,
            data,
            updatedAt: now,
          }),
          data,
          status: prev?.status === 'generated' ? 'generated' : nextStatus,
          lastError: undefined,
          updatedAt: now,
        };
        setStore((s) => ({
          ...s,
          drafts: s.drafts.map((d) => (d.id === existingId ? savedRecord : d)),
        }));
        notify('Draft updated', data.project.name || 'Untitled Draft', 'success');
      } else {
        savedRecord = {
          id: makeDraftId('draft'),
          status: nextStatus,
          data,
          createdAt: now,
          updatedAt: now,
        };
        setStore((s) => ({
          ...s,
          drafts: [savedRecord, ...s.drafts],
        }));
        notify('Draft saved', data.project.name || 'Untitled Draft', 'success');
      }

      if (andGenerate && validation.valid) {
        setGeneratingDraft(savedRecord);
      }
    },
    [store.drafts, notify]
  );

  const handleImportDraft = useCallback(
    (data: ProjectDraftData, sourceFileName?: string) => {
      const now = new Date().toISOString();
      const validation = validateProjectDraft(data);
      const record: ProjectDraftRecord = {
        id: makeDraftId('draft'),
        status: validation.valid ? 'ready' : 'draft',
        data,
        sourceFileName,
        createdAt: now,
        updatedAt: now,
      };
      setStore((s) => ({
        ...s,
        drafts: [record, ...s.drafts],
      }));
      setSection('drafts');
      setActiveProjectId(null);
      notify(
        'Draft imported',
        `${data.project.name || sourceFileName || 'Blueprint'} saved to Drafts`,
        'success'
      );
    },
    [notify]
  );

  const handleExportDraftData = useCallback(
    (data: ProjectDraftData) => {
      const markdown = serializeProjectDraft(data);
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const fileSlug = (data.project.name || 'project')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'project';
      a.download = `${fileSlug}-draft.md`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Draft exported', `${fileSlug}-draft.md`, 'success');
    },
    [notify]
  );

  // Materialize the "Initialize a local Git repository" option: run real
  // `git init` + stage + initial commit on disk, then store the true
  // GitState (never the scaffold's placeholder commit metadata).
  const materializeInitialGit = useCallback(
    async (project: Project): Promise<Project> => {
      if (!isTauriRuntime() || !project.git?.initialized) return project;
      try {
        await gitInit(project.path);
        await gitStageAll(project.path);
        try {
          await gitCommit(project.path, 'chore: initial project scaffold');
        } catch {
          // No git identity configured etc. — repo stays initialized
          // with staged files; the real status below reflects that.
        }
        const state = await gitStatus(project.path);
        return { ...project, git: state };
      } catch {
        return project;
      }
    },
    []
  );

  const handleProjectGenerated = useCallback(
    (draftId: string, project: Project) => {
      const now = new Date().toISOString();
      setStore((prev) => {
        // Dedupe by id or normalized path — a repeated onGenerated
        // callback must never insert a duplicate project record.
        const norm = (p: string) => p.trim().replace(/[\\/]+$/, '').toLowerCase();
        const exists = prev.projects.some(
          (p) => p.id === project.id || norm(p.path) === norm(project.path)
        );
        return {
          ...prev,
          projects: exists ? prev.projects : [project, ...prev.projects],
          drafts: prev.drafts.map((d) =>
            d.id === draftId
              ? {
                  ...d,
                  status: 'generated',
                  generatedProjectId: project.id,
                  targetPath: project.path,
                  generatedAt: now,
                  lastError: undefined,
                  updatedAt: now,
                }
              : d
          ),
        };
      });
      logActivity({
        projectId: project.id,
        projectName: project.name,
        category: 'project',
        action: 'generated from draft',
        target: project.path,
      });
      notify('Project generated', `${project.name} registered with .veyn/ metadata`, 'success');
      // Draft-generated projects request an initialized repo — materialize
      // it on disk, then swap the placeholder git state for the real one.
      if (isTauriRuntime() && project.git?.initialized) {
        void materializeInitialGit(project).then((withGit) => {
          if (withGit.git !== project.git) {
            updateProject(project.id, (prev) => ({ ...prev, git: withGit.git }));
          }
        });
      }
    },
    [logActivity, notify, materializeInitialGit, updateProject]
  );

  const handleGenerationFailed = useCallback((draftId: string, error: string) => {
    setStore((prev) => ({
      ...prev,
      drafts: prev.drafts.map((d) =>
        d.id === draftId
          ? { ...d, status: 'failed', lastError: error, updatedAt: new Date().toISOString() }
          : d
      ),
    }));
  }, []);

  const handleSelectSection = useCallback((next: LibrarySection) => {
    setSection(next);
    setActiveProjectId(null);
    setMobileNavOpen(false);
    setStore((prev) => ({ ...prev, lastSection: next }));
  }, []);

  const handleOpenProject = useCallback(
    (projectId: string, tab: WorkspaceSection = 'overview') => {
      setActiveProjectId(projectId);
      setWorkspaceTab(tab);
      setMobileNavOpen(false);
      updateProject(projectId, (p) => ({
        ...p,
        lastOpenedAt: new Date().toISOString(),
      }));
    },
    [updateProject]
  );

  const handleCreateProject = useCallback(
    (project: Project) => {
      if (isDesktopRuntime) {
        // Materialize the scaffold on disk, then register a metadata-only
        // tree scanned back from the real directory.
        void (async () => {
          try {
            // cli_install mode already wrote the project to disk inside
            // the modal — only offline/browser projects need scaffolding.
            if (!project.diskMaterialized) {
              await scaffoldProject(project.path, flattenFileMap(project.files));
            }
            const scanned = await scanProjectTree(project.path, store.settings.ignoredDirs);
            const diskProject: Project = await materializeInitialGit({
              ...project,
              files: scanned,
            });
            setStore((prev) => ({ ...prev, projects: [diskProject, ...prev.projects] }));
            logActivity({
              projectId: diskProject.id,
              projectName: diskProject.name,
              category: 'project',
              action: 'created project',
              target: diskProject.path,
            });
            notify('Project created', `${diskProject.name} at ${diskProject.path}`, 'success');
            setActiveProjectId(diskProject.id);
            setWorkspaceTab('overview');
          } catch (err) {
            notify('Could not create project on disk', fsErrorMessage(err), 'error');
          }
        })();
        return;
      }
      setStore((prev) => ({
        ...prev,
        projects: [project, ...prev.projects],
      }));
      logActivity({
        projectId: project.id,
        projectName: project.name,
        category: 'project',
        action: 'created project',
        target: project.path,
      });
      notify('Project created', `${project.name} at ${project.path}`, 'success');
      setActiveProjectId(project.id);
      setWorkspaceTab('overview');
    },
    [isDesktopRuntime, store.settings.ignoredDirs, logActivity, notify, materializeInitialGit]
  );

  const handleImportProject = useCallback(
    (project: Project) => {
      setStore((prev) => ({
        ...prev,
        projects: [project, ...prev.projects],
      }));
      logActivity({
        projectId: project.id,
        projectName: project.name,
        category: 'project',
        action: 'imported folder',
        target: project.path,
      });
      notify('Folder imported', `${project.name} registered in Veyn`, 'success');
      setActiveProjectId(project.id);
      setWorkspaceTab('overview');
    },
    [logActivity, notify]
  );

  const handleOpenEditor = useCallback(
    (projectId: string, editorId?: string, filePath?: string) => {
      const project = store.projects.find((p) => p.id === projectId);
      if (!project) return;
      const targetId = editorId ?? project.preferredEditorId ?? store.settings.defaultEditorId;
      const editor = store.settings.editors.find((e) => e.id === targetId) ?? defaultEditor;
      const targetPath = filePath ? joinOsPath(project.path, filePath, effectiveOs) : project.path;

      if (!editor.detected) {
        notify(`${editor.name} not detected`, `Configure executable path in Settings → Editors`, 'warning');
        return;
      }

      logActivity({
        projectId: project.id,
        projectName: project.name,
        category: 'editor',
        action: `opened in ${editor.name}`,
        target: targetPath,
      });

      if (isDesktopRuntime) {
        void launchEditor(editor, targetPath)
          .then(() => {
            notify(`Opened in ${editor.name}`, targetPath, 'success');
          })
          .catch((err) => {
            notify(`Could not open ${editor.name}`, fsErrorMessage(err), 'error');
          });
        return;
      }

      notify(`Opening in ${editor.name}`, `${editor.executablePath} "${targetPath}"`, 'info');
    },
    [
      store.projects,
      store.settings.defaultEditorId,
      store.settings.editors,
      defaultEditor,
      effectiveOs,
      isDesktopRuntime,
      logActivity,
      notify,
    ]
  );

  const handleToggleFavorite = useCallback(
    (projectId: string) => {
      updateProject(projectId, (p) => ({ ...p, favorite: !p.favorite }));
    },
    [updateProject]
  );

  const handleToggleArchive = useCallback(
    (projectId: string) => {
      const project = store.projects.find((p) => p.id === projectId);
      if (!project) return;

      if (project.status === 'Archived') {
        if (isDesktopRuntime) {
          // Real restore: Rust moves the directory back (cross-device
          // safe) and clears the archive fields in SQLite.
          void (async () => {
            try {
              notify('Restoring project', project.name, 'info');
              const res = await restoreProject(project.id);
              let files = project.files;
              try {
                files = await scanProjectTree(res.destination, store.settings.ignoredDirs);
              } catch {
                // Keep the existing tree if the rescan fails.
              }
              updateProject(project.id, (p) => ({
                ...p,
                status: 'Active',
                path: res.destination,
                archivedFromPath: undefined,
                archivedAt: undefined,
                archivedPrunedDirs: undefined,
                archivedReclaimedBytes: undefined,
                files,
              }));
              void refreshGitState(project.id);
              logActivity({
                projectId: project.id,
                projectName: project.name,
                category: 'project',
                action: 'restored from archive to',
                target: res.destination,
              });
              notify(
                'Project restored',
                `Moved back to ${res.destination}. Reinstall dependencies when ready.`,
                'success'
              );
            } catch (err) {
              notify('Restore failed', fsErrorMessage(err), 'error');
            }
          })();
          return;
        }
        // Restore directly back to original location with .git history intact
        const restoredPath =
          project.archivedFromPath ||
          adaptPathToOS(
            joinOsPath(store.settings.defaultProjectDir, project.slug, effectiveOs),
            effectiveOs,
            store.settings.userName
          );
        updateProject(projectId, (p) => ({
          ...p,
          status: 'Active',
          path: restoredPath,
          archivedFromPath: undefined,
          archivedAt: undefined,
          archivedPrunedDirs: undefined,
          archivedReclaimedBytes: undefined,
        }));
        logActivity({
          projectId: project.id,
          projectName: project.name,
          category: 'project',
          action: 'restored from archive to',
          target: restoredPath,
        });
        notify(
          'Project restored',
          `Moved back to ${restoredPath}. Git history is intact; reinstall dependencies when ready.`,
          'success'
        );
        return;
      }

      // Open confirmation dialog showing OS archive target & build folders to prune
      setArchivePreview(null);
      setArchiveTarget(project);
    },
    [store.projects, store.settings.defaultProjectDir, store.settings.userName, effectiveOs, updateProject, notify]
  );

  // Tauri: fetch real archive stats (destination, pruned dirs, bytes)
  // for the confirmation dialog — computed on the Rust side.
  useEffect(() => {
    setArchivePreview(null);
    if (!isDesktopRuntime || !archiveTarget?.path) return;
    let live = true;
    previewArchiveProject(archiveTarget.path, archiveTarget.slug, store.settings.ignoredDirs)
      .then((p) => {
        if (live) setArchivePreview(p);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isDesktopRuntime, archiveTarget?.id, archiveTarget?.path, store.settings.ignoredDirs]);

  const handleConfirmArchive = useCallback(() => {
    if (!archiveTarget) return;
    if (isDesktopRuntime) {
      const project = archiveTarget;
      setArchiveTarget(null);
      setArchivePreview(null);
      void (async () => {
        try {
          notify('Archiving project', project.name, 'info');
          const res = await archiveProject(
            project.id,
            project.path,
            project.slug,
            store.settings.ignoredDirs
          );
          let files = project.files;
          try {
            files = await scanProjectTree(res.destination, store.settings.ignoredDirs);
          } catch {
            // Keep the existing tree if the rescan fails.
          }
          if (activeProjectId === project.id) setActiveProjectId(null);
          updateProject(project.id, (p) => ({
            ...p,
            status: 'Archived',
            path: res.destination,
            archivedFromPath: project.path,
            archivedAt: new Date().toISOString(),
            archivedPrunedDirs: res.prunedDirs,
            archivedReclaimedBytes: res.reclaimedBytes,
            files,
          }));
          logActivity({
            projectId: project.id,
            projectName: project.name,
            category: 'project',
            action: 'archived to',
            target: res.destination,
            detail:
              res.prunedDirs.length > 0
                ? `Removed ${res.prunedDirs.length} build folder(s) (${formatBytes(res.reclaimedBytes)}), kept .git`
                : 'Kept .git history',
          });
          notify(
            'Project archived',
            res.prunedDirs.length > 0
              ? `Moved to ${res.destination}. Cleaned ${res.prunedDirs.length} build folder(s) (${formatBytes(res.reclaimedBytes)}); .git kept.`
              : `Moved to ${res.destination}. .git history preserved.`,
            'success'
          );
        } catch (err) {
          notify('Archive failed', fsErrorMessage(err), 'error');
        }
      })();
      return;
    }
    const project = archiveTarget;
    const destination = getArchivedProjectPath(project.slug, effectiveOs, store.settings.userName);
    const { pruned, removedDirs, reclaimedBytes } = pruneBuildArtifacts(
      project.files,
      store.settings.ignoredDirs
    );

    updateProject(project.id, (p) => ({
      ...p,
      status: 'Archived',
      archivedFromPath: p.path,
      archivedAt: new Date().toISOString(),
      archivedPrunedDirs: removedDirs,
      archivedReclaimedBytes: reclaimedBytes,
      path: destination,
      files: pruned,
    }));

    logActivity({
      projectId: project.id,
      projectName: project.name,
      category: 'project',
      action: 'archived to',
      target: destination,
      detail:
        removedDirs.length > 0
          ? `Removed ${removedDirs.length} build folder(s) (${formatBytes(reclaimedBytes)}), kept .git`
          : 'Kept .git history',
    });

    if (activeProjectId === project.id) {
      setActiveProjectId(null);
    }
    setArchiveTarget(null);
    notify(
      'Project archived',
      removedDirs.length > 0
        ? `Moved to ${destination}. Cleaned ${removedDirs.length} build folder(s) (${formatBytes(reclaimedBytes)}); .git kept.`
        : `Moved to ${destination}. .git history preserved.`,
      'success'
    );
  }, [archiveTarget, isDesktopRuntime, effectiveOs, store.settings.userName, store.settings.ignoredDirs, updateProject, activeProjectId, notify]);

  const handleToggleTheme = useCallback(() => {
    setStore((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        theme: prev.settings.theme === 'dark' ? 'light' : 'dark',
      },
    }));
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setStore((prev) => {
      const nextSettings: AppSettings = { ...prev.settings, ...patch };
      const osChanged =
        patch.osPathProfile !== undefined && patch.osPathProfile !== prev.settings.osPathProfile;
      const userChanged =
        patch.userName !== undefined && patch.userName !== prev.settings.userName;

      if (!osChanged && !userChanged) {
        return { ...prev, settings: nextSettings };
      }

      const nextOs = getEffectiveOS(nextSettings.osPathProfile);
      const nextUser = nextSettings.userName || 'Alex';

      return {
        ...prev,
        projects: prev.projects.map((p) => ({
          ...p,
          path: adaptPathToOS(p.path, nextOs, nextUser),
        })),
        settings: {
          ...nextSettings,
          defaultProjectDir:
            patch.defaultProjectDir ?? adaptPathToOS(prev.settings.defaultProjectDir, nextOs, nextUser),
          preferredShell: osChanged ? getDefaultShellForOS(nextOs) : nextSettings.preferredShell,
          editors: resolveEditorsForOS(
            patch.editors ?? prev.settings.editors,
            nextOs,
            nextUser,
            osChanged
          ),
        },
      };
    });
  }, []);

  const handleCopyText = useCallback(
    (text: string) => {
      if (isTauriRuntime()) {
        // Native clipboard via plugin — more reliable than the
        // webview clipboard API under Linux/WebKitGTK.
        void invokeAven('plugin:clipboard-manager|write_text', { text }).catch(() => {
          void navigator.clipboard?.writeText(text).catch(() => {});
        });
      } else {
        navigator.clipboard?.writeText(text).catch(() => {});
      }
      notify('Copied to clipboard', text.length > 64 ? `${text.slice(0, 64)}…` : text, 'info');
    },
    [notify]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') {
        setShowPalette(false);
        setShowCreateModal(false);
        setShowImportModal(false);
        setEditingProject(null);
        setDraftEditorOpen(false);
        setShowDraftImport(false);
        setShowAiPrompt(false);
        return;
      }
      if (!mod) return;

      // Don't steal editor/terminal chords: Ctrl+B is Markdown bold in
      // notes, Ctrl+S is XOFF flow-control in the PTY, etc.
      const el = e.target as HTMLElement | null;
      const inEditable =
        !!el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable);

      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setShowPalette((o) => !o);
      } else if (key === 'n') {
        e.preventDefault();
        setShowCreateModal(true);
      } else if (key === 'o') {
        e.preventDefault();
        setShowImportModal(true);
      } else if (key === 'b' && !inEditable) {
        e.preventDefault();
        setStore((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
      } else if (e.key === ',') {
        e.preventDefault();
        handleSelectSection('settings');
      } else if (key === 's') {
        // WorkspaceFiles performs the real save via its own listener;
        // suppress the WebView "save page" default only outside
        // editable fields (Ctrl+S is XOFF in the terminal).
        if (!inEditable) e.preventDefault();
      } else if (e.key === '`') {
        if (activeProjectId) {
          e.preventDefault();
          setWorkspaceTab('terminal');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProjectId, handleSelectSection]);

  // External links (About → website, Markdown note links) open in the
  // user's system browser via the opener plugin. Only http:/https: are
  // forwarded — file:, javascript:, etc. are left to isSafeUrl upstream
  // and never reach the OS.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const onClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement | null)?.closest?.('a[href]');
      if (!anchor) return;
      const href = anchor.getAttribute('href') ?? '';
      if (!/^https?:\/\//i.test(href)) return;
      e.preventDefault();
      e.stopPropagation();
      void invokeAven('plugin:opener|open_url', { url: href }).catch(() => {});
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // Project filesystem mutation handlers (keep Git diff state automatically reconciled)
  const mutateProjectFiles = (
    projectId: string,
    transform: (files: FileNode[]) => FileNode[],
    actAction: string,
    targetPath: string,
    detail?: string
  ) => {
    const proj = store.projects.find((p) => p.id === projectId);
    if (!proj) return;
    updateProject(projectId, (p) => {
      const nextFiles = transform(p.files);
      const nextChanges = p.git.initialized
        ? reconcileGitChanges(nextFiles, p.git.lastCommittedSnapshot, p.git.changes)
        : p.git.changes;
      return {
        ...p,
        files: nextFiles,
        git: { ...p.git, changes: nextChanges },
      };
    });
    logActivity({
      projectId: proj.id,
      projectName: proj.name,
      category: 'file',
      action: actAction,
      target: targetPath,
      detail,
    });
  };

  // --- Real filesystem integration (Tauri) -------------------------------

  const refreshProjectTree = useCallback(
    async (projectId: string) => {
      const proj = projectsRef.current.find((p) => p.id === projectId);
      if (!proj?.path) return;
      try {
        const scanned = await scanProjectTree(proj.path, store.settings.ignoredDirs);
        updateProject(projectId, (p) => ({
          ...p,
          files: mergeScannedFiles(p.files, scanned),
          folderAvailable: true,
        }));
      } catch (err) {
        const code = (err as { code?: string })?.code;
        updateProject(projectId, (p) => ({
          ...p,
          folderAvailable: code === 'not_found' ? false : p.folderAvailable,
        }));
      }
    },
    [store.settings.ignoredDirs, updateProject]
  );

  // Watch only the active project's root; unwatch when leaving it.
  // Respects Settings → Files: external monitoring on/off + debounce.
  useEffect(() => {
    if (!isDesktopRuntime || !storeReady) return;
    const proj = activeProjectRef.current;
    if (!proj?.path) {
      void unwatchProject().catch(() => {});
      return;
    }
    // Always rescan on (re)entry so changes made while Veyn was closed
    // or monitoring was off are picked up.
    void refreshProjectTree(proj.id);
    if (!store.settings.monitorExternalChanges) {
      void unwatchProject().catch(() => {});
      return;
    }
    void watchProject(proj.path, store.settings.ignoredDirs, store.settings.debounceMs).catch(() => {});
    return () => {
      void unwatchProject().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isDesktopRuntime,
    storeReady,
    activeProject?.id,
    activeProject?.path,
    store.settings.monitorExternalChanges,
  ]);

  // --- Real Git integration (Tauri) --------------------------------------
  // `git_status` returns the full GitState-shaped payload; apply it
  // verbatim so WorkspaceGit always reflects the real repository.

  const applyGitState = useCallback(
    (projectId: string, res: GitStatusResult) => {
      updateProject(projectId, (p) => ({
        ...p,
        git: {
          ...p.git,
          initialized: Boolean(res.isRepo),
          branch: res.branch || p.git.branch,
          branches: res.branches.length > 0 ? res.branches : p.git.branches,
          changes: res.changes ?? [],
          commits: res.commits ?? [],
          lastCommittedSnapshot: {},
        },
      }));
    },
    [updateProject]
  );

  const refreshGitState = useCallback(
    async (projectId: string) => {
      if (!isDesktopRuntime) return;
      const proj = projectsRef.current.find((p) => p.id === projectId);
      if (!proj?.path) return;
      try {
        applyGitState(projectId, await gitStatus(proj.path));
      } catch {
        // git missing or repo unreadable — keep the last known state.
      }
    },
    [isDesktopRuntime, applyGitState]
  );

  // React to `veyn://fs-changed`: rescan the tree, then reload content
  // for changed files that were already open (loaded). Dirty editor
  // buffers are untouched — the existing dirty flag surfaces conflicts.
  const handleFsChanged = useCallback(
    async (proj: Project, paths: string[]) => {
      const loadedPaths = new Set<string>();
      const collect = (nodes: FileNode[]) =>
        nodes.forEach((n) => {
          if (n.type === 'file' && n.content !== undefined && paths.includes(n.path)) {
            loadedPaths.add(n.path);
          }
          if (n.children) collect(n.children);
        });
      collect(proj.files);

      await refreshProjectTree(proj.id);

      for (const rel of loadedPaths) {
        try {
          const content = await readProjectFile(proj.path, rel);
          updateProject(proj.id, (p) => ({
            ...p,
            files: updateFileContent(p.files, rel, content),
          }));
        } catch {
          // Deleted or unreadable — the rescan already reflects it.
        }
      }
      void refreshGitState(proj.id);
    },
    [refreshProjectTree, updateProject, refreshGitState]
  );

  useEffect(() => {
    if (!isDesktopRuntime) return;
    let unlisten: (() => void) | undefined;
    void listen<FsChangedPayload>('veyn://fs-changed', (e) => {
      const proj = projectsRef.current.find((p) => p.path === e.payload.root);
      if (proj) void handleFsChanged(proj, e.payload.paths);
    })
      .then((u) => {
        unlisten = u;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, [isDesktopRuntime, handleFsChanged]);

  // Refresh Git state whenever the active project (or its path) changes.
  useEffect(() => {
    if (activeProject?.id) void refreshGitState(activeProject.id);
  }, [activeProject?.id, activeProject?.path, refreshGitState]);

  // Run a git command, apply the returned state, surface errors as toasts.
  const runGitOp = useCallback(
    async (projectId: string, op: () => Promise<GitStatusResult>) => {
      try {
        const res = await op();
        applyGitState(projectId, res);
        return res;
      } catch (err) {
        notify('Git operation failed', fsErrorMessage(err), 'error');
        return null;
      }
    },
    [applyGitState, notify]
  );

  // Lazy-load a file's text content when opened in the editor (Tauri).
  const handleLoadFileContent = useCallback(
    (projectId: string, relPath: string): Promise<void> => {
      const proj = projectsRef.current.find((p) => p.id === projectId);
      if (!isDesktopRuntime || !proj?.path) return Promise.resolve();
      return readProjectFile(proj.path, relPath).then((content) => {
        updateProject(projectId, (p) => ({
          ...p,
          files: updateFileContent(p.files, relPath, content),
        }));
      });
    },
    [isDesktopRuntime, updateProject]
  );

  const handleSetBackgroundImage = useCallback(
    async (file: File | string) => {
      // `string` = absolute path picked via the native dialog (Tauri);
      // `File` = browser <input type=file> fallback.
      if (typeof file !== 'string' && !file.type.startsWith('image/')) {
        notify('Unsupported file', 'Please choose an image file (PNG, JPG, WebP, etc.).', 'error');
        return;
      }
      try {
        const previousId = store.settings.backgroundImageId;
        const meta =
          typeof file === 'string'
            ? await saveNoteMediaFromPath(file, 'image')
            : await saveNoteMedia(file, 'image');
        handleUpdateSettings({
          backgroundImageId: meta.id,
          backgroundPresetId: undefined,
          backgroundBlur: store.settings.backgroundBlur ?? 24,
        });
        if (previousId) {
          deleteNoteMedia(previousId).catch(() => {});
        }
        notify('Background updated', 'Applied blurred cover backdrop across Veyn.', 'success');
      } catch (err) {
        notify('Could not set background', fsErrorMessage(err), 'error');
      }
    },
    [store.settings.backgroundImageId, store.settings.backgroundBlur, handleUpdateSettings, notify]
  );

  const handleSelectBackgroundPreset = useCallback(
    (presetId: string) => {
      const url = getWallpaperPresetUrl(presetId);
      if (!url) return;
      const previousId = store.settings.backgroundImageId;
      handleUpdateSettings({
        backgroundPresetId: presetId,
        backgroundImageId: undefined,
        backgroundBlur: store.settings.backgroundBlur ?? 24,
      });
      setBackgroundImageUrl(url);
      if (previousId) {
        deleteNoteMedia(previousId).catch(() => {});
      }
      notify('Background updated', 'Applied curated wallpaper across Veyn.', 'success');
    },
    [store.settings.backgroundImageId, store.settings.backgroundBlur, handleUpdateSettings, notify]
  );

  const handleRemoveBackgroundImage = useCallback(() => {
    const previousId = store.settings.backgroundImageId;
    handleUpdateSettings({ backgroundImageId: undefined, backgroundPresetId: undefined });
    setBackgroundImageUrl(null);
    if (previousId) {
      deleteNoteMedia(previousId).catch(() => {});
    }
    notify('Background removed', 'Returned to the default solid canvas.', 'info');
  }, [store.settings.backgroundImageId, handleUpdateSettings, notify]);

  const handleInstallUpdate = useCallback(async () => {
    if (!availableUpdate) return;
    setInstallingUpdate(true);
    try {
      await installAppUpdate(availableUpdate);
      notify('Update installed', `Veyn ${availableUpdate.version} is ready to restart.`, 'success');
      setAvailableUpdate(null);
      setUpdateBannerDismissed(true);
    } catch (err) {
      notify(
        'Update failed',
        err instanceof Error ? err.message : 'Could not install update.',
        'error'
      );
    } finally {
      setInstallingUpdate(false);
    }
  }, [availableUpdate, notify]);

  const handleRequestExportArchive = useCallback(() => {
    setPinError(null);
    setPinModal({ mode: 'export' });
  }, []);

  const handleSelectImportArchive = useCallback(
    async (file: File | null) => {
      if (isDesktopRuntime) {
        // Native picker → Rust decrypts the file directly; no need to
        // slurp a potentially-large archive into the webview.
        const path = await pickFileDialog().catch(() => null);
        if (!path) return;
        setPinError(null);
        setPinModal({
          mode: 'import',
          fileName: path.split('/').pop() ?? 'Workspace.veyn',
          filePath: path,
        });
        return;
      }
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        if (!hasAvenMagic(buffer)) {
          notify(
            'Invalid archive',
            'Please select a valid PIN-protected Veyn archive (.veyn).',
            'error'
          );
          return;
        }
        setPinError(null);
        setPinModal({ mode: 'import', fileName: file.name, buffer });
      } catch {
        notify('Import failed', 'Could not read the selected file.', 'error');
      }
    },
    [isDesktopRuntime, notify]
  );

  const handlePinModalSubmit = useCallback(
    async (pin: string) => {
      if (!pinModal) return;
      setPinBusy(true);
      setPinError(null);
      try {
        if (pinModal.mode === 'export') {
          if (isDesktopRuntime) {
            const result = await exportWorkspaceArchiveRust(pin);
            if (result.cancelled) {
              setPinModal(null);
              return;
            }
            setPinModal(null);
            notify(
              'Workspace.veyn exported',
              result.removedDirsCount > 0
                ? `Encrypted with your 4-digit code. Excluded ${result.removedDirsCount} build folder(s) (${formatBytes(result.reclaimedBytes)}); kept .git.`
                : 'Compressed and encrypted with your 4-digit code.',
              'success'
            );
            return;
          }
          const result = await exportWorkspaceArchive(store, pin);
          triggerBlobDownload(result.blob, result.fileName);
          setPinModal(null);
          notify(
            'Workspace.veyn exported',
            result.removedDirsCount > 0
              ? `Encrypted with your 4-digit code. Excluded ${result.removedDirsCount} build folder(s) (${formatBytes(result.reclaimedBytes)}); kept .git.`
              : 'Compressed and encrypted with your 4-digit code.',
            'success'
          );
        } else if (isDesktopRuntime && pinModal.filePath) {
          // Drop any pending debounced save of the OLD state first —
          // it must not land after the archive commit.
          cancelPendingSave();
          const imported = await importWorkspaceArchiveRust(pinModal.filePath, pin);
          const fresh = await loadStoreAsync();
          setStore(fresh);
          setActiveProjectId(null);
          setSection('home');
          setPinModal(null);
          notify(
            'Workspace restored',
            `Loaded ${imported.projectCount} project(s), ${imported.draftCount} draft(s) and ${imported.mediaCount} media file(s).`,
            'success'
          );
        } else if (pinModal.buffer) {
          const imported = await decryptWorkspaceArchive(pinModal.buffer, pin);
          let nextSettings = { ...imported.state.settings };
          if (imported.backgroundImageFile) {
            try {
              const savedBg = await saveNoteMedia(imported.backgroundImageFile, 'image');
              nextSettings = { ...nextSettings, backgroundImageId: savedBg.id };
            } catch {
              nextSettings = { ...nextSettings, backgroundImageId: undefined };
            }
          }
          setStore({
            ...imported.state,
            settings: nextSettings,
          });
          setActiveProjectId(null);
          setSection('home');
          setPinModal(null);
          notify(
            'Workspace restored',
            `Loaded ${imported.state.projects.length} project(s) and ${imported.state.drafts?.length ?? 0} draft(s).`,
            'success'
          );
        }
      } catch (err) {
        // Tauri rejections arrive as { code, message } (AvenError);
        // browser path throws InvalidPinError. Both surface inline in
        // the PIN modal so the user can retry or cancel.
        const e = err as { code?: string; message?: string };
        setPinError(e?.message ?? (err instanceof Error ? err.message : 'Operation failed.'));
      } finally {
        setPinBusy(false);
      }
    },
    [pinModal, store, notify]
  );

  const sidebarNode = (
    <Sidebar
      activeSection={section}
      activeProject={activeProject}
      activeWorkspaceTab={workspaceTab}
      collapsed={store.sidebarCollapsed}
      onSelectSection={handleSelectSection}
      onChangeWorkspaceTab={setWorkspaceTab}
      onBackToLibrary={() => setActiveProjectId(null)}
      onOpenSearch={() => setShowPalette(true)}
    />
  );

  const shellEntranceClass = !shellRevealed
    ? 'aven-shell-hidden'
    : showLaunch
      ? 'aven-shell-enter'
      : 'aven-shell-ready';

  const bgBlurPx = store.settings.backgroundBlur ?? 24;

  return (
    <div className="veyn-window-frame h-full w-full">
      {backgroundImageUrl && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[var(--bg-canvas)]"
        >
          <img
            src={backgroundImageUrl}
            alt=""
            style={{ filter: `blur(${bgBlurPx}px)` }}
            className="w-full h-full object-cover scale-[1.16]"
          />
          <div className="absolute inset-0 bg-[#ECEFF2]/58 dark:bg-[#0D1014]/64" />
        </div>
      )}

      <div
        className={`relative z-10 h-full w-full flex flex-col text-[var(--text-primary)] overflow-hidden ${
          backgroundImageUrl ? 'aven-has-bg bg-transparent' : 'bg-[var(--bg-canvas)]'
        } ${shellEntranceClass}`}
      >
        {/* Frameless Tauri Window Bar + Top-Right Window Controls */}
        <div className="aven-stage-bar shrink-0">
          <WindowBar
            activeProject={activeProject}
            latestProject={latestProject}
            defaultEditor={defaultEditor}
            onGoHome={() => handleSelectSection('home')}
            onOpenProject={(id) => handleOpenProject(id, 'overview')}
            onOpenEditor={(id) => handleOpenEditor(id)}
            onOpenMobileMenu={() => setMobileNavOpen(true)}
            onWindowAction={handleWindowAction}
            maximized={windowMaximized}
          />
        </div>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Desktop adaptive floating circle rail */}
          <div className="hidden md:flex h-full aven-stage-rail">{sidebarNode}</div>

          {/* Mobile drawer sidebar */}
          {mobileNavOpen && (
            <div className="fixed inset-0 z-40 flex md:hidden animate-fade-in">
              <div className="fixed inset-0 bg-black/45" onClick={() => setMobileNavOpen(false)} />
              <div className="relative z-50 h-full bg-[var(--bg-canvas)] border-r border-[var(--border-hairline)] shadow-[var(--shadow-overlay)]">{sidebarNode}</div>
            </div>
          )}

          {/* Main viewport */}
          <main className="flex-1 min-w-0 min-h-0 overflow-y-auto aven-stage-main">
          <div key={activeProject ? `ws-${activeProject.id}` : `lib-${section}`} className={activeProject ? 'h-full aven-panel-in' : 'aven-panel-in'}>
          {activeProject ? (
            <ProjectWorkspace
              project={activeProject}
              activeTab={workspaceTab}
              allProjects={store.projects}
              activities={store.activities}
              editors={store.settings.editors}
              defaultEditorId={store.settings.defaultEditorId}
              preferredShell={store.settings.preferredShell}
              ignoredDirs={store.settings.ignoredDirs}
              restoreTerminalSessions={store.settings.restoreTerminalSessions}
              confirmBeforeFileDelete={store.settings.confirmBeforeFileDelete}
              onChangeTab={setWorkspaceTab}
              onOpenProject={(id) => handleOpenProject(id, 'overview')}
              onOpenEditor={(editorId, filePath) => handleOpenEditor(activeProject.id, editorId, filePath)}
              onToggleFavorite={() => handleToggleFavorite(activeProject.id)}
              onUpdateProject={(patch) => updateProject(activeProject.id, (p) => ({ ...p, ...patch }))}
              onEditProject={() => setEditingProject(activeProject)}
              onToggleArchive={() => handleToggleArchive(activeProject.id)}
              onUnregister={() => setUnregisterTarget(activeProject)}
              onDeleteFiles={() => setDeleteFilesTarget(activeProject)}
              onCopyPath={handleCopyText}
              onLoadFileContent={(path) => handleLoadFileContent(activeProject.id, path)}
              onCreateEntry={async (parentPath, name, type) => {
                if (isDesktopRuntime) {
                  const rel = parentPath ? `${parentPath}/${name}` : name;
                  try {
                    await createProjectEntry(activeProject.path, rel, type);
                    await refreshProjectTree(activeProject.id);
                    logActivity({
                      projectId: activeProject.id,
                      projectName: activeProject.name,
                      category: 'file',
                      action: type === 'folder' ? 'created folder' : 'created',
                      target: rel,
                    });
                    notify(type === 'folder' ? 'Folder created' : 'File created', rel, 'success');
                  } catch (err) {
                    notify('Could not create entry', fsErrorMessage(err), 'error');
                  }
                  return;
                }
                const path = parentPath ? `${parentPath}/${name}` : name;
                const now = new Date().toISOString();
                const node: FileNode =
                  type === 'folder'
                    ? { id: makeId('dir'), name, type: 'folder', path, size: 0, updatedAt: now, children: [] }
                    : {
                        id: makeId('file'),
                        name,
                        type: 'file',
                        path,
                        content: '',
                        size: 0,
                        updatedAt: now,
                      };
                mutateProjectFiles(
                  activeProject.id,
                  (files) => insertNode(files, parentPath, node),
                  type === 'folder' ? 'created folder' : 'created',
                  path
                );
              }}
              onSaveFile={async (filePath, content) => {
                if (isDesktopRuntime) {
                  try {
                    await writeProjectFile(activeProject.path, filePath, content);
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      files: updateFileContent(p.files, filePath, content),
                    }));
                    logActivity({
                      projectId: activeProject.id,
                      projectName: activeProject.name,
                      category: 'file',
                      action: 'modified',
                      target: filePath,
                    });
                    notify('File saved', filePath, 'success');
                    void refreshGitState(activeProject.id);
                  } catch (err) {
                    notify('Save failed', fsErrorMessage(err), 'error');
                  }
                  return;
                }
                mutateProjectFiles(
                  activeProject.id,
                  (files) => updateFileContent(files, filePath, content),
                  'modified',
                  filePath
                );
                notify('File saved', filePath, 'success');
              }}
              onRenameEntry={async (targetPath, newName) => {
                if (isDesktopRuntime) {
                  try {
                    await renameProjectEntry(activeProject.path, targetPath, newName);
                    await refreshProjectTree(activeProject.id);
                    void refreshGitState(activeProject.id);
                    logActivity({
                      projectId: activeProject.id,
                      projectName: activeProject.name,
                      category: 'file',
                      action: 'renamed',
                      target: `${targetPath} → ${newName}`,
                    });
                  } catch (err) {
                    notify('Rename failed', fsErrorMessage(err), 'error');
                  }
                  return;
                }
                mutateProjectFiles(
                  activeProject.id,
                  (files) => renameNode(files, targetPath, newName),
                  'renamed',
                  `${targetPath} → ${newName}`
                );
              }}
              onDeleteEntry={async (targetPath) => {
                if (isDesktopRuntime) {
                  try {
                    await deleteProjectEntry(activeProject.path, targetPath, true);
                    await refreshProjectTree(activeProject.id);
                    void refreshGitState(activeProject.id);
                    logActivity({
                      projectId: activeProject.id,
                      projectName: activeProject.name,
                      category: 'file',
                      action: 'deleted',
                      target: targetPath,
                    });
                  } catch (err) {
                    notify('Delete failed', fsErrorMessage(err), 'error');
                  }
                  return;
                }
                mutateProjectFiles(
                  activeProject.id,
                  (files) => deleteNode(files, targetPath),
                  'deleted',
                  targetPath
                );
              }}
              onSimulateExternalEdit={async () => {
                if (isDesktopRuntime) {
                  await refreshProjectTree(activeProject.id);
                  notify('File tree refreshed', 'Rescanned the project directory.', 'info');
                  return;
                }
                if (!store.settings.monitorExternalChanges) {
                  notify('Monitoring disabled', 'Enable external monitoring in Settings → Files.', 'warning');
                  return;
                }
                const target = activeProject.files.find((f) => f.type === 'file');
                const noteLine = `\n// External change detected at ${new Date().toLocaleTimeString()}\n`;
                if (target) {
                  mutateProjectFiles(
                    activeProject.id,
                    (files) => updateFileContent(files, target.path, (target.content ?? '') + noteLine),
                    'modified',
                    target.path,
                    'Filesystem change detected'
                  );
                  notify('External file change detected', target.path, 'info');
                } else {
                  const newPath = 'notes.txt';
                  const now = new Date().toISOString();
                  mutateProjectFiles(
                    activeProject.id,
                    (files) =>
                      insertNode(files, '', {
                        id: makeId('file'),
                        name: newPath,
                        type: 'file',
                        path: newPath,
                        content: noteLine.trim(),
                        size: noteLine.length,
                        updatedAt: now,
                      }),
                    'created',
                    newPath,
                    'Filesystem change detected'
                  );
                  notify('External file change detected', newPath, 'info');
                }
              }}
              onRevealInSystem={(relPath) => {
                if (isDesktopRuntime) {
                  void revealInFileManager(
                    joinOsPath(activeProject.path, relPath, effectiveOs)
                  ).catch((err) => notify('Reveal failed', fsErrorMessage(err), 'error'));
                  return;
                }
                notify('Reveal in file manager', `${activeProject.path}/${relPath}`, 'info');
              }}
              onAddTask={(task: ProjectTask) => {
                updateProject(activeProject.id, (p) => ({ ...p, tasks: [task, ...p.tasks] }));
                logActivity({
                  projectId: activeProject.id,
                  projectName: activeProject.name,
                  category: 'task',
                  action: 'added task',
                  target: task.title,
                });
              }}
              onUpdateTask={(taskId, patch) => {
                const task = activeProject.tasks.find((t) => t.id === taskId);
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  tasks: p.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
                }));
                if (patch.status === 'done' && task) {
                  logActivity({
                    projectId: activeProject.id,
                    projectName: activeProject.name,
                    category: 'task',
                    action: 'completed',
                    target: task.title,
                  });
                }
              }}
              onDeleteTask={(taskId) => {
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  tasks: p.tasks.filter((t) => t.id !== taskId),
                }));
              }}
              onReorderTasks={(nextTasks, movedTask, newStatus) => {
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  tasks: nextTasks,
                }));
                if (movedTask && newStatus === 'done') {
                  logActivity({
                    projectId: activeProject.id,
                    projectName: activeProject.name,
                    category: 'task',
                    action: 'completed',
                    target: movedTask.title,
                  });
                }
              }}
              onAddNote={(note: ProjectNote) => {
                updateProject(activeProject.id, (p) => ({ ...p, notes: [note, ...p.notes] }));
                logActivity({
                  projectId: activeProject.id,
                  projectName: activeProject.name,
                  category: 'note',
                  action: 'created note',
                  target: note.title,
                });
              }}
              onUpdateNote={(noteId, patch) => {
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  notes: p.notes.map((n) => (n.id === noteId ? { ...n, ...patch } : n)),
                }));
              }}
              onDeleteNote={(noteId) => {
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  notes: p.notes.filter((n) => n.id !== noteId),
                }));
              }}
              onGitInit={async () => {
                if (isDesktopRuntime && activeProject.path) {
                  const res = await runGitOp(activeProject.id, () => gitInit(activeProject.path));
                  if (res) {
                    logActivity({
                      projectId: activeProject.id,
                      projectName: activeProject.name,
                      category: 'git',
                      action: 'initialized repository',
                      target: res.branch || 'main',
                    });
                    notify('Git initialized', `${activeProject.name} on branch ${res.branch || 'main'}`, 'success');
                  }
                  return;
                }
                updateProject(activeProject.id, (p) => {
                  const snapshot: Record<string, string> = {};
                  const changes = reconcileGitChanges(p.files, snapshot, []);
                  return {
                    ...p,
                    git: {
                      initialized: true,
                      branch: 'main',
                      branches: ['main'],
                      changes,
                      commits: [],
                      lastCommittedSnapshot: snapshot,
                    },
                  };
                });
                logActivity({
                  projectId: activeProject.id,
                  projectName: activeProject.name,
                  category: 'git',
                  action: 'initialized repository',
                  target: 'main',
                });
                notify('Git initialized', `${activeProject.name} on branch main`, 'success');
              }}
              onGitToggleStage={(path, staged) => {
                if (isDesktopRuntime && activeProject.path) {
                  void runGitOp(activeProject.id, () =>
                    staged ? gitUnstage(activeProject.path, [path]) : gitStage(activeProject.path, [path])
                  );
                  return;
                }
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  git: {
                    ...p.git,
                    changes: p.git.changes.map((c) => (c.path === path ? { ...c, staged: !c.staged } : c)),
                  },
                }));
              }}
              onGitStageAll={() => {
                if (isDesktopRuntime && activeProject.path) {
                  void runGitOp(activeProject.id, () => gitStageAll(activeProject.path));
                  return;
                }
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  git: { ...p.git, changes: p.git.changes.map((c) => ({ ...c, staged: true })) },
                }));
              }}
              onGitUnstageAll={() => {
                if (isDesktopRuntime && activeProject.path) {
                  void runGitOp(activeProject.id, () => gitUnstageAll(activeProject.path));
                  return;
                }
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  git: { ...p.git, changes: p.git.changes.map((c) => ({ ...c, staged: false })) },
                }));
              }}
              onGitCommit={async (message) => {
                if (isDesktopRuntime && activeProject.path) {
                  const res = await runGitOp(activeProject.id, () =>
                    gitCommit(activeProject.path, message)
                  );
                  if (res) {
                    const head = res.commits[0];
                    logActivity({
                      projectId: activeProject.id,
                      projectName: activeProject.name,
                      category: 'git',
                      action: 'committed',
                      target: head?.hash ?? '',
                      detail: message,
                    });
                    notify(
                      'Commit created',
                      `${(head?.hash ?? '').slice(0, 7)} · ${message}`,
                      'success'
                    );
                  }
                  return;
                }
                const staged = activeProject.git.changes.filter((c) => c.staged);
                if (staged.length === 0) return;
                const hash = Math.random().toString(16).slice(2, 9);
                const now = new Date().toISOString();
                updateProject(activeProject.id, (p) => {
                  const nextSnap = { ...p.git.lastCommittedSnapshot };
                  const currentMap = flattenFileMap(p.files);
                  const stagedChanges = p.git.changes.filter((c) => c.staged);
                  const commitFiles = stagedChanges.map((chg) => {
                    const prev = chg.previousContent ?? nextSnap[chg.path] ?? '';
                    const cur = chg.status === 'deleted' ? '' : (currentMap[chg.path] ?? chg.currentContent ?? '');
                    return {
                      path: chg.path,
                      status: chg.status,
                      previousContent: prev,
                      currentContent: cur,
                    };
                  });
                  for (const chg of stagedChanges) {
                    if (chg.status === 'deleted') delete nextSnap[chg.path];
                    else nextSnap[chg.path] = currentMap[chg.path] ?? '';
                  }
                  const remaining = reconcileGitChanges(p.files, nextSnap, []);
                  return {
                    ...p,
                    git: {
                      ...p.git,
                      changes: remaining,
                      lastCommittedSnapshot: nextSnap,
                      commits: [
                        {
                          hash,
                          message,
                          author: store.settings.userName || 'You',
                          createdAt: now,
                          filesChanged: stagedChanges.length,
                          files: commitFiles,
                        },
                        ...p.git.commits,
                      ],
                    },
                  };
                });
                logActivity({
                  projectId: activeProject.id,
                  projectName: activeProject.name,
                  category: 'git',
                  action: 'committed',
                  target: hash,
                  detail: message,
                });
                notify('Commit created', `${hash} · ${message}`, 'success');
              }}
              onGitSwitchBranch={(branch) => {
                if (isDesktopRuntime && activeProject.path) {
                  void runGitOp(activeProject.id, () => gitSwitchBranch(activeProject.path, branch)).then(
                    (res) => {
                      if (res) notify('Switched branch', res.branch || branch, 'info');
                    }
                  );
                  return;
                }
                updateProject(activeProject.id, (p) => ({ ...p, git: { ...p.git, branch } }));
                notify('Switched branch', branch, 'info');
              }}
              onGitCreateBranch={(name) => {
                if (isDesktopRuntime && activeProject.path) {
                  void runGitOp(activeProject.id, () => gitCreateBranch(activeProject.path, name)).then(
                    (res) => {
                      if (res) {
                        logActivity({
                          projectId: activeProject.id,
                          projectName: activeProject.name,
                          category: 'git',
                          action: 'created branch',
                          target: name,
                        });
                        notify('Branch created', res.branch || name, 'success');
                      }
                    }
                  );
                  return;
                }
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  git: {
                    ...p.git,
                    branch: name,
                    branches: p.git.branches.includes(name) ? p.git.branches : [...p.git.branches, name],
                  },
                }));
                logActivity({
                  projectId: activeProject.id,
                  projectName: activeProject.name,
                  category: 'git',
                  action: 'created branch',
                  target: name,
                });
                notify('Branch created', name, 'success');
              }}
            />
          ) : section === 'home' ? (
            <HomeView
              projects={store.projects}
              activities={store.activities}
              defaultEditor={defaultEditor}
              onOpenProject={(id) => handleOpenProject(id, 'overview')}
              onOpenEditor={(id) => handleOpenEditor(id)}
              onToggleFavorite={handleToggleFavorite}
              onCreateProject={() => setShowCreateModal(true)}
              onImportProject={() => setShowImportModal(true)}
              onOpenSearch={() => setShowPalette(true)}
              onViewAllProjects={() => handleSelectSection('projects')}
              onOpenProjectActivity={(id) => handleOpenProject(id, 'activity')}
            />
          ) : section === 'projects' ? (
            <ProjectsView
              projects={store.projects}
              ignoredDirs={store.settings.ignoredDirs}
              defaultEditor={defaultEditor}
              onOpenProject={(id) => handleOpenProject(id, 'overview')}
              onOpenEditor={(id) => handleOpenEditor(id)}
              onToggleFavorite={handleToggleFavorite}
              onEditProject={setEditingProject}
              onToggleArchive={handleToggleArchive}
              onUnregisterProject={setUnregisterTarget}
              onDeleteProjectFiles={setDeleteFilesTarget}
              onCreateProject={() => setShowCreateModal(true)}
              onImportProject={() => setShowImportModal(true)}
            />
          ) : section === 'drafts' ? (
            <DraftsView
              drafts={store.drafts}
              projects={store.projects}
              onCreateDraft={() => {
                setEditingDraft(null);
                setDraftEditorOpen(true);
              }}
              onImportDraft={() => setShowDraftImport(true)}
              onOpenAiPrompt={() => setShowAiPrompt(true)}
              onEditDraft={(draft) => {
                setEditingDraft(draft);
                setDraftEditorOpen(true);
              }}
              onExportDraft={(draft) => handleExportDraftData(draft.data)}
              onGenerateDraft={(draft) => setGeneratingDraft(draft)}
              onDeleteDraft={(draft) => setDeleteDraftTarget(draft)}
              onOpenProject={(id) => handleOpenProject(id, 'overview')}
            />
          ) : section === 'tasks' ? (
            <GlobalTasksView
              projects={store.projects}
              onOpenProject={(id) => handleOpenProject(id, 'tasks')}
              onAddTask={(projectId, task) => {
                const proj = store.projects.find((p) => p.id === projectId);
                if (!proj) return;
                updateProject(projectId, (p) => ({ ...p, tasks: [task, ...p.tasks] }));
                logActivity({
                  projectId,
                  projectName: proj.name,
                  category: 'task',
                  action: 'added task',
                  target: task.title,
                });
              }}
              onUpdateTask={(projectId, taskId, patch) => {
                const proj = store.projects.find((p) => p.id === projectId);
                const task = proj?.tasks.find((t) => t.id === taskId);
                updateProject(projectId, (p) => ({
                  ...p,
                  tasks: p.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
                }));
                if (patch.status === 'done' && proj && task && task.status !== 'done') {
                  logActivity({
                    projectId,
                    projectName: proj.name,
                    category: 'task',
                    action: 'completed',
                    target: task.title,
                  });
                }
              }}
              onDeleteTask={(projectId, taskId) => {
                updateProject(projectId, (p) => ({
                  ...p,
                  tasks: p.tasks.filter((t) => t.id !== taskId),
                }));
              }}
            />
          ) : (
            <SettingsView
              settings={store.settings}
              backgroundImageUrl={backgroundImageUrl}
              availableUpdate={availableUpdate}
              installingUpdate={installingUpdate}
              onUpdateSettings={handleUpdateSettings}
              onSetBackgroundImage={handleSetBackgroundImage}
              onSelectBackgroundPreset={handleSelectBackgroundPreset}
              onRemoveBackgroundImage={handleRemoveBackgroundImage}
              onInstallUpdate={handleInstallUpdate}
              onRequestExportArchive={handleRequestExportArchive}
              onSelectImportArchive={handleSelectImportArchive}
              onResetWorkspace={() => setShowResetConfirm(true)}
              onReplayLaunch={() => {
                setShellRevealed(false);
                setLaunchRunId((n) => n + 1);
                setShowLaunch(true);
              }}
            />
          )}
          </div>
        </main>
      </div>

      {/* Modals & Palettes */}
      <CreateProjectModal
        open={showCreateModal}
        defaultProjectDir={store.settings.defaultProjectDir}
        effectiveOs={effectiveOs}
        ignoredDirs={store.settings.ignoredDirs}
        onClose={() => setShowCreateModal(false)}
        onCreate={handleCreateProject}
      />

      <ImportProjectModal
        open={showImportModal}
        defaultProjectDir={store.settings.defaultProjectDir}
        effectiveOs={effectiveOs}
        userName={store.settings.userName}
        ignoredDirs={store.settings.ignoredDirs}
        onClose={() => setShowImportModal(false)}
        onImport={handleImportProject}
      />

      <EditProjectModal
        project={editingProject}
        editors={store.settings.editors}
        onClose={() => setEditingProject(null)}
        onSave={(id, patch) => {
          updateProject(id, (p) => ({ ...p, ...patch }));
          notify('Project updated', patch.name, 'success');
        }}
      />

      <DraftEditorModal
        open={draftEditorOpen}
        draft={editingDraft}
        onClose={() => setDraftEditorOpen(false)}
        onSave={handleSaveDraft}
        onExport={handleExportDraftData}
      />

      <DraftImportModal
        open={showDraftImport}
        onClose={() => setShowDraftImport(false)}
        onImport={handleImportDraft}
      />

      <AiPromptModal
        open={showAiPrompt}
        onClose={() => setShowAiPrompt(false)}
        onOpenImport={() => setShowDraftImport(true)}
      />

      <GenerateProjectModal
        open={Boolean(generatingDraft)}
        draft={generatingDraft}
        existingProjects={store.projects}
        defaultProjectDir={store.settings.defaultProjectDir}
        effectiveOs={effectiveOs}
        ignoredDirs={store.settings.ignoredDirs}
        onClose={() => setGeneratingDraft(null)}
        onGenerated={handleProjectGenerated}
        onGenerationFailed={handleGenerationFailed}
        onOpenProject={(id) => handleOpenProject(id, 'overview')}
        onOpenEditor={(id) => handleOpenEditor(id)}
        onOpenTerminal={(id) => handleOpenProject(id, 'terminal')}
        onRevealFolder={(path) => notify('Reveal in file manager', path, 'info')}
      />

      <CommandPalette
        open={showPalette}
        projects={store.projects}
        ignoredDirs={store.settings.ignoredDirs}
        activeProjectId={activeProjectId}
        onClose={() => setShowPalette(false)}
        onNavigateLibrary={handleSelectSection}
        onOpenProject={handleOpenProject}
        onCreateProject={() => setShowCreateModal(true)}
        onCreateDraft={() => {
          setEditingDraft(null);
          setDraftEditorOpen(true);
        }}
        onImportProject={() => setShowImportModal(true)}
        onToggleTheme={handleToggleTheme}
        onOpenEditor={(id) => handleOpenEditor(id)}
      />

      {/* Delete draft confirmation */}
      <ConfirmDialog
        open={Boolean(deleteDraftTarget)}
        title="Delete draft?"
        description={`"${deleteDraftTarget?.data.project.name || 'Untitled Draft'}" will be removed from Drafts. Any project already generated from it remains untouched.`}
        confirmLabel="Delete Draft"
        destructive
        onCancel={() => setDeleteDraftTarget(null)}
        onConfirm={() => {
          if (deleteDraftTarget) {
            setStore((prev) => ({
              ...prev,
              drafts: prev.drafts.filter((d) => d.id !== deleteDraftTarget.id),
            }));
            notify('Draft deleted', deleteDraftTarget.data.project.name || 'Untitled Draft');
          }
          setDeleteDraftTarget(null);
        }}
      />

      {/* Remove from Veyn (non-destructive) */}
      <ConfirmDialog
        open={Boolean(unregisterTarget)}
        title="Remove project from Veyn?"
        description={`"${unregisterTarget?.name ?? ''}" will be unregistered from your library. Its actual folder at ${unregisterTarget?.path ?? ''} will NOT be deleted.`}
        confirmLabel="Remove from Veyn"
        onCancel={() => setUnregisterTarget(null)}
        onConfirm={() => {
          if (unregisterTarget) {
            setStore((prev) => ({
              ...prev,
              projects: prev.projects.filter((p) => p.id !== unregisterTarget.id),
            }));
            if (activeProjectId === unregisterTarget.id) setActiveProjectId(null);
            notify('Removed from Veyn', `${unregisterTarget.name} folder kept on disk`);
          }
          setUnregisterTarget(null);
        }}
      />

      {/* Permanent deletion with explicit typed confirmation */}
      <ConfirmDialog
        open={Boolean(deleteFilesTarget)}
        title="Delete project files?"
        description={`This permanently removes "${deleteFilesTarget?.name ?? ''}" and all of its files from ${deleteFilesTarget?.path ?? ''}. This action cannot be undone.`}
        confirmLabel="Delete Permanently"
        destructive
        requireTypedText={deleteFilesTarget?.slug}
        typedLabel={`Type "${deleteFilesTarget?.slug ?? ''}" to confirm deletion`}
        onCancel={() => setDeleteFilesTarget(null)}
        onConfirm={() => {
          if (deleteFilesTarget) {
            if (isDesktopRuntime) {
              void deleteAbsolutePath(deleteFilesTarget.path).catch((err) =>
                notify('Could not delete files', fsErrorMessage(err), 'error')
              );
            }
            setStore((prev) => ({
              ...prev,
              projects: prev.projects.filter((p) => p.id !== deleteFilesTarget.id),
              activities: prev.activities.filter((a) => a.projectId !== deleteFilesTarget.id),
            }));
            if (activeProjectId === deleteFilesTarget.id) setActiveProjectId(null);
            notify('Project deleted', deleteFilesTarget.name, 'warning');
          }
          setDeleteFilesTarget(null);
        }}
      />

      {/* Archive project confirmation with OS path & build artifact summary */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive project?"
        description={(() => {
          if (!archiveTarget) return '';
          if (isDesktopRuntime) {
            if (!archivePreview) {
              return `Calculating what will be pruned for "${archiveTarget.name}"…`;
            }
            const cleanNote =
              archivePreview.prunedDirs.length > 0
                ? ` Before moving, ${archivePreview.prunedDirs.length} build/dependency folder(s) (${formatBytes(archivePreview.totalBytes)}) will be removed.`
                : ' Build folders such as node_modules, dist, build, .next, and target are stripped before moving.';
            return `"${archiveTarget.name}" will move to ${archivePreview.destination}.${cleanNote} Your .git history stays intact so restoring brings everything back.`;
          }
          const dest = getArchivedProjectPath(
            archiveTarget.slug,
            effectiveOs,
            store.settings.userName
          );
          const { removedDirs, reclaimedBytes } = pruneBuildArtifacts(
            archiveTarget.files,
            store.settings.ignoredDirs
          );
          const cleanNote =
            removedDirs.length > 0
              ? ` Before moving, ${removedDirs.length} build/dependency folder(s) (${formatBytes(reclaimedBytes)}) will be removed.`
              : ' Build folders such as node_modules, dist, build, .next, and target are stripped before moving.';
          return `"${archiveTarget.name}" will move to ${dest}.${cleanNote} Your .git history stays intact so restoring brings everything back.`;
        })()}
        confirmLabel="Archive Project"
        onCancel={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
      />

      {/* Reset workspace data confirmation */}
      <ConfirmDialog
        open={showResetConfirm}
        title="Reset everything to zero?"
        description="This permanently deletes all projects, drafts, tasks, notes, stored media, background image, and settings, leaving a completely fresh empty workspace."
        confirmLabel="Reset Everything"
        destructive
        onCancel={() => setShowResetConfirm(false)}
        onConfirm={() => {
          clearAllNoteMedia().catch(() => {});
          const fresh = resetStore();
          setStore(fresh);
          setBackgroundImageUrl(null);
          setActiveProjectId(null);
          setSection('home');
          setShowResetConfirm(false);
          notify('Workspace reset', 'Started with a fresh empty workspace.', 'info');
        }}
      />

      <WorkspacePinModal
        open={Boolean(pinModal)}
        mode={pinModal?.mode ?? 'export'}
        fileName={pinModal?.fileName}
        projectCount={store.projects.length}
        draftCount={store.drafts.length}
        busy={pinBusy}
        error={pinError}
        onClose={() => {
          if (!pinBusy) {
            setPinModal(null);
            setPinError(null);
          }
        }}
        onSubmit={handlePinModalSubmit}
      />

      {availableUpdate && !updateBannerDismissed && !showLaunch && (
        <UpdateBanner
          update={availableUpdate}
          installing={installingUpdate}
          onInstall={handleInstallUpdate}
          onDismiss={() => setUpdateBannerDismissed(true)}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>

      {showLaunch && (
        <LaunchReveal
          key={launchRunId}
          onRevealStart={() => setShellRevealed(true)}
          onComplete={() => setShowLaunch(false)}
        />
      )}
    </div>
  );
}
