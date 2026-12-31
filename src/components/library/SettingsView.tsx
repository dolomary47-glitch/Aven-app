import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Check,
  Database,
  Download,
  ExternalLink,
  Folder,
  ImagePlus,
  Info,
  Keyboard,
  Laptop,
  Monitor,
  Moon,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  Sun,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AppSettings,
  EditorCategory,
  EditorConfig,
  LibrarySection,
  OsPathProfile,
  ShellType,
  ThemeMode,
} from '../../types/aven';
import { makeId } from '../../services/storage';
import {
  detectHostOS,
  formatOsLabel,
  getDefaultProjectDir,
  getEffectiveOS,
} from '../../services/platform';
import {
  getBuiltinOsPath,
  getDefaultEditorExecutablePath,
} from '../../data/editors';
import { BrandMark } from '../common/BrandMark';
import { AvenSelect } from '../common/AvenSelect';
import { EditorIcon } from '../common/EditorIcon';
import { APP_VERSION, APP_WEBSITE_URL, AppUpdateInfo } from '../../services/updater';
import { WALLPAPER_PRESETS } from '../../data/wallpapers';
import { isTauriRuntime } from '../../services/tauriBridge';
import { detectInstalledEditors } from '../../services/editorBridge';
import { pickFolderDialog, pickImageDialog } from '../../services/fsBridge';

type SettingsTab =
  | 'general'
  | 'appearance'
  | 'storage'
  | 'editors'
  | 'terminal'
  | 'files'
  | 'shortcuts'
  | 'data'
  | 'about';

interface SettingsViewProps {
  settings: AppSettings;
  backgroundImageUrl?: string | null;
  availableUpdate?: AppUpdateInfo | null;
  installingUpdate?: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSetBackgroundImage: (file: File | string) => void;
  onSelectBackgroundPreset: (presetId: string) => void;
  onRemoveBackgroundImage: () => void;
  onInstallUpdate?: () => void;
  onRequestExportArchive: () => void;
  onSelectImportArchive: (file: File) => void;
  onResetWorkspace: () => void;
  onReplayLaunch?: () => void;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'general', label: 'General', icon: Settings2 },
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'storage', label: 'Storage', icon: Folder },
  { id: 'editors', label: 'Editors', icon: Laptop },
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'files', label: 'Files', icon: ShieldAlert },
  { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
  { id: 'data', label: 'Data', icon: Database },
  { id: 'about', label: 'About', icon: Info },
];

