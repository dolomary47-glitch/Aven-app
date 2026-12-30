import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileUp,
  X,
} from 'lucide-react';
import { ProjectDraftData } from '../../types/aven';
import {
  countDraftTasks,
  parseProjectDraft,
} from '../../services/projectDraft';
import { getTemplateById, projectTypeIdToLabel } from '../../data/templateRegistry';
import { isTauriRuntime } from '../../services/tauriBridge';
import { pickFileDialog, readTextFileAbsolute, fsErrorMessage } from '../../services/fsBridge';

interface DraftImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (data: ProjectDraftData, sourceFileName?: string) => void;
}

export function DraftImportModal({ open, onClose, onImport }: DraftImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [pickError, setPickError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDesktop = isTauriRuntime();

  useEffect(() => {
    if (open) {
      setRawText('');
      setFileName(undefined);
      setPickError(null);
    }
  }, [open]);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseProjectDraft(rawText);
  }, [rawText]);

  if (!open) return null;

  const applyFileContent = (name: string, content: string) => {
    setFileName(name);
    setRawText(content);
    setPickError(null);
  };

  const handleNativePick = async () => {
    setPickError(null);
    try {
      const path = await pickFileDialog('Markdown drafts', ['md', 'markdown', 'txt']);
      if (!path) return;
      const content = await readTextFileAbsolute(path);
      applyFileContent(path.split('/').pop() ?? path, content);
    } catch (err) {
      setPickError(fsErrorMessage(err));
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        applyFileContent(file.name, reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="aven-overlay w-full max-w-2xl rounded-[24px] overflow-hidden flex flex-col max-h-[88vh] animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 flex items-center justify-between border-b border-[var(--border-hairline)]">
          <div>
            <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
              Import Project Draft (.md)
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Imports into Drafts for review — never generates files automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          <div
            role="button"
            tabIndex={0}
            onClick={() => (isDesktop ? void handleNativePick() : fileInputRef.current?.click())}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                isDesktop ? void handleNativePick() : fileInputRef.current?.click();
              }
            }}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] py-6 px-4 cursor-pointer hover:bg-[var(--bg-hover)] transition-colors"
          >
            <FileUp className="h-5 w-5 text-[var(--text-secondary)]" />
            <span className="text-xs font-medium text-[var(--text-primary)]">
              {fileName ? `Loaded: ${fileName}` : 'Choose a project-draft.md file'}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">Or paste Markdown content below</span>
            {!isDesktop && (
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.markdown,text/markdown,text/plain"
                onChange={handleFileChange}
                className="hidden"
              />
            )}
          </div>
          {pickError && (
            <p className="text-xs text-rose-500 flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {pickError}
            </p>
          )}

          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`---\nformat: veyn-project-draft\nschema_version: 1\nproject:\n  name: "My App"\n  type: web_app\n  color: cobalt\n  template: react_vite\n---`}
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />

          {parsed && (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold">
                {parsed.ok ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    Valid blueprint ready to import
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-rose-500">
                    <AlertCircle className="h-4 w-4" />
                    {parsed.validation.errors.length} validation {parsed.validation.errors.length === 1 ? 'error' : 'errors'} found
                  </span>
                )}
              </div>

              {parsed.data && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs border-t border-[var(--border-hairline)] pt-3">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Name</div>
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {parsed.data.project.name || '(missing)'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Template</div>
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {getTemplateById(parsed.data.project.template).name}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Type</div>
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {projectTypeIdToLabel(parsed.data.project.type)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Tasks / Notes</div>
                    <div className="font-medium text-[var(--text-primary)] tabular-nums">
                      {countDraftTasks(parsed.data.tasks)} / {parsed.data.notes.length}
                    </div>
                  </div>
                </div>
              )}

              {parsed.validation.errors.map((e, idx) => (
                <div key={idx} className="text-xs text-rose-500 flex items-start gap-2">
                  <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>
                    <span className="font-mono">{e.field}:</span> {e.message}
                  </span>
                </div>
              ))}

              {parsed.validation.warnings.map((w, idx) => (
                <div key={idx} className="text-xs text-amber-600 dark:text-amber-400 flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>
                    <span className="font-mono">{w.field}:</span> {w.message}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-6 py-4 flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/30">
          <button
            type="button"
            onClick={onClose}
            className="aven-press px-4 py-2 text-xs font-medium rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!parsed?.data || !parsed.ok}
            onClick={() => {
              if (parsed?.data && parsed.ok) {
                onImport(parsed.data, fileName);
                onClose();
              }
            }}
            className="btn-primary px-4 py-2 text-xs font-medium rounded-xl disabled:opacity-50"
          >
            Import to Drafts
          </button>
        </div>
      </div>
    </div>
  );
}
