import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

interface AvenDatePickerProps {
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  align?: 'left' | 'right';
  disabled?: boolean;
  clearable?: boolean;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseIsoDate(iso: string): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplayDate(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return '';
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function buildCalendarGrid(year: number, month: number): Array<{ date: Date; iso: string; inMonth: boolean }> {
  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const startDate = new Date(year, month, 1 - startOffset);

  const cells: Array<{ date: Date; iso: string; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    cells.push({
      date: d,
      iso: toIsoDate(d),
      inMonth: d.getMonth() === month,
    });
  }
  return cells;
}

export function AvenDatePicker({
  value,
  onChange,
  placeholder = 'Select date',
  ariaLabel = 'Choose date',
  className = '',
  align = 'right',
  disabled = false,
  clearable = true,
}: AvenDatePickerProps) {
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => (parseIsoDate(value) ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parseIsoDate(value) ?? new Date()).getMonth());
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const displayLabel = useMemo(() => formatDisplayDate(value), [value]);
  const cells = useMemo(() => buildCalendarGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const edgeMargin = 8;
    const width = Math.min(280, window.innerWidth - edgeMargin * 2);
    const estimatedHeight = 332;

    let left = align === 'right' ? rect.right - width : rect.left;
    if (left + width > window.innerWidth - edgeMargin) {
      left = window.innerWidth - edgeMargin - width;
    }
    if (left < edgeMargin) left = edgeMargin;

    const spaceBelow = window.innerHeight - rect.bottom - edgeMargin;
    const spaceAbove = rect.top - edgeMargin;
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    setMenuStyle({
      position: 'fixed',
      left,
      width,
      zIndex: 95,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + gap }
        : { top: rect.bottom + gap }),
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const base = parseIsoDate(value) ?? new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
    updatePosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleWindowChange = () => updatePosition();

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleWindowChange);
    window.addEventListener('scroll', handleWindowChange, true);

    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleWindowChange);
      window.removeEventListener('scroll', handleWindowChange, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDate = (iso: string) => {
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleJumpToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    onChange(toIsoDate(now));
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <div className={`relative flex items-center ${className}`}>
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={ariaLabel}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          className={`aven-press w-full inline-flex items-center justify-between gap-2 px-3 py-2 text-xs rounded-xl border bg-[var(--bg-canvas)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            open
              ? 'border-[var(--border-strong)]'
              : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Calendar className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
            <span
              className={`truncate tabular-nums ${
                displayLabel ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {displayLabel || placeholder}
            </span>
          </span>
          {clearable && value && !disabled ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear date"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0"
            >
              <X className="h-3 w-3" />
            </span>
          ) : null}
        </button>
      </div>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Calendar date picker"
            style={menuStyle}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="aven-overlay rounded-[16px] p-3 animate-modal-in select-none"
          >
            {/* Month / Year header */}
            <div className="flex items-center justify-between mb-2.5">
              <button
                type="button"
                onClick={goPrevMonth}
                aria-label="Previous month"
                className="aven-press h-7 w-7 rounded-[10px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setViewYear(now.getFullYear());
                  setViewMonth(now.getMonth());
                }}
                title="Jump to current month"
                className="px-2 py-1 rounded-[10px] text-xs font-semibold tracking-[-0.01em] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors tabular-nums"
              >
                {MONTHS[viewMonth]} {viewYear}
              </button>

              <button
                type="button"
                onClick={goNextMonth}
                aria-label="Next month"
                className="aven-press h-7 w-7 rounded-[10px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Weekday labels */}
            <div className="grid grid-cols-7 gap-0.5 mb-1">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="h-6 flex items-center justify-center text-[10px] font-medium uppercase tracking-[0.05em] text-[var(--text-muted)]"
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Day cells */}
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((cell) => {
                const isSelected = cell.iso === value;
                const isToday = cell.iso === todayIso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => handleSelectDate(cell.iso)}
                    aria-label={formatDisplayDate(cell.iso)}
                    aria-pressed={isSelected}
                    className={`aven-press h-8 w-full rounded-[10px] text-xs tabular-nums flex items-center justify-center transition-colors duration-[120ms] cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--lime)] text-[var(--lime-ink)] font-semibold'
                        : isToday
                          ? 'ring-1 ring-[var(--border-strong)] text-[var(--text-primary)] font-semibold hover:bg-[var(--bg-hover)]'
                          : cell.inMonth
                            ? 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                            : 'text-[var(--text-muted)] opacity-40 hover:opacity-80 hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {cell.date.getDate()}
                  </button>
                );
              })}
            </div>

            {/* Footer actions */}
            <div className="mt-2.5 pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleJumpToday}
                className="aven-press px-2.5 py-1 rounded-[10px] text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Today
              </button>
              {clearable && value ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className="aven-press px-2.5 py-1 rounded-[10px] text-[11px] font-medium text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10"
                >
                  Clear
                </button>
              ) : (
                <span className="text-[10px] font-mono text-[var(--text-muted)] pr-1">
                  YYYY-MM-DD
                </span>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
