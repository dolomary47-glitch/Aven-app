import { useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Star,
  Trash2,
  Unlink,
} from 'lucide-react';
import {
  ActivityEvent,
  EditorConfig,
  Project,
  ProjectNote,
  ProjectStatus,
  ProjectTask,
  ShellType,
  WorkspaceSection,
} from '../../types/aven';
import { WorkspaceOverview } from './WorkspaceOverview';
import { WorkspaceFiles } from './WorkspaceFiles';
import { WorkspaceTerminal } from './WorkspaceTerminal';
import { WorkspaceTasks } from './WorkspaceTasks';
import { WorkspaceNotes } from './WorkspaceNotes';
import { WorkspaceGit } from './WorkspaceGit';
import { WorkspaceDocs } from './WorkspaceDocs';
import { EditorIcon } from '../common/EditorIcon';
import { ActivityView } from '../library/ActivityView';
import { AvenSelect } from '../common/AvenSelect';
import { AvenMenu, AvenMenuAnchor } from '../common/AvenMenu';

interface ProjectWorkspaceProps {
  project: Project;
  activeTab: WorkspaceSection;
  allProjects: Project[];
  activities: ActivityEvent[];
  editors: EditorConfig[];
  defaultEditorId: string;
  preferredShell: ShellType;
  ignoredDirs: string[];
  restoreTerminalSessions: boolean;
  confirmBeforeFileDelete: boolean;
  onChangeTab: (tab: WorkspaceSection) => void;
  onOpenProject: (projectId: string) => void;
  onOpenEditor: (editorId: string, filePath?: string) => void;
  onToggleFavorite: () => void;
  onUpdateProject: (patch: Partial<Project>) => void;
  onEditProject: () => void;
  onToggleArchive: () => void;
  onUnregister: () => void;
  onDeleteFiles: () => void;
  onCopyPath: (text: string) => void;
  onCreateEntry: (parentPath: string, name: string, type: 'file' | 'folder') => void;
  onSaveFile: (path: string, content: string) => void;
  onLoadFileContent?: (path: string) => Promise<void>;
  onRenameEntry: (path: string, newName: string) => void;
  onDeleteEntry: (path: string) => void;
  onSimulateExternalEdit: () => void;
  onRevealInSystem: (path: string) => void;
  onAddTask: (task: ProjectTask) => void;
  onUpdateTask: (taskId: string, patch: Partial<ProjectTask>) => void;
  onDeleteTask: (taskId: string) => void;
  onReorderTasks: (nextTasks: ProjectTask[], movedTask?: ProjectTask, newStatus?: ProjectTask['status']) => void;
  onAddNote: (note: ProjectNote) => void;
  onUpdateNote: (noteId: string, patch: Partial<ProjectNote>) => void;
  onDeleteNote: (noteId: string) => void;
  onGitInit: () => void;
  onGitToggleStage: (path: string, staged: boolean) => void;
  onGitStageAll: () => void;
  onGitUnstageAll: () => void;
  onGitCommit: (message: string) => void;
  onGitSwitchBranch: (branch: string) => void;
  onGitCreateBranch: (name: string) => void;
}

const SECTION_LABELS: Record<WorkspaceSection, string> = {
  overview: 'Overview',
  files: 'Files',
  terminal: 'Terminal',
  tasks: 'Tasks',
  notes: 'Notes',
  activity: 'Activity',
  git: 'Git',
  docs: 'Docs',
};

