import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface AvenSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  leading?: React.ReactNode;
  dotColor?: string;
  disabled?: boolean;
}

export type AvenSelectVariant = 'field' | 'pill' | 'compact' | 'terminal' | 'ghost';

interface AvenSelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: Array<AvenSelectOption<T>>;
  placeholder?: string;
  ariaLabel?: string;
  variant?: AvenSelectVariant;
  className?: string;
  menuClassName?: string;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  align?: 'left' | 'right';
  minMenuWidth?: number;
  mono?: boolean;
}

export function AvenSelect<T extends string = string>({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  ariaLabel,
  variant = 'field',
  className = '',
  menuClassName = '',
  disabled = false,
  searchable = false,
  searchPlaceholder = 'Filter…',
  align = 'left',
  minMenuWidth,
  mono = false,
}: AvenSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.description?.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q)
    );
  }, [options, query, searchable]);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const edgeMargin = 8;
    const estimatedHeight = Math.min(288, filteredOptions.length * 36 + (searchable ? 48 : 16));
    const spaceBelow = window.innerHeight - rect.bottom - edgeMargin;
    const spaceAbove = rect.top - edgeMargin;
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    const width = Math.max(rect.width, minMenuWidth ?? 168);
    const clampedWidth = Math.min(width, window.innerWidth - edgeMargin * 2);

    let left = align === 'right' ? rect.right - clampedWidth : rect.left;
    if (left + clampedWidth > window.innerWidth - edgeMargin) {
      left = window.innerWidth - edgeMargin - clampedWidth;
    }
    if (left < edgeMargin) left = edgeMargin;

    const maxHeight = Math.max(
      120,
      Math.min(288, openUpward ? spaceAbove - gap : spaceBelow - gap)
    );

    const style: React.CSSProperties = {
      position: 'fixed',
      left,
      width: clampedWidth,
      maxHeight,
      zIndex: 90,
    };

    if (openUpward) {
      style.bottom = window.innerHeight - rect.top + gap;
    } else {
      style.top = rect.bottom + gap;
    }

    setMenuStyle(style);
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = filteredOptions.findIndex((opt) => opt.value === value && !opt.disabled);
    setActiveIndex(idx >= 0 ? idx : filteredOptions.findIndex((opt) => !opt.disabled));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, filteredOptions.length, align, minMenuWidth]);

  useEffect(() => {
    if (!open) return;
    if (searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleWindowChange = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      updatePosition();
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleWindowChange);
    window.addEventListener('scroll', handleWindowChange, true);
    window.addEventListener('keydown', handleEscape, true);

    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleWindowChange);
      window.removeEventListener('scroll', handleWindowChange, true);
      window.removeEventListener('keydown', handleEscape, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, searchable]);

  const closeMenu = () => {
    setOpen(false);
    setQuery('');
  };

  const handleSelect = (opt: AvenSelectOption<T>) => {
    if (opt.disabled) return;
    onChange(opt.value);
    closeMenu();
    triggerRef.current?.focus();
  };

  const moveActive = (delta: number) => {
    if (filteredOptions.length === 0) return;
    let next = activeIndex;
    for (let i = 0; i < filteredOptions.length; i++) {
      next = (next + delta + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[next].disabled) {
        setActiveIndex(next);
        const el = menuRef.current?.querySelector(`[data-option-idx="${next}"]`);
        el?.scrollIntoView({ block: 'nearest' });
        break;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const first = filteredOptions.findIndex((opt) => !opt.disabled);
      setActiveIndex(first);
    } else if (e.key === 'End') {
      e.preventDefault();
      for (let i = filteredOptions.length - 1; i >= 0; i--) {
        if (!filteredOptions[i].disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = filteredOptions[activeIndex];
      if (opt) handleSelect(opt);
    } else if (e.key === 'Tab') {
      closeMenu();
    }
  };

  const variantClasses: Record<AvenSelectVariant, string> = {
    field:
      'px-3 py-2 text-sm rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)]',
    pill:
      'h-10 px-4 text-xs rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]',
    compact:
      'px-2.5 py-1.5 text-[11px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]',
    terminal:
      'px-2.5 py-1 text-[11px] font-mono rounded-lg border border-[var(--terminal-border)] bg-[var(--terminal-bg)] text-[#C8D0DC] hover:border-[rgba(238,241,245,0.2)] hover:text-[var(--terminal-text)]',
    ghost:
      'px-2 py-1 text-xs rounded-lg border border-transparent bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]',
  };

  const isTerminal = variant === 'terminal';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`aven-press inline-flex items-center justify-between gap-2 text-left whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          mono ? 'font-mono' : ''
        } ${variantClasses[variant]} ${
          open
            ? isTerminal
              ? 'border-[rgba(238,241,245,0.28)]'
              : 'border-[var(--border-strong)]'
            : ''
        } ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selectedOption?.dotColor && (
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: selectedOption.dotColor }}
            />
          )}
          {selectedOption?.leading && (
            <span className="shrink-0 flex items-center">{selectedOption.leading}</span>
          )}
          <span
            className={`truncate ${
              selectedOption
                ? ''
                : isTerminal
                  ? 'text-[#737D8C]'
                  : 'text-[var(--text-muted)]'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-[160ms] ${
            isTerminal ? 'text-[#8B95A7]' : 'text-[var(--text-muted)]'
          } ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            style={menuStyle}
            onKeyDown={handleKeyDown}
            onMouseDown={(e) => e.stopPropagation()}
            className={`rounded-[16px] p-1.5 flex flex-col overflow-hidden animate-modal-in ${
              isTerminal
                ? 'bg-[var(--terminal-header)] border border-[var(--terminal-border)] shadow-[var(--shadow-overlay)] text-[var(--terminal-text)]'
                : 'aven-overlay text-[var(--text-primary)]'
            } ${menuClassName}`}
          >
            {searchable && (
              <div
                className={`relative mb-1.5 px-1 pb-1.5 border-b ${
                  isTerminal ? 'border-[var(--terminal-border)]' : 'border-[var(--border-hairline)]'
                }`}
              >
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-[10px]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={searchPlaceholder}
                  className={`w-full pl-7 pr-2 py-1.5 text-xs rounded-[10px] focus:outline-none ${
                    isTerminal
                      ? 'bg-[var(--terminal-bg)] text-[var(--terminal-text)] placeholder:text-[#6B7484]'
                      : 'bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]'
                  }`}
                />
              </div>
            )}

            <div className="overflow-y-auto flex-1 space-y-0.5">
              {filteredOptions.length === 0 ? (
                <div
                  className={`px-3 py-4 text-center text-xs ${
                    isTerminal ? 'text-[#737D8C]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  No matches
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const selected = opt.value === value;
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      data-option-idx={idx}
                      aria-selected={selected}
                      disabled={opt.disabled}
                      onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[10px] text-left text-xs transition-colors duration-[120ms] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        mono ? 'font-mono' : ''
                      } ${
                        selected
                          ? isTerminal
                            ? 'bg-[rgba(183,244,82,0.14)] text-[var(--lime)] font-medium'
                            : 'bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                          : active
                            ? isTerminal
                              ? 'bg-[rgba(238,241,245,0.08)] text-[var(--terminal-text)]'
                              : 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                            : isTerminal
                              ? 'text-[#C8D0DC]'
                              : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {opt.dotColor && (
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: opt.dotColor }}
                          />
                        )}
                        {opt.leading && (
                          <span className="shrink-0 flex items-center">{opt.leading}</span>
                        )}
                        <span className="min-w-0">
                          <span className="block truncate">{opt.label}</span>
                          {opt.description && (
                            <span
                              className={`block text-[10px] truncate mt-0.5 font-normal ${
                                isTerminal ? 'text-[#737D8C]' : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {opt.description}
                            </span>
                          )}
                        </span>
                      </span>
                      {selected && (
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isTerminal ? 'text-[var(--lime)]' : 'text-[var(--text-primary)]'
                          }`}
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
