import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  FilePlus2,
  FolderPlus,
  MinusSquare,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { EditorConfig, FileNode, GitChange, Project } from '../../types/aven';
import {
  findNodeByPath,
  flattenFiles,
  formatBytes,
  formatRelativeTime,
} from '../../services/storage';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { CodeEditor } from './CodeEditor';
import { FileExtBadge, SemanticFolderIcon } from './FileTreeIcons';
import { isTauriRuntime } from '../../services/tauriBridge';
import { fsErrorMessage } from '../../services/fsBridge';

interface WorkspaceFilesProps {
  project: Project;
  ignoredDirs: string[];
  confirmBeforeDelete: boolean;
  activeEditor: EditorConfig;
  onCreateEntry: (parentPath: string, name: string, type: 'file' | 'folder') => void;
  onSaveFile: (path: string, content: string) => void;
  onRenameEntry: (path: string, newName: string) => void;
  onDeleteEntry: (path: string) => void;
  onSimulateExternalEdit: () => void;
  onRevealInSystem: (path: string) => void;
  onLoadFileContent?: (path: string) => Promise<void>;
  onOpenFileInEditor: (path: string) => void;
}

export function WorkspaceFiles({
  project,
  ignoredDirs,
  confirmBeforeDelete,
  activeEditor,
  onCreateEntry,
  onSaveFile,
  onRenameEntry,
  onDeleteEntry,
  onSimulateExternalEdit,
  onRevealInSystem,
  onLoadFileContent,
  onOpenFileInEditor,
}: WorkspaceFilesProps) {
  const initialFiles = useMemo(
    () => flattenFiles(project.files, ignoredDirs),
    [project.files, ignoredDirs]
  );

  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['src', 'src/components', 'app', 'docs', 'src-tauri', 'lib'])
  );
  const [openTabs, setOpenTabs] = useState<string[]>(() =>
    initialFiles.slice(0, 3).map((f) => f.path)
  );
  const [selectedPath, setSelectedPath] = useState<string>(
    () => initialFiles[0]?.path ?? ''
  );
  const [draftsByPath, setDraftsByPath] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState<{ parentPath: string; type: 'file' | 'folder' } | null>(null);
  const [createName, setCreateName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<FileNode | null>(null);
  const [contentError, setContentError] = useState<{ path: string; message: string } | null>(null);
  const loadingPathsRef = useRef(new Set<string>());

  // Filter open tabs to still-existing files (handles external deletes / project switches)
  const validTabs = useMemo(
    () => openTabs.filter((p) => findNodeByPath(project.files, p)?.type === 'file'),
    [openTabs, project.files]
  );

  // Quick lookup maps for live Git status badges in the tree
  const gitStatusByPath = useMemo(() => {
    const map = new Map<string, GitChange['status']>();
    for (const chg of project.git.changes) {
      map.set(chg.path, chg.status);
    }
    return map;
  }, [project.git.changes]);

  const dirtyFolderPrefixes = useMemo(() => {
    const set = new Set<string>();
    for (const chg of project.git.changes) {
      const parts = chg.path.split('/');
      for (let i = 1; i < parts.length; i += 1) {
        set.add(parts.slice(0, i).join('/'));
      }
    }
    return set;
  }, [project.git.changes]);

  const selectedNode = useMemo(
    () => findNodeByPath(project.files, selectedPath),
    [project.files, selectedPath]
  );

  const isFileDirty = (path: string) => {
    const draftVal = draftsByPath[path];
    if (draftVal === undefined) return false;
    const node = findNodeByPath(project.files, path);
    return node?.type === 'file' && draftVal !== (node.content ?? '');
  };

  const activeDraft =
    selectedNode?.type === 'file'
      ? (draftsByPath[selectedNode.path] ?? selectedNode.content ?? '')
      : '';
  const activeIsDirty = selectedNode?.type === 'file' && isFileDirty(selectedNode.path);

  // Tauri: file contents are metadata-only until opened — lazy-load via
  // the Rust `read_file_text` command (handles binary/oversized errors).
  const selectedPathForLoad = selectedNode?.type === 'file' ? selectedNode.path : null;
  const selectedContentLoaded = selectedNode?.type === 'file' && selectedNode.content !== undefined;
  useEffect(() => {
    if (!isTauriRuntime() || !onLoadFileContent || !selectedPathForLoad || selectedContentLoaded) return;
    if (contentError?.path === selectedPathForLoad) return;
    if (loadingPathsRef.current.has(selectedPathForLoad)) return;
    loadingPathsRef.current.add(selectedPathForLoad);
    let live = true;
    onLoadFileContent(selectedPathForLoad)
      .catch((err) => {
        if (live) setContentError({ path: selectedPathForLoad, message: fsErrorMessage(err) });
      })
      .finally(() => {
        loadingPathsRef.current.delete(selectedPathForLoad);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPathForLoad, selectedContentLoaded, contentError?.path]);

  const openFile = (path: string) => {
    setSelectedPath(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
  };

  const closeTab = (path: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== path);
      if (selectedPath === path) {
        const idx = prev.indexOf(path);
        const fallback = next[Math.min(idx, next.length - 1)] ?? '';
        setSelectedPath(fallback);
      }
      return next;
    });
    setDraftsByPath((prev) => {
      if (!(path in prev)) return prev;
      const copy = { ...prev };
      delete copy[path];
      return copy;
    });
  };

  const toggleFolder = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const selectNode = (node: FileNode) => {
    if (node.type === 'folder') {
      setSelectedPath(node.path);
      toggleFolder(node.path);
    } else {
      openFile(node.path);
    }
  };

  const saveActiveFile = () => {
    if (selectedNode?.type !== 'file') return;
    const content = draftsByPath[selectedNode.path];
    if (content === undefined || content === (selectedNode.content ?? '')) return;
    onSaveFile(selectedNode.path, content);
    setDraftsByPath((prev) => {
      const copy = { ...prev };
      delete copy[selectedNode.path];
      return copy;
    });
  };

  // Ctrl/Cmd+S saves the active file buffer (App.tsx suppresses the
  // WebView default globally; this performs the real save).
  const saveActiveFileRef = useRef(saveActiveFile);
  saveActiveFileRef.current = saveActiveFile;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveActiveFileRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeParentPath = selectedNode
    ? selectedNode.type === 'folder'
      ? selectedNode.path
      : selectedNode.path.includes('/')
        ? selectedNode.path.split('/').slice(0, -1).join('/')
        : ''
    : '';

  const startCreateIn = (parentPath: string, type: 'file' | 'folder') => {
    setCreating({ parentPath, type });
    setCreateName('');
    if (parentPath) {
      setExpanded((prev) => new Set(prev).add(parentPath));
    }
  };

  const handleConfirmCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!creating || !createName.trim()) return;
    onCreateEntry(creating.parentPath, createName.trim(), creating.type);
    if (creating.parentPath) {
      setExpanded((prev) => new Set(prev).add(creating.parentPath));
    }
    const createdPath = creating.parentPath
      ? `${creating.parentPath}/${createName.trim()}`
      : createName.trim();
    if (creating.type === 'file') {
      openFile(createdPath);
    } else {
      setSelectedPath(createdPath);
    }
    setCreating(null);
    setCreateName('');
  };

  const handleConfirmRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingPath || !renameValue.trim()) {
      setRenamingPath(null);
      return;
    }
    const oldParts = renamingPath.split('/');
    oldParts[oldParts.length - 1] = renameValue.trim();
    const newPath = oldParts.join('/');
    onRenameEntry(renamingPath, renameValue.trim());
    setOpenTabs((prev) => prev.map((p) => (p === renamingPath ? newPath : p)));
    if (selectedPath === renamingPath) setSelectedPath(newPath);
    setRenamingPath(null);
    setRenameValue('');
  };

  const requestDelete = (node: FileNode) => {
    if (confirmBeforeDelete) setDeleteTarget(node);
    else {
      onDeleteEntry(node.path);
      closeTab(node.path);
    }
  };

  const renderStatusIndicator = (node: FileNode, isOpen: boolean, onLime: boolean) => {
    if (node.type === 'file') {
      const status = gitStatusByPath.get(node.path);
      if (!status) {
        if (isFileDirty(node.path)) {
          return (
            <span
              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                onLime ? 'bg-[var(--lime-ink)]' : 'bg-amber-500'
              }`}
              title="Unsaved changes"
            />
          );
        }
        return null;
      }
      if (status === 'added') {
        return (
          <span
            className={`inline-flex items-center shrink-0 ${
              onLime ? 'text-[var(--lime-ink)]' : 'text-emerald-600 dark:text-emerald-400'
            }`}
            title="Added (uncommitted)"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
          </span>
        );
      }
      if (status === 'deleted') {
        return (
          <span
            className={`inline-flex items-center shrink-0 ${
              onLime ? 'text-[var(--lime-ink)]' : 'text-red-500'
            }`}
            title="Deleted (uncommitted)"
          >
            <XCircle className="h-3.5 w-3.5" />
          </span>
        );
      }
      return (
        <span
          className={`font-mono text-[10px] font-bold shrink-0 ${
            onLime ? 'text-[var(--lime-ink)]' : 'text-amber-600 dark:text-amber-400'
          }`}
          title="Modified (uncommitted)"
        >
          MOD
        </span>
      );
    }

    if (!isOpen && dirtyFolderPrefixes.has(node.path)) {
      return (
        <span
          className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0"
          title="Contains uncommitted changes"
        />
      );
    }

    return null;
  };

  const renderTree = (nodes: FileNode[]): React.ReactNode =>
    nodes
      .filter((node) => !(node.type === 'folder' && ignoredDirs.includes(node.name)))
      .map((node) => {
        const isOpen = expanded.has(node.path);
        const isSelected = selectedPath === node.path;
        const isActiveFile = isSelected && node.type === 'file';
        const isRenaming = renamingPath === node.path;
        const visibleChildren =
          node.children?.filter(
            (child) => !(child.type === 'folder' && ignoredDirs.includes(child.name))
          ) ?? [];

        return (
          <div key={node.path} className="group/folder">
            <div
              onClick={() => !isRenaming && selectNode(node)}
              className={`group/row flex items-center justify-between gap-2 px-2 h-8 rounded-lg cursor-pointer transition-colors ${
                isActiveFile
                  ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-semibold'
                  : isSelected
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                {node.type === 'folder' ? (
                  <>
                    <span className="w-3.5 shrink-0 flex items-center justify-center text-[var(--text-muted)]">
                      {isOpen ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                    </span>
                    <span className="w-[20px] shrink-0 flex items-center justify-center">
                      <SemanticFolderIcon folderName={node.name} isOpen={isOpen} active={isSelected} />
                    </span>
                  </>
                ) : (
                  <FileExtBadge fileName={node.name} active={isSelected} onLime={isActiveFile} />
                )}

                {isRenaming ? (
                  <form
                    onSubmit={handleConfirmRename}
                    className="flex-1 min-w-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => setRenamingPath(null)}
                      autoFocus
                      className="w-full px-2 py-0.5 text-xs font-sans rounded-md bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] focus:outline-none"
                    />
                  </form>
                ) : (
                  <span
                    className={`truncate text-xs tracking-[-0.005em] ${
                      node.type === 'folder'
                        ? 'font-medium'
                        : isActiveFile
                          ? 'font-semibold'
                          : 'font-normal'
                    }`}
                  >
                    {node.name}
                  </span>
                )}
              </div>

              {!isRenaming && (
                <div className="flex items-center gap-1 shrink-0">
                  <div className="flex items-center group-hover/row:hidden">
                    {renderStatusIndicator(node, isOpen, isActiveFile)}
                  </div>

                  <div className="hidden group-hover/row:flex items-center gap-0.5">
                    {node.type === 'folder' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startCreateIn(node.path, 'file');
                        }}
                        className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                        title={`New file in ${node.name}`}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingPath(node.path);
                        setRenameValue(node.name);
                      }}
                      className={`p-1 rounded-md ${
                        isActiveFile
                          ? 'text-[var(--lime-ink)]/70 hover:text-[var(--lime-ink)] hover:bg-[var(--lime-ink)]/10'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                      }`}
                      title="Rename"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        requestDelete(node);
                      }}
                      className={`p-1 rounded-md ${
                        isActiveFile
                          ? 'text-[var(--lime-ink)]/70 hover:text-[var(--lime-ink)] hover:bg-[var(--lime-ink)]/10'
                          : 'text-[var(--text-muted)] hover:text-red-500 hover:bg-[var(--bg-surface)]'
                      }`}
                      title="Delete"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {node.type === 'folder' && isOpen && (
              <div className="ml-[16px] pl-2 border-l border-[var(--border-hairline)] group-hover/folder:border-[var(--border-strong)] transition-colors space-y-0.5 my-0.5">
                {visibleChildren.length > 0 ? (
                  renderTree(visibleChildren)
                ) : (
                  <button
                    type="button"
                    onClick={() => startCreateIn(node.path, 'file')}
                    className="flex items-center gap-2 px-2 h-7 w-full rounded-[8px] text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                  >
                    <Plus className="h-3 w-3" />
                    <span>New file</span>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      });

  return (
    <div className="h-full flex flex-col md:flex-row min-h-0 overflow-hidden">
      {/* Left Explorer Column */}
      <div className="w-full md:w-[272px] shrink-0 flex flex-col border-b md:border-b-0 md:border-r border-[var(--border-hairline)] min-h-[200px] max-h-[40vh] md:max-h-none">
        {/* Compact Explorer Icon Toolbar (Codeic-inspired) */}
        <div className="h-11 px-3 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="h-5 w-5 rounded-md text-[#F7F9FA] text-[10px] font-bold flex items-center justify-center shrink-0 select-none"
              style={{ backgroundColor: project.accentColor || '#111418' }}
            >
              {project.name.charAt(0).toUpperCase()}
            </span>
            <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
              {project.name}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => startCreateIn(activeParentPath, 'file')}
              className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title="New file"
              aria-label="New file"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => startCreateIn(activeParentPath, 'folder')}
              className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title="New folder"
              aria-label="New folder"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setExpanded(new Set())}
              className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title="Collapse all folders"
              aria-label="Collapse all folders"
            >
              <MinusSquare className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onSimulateExternalEdit}
              className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              title="Simulate external file change"
              aria-label="Simulate external file change"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {creating && (
          <form onSubmit={handleConfirmCreate} className="px-2.5 pt-2.5 pb-1 space-y-1.5">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)]">
              {creating.type === 'folder' ? (
                <FolderPlus className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              ) : (
                <FilePlus2 className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              )}
              <input
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder={creating.type === 'file' ? 'filename.ts' : 'folder-name'}
                autoFocus
                className="flex-1 min-w-0 bg-transparent text-xs font-mono text-[var(--text-primary)] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] px-1">
              <span className="text-[var(--text-muted)] font-mono truncate">
                /{creating.parentPath}
              </span>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setCreating(null)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
                <button type="submit" className="font-semibold text-[var(--text-primary)]">
                  Create
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-0.5">
          {project.files.length === 0 ? (
            <button
              type="button"
              onClick={() => startCreateIn('', 'file')}
              className="flex items-center gap-2 px-3 py-2 w-full rounded-[9px] text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              Create first file
            </button>
          ) : (
            renderTree(project.files)
          )}
        </div>
      </div>

      {/* Right Code Editor Column with Open File Tabs */}
      <div className="group/preview flex-1 flex flex-col min-w-0 min-h-0">
        {/* Open File Tab Strip (matches reference tab bar) */}
        <div className="h-11 px-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] shrink-0">
          <div className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1 py-1">
            {validTabs.length === 0 ? (
              <span className="px-2.5 text-xs text-[var(--text-muted)]">No open files</span>
            ) : (
              validTabs.map((tabPath) => {
                const name = tabPath.split('/').pop() || tabPath;
                const isTabActive = selectedPath === tabPath;
                const dirty = isFileDirty(tabPath);

                return (
                  <div
                    key={tabPath}
                    onClick={() => setSelectedPath(tabPath)}
                    title={tabPath}
                    className={`group/tab inline-flex items-center gap-2 h-8 pl-2.5 pr-1.5 rounded-lg cursor-pointer transition-colors shrink-0 max-w-[190px] ${
                      isTabActive
                        ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-strong)] font-medium'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <FileExtBadge fileName={name} active={isTabActive} inline />
                    <span className="text-xs truncate">{name}</span>
                    {dirty ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0 ml-0.5 mr-1 group-hover/tab:hidden"
                        title="Unsaved"
                      />
                    ) : null}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tabPath);
                      }}
                      aria-label={`Close ${name}`}
                      className={`p-0.5 rounded hover:bg-[var(--bg-subtle)] transition-opacity ${
                        dirty
                          ? 'hidden group-hover/tab:inline-flex'
                          : isTabActive
                            ? 'opacity-65 hover:opacity-100'
                            : 'opacity-0 group-hover/tab:opacity-75 hover:opacity-100'
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Right actions */}
          {selectedNode && (
            <div className="flex items-center gap-1 shrink-0 pl-1">
              {selectedNode.type === 'file' && activeIsDirty && (
                <button
                  type="button"
                  onClick={saveActiveFile}
                  className="btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg whitespace-nowrap"
                >
                  <Save className="h-3 w-3" />
                  Save
                </button>
              )}
              <button
                type="button"
                onClick={() => onRevealInSystem(selectedNode.path)}
                title="Reveal in system file manager"
                className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] opacity-0 group-hover/preview:opacity-100 focus-within:opacity-100 transition-opacity"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onOpenFileInEditor(selectedNode.path)}
                title={`Open in ${activeEditor.name}`}
                className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] opacity-0 group-hover/preview:opacity-100 focus-within:opacity-100 transition-opacity"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Syntax-Highlighted Editor Body or Folder Summary */}
        {!selectedNode ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
            <EmptyStateIllustration kind="files" size="md" />
            <p className="text-xs text-[var(--text-muted)]">
              Select a file from the explorer to start editing
            </p>
          </div>
        ) : selectedNode.type === 'file' ? (
          isTauriRuntime() && selectedNode.content === undefined ? (
            contentError?.path === selectedNode.path ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-2 p-8 text-center">
                <XCircle className="h-6 w-6 text-red-500" />
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  Could not load {selectedNode.name}
                </p>
                <p className="text-xs text-[var(--text-muted)] max-w-sm">{contentError.message}</p>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                Loading {selectedNode.name}…
              </div>
            )
          ) : (
          <CodeEditor
            fileName={selectedNode.name}
            value={activeDraft}
            isDirty={activeIsDirty}
            onChange={(nextVal) =>
              setDraftsByPath((prev) => ({
                ...prev,
                [selectedNode.path]: nextVal,
              }))
            }
            onSave={saveActiveFile}
          />
          )
        ) : (
          <div className="flex-1 p-8 space-y-4">
            <div className="flex items-center gap-2.5">
              <SemanticFolderIcon folderName={selectedNode.name} isOpen active />
              <span className="text-base font-medium text-[var(--text-primary)]">
                {selectedNode.name}/
              </span>
            </div>
            <div className="text-xs text-[var(--text-muted)] tabular-nums">
              {selectedNode.children?.length ?? 0} items · {formatBytes(selectedNode.size)} · Updated{' '}
              {formatRelativeTime(selectedNode.updatedAt)}
            </div>
            {selectedNode.children && selectedNode.children.length > 0 && (
              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-w-2xl">
                {selectedNode.children.map((child) => (
                  <button
                    key={child.path}
                    type="button"
                    onClick={() => selectNode(child)}
                    className="aven-press flex items-center gap-3 px-3 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-left transition-all"
                  >
                    {child.type === 'folder' ? (
                      <SemanticFolderIcon folderName={child.name} isOpen={false} />
                    ) : (
                      <FileExtBadge fileName={child.name} inline />
                    )}
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {child.name}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.type === 'folder' ? 'folder' : 'file'}?`}
        description={`"${deleteTarget?.path ?? ''}" will be removed from this workspace.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteEntry(deleteTarget.path);
            closeTab(deleteTarget.path);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
