import { ArrowUpCircle, X } from 'lucide-react';
import { AppUpdateInfo } from '../../services/updater';

interface UpdateBannerProps {
  update: AppUpdateInfo;
  installing: boolean;
  onInstall: () => void;
  onDismiss: () => void;
}

export function UpdateBanner({ update, installing, onInstall, onDismiss }: UpdateBannerProps) {
  return (
    <div
      role="status"
      className="aven-overlay fixed top-16 right-4 sm:right-6 z-[70] w-[320px] max-w-[calc(100vw-2rem)] rounded-[20px] p-4 animate-modal-in"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-[10px] bg-[var(--lime)] text-[var(--lime-ink)] flex items-center justify-center shrink-0">
            <ArrowUpCircle className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              AVEN {update.version} available
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
              {update.body
                ? update.body.slice(0, 96)
                : 'A new desktop release is ready to install.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss update notification"
          className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={installing}
          onClick={onDismiss}
          className="aven-press px-3 py-1.5 rounded-[10px] text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
        >
          Later
        </button>
        <button
          type="button"
          disabled={installing}
          onClick={onInstall}
          className="aven-press px-3.5 py-1.5 rounded-[10px] text-[11px] font-semibold bg-[var(--lime)] text-[var(--lime-ink)] hover:bg-[var(--lime-hover)] disabled:opacity-50"
        >
          {installing ? 'Installing…' : 'Install update'}
        </button>
      </div>
    </div>
  );
}
