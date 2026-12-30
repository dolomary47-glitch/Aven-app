export type ProjectStatus = 'Active' | 'Planning' | 'Paused' | 'Completed' | 'Archived';

export type ProjectType =
  | 'Desktop App'
  | 'Web App'
  | 'Mobile App'
  | 'API / Backend'
  | 'Library'
  | 'CLI Tool'
  | 'General';

export type ProjectTypeId =
  | 'web_app'
  | 'desktop_app'
  | 'mobile_app'
  | 'api_backend'
  | 'cli_tool'
  | 'library'
  | 'general';

export type ProjectColorId =
  | 'cobalt'
  | 'sky'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'slate';

export type TemplateId =
  | 'empty'
  | 'nextjs'
  | 'react_vite'
  | 'expo'
  | 'nodejs'
  | 'python'
  | 'astro'
  | 'vue'
  | 'angular'
  | 'java'
  | 'spring_boot'
  | 'quarkus'
  | 'express';

export type ShellType = 'zsh' | 'bash' | 'fish' | 'pwsh';

export type ThemeMode = 'dark' | 'light' | 'system';

export type LibrarySection = 'home' | 'projects' | 'drafts' | 'tasks' | 'settings';

export type WorkspaceSection =
  | 'overview'
  | 'files'
  | 'terminal'
  | 'tasks'
  | 'notes'
  | 'activity'
  | 'git'
  | 'docs';

export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'done';

export type TaskPriority = 'low' | 'medium' | 'high';

export type TaskColor =
  | 'blue'
  | 'violet'
  | 'amber'
  | 'emerald'
  | 'pink'
  | 'rose'
  | 'cyan'
  | 'lime';

export interface TaskSubtask {
  id: string;
  title: string;
  done: boolean;
}

export type ActivityCategory = 'file' | 'editor' | 'git' | 'task' | 'note' | 'project';

export interface FileNode {
  id: string;
  name: string;
  type: 'file' | 'folder';
  path: string; // relative to project root, e.g. "src/App.tsx"
  content?: string;
  size: number; // bytes
  updatedAt: string; // ISO string
  children?: FileNode[];
}

export interface GitCommitFile {
  path: string;
  status: 'modified' | 'added' | 'deleted';
  previousContent: string;
  currentContent: string;
}

export interface GitCommit {
  hash: string;
  message: string;
  author: string;
  createdAt: string; // ISO string
  filesChanged: number;
  files?: GitCommitFile[];
}

export interface GitChange {
  path: string;
  status: 'modified' | 'added' | 'deleted';
  staged: boolean;
  previousContent?: string;
  currentContent?: string;
}

export interface GitState {
  initialized: boolean;
  branch: string;
  branches: string[];
  changes: GitChange[];
  commits: GitCommit[];
  lastCommittedSnapshot: Record<string, string>; // path -> content snapshot
}

export interface ProjectTask {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  category: string;
  tags?: string[];
  color?: TaskColor;
  progress?: number; // 0..100 manual override when no subtasks exist
  subtasks?: TaskSubtask[];
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
}

export type NoteThemeColor = 'default' | 'sage' | 'lavender' | 'butter' | 'sand' | 'pink' | 'blue';
export type NoteFontFamily = 'sans' | 'serif' | 'mono';
export type NoteAlign = 'left' | 'center' | 'right';

export interface ProjectNote {
  id: string;
  title: string;
  content: string;
  category?: string;
  color?: NoteThemeColor;
  fontFamily?: NoteFontFamily;
  fontSize?: number;
  lineHeight?: number;
  align?: NoteAlign;
  updatedAt: string;
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  projectId: string;
  projectName: string;
  category: ActivityCategory;
  action: string; // e.g. "modified", "created", "deleted", "opened in Cursor"
  target?: string; // e.g. "src/App.tsx"
  detail?: string; // optional secondary context
  timestamp: string; // ISO string
}

export type ProjectSetupMode = 'cli_install' | 'offline_builtin';