export function ProjectWorkspace(props: ProjectWorkspaceProps) {
  const { project, activeTab, editors, defaultEditorId } = props;
  const [editorMenu, setEditorMenu] = useState<{ anchor: AvenMenuAnchor; triggerEl: HTMLElement | null } | null>(null);
  const [moreMenu, setMoreMenu] = useState<{ anchor: AvenMenuAnchor; triggerEl: HTMLElement | null } | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);

  const resolvedEditorId = project.preferredEditorId ?? defaultEditorId;
  const activeEditor = editors.find((e) => e.id === resolvedEditorId) ?? editors[0];

  const handleCopyPath = () => {
    props.onCopyPath(project.path);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 1400);
  };

  const isOverview = activeTab === 'overview';

  return (
    <div
      className={`h-full mr-4 md:mr-6 mb-4 md:mb-6 flex flex-col min-w-0 min-h-0 overflow-hidden ${
        isOverview
          ? 'bg-transparent'
          : 'rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)]'
      }`}
    >
      {/* Quiet Single-Line Contextual Header */}
      <header
        className={`group/header flex items-center justify-between gap-4 shrink-0 ${
          isOverview ? 'h-12 px-1 mb-2' : 'h-14 px-6 border-b border-[var(--border-hairline)]'
        }`}
      >
        <div className="flex items-center gap-2 text-[13px] min-w-0">
          <span className="font-medium text-[var(--text-primary)] truncate">{project.name}</span>
          <span className="text-[var(--text-muted)]" aria-hidden="true">/</span>
          <span className="text-[var(--text-secondary)] truncate">{SECTION_LABELS[activeTab]}</span>

          <button
            type="button"
            onClick={handleCopyPath}
            title={`Copy ${project.path}`}
            className="hidden lg:inline-flex items-center gap-1 ml-2 text-[11px] font-mono text-[var(--text-muted)] opacity-0 group-hover/header:opacity-100 hover:text-[var(--text-secondary)] transition-opacity truncate max-w-[260px]"
          >
            <span className="truncate">{project.path}</span>
            {copiedPath ? <Check className="h-3 w-3 text-emerald-500 shrink-0" /> : <Copy className="h-3 w-3 shrink-0" />}
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <AvenSelect<ProjectStatus>
            value={project.status}
            onChange={(status) => props.onUpdateProject({ status })}
            variant="ghost"
            align="right"
            minMenuWidth={156}
            ariaLabel="Project status"
            className="hidden sm:inline-flex opacity-80 hover:opacity-100"
            options={[
              { value: 'Active', label: 'Active', dotColor: '#10B981' },
              { value: 'Planning', label: 'Planning', dotColor: '#3B82F6' },
              { value: 'Paused', label: 'Paused', dotColor: '#F59E0B' },
              { value: 'Completed', label: 'Completed', dotColor: '#8B5CF6' },
              { value: 'Archived', label: 'Archived', dotColor: '#94A3B8' },
            ]}
          />

          <button
            type="button"
            onClick={props.onToggleFavorite}
            title={project.favorite ? 'Unpin project' : 'Pin project'}
            aria-label={project.favorite ? 'Unpin project' : 'Pin project'}
            className={`aven-press p-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors ${
              project.favorite
                ? 'text-amber-500'
                : 'text-[var(--text-muted)] opacity-0 group-hover/header:opacity-100 hover:text-[var(--text-primary)]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${project.favorite ? 'fill-amber-500' : ''}`} />
          </button>

          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={Boolean(moreMenu)}
              onClick={(e) => {
                const btn = e.currentTarget;
                setMoreMenu((cur) =>
                  cur ? null : { anchor: { rect: btn.getBoundingClientRect() }, triggerEl: btn }
                );
              }}
              aria-label="More project actions"
              className={`aven-press p-1.5 rounded-lg transition-colors ${
                moreMenu
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            <AvenMenu
              open={Boolean(moreMenu)}
              anchor={moreMenu?.anchor ?? null}
              onClose={() => setMoreMenu(null)}
              align="right"
              width={196}
              returnFocusEl={moreMenu?.triggerEl ?? null}
              ariaLabel="More project actions"
              items={[
                {
                  id: 'edit',
                  label: 'Edit details',
                  icon: <Pencil className="h-3.5 w-3.5" />,
                  onSelect: props.onEditProject,
                },
                {
                  id: 'archive',
                  label: project.status === 'Archived' ? 'Restore' : 'Archive',
                  icon: <Archive className="h-3.5 w-3.5" />,
                  onSelect: props.onToggleArchive,
                },
                { type: 'separator', id: 'sep-danger' },
                {
                  id: 'unregister',
                  label: 'Remove from Veyn',
                  icon: <Unlink className="h-3.5 w-3.5" />,
                  onSelect: props.onUnregister,
                },
                {
                  id: 'delete',
                  label: 'Delete files',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  onSelect: props.onDeleteFiles,
                },
              ]}
            />
          </div>

          <div className="relative flex items-center">
            <button
              type="button"
              onClick={() => props.onOpenEditor(activeEditor.id)}
              className="btn-primary inline-flex items-center gap-2 pl-3 pr-2.5 py-1.5 text-xs font-medium rounded-l-lg transition-colors whitespace-nowrap shrink-0"
            >
              <EditorIcon editor={activeEditor} size="xs" />
              <span>{activeEditor.name}</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </button>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={Boolean(editorMenu)}
              onClick={(e) => {
                const btn = e.currentTarget;
                setEditorMenu((cur) =>
                  cur ? null : { anchor: { rect: btn.getBoundingClientRect() }, triggerEl: btn }
                );
              }}
              aria-label="Choose editor"
              className="btn-primary px-2 py-1.5 rounded-r-lg border-l border-[var(--lime-ink)]/15 transition-colors"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            <AvenMenu
              open={Boolean(editorMenu)}
              anchor={editorMenu?.anchor ?? null}
              onClose={() => setEditorMenu(null)}
              align="right"
              width={240}
              maxHeight={320}
              returnFocusEl={editorMenu?.triggerEl ?? null}
              ariaLabel="Choose editor"
              items={editors.map((ed) => ({
                id: ed.id,
                label: ed.name,
                icon: <EditorIcon editor={ed} size="xs" />,
                trailing: !ed.detected ? (
                  <span className="text-[11px] text-[var(--text-muted)]">Not found</span>
                ) : undefined,
                onSelect: () => props.onOpenEditor(ed.id),
              }))}
            />
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div key={activeTab} className="h-full aven-panel-in">
        {activeTab === 'overview' && (
          <WorkspaceOverview
            project={project}
            activities={props.activities}
            ignoredDirs={props.ignoredDirs}
            onNavigateTab={props.onChangeTab}
            onUpdateDescription={(description) => props.onUpdateProject({ description })}
            onUpdateTask={props.onUpdateTask}
            onEditProject={props.onEditProject}
          />
        )}

        {activeTab === 'files' && (
          <div className="h-full">
            <WorkspaceFiles
              project={project}
              ignoredDirs={props.ignoredDirs}
              confirmBeforeDelete={props.confirmBeforeFileDelete}
              activeEditor={activeEditor}
              onCreateEntry={props.onCreateEntry}
              onSaveFile={props.onSaveFile}
              onRenameEntry={props.onRenameEntry}
              onDeleteEntry={props.onDeleteEntry}
              onSimulateExternalEdit={props.onSimulateExternalEdit}
              onRevealInSystem={props.onRevealInSystem}
              onLoadFileContent={props.onLoadFileContent}
              onOpenFileInEditor={(filePath) => props.onOpenEditor(activeEditor.id, filePath)}
            />
          </div>
        )}

        {activeTab === 'terminal' && (
          <div className="h-full">
            <WorkspaceTerminal
              project={project}
              preferredShell={props.preferredShell}
              ignoredDirs={props.ignoredDirs}
              restoreSessions={props.restoreTerminalSessions}
              onCreateEntry={props.onCreateEntry}
              onDeleteEntry={props.onDeleteEntry}
              onGitInit={props.onGitInit}
              onGitStageAll={props.onGitStageAll}
              onGitCommit={props.onGitCommit}
              onCopyText={props.onCopyPath}
            />
          </div>
        )}

        {activeTab === 'tasks' && (
          <div className="h-full">
            <WorkspaceTasks
              project={project}
              onAddTask={props.onAddTask}
              onUpdateTask={props.onUpdateTask}
              onDeleteTask={props.onDeleteTask}
              onReorderTasks={props.onReorderTasks}
            />
          </div>
        )}

        {activeTab === 'notes' && (
          <div className="h-full">
            <WorkspaceNotes
              project={project}
              onAddNote={props.onAddNote}
              onUpdateNote={props.onUpdateNote}
              onDeleteNote={props.onDeleteNote}
            />
          </div>
        )}

        {activeTab === 'activity' && (
          <ActivityView
            activities={props.activities}
            projects={props.allProjects}
            onOpenProject={props.onOpenProject}
            scopedProjectId={project.id}
          />
        )}

        {activeTab === 'git' && (
          <div className="h-full">
            <WorkspaceGit
              project={project}
              onInitRepo={props.onGitInit}
              onToggleStage={props.onGitToggleStage}
              onStageAll={props.onGitStageAll}
              onUnstageAll={props.onGitUnstageAll}
              onCommit={props.onGitCommit}
              onSwitchBranch={props.onGitSwitchBranch}
              onCreateBranch={props.onGitCreateBranch}
            />
          </div>
        )}

        {activeTab === 'docs' && (
          <div className="h-full">
            <WorkspaceDocs
              project={project}
              ignoredDirs={props.ignoredDirs}
              onOpenInFiles={() => props.onChangeTab('files')}
              onSaveDoc={props.onSaveFile}
              onLoadFileContent={props.onLoadFileContent}
            />
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