export function SettingsView({
  settings,
  backgroundImageUrl = null,
  availableUpdate = null,
  installingUpdate = false,
  onUpdateSettings,
  onSetBackgroundImage,
  onSelectBackgroundPreset,
  onRemoveBackgroundImage,
  onInstallUpdate,
  onRequestExportArchive,
  onSelectImportArchive,
  onResetWorkspace,
  onReplayLaunch,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [newIgnoreDir, setNewIgnoreDir] = useState('');
  const [editorSearch, setEditorSearch] = useState('');
  const [editorCategoryFilter, setEditorCategoryFilter] = useState<'all' | EditorCategory>('all');
  const [editingEditorId, setEditingEditorId] = useState<string | null>(null);
  const [editingPathDraft, setEditingPathDraft] = useState('');
  const [newEditorName, setNewEditorName] = useState('');
  const [newEditorCmd, setNewEditorCmd] = useState('');
  const [newEditorPath, setNewEditorPath] = useState('');
  const [editorScanBusy, setEditorScanBusy] = useState(false);
  const editorScanRanRef = useRef(false);

  const detectedOs = detectHostOS();
  const effectiveOs = getEffectiveOS(settings.osPathProfile);
  const osProfile = settings.osPathProfile ?? 'auto';

  const handleAddIgnoreDir = () => {
    const clean = newIgnoreDir.trim();
    if (!clean || settings.ignoredDirs.includes(clean)) return;
    onUpdateSettings({ ignoredDirs: [...settings.ignoredDirs, clean] });
    setNewIgnoreDir('');
  };

  const handleRemoveIgnoreDir = (dir: string) => {
    onUpdateSettings({ ignoredDirs: settings.ignoredDirs.filter((d) => d !== dir) });
  };

  const handleAddCustomEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEditorName.trim() || !newEditorCmd.trim()) return;
    const cmd = newEditorCmd.trim();
    const fallbackPath = getDefaultEditorExecutablePath(cmd, effectiveOs, settings.userName);
    const editor: EditorConfig = {
      id: makeId('ed'),
      name: newEditorName.trim(),
      command: cmd,
      executablePath: newEditorPath.trim() || fallbackPath,
      detected: true,
      isCustom: true,
      isCustomPath: Boolean(newEditorPath.trim()),
    };
    onUpdateSettings({ editors: [...settings.editors, editor] });
    setNewEditorName('');
    setNewEditorCmd('');
    setNewEditorPath('');
  };

  const handleRemoveCustomEditor = (id: string) => {
    const next = settings.editors.filter((e) => e.id !== id);
    const defaultEditorId =
      settings.defaultEditorId === id ? next[0]?.id ?? 'cursor' : settings.defaultEditorId;
    onUpdateSettings({ editors: next, defaultEditorId });
  };

  const handleSaveEditorPath = (editor: EditorConfig) => {
    const trimmed = editingPathDraft.trim();
    const defaultOsPath = getBuiltinOsPath(editor.id, effectiveOs, settings.userName);
    const nextPath =
      trimmed ||
      defaultOsPath ||
      getDefaultEditorExecutablePath(editor.command, effectiveOs, settings.userName);

    onUpdateSettings({
      editors: settings.editors.map((ed) =>
        ed.id === editor.id
          ? {
              ...ed,
              executablePath: nextPath,
              isCustomPath: defaultOsPath ? nextPath !== defaultOsPath : true,
            }
          : ed
      ),
    });
    setEditingEditorId(null);
    setEditingPathDraft('');
  };

  const handleResetEditorPath = (editor: EditorConfig) => {
    const defaultOsPath = getBuiltinOsPath(editor.id, effectiveOs, settings.userName);
    if (!defaultOsPath) return;
    onUpdateSettings({
      editors: settings.editors.map((ed) =>
        ed.id === editor.id
          ? {
              ...ed,
              executablePath: defaultOsPath,
              isCustomPath: undefined,
            }
          : ed
      ),
    });
  };

  // Real editor detection (Tauri): probe installed binaries in Rust and
  // update only the `detected` flag — executable paths stay user-owned.
  const runEditorScan = async () => {
    if (!isTauriRuntime() || editorScanBusy) return;
    setEditorScanBusy(true);
    try {
      const results = await detectInstalledEditors(settings.editors);
      const byId = new Map(results.map((r) => [r.id, r]));
      onUpdateSettings({
        editors: settings.editors.map((ed) => {
          const hit = byId.get(ed.id);
          return hit ? { ...ed, detected: hit.detected } : ed;
        }),
      });
    } catch {
      // Detection failure leaves flags untouched.
    } finally {
      setEditorScanBusy(false);
    }
  };

  // Auto-scan once when the Editors tab is first opened in the desktop
  // app; afterwards detection is cached until "Re-scan" is pressed.
  useEffect(() => {
    if (tab !== 'editors' || !isTauriRuntime() || editorScanRanRef.current) return;
    editorScanRanRef.current = true;
    void runEditorScan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleToggleDetected = (editorId: string) => {
    onUpdateSettings({
      editors: settings.editors.map((ed) =>
        ed.id === editorId ? { ...ed, detected: !ed.detected } : ed
      ),
    });
  };

  const handleArchiveFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onSelectImportArchive(file);
    e.target.value = '';
  };

  const handleBackgroundFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onSetBackgroundImage(file);
    e.target.value = '';
  };

  // Native file picker — same dialog family as project folder picking.
  const handleBackgroundBrowse = async () => {
    try {
      const path = await pickImageDialog();
      if (path) onSetBackgroundImage(path);
    } catch {
      // Dialog dismissed or unavailable — nothing to do.
    }
  };

  const handleDefaultDirBrowse = async () => {
    try {
      const path = await pickFolderDialog();
      if (path) onUpdateSettings({ defaultProjectDir: path });
    } catch {
      // Dialog dismissed or unavailable — nothing to do.
    }
  };

  const blurPx = settings.backgroundBlur ?? 24;

  return (
    <div className="max-w-6xl mx-auto px-6 sm:px-8 pt-4 pb-12">
      <div className="mb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-[-0.025em] text-[var(--text-primary)]">
          Settings
        </h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Category list */}
        <nav className="md:col-span-3 flex md:flex-col gap-1 overflow-x-auto pb-2 md:pb-0">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`aven-press flex items-center gap-2.5 px-4 h-10 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {t.label}
              </button>
            );
          })}
        </nav>

        {/* Panel */}
        <div className="md:col-span-9 p-6 sm:p-8 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
          <div key={tab} className="space-y-6 aven-panel-in">
          {tab === 'general' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">General</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">Startup and update preferences.</p>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Startup section</div>
                    <div className="text-xs text-[var(--text-muted)]">Which view opens when Veyn launches.</div>
                  </div>
                  <AvenSelect<LibrarySection>
                    value={settings.startupSection}
                    onChange={(v) => onUpdateSettings({ startupSection: v })}
                    ariaLabel="Startup section"
                    className="w-full sm:w-56"
                    align="right"
                    options={[
                      { value: 'home', label: 'Home' },
                      { value: 'projects', label: 'Projects' },
                      { value: 'drafts', label: 'Drafts' },
                      { value: 'tasks', label: 'Tasks' },
                      { value: 'settings', label: 'Settings' },
                    ]}
                  />
                </div>
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Launch intro animation</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Hold 1s for Tauri startup settle, then reveal the Veyn signature into your startup page.
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {onReplayLaunch && (
                      <button
                        type="button"
                        onClick={onReplayLaunch}
                        className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <Play className="h-3 w-3" />
                        Replay
                      </button>
                    )}
                    <input
                      type="checkbox"
                      checked={settings.playLaunchAnimation !== false}
                      onChange={(e) => onUpdateSettings({ playLaunchAnimation: e.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                  </div>
                </div>
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Check for desktop updates</div>
                    <div className="text-xs text-[var(--text-muted)]">Notify when a newer Veyn release is available.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoCheckUpdates}
                    onChange={(e) => onUpdateSettings({ autoCheckUpdates: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="space-y-8">
              <div className="space-y-5">
                <div>
                  <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">Appearance</h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">Select the interface theme and optional workspace backdrop.</p>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {(
                    [
                      { id: 'dark', label: 'Dark', desc: 'Low-glare slate canvas', icon: Moon },
                      { id: 'light', label: 'Light', desc: 'Crisp cool alabaster', icon: Sun },
                      { id: 'system', label: 'System', desc: 'Match OS appearance', icon: Monitor },
                    ] as Array<{ id: ThemeMode; label: string; desc: string; icon: React.ComponentType<{ className?: string }> }>
                  ).map((option) => {
                    const Icon = option.icon;
                    const active = settings.theme === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: option.id })}
                        className={`aven-press p-4 rounded-xl border text-left ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Icon className={`h-4 w-4 mb-2.5 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
                        <div className="text-sm font-medium text-[var(--text-primary)]">{option.label}</div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5">{option.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-6 border-t border-[var(--border-hairline)] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Background image</div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      Pick a curated wallpaper or upload your own. Images fill the entire window with cover scaling and blur.
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {backgroundImageUrl && (
                      <button
                        type="button"
                        onClick={onRemoveBackgroundImage}
                        className="aven-press inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-red-500 hover:border-red-500/30 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    )}
                    {isTauriRuntime() ? (
                      <button
                        type="button"
                        onClick={() => void handleBackgroundBrowse()}
                        className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {settings.backgroundImageId ? 'Change upload' : 'Upload image'}
                      </button>
                    ) : (
                      <label className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap">
                        <ImagePlus className="h-3.5 w-3.5" />
                        {settings.backgroundImageId ? 'Change upload' : 'Upload image'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleBackgroundFilePick}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Curated Wallpaper Presets */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {WALLPAPER_PRESETS.map((preset) => {
                    const isSelected = !settings.backgroundImageId && settings.backgroundPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSelectBackgroundPreset(preset.id)}
                        className={`aven-press group relative aspect-[16/10] rounded-[14px] overflow-hidden border text-left transition-all ${
                          isSelected
                            ? 'border-[var(--accent)] ring-2 ring-[var(--lime)] ring-offset-2 ring-offset-[var(--bg-surface)]'
                            : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
                        <span className="absolute bottom-2 left-2.5 right-8 text-[11px] font-medium text-[#F5F7F9] truncate">
                          {preset.label}
                        </span>
                        {isSelected && (
                          <span className="absolute top-2 right-2 h-5 w-5 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] flex items-center justify-center shadow-sm">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="aven-reveal-y"
                  data-open={backgroundImageUrl ? 'true' : 'false'}
                  aria-hidden={!backgroundImageUrl}
                >
                  <div className="aven-reveal-y-inner">
                    {backgroundImageUrl && (
                      <div className="space-y-4 pt-1">
                        <div className="relative h-32 w-full rounded-[16px] overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                          <img
                            src={backgroundImageUrl}
                            alt="Blurred workspace background preview"
                            style={{ filter: `blur(${blurPx}px)` }}
                            className="w-full h-full object-cover scale-[1.18] transition-[filter] duration-150"
                          />
                          <div className="absolute inset-0 bg-[#ECEFF2]/58 dark:bg-[#0D1014]/64 flex items-center justify-center">
                            <div className="px-4 py-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)]">
                              Preview · Readable surface contrast
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1.5 max-w-sm">
                          <div className="flex items-center justify-between text-xs">
                            <label className="font-medium text-[var(--text-secondary)]">Blur intensity</label>
                            <span className="font-mono text-[var(--text-primary)] tabular-nums">{blurPx}px</span>
                          </div>
                          <input
                            type="range"
                            min={8}
                            max={64}
                            step={2}
                            value={blurPx}
                            onChange={(e) => onUpdateSettings({ backgroundBlur: Number(e.target.value) })}
                            className="w-full accent-[var(--accent)] cursor-pointer"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'storage' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">Storage</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Projects remain in their original folders. Paths adapt automatically to {formatOsLabel(effectiveOs)}.
                </p>
              </div>
              <div className="py-4 border-y border-[var(--border-hairline)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-sm font-medium text-[var(--text-primary)]">
                    Default project directory
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        defaultProjectDir: getDefaultProjectDir(effectiveOs, settings.userName),
                      })
                    }
                    className="aven-press text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    Use {formatOsLabel(effectiveOs)} default
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={settings.defaultProjectDir}
                    onChange={(e) => onUpdateSettings({ defaultProjectDir: e.target.value })}
                    className="flex-1 min-w-0 px-3 py-2 text-sm font-mono rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  {isTauriRuntime() && (
                    <button
                      type="button"
                      onClick={() => void handleDefaultDirBrowse()}
                      className="aven-press shrink-0 px-3.5 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
                    >
                      Browse…
                    </button>
                  )}
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Pre-filled as the target location when creating or importing a project on {formatOsLabel(effectiveOs)}.
                </p>
              </div>
            </div>
          )}

          {tab === 'editors' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">External Editors</h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Detected OS: <span className="font-medium text-[var(--text-primary)]">{formatOsLabel(detectedOs)}</span>
                    {' · '}
                    Executable paths resolve dynamically for <span className="font-medium text-[var(--text-primary)]">{formatOsLabel(effectiveOs)}</span>.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isTauriRuntime() && (
                    <button
                      type="button"
                      onClick={() => void runEditorScan()}
                      disabled={editorScanBusy}
                      className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-60 whitespace-nowrap"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${editorScanBusy ? 'animate-spin' : ''}`} />
                      {editorScanBusy ? 'Scanning…' : 'Re-scan'}
                    </button>
                  )}
                  <AvenSelect<OsPathProfile>
                    value={osProfile}
                    onChange={(v) => onUpdateSettings({ osPathProfile: v })}
                    ariaLabel="OS Path Profile"
                    className="text-xs font-medium shrink-0"
                    align="right"
                    minMenuWidth={220}
                    options={[
                      { value: 'auto', label: `OS Paths: Auto (${formatOsLabel(detectedOs)})` },
                      { value: 'windows', label: 'OS Paths: Windows' },
                      { value: 'macos', label: 'OS Paths: macOS' },
                      { value: 'linux', label: 'OS Paths: Linux' },
                    ]}
                  />
                </div>
              </div>

              {/* Filter & search bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-xs">
                  <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={editorSearch}
                    onChange={(e) => setEditorSearch(e.target.value)}
                    placeholder="Filter editors..."
                    className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="flex items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'ai', label: 'AI IDEs' },
                      { id: 'ide', label: 'IDEs' },
                      { id: 'editor', label: 'Editors' },
                      { id: 'terminal', label: 'Terminal' },
                    ] as Array<{ id: 'all' | EditorCategory; label: string }>
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setEditorCategoryFilter(cat.id)}
                      className={`aven-press px-3 py-1.5 text-[11px] font-medium rounded-lg whitespace-nowrap ${
                        editorCategoryFilter === cat.id
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                {settings.editors
                  .filter((ed) => {
                    if (editorCategoryFilter !== 'all' && (ed.category ?? 'editor') !== editorCategoryFilter) {
                      return false;
                    }
                    const q = editorSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      ed.name.toLowerCase().includes(q) ||
                      ed.command.toLowerCase().includes(q) ||
                      ed.executablePath.toLowerCase().includes(q)
                    );
                  })
                  .map((editor) => {
                    const isDefault = settings.defaultEditorId === editor.id;
                    const isEditing = editingEditorId === editor.id;
                    const categoryLabel =
                      editor.category === 'ai'
                        ? 'AI IDE'
                        : editor.category === 'ide'
                          ? 'IDE'
                          : editor.category === 'terminal'
                            ? 'Terminal'
                            : 'Editor';

                    return (
                      <div key={editor.id} className="py-4 flex flex-col gap-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="mt-0.5 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] shrink-0">
                              <EditorIcon editor={editor} size="md" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-medium text-[var(--text-primary)]">{editor.name}</span>
                                <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                                  {categoryLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleDetected(editor.id)}
                                  title="Toggle detection status"
                                  className={`text-[11px] font-medium transition-colors ${
                                    editor.detected
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  {editor.detected ? '· Detected' : '· Not detected'}
                                </button>
                              </div>
                              <div className="text-xs font-mono text-[var(--text-muted)] truncate mt-0.5">
                                {editor.executablePath}
                                {editor.isCustomPath && (
                                  <span className="ml-1.5 text-[10px] font-sans text-amber-600 dark:text-amber-400">
                                    (custom path)
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingEditorId(null);
                                  setEditingPathDraft('');
                                } else {
                                  setEditingEditorId(editor.id);
                                  setEditingPathDraft(editor.executablePath);
                                }
                              }}
                              title="Edit executable path"
                              aria-label={`Edit path for ${editor.name}`}
                              className="aven-press p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {editor.isCustomPath && !editor.isCustom && (
                              <button
                                type="button"
                                onClick={() => handleResetEditorPath(editor)}
                                title={`Reset to ${formatOsLabel(effectiveOs)} default path`}
                                aria-label={`Reset path for ${editor.name}`}
                                className="aven-press p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onUpdateSettings({ defaultEditorId: editor.id })}
                              className={`aven-press px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                                isDefault
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              {isDefault ? 'Default' : 'Set default'}
                            </button>
                            {editor.isCustom && (
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomEditor(editor.id)}
                                className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10"
                                aria-label={`Remove ${editor.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="flex items-center gap-2 pl-11">
                            <input
                              type="text"
                              value={editingPathDraft}
                              onChange={(e) => setEditingPathDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveEditorPath(editor);
                                } else if (e.key === 'Escape') {
                                  setEditingEditorId(null);
                                }
                              }}
                              placeholder={
                                getBuiltinOsPath(editor.id, effectiveOs, settings.userName) ??
                                getDefaultEditorExecutablePath(editor.command, effectiveOs, settings.userName)
                              }
                              className="flex-1 px-3 py-1.5 text-xs font-mono rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveEditorPath(editor)}
                              className="btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-xl"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingEditorId(null)}
                              className="aven-press px-3 py-1.5 text-xs rounded-xl border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>

              <form onSubmit={handleAddCustomEditor} className="space-y-3 pt-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">Add custom editor</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={newEditorName}
                    onChange={(e) => setNewEditorName(e.target.value)}
                    placeholder="Name (e.g. Helix)"
                    className="px-3 py-2 text-xs rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={newEditorCmd}
                    onChange={(e) => setNewEditorCmd(e.target.value)}
                    placeholder="Command (e.g. hx)"
                    className="px-3 py-2 text-xs font-mono rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={newEditorPath}
                    onChange={(e) => setNewEditorPath(e.target.value)}
                    placeholder={getDefaultEditorExecutablePath(
                      newEditorCmd || 'hx',
                      effectiveOs,
                      settings.userName
                    )}
                    className="px-3 py-2 text-xs font-mono rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <button
                  type="submit"
                  className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Editor
                </button>
              </form>
            </div>
          )}

          {tab === 'terminal' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">Terminal</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Preferred shell process and session restoration behavior.
                </p>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Preferred shell</div>
                    <div className="text-xs text-[var(--text-muted)]">Used when opening new workspace terminal tabs.</div>
                  </div>
                  <AvenSelect<ShellType>
                    value={settings.preferredShell}
                    onChange={(v) => onUpdateSettings({ preferredShell: v })}
                    ariaLabel="Preferred shell"
                    mono
                    align="right"
                    className="w-full sm:w-48"
                    options={[
                      { value: 'zsh', label: 'zsh' },
                      { value: 'bash', label: 'bash' },
                      { value: 'fish', label: 'fish' },
                      { value: 'pwsh', label: 'pwsh (PowerShell)' },
                    ]}
                  />
                </div>
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Restore terminal sessions</div>
                    <div className="text-xs text-[var(--text-muted)]">Remember open terminal tabs between app restarts.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.restoreTerminalSessions}
                    onChange={(e) => onUpdateSettings({ restoreTerminalSessions: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'files' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">Files & Monitoring</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Configure filesystem watcher exclusions and confirmation behavior.
                </p>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Monitor external changes</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Watch registered folders for edits made in external editors or terminals.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.monitorExternalChanges}
                    onChange={(e) => onUpdateSettings({ monitorExternalChanges: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Confirm before deleting files</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Always prompt before removing files or folders from the explorer.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.confirmBeforeFileDelete}
                    onChange={(e) => onUpdateSettings({ confirmBeforeFileDelete: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>
                <div className="py-4 space-y-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Excluded directories</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Skipped during indexing and filesystem watching to keep memory usage low.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {settings.ignoredDirs.map((dir) => (
                      <span
                        key={dir}
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--text-secondary)]"
                      >
                        {dir}
                        <button
                          type="button"
                          onClick={() => handleRemoveIgnoreDir(dir)}
                          className="text-[var(--text-muted)] hover:text-red-500"
                          aria-label={`Remove ${dir}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 max-w-sm">
                    <input
                      type="text"
                      value={newIgnoreDir}
                      onChange={(e) => setNewIgnoreDir(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddIgnoreDir())}
                      placeholder="Add directory (e.g. coverage)"
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      type="button"
                      onClick={handleAddIgnoreDir}
                      className="aven-press px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">Keyboard Shortcuts</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Active workspace shortcuts. On macOS, Cmd works in place of Ctrl.
                </p>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                {settings.shortcuts.map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">{s.action}</div>
                      <div className="text-xs text-[var(--text-muted)]">{s.description}</div>
                    </div>
                    <kbd className="px-2 py-1 text-xs font-mono rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] whitespace-nowrap shrink-0">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">Data & Backup</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Move your entire workspace between PCs using a compressed, 4-digit PIN-encrypted <span className="font-mono">.veyn</span> archive.
                </p>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Export workspace (.veyn)</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Compresses and encrypts projects, tasks, notes, drafts, and settings into <span className="font-mono">Workspace.veyn</span>. Excludes <span className="font-mono">node_modules</span> and build folders; keeps <span className="font-mono">.git</span>.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onRequestExportArchive}
                    className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Workspace
                  </button>
                </div>
                <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">Import workspace (.veyn)</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Select a <span className="font-mono">.veyn</span> archive and enter its 4-digit code to unlock and restore.
                    </div>
                  </div>
                  <label className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="h-3.5 w-3.5" />
                    Import Workspace
                    <input type="file" accept=".veyn,application/octet-stream" onChange={handleArchiveFilePick} className="hidden" />
                  </label>
                </div>
                <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-red-500">Reset workspace</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Clears all projects, drafts, tasks, notes, media, and settings back to a fresh empty workspace.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onResetWorkspace}
                    className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-red-500/30 text-red-500 hover:bg-red-500/10 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Everything
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'about' && (
            <div className="space-y-6">
              <div className="flex items-center gap-4 pb-5 border-b border-[var(--border-hairline)]">
                <BrandMark size={32} />
                <div>
                  <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">Veyn</h2>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">Version {APP_VERSION}</p>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-[var(--text-secondary)] max-w-xl">
                A space for everything you build. Veyn keeps your projects, files, terminal sessions,
                external editors, tasks, notes, and local Git together in one calm workspace.
              </p>
              <p className="text-xs text-[var(--text-muted)]">This is v1.0.1 — updater test build.</p>

              {availableUpdate && onInstallUpdate && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl border border-[var(--lime)]/45 bg-[var(--lime)]/10 max-w-xl">
                  <div className="flex items-start gap-3">
                    <span className="h-9 w-9 rounded-xl bg-[var(--lime)] text-[var(--lime-ink)] flex items-center justify-center shrink-0">
                      <ArrowUpCircle className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">
                        Veyn {availableUpdate.version} is available
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {availableUpdate.body || 'Install the latest desktop update now.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={installingUpdate}
                    onClick={onInstallUpdate}
                    className="aven-press px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--lime)] text-[var(--lime-ink)] hover:bg-[var(--lime-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {installingUpdate ? 'Installing…' : 'Update app'}
                  </button>
                </div>
              )}

              <div className="pt-2">
                <a
                  href={APP_WEBSITE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="aven-press inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <span>Visit Veyn website</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                </a>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
