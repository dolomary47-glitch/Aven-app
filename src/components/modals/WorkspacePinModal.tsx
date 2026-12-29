import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, X } from 'lucide-react';

interface WorkspacePinModalProps {
  open: boolean;
  mode: 'export' | 'import';
  fileName?: string;
  projectCount?: number;
  draftCount?: number;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (pin: string) => void;
}

export function WorkspacePinModal({
  open,
  mode,
  fileName = 'Workspace.aven',
  projectCount = 0,
  draftCount = 0,
  busy = false,
  error = null,
  onClose,
  onSubmit,
}: WorkspacePinModalProps) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '']);
  const [showPin, setShowPin] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (open) {
      setDigits(['', '', '', '']);
      setShowPin(false);
      window.setTimeout(() => inputRefs.current[0]?.focus(), 40);
    }
  }, [open, mode]);

  useEffect(() => {
    if (error && open) {
      setDigits(['', '', '', '']);
      window.setTimeout(() => inputRefs.current[0]?.focus(), 40);
    }
  }, [error, open]);

  if (!open) return null;

  const pin = digits.join('');
  const complete = pin.length === 4;

  const handleDigitChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    // Handle typing or pasting multiple digits
    const chars = clean.slice(0, 4 - index).split('');
    setDigits((prev) => {
      const next = [...prev];
      chars.forEach((ch, offset) => {
        next[index + offset] = ch;
      });
      return next;
    });

    const nextIdx = Math.min(3, index + chars.length);
    inputRefs.current[nextIdx]?.focus();
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
      setDigits((prev) => {
        const next = [...prev];
        next[index - 1] = '';
        return next;
      });
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 3) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', ''];
    pasted.split('').forEach((ch, idx) => {
      next[idx] = ch;
    });
    setDigits(next);
    inputRefs.current[Math.min(3, pasted.length - 1)]?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!complete || busy) return;
    onSubmit(pin);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] animate-fade-in"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'export' ? 'Encrypt workspace export' : 'Unlock workspace archive'}
        onClick={(e) => e.stopPropagation()}
        className="aven-overlay w-full max-w-md rounded-[24px] overflow-hidden animate-modal-in"
      >
        <div className="px-6 py-4 flex items-center justify-between border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center text-[var(--text-primary)]">
              <Lock className="h-4 w-4" />
            </span>
            <h3 className="font-display text-base font-medium tracking-[-0.02em] text-[var(--text-primary)]">
              {mode === 'export' ? 'Protect Workspace.aven' : 'Unlock Workspace.aven'}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="aven-press p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {mode === 'export' ? (
              <>
                Choose a <span className="font-medium text-[var(--text-primary)]">4-digit code</span> to
                encrypt and compress your workspace ({projectCount} project{projectCount === 1 ? '' : 's'},{' '}
                {draftCount} draft{draftCount === 1 ? '' : 's'}). Build folders like{' '}
                <span className="font-mono">node_modules</span> and <span className="font-mono">dist</span>{' '}
                are excluded automatically while <span className="font-mono">.git</span> history is kept.
              </>
            ) : (
              <>
                Enter the <span className="font-medium text-[var(--text-primary)]">4-digit code</span> used
                to encrypt <span className="font-mono text-[var(--text-primary)]">{fileName}</span>.
              </>
            )}
          </p>

          <div className="space-y-2.5">
            <div className="flex items-center justify-center gap-3" onPaste={handlePaste}>
              {digits.map((d, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    inputRefs.current[idx] = el;
                  }}
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={4}
                  autoComplete="off"
                  value={d}
                  onChange={(e) => handleDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  aria-label={`Digit ${idx + 1}`}
                  className={`h-14 w-14 rounded-2xl border text-center font-mono text-2xl font-semibold bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none transition-colors tabular-nums ${
                    error
                      ? 'border-red-500/60 focus:border-red-500'
                      : 'border-[var(--border-hairline)] focus:border-[var(--lime)]'
                  }`}
                />
              ))}
            </div>

            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              >
                {showPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showPin ? 'Hide code' : 'Show code'}
              </button>
            </div>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-500 text-center">
              {error}
            </div>
          )}

          {mode === 'export' && !error && (
            <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)] leading-relaxed">
              <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                Encrypted with AES-256-GCM. Remember this code—there is no recovery key if lost.
              </span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="aven-press px-4 py-2 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!complete || busy}
              className="btn-primary px-5 py-2 rounded-xl text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {busy
                ? mode === 'export'
                  ? 'Encrypting…'
                  : 'Unlocking…'
                : mode === 'export'
                  ? 'Export Workspace.aven'
                  : 'Unlock & Import'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