export interface GenerationManifest {
  draftId?: string;
  draftSchemaVersion: number;
  templateId: TemplateId;
  templateName: string;
  templateVersion: string;
  generatedAt: string;
  generatedFiles: string[];
  result: 'success' | 'partial';
  warnings: string[];
  environmentNote: string;
  setupMode?: ProjectSetupMode;
  executedCommands?: string[];
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  path: string;
  type: ProjectType;
  category: string;
  templateId: TemplateId;
  status: ProjectStatus;
  favorite: boolean;
  technologies: string[];
  accentColor: string;
  preferredEditorId?: string;
  createdAt: string;
  lastOpenedAt: string;
  folderAvailable: boolean;
  files: FileNode[];
  tasks: ProjectTask[];
  notes: ProjectNote[];
  git: GitState;
  originDraftId?: string;
  /** Desktop only: project files were already written to disk by the
   * generation pipeline (CLI setup or scaffold fallback) — skip the
   * frontend scaffold step and rescan instead. */
  diskMaterialized?: boolean;
  avenManifest?: GenerationManifest;
  archivedFromPath?: string;
  archivedAt?: string;
  archivedPrunedDirs?: string[];
  archivedReclaimedBytes?: number;
}

/* ─── Project Draft System Types ─── */

export type DraftLifecycleStatus = 'draft' | 'ready' | 'generating' | 'generated' | 'failed';

export interface DraftTaskItem {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
}

export interface DraftTasksByStatus {
  todo: DraftTaskItem[];
  in_progress: DraftTaskItem[];
  in_review: DraftTaskItem[];
  done: DraftTaskItem[];
}

export interface DraftNoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
}

export interface DraftDocuments {
  readme: string;
  architecture: string;
}

export interface ProjectDraftData {
  format: 'veyn-project-draft' | 'aven-project-draft';
  schema_version: number;
  project: {
    name: string;
    description: string;
    type: ProjectTypeId;
    category: string;
    color: ProjectColorId;
    template: TemplateId;
  };
  tasks: DraftTasksByStatus;
  notes: DraftNoteItem[];
  documents: DraftDocuments;
  bodyMarkdown?: string;
  extraFrontMatter?: Record<string, unknown>;
}

export interface ProjectDraftRecord {
  id: string;
  status: DraftLifecycleStatus;
  data: ProjectDraftData;
  sourceFileName?: string;
  targetPath?: string;
  generatedProjectId?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
  generatedAt?: string;
}

export interface DraftValidationIssue {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface DraftValidationResult {
  valid: boolean;
  errors: DraftValidationIssue[];
  warnings: DraftValidationIssue[];
}

export type GenerationStageId =
  | 'validating'
  | 'preparing'
  | 'template'
  | 'installing'
  | 'metadata'
  | 'tasks_notes'
  | 'docs'
  | 'registering'
  | 'finalizing';

export type GenerationLogKind = 'command' | 'output' | 'success' | 'muted' | 'error';

export interface GenerationProgressEvent {
  stage: GenerationStageId;
  label: string;
  percent: number;
  detail?: string;
  command?: string;
  logLine?: string;
  logKind?: GenerationLogKind;
}

export type HostOS = 'windows' | 'macos' | 'linux';

export type OsPathProfile = 'auto' | HostOS;

export type EditorCategory = 'ai' | 'ide' | 'editor' | 'terminal';

export interface EditorConfig {
  id: string;
  name: string;
  command: string;
  executablePath: string;
  osPaths?: Partial<Record<HostOS, string>>;
  category?: EditorCategory;
  detected: boolean;
  isCustom?: boolean;
  isCustomPath?: boolean;
}

export interface ShortcutBinding {
  id: string;
  action: string;
  keys: string;
  description: string;
}

export interface AppSettings {
  userName: string;
  osPathProfile?: OsPathProfile;
  defaultProjectDir: string;
  defaultEditorId: string;
  preferredShell: ShellType;
  theme: ThemeMode;
  startupSection: LibrarySection;
  restoreTerminalSessions: boolean;
  confirmBeforeFileDelete: boolean;
  monitorExternalChanges: boolean;
  debounceMs: number;
  ignoredDirs: string[];
  language: string;
  autoCheckUpdates: boolean;
  playLaunchAnimation?: boolean;
  backgroundImageId?: string;
  backgroundPresetId?: string;
  backgroundBlur?: number;
  editors: EditorConfig[];
  shortcuts: ShortcutBinding[];
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface TerminalLine {
  id: string;
  kind: 'command' | 'output' | 'error' | 'muted' | 'success';
  text: string;
  cwd?: string;
}

export interface TerminalSession {
  id: string;
  title: string;
  shell: ShellType;
  cwd: string; // relative path, "" for project root
  lines: TerminalLine[];
  history: string[];
}

export interface AvenStoreState {
  version: number;
  projects: Project[];
  drafts: ProjectDraftRecord[];
  activities: ActivityEvent[];
  settings: AppSettings;
  lastSection: LibrarySection;
  sidebarCollapsed: boolean;
}
