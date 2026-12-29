import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FilePenLine, Loader2 } from 'lucide-react';
import { Project } from '../../types/aven';
import { flattenFiles } from '../../services/storage';
import { MarkdownView } from '../common/MarkdownView';
import { FileExtBadge } from './FileTreeIcons';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';
import { isTauriRuntime } from '../../services/tauriBridge';

interface WorkspaceDocsProps {
  project: Project;
  ignoredDirs: string[];
  onOpenInFiles: () => void;
  onSaveDoc?: (path: string, content: string) => void;
  onLoadFileContent?: (path: string) => Promise<void>;
}

export function WorkspaceDocs({
  project,
  ignoredDirs,
  onOpenInFiles,
  onSaveDoc,
  onLoadFileContent,
}: WorkspaceDocsProps) {
  const docFiles = useMemo(() => {
    return flattenFiles(project.files, ignoredDirs).filter((f) =>
      /\.(md|mdx)$/i.test(f.name)
    );
  }, [project.files, ignoredDirs]);

  const [selectedPath, setSelectedPath] = useState<string>(
    docFiles.find((f) => f.name.toLowerCase() === 'readme.md')?.path ?? docFiles[0]?.path ?? ''
  );

  const activeDoc = docFiles.find((f) => f.path === selectedPath) ?? docFiles[0] ?? null;

  // Tauri: markdown bodies are metadata-only until opened — lazy-load.
  const loadingRef = useRef(new Set<string>());
  useEffect(() => {
    if (!isTauriRuntime() || !onLoadFileContent || !activeDoc) return;
    if (activeDoc.content !== undefined || loadingRef.current.has(activeDoc.path)) return;
    loadingRef.current.add(activeDoc.path);
    onLoadFileContent(activeDoc.path).finally(() => {
      loadingRef.current.delete(activeDoc.path);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.path, activeDoc?.content]);

  const handleToggleChecklist = (lineIndex: number) => {
    if (!activeDoc || !onSaveDoc) return;
    const raw = activeDoc.content ?? '';
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const line = lines[lineIndex];
    if (!line) return;
    lines[lineIndex] = line.replace(/\[([ xX])\]/, (_, state: string) =>
      state.toLowerCase() === 'x' ? '[ ]' : '[x]'
    );
    onSaveDoc(activeDoc.path, lines.join('\n'));
  };

  if (docFiles.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="max-w-md text-center space-y-3">
          <EmptyStateIllustration kind="docs" size="md" />
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            No Markdown documentation found
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Add a <span className="font-mono">README.md</span> or files inside{' '}
            <span className="font-mono">docs/</span> to read them here with full Markdown, tables, Mermaid diagrams, and charts.
          </p>
          <button
            type="button"
            onClick={onOpenInFiles}
            className="aven-press mt-2 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            Open File Explorer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col md:flex-row min-h-0 overflow-hidden">
      <div className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[var(--border-hairline)] p-3 space-y-1 max-h-[30vh] md:max-h-none overflow-y-auto">
        <div className="aven-label px-2 py-1.5 text-[var(--text-muted)]">
          Markdown Docs ({docFiles.length})
        </div>
        {docFiles.map((doc) => {
          const active = activeDoc?.path === doc.path;
          return (
            <button
              key={doc.path}
              type="button"
              onClick={() => setSelectedPath(doc.path)}
              className={`w-full flex items-center gap-2 text-left px-2.5 h-8 rounded-lg text-xs font-mono transition-colors ${
                active
                  ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FileExtBadge fileName={doc.name} active={active} onLime={active} inline />
              <span className="truncate">{doc.path}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto">
        {activeDoc && (
          <div className="max-w-3xl mx-auto px-6 sm:px-8 py-8">
            <div className="flex items-center justify-between gap-4 pb-4 mb-6 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2 min-w-0">
                <FileExtBadge fileName={activeDoc.name} active inline />
                <span className="text-xs font-mono text-[var(--text-muted)] truncate">
                  {activeDoc.path}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenInFiles}
                className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors shrink-0"
              >
                <FilePenLine className="h-3.5 w-3.5" />
                Edit in Files
              </button>
            </div>
            <div className="text-[15px] leading-[1.72]">
              {isTauriRuntime() && activeDoc.content === undefined ? (
                <div className="flex items-center gap-2 py-6 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading {activeDoc.name}…
                </div>
              ) : (
                <MarkdownView
                  content={activeDoc.content ?? ''}
                  onToggleChecklist={onSaveDoc ? handleToggleChecklist : undefined}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
