import { useMemo, useState } from 'react';
import { Check, Copy, Sparkles, Upload, X } from 'lucide-react';
import { ProjectTypeId, TemplateId } from '../../types/aven';
import { PROJECT_TEMPLATES, PROJECT_TYPES } from '../../data/templateRegistry';
import { buildAiDraftPrompt } from '../../services/projectDraft';
import { AvenSelect } from '../common/AvenSelect';

interface AiPromptModalProps {
  open: boolean;
  onClose: () => void;
  onOpenImport: () => void;
}

export function AiPromptModal({ open, onClose, onOpenImport }: AiPromptModalProps) {
  const [idea, setIdea] = useState('');
  const [preferredTemplate, setPreferredTemplate] = useState<TemplateId | ''>('');
  const [preferredType, setPreferredType] = useState<ProjectTypeId | ''>('');
  const [copied, setCopied] = useState(false);

  const prompt = useMemo(
    () =>
      buildAiDraftPrompt({
        idea,
        preferredTemplate,
        preferredType,
      }),
    [idea, preferredTemplate, preferredType]
  );

  if (!open) return null;

  const handleCopy = () => {
    navigator.clipboard?.writeText(prompt).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="aven-overlay w-full max-w-3xl rounded-[24px] overflow-hidden flex flex-col max-h-[90vh] animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 flex items-center justify-between border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-amber-500" />
            <div>
              <h2 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                Create Draft Using AI Prompt
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                No API key required. Copy this structured prompt into any AI chat, then import the returned <span className="font-mono">project-draft.md</span>.
              </p>
            </div>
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
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Describe your project idea
            </label>
            <textarea
              rows={3}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="e.g. A local-first habit tracker API with daily reminders, streaks, and Markdown export."
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Preferred template <span className="text-[var(--text-muted)] font-normal">(optional)</span>
              </label>
              <AvenSelect
                value={preferredTemplate}
                onChange={(val) => setPreferredTemplate(val as TemplateId | '')}
                ariaLabel="Preferred template"
                searchable
                searchPlaceholder="Search templates…"
                className="w-full"
                options={[
                  { value: '', label: 'Let AI suggest' },
                  ...PROJECT_TEMPLATES.map((t) => ({
                    value: t.id,
                    label: t.name,
                    description: t.defaultType,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Preferred project type <span className="text-[var(--text-muted)] font-normal">(optional)</span>
              </label>
              <AvenSelect
                value={preferredType}
                onChange={(val) => setPreferredType(val as ProjectTypeId | '')}
                ariaLabel="Preferred project type"
                className="w-full"
                options={[
                  { value: '', label: 'Let AI suggest' },
                  ...PROJECT_TYPES.map((t) => ({
                    value: t.id,
                    label: t.label,
                  })),
                ]}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Copyable Prompt
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="aven-press inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Copied' : 'Copy prompt'}
              </button>
            </div>
            <pre className="max-h-64 overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[11px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
              {prompt}
            </pre>
          </div>
        </div>

        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/30">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenImport();
            }}
            className="aven-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Returned .md
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="aven-press px-4 py-2 text-xs font-medium rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied to Clipboard' : 'Copy Prompt'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
