import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type AvenMenuEntry =
  | {
      type?: 'item';
      id: string;
      label: string;
      icon?: React.ReactNode;
      trailing?: React.ReactNode;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    }
  | {
      type: 'separator';
      id: string;
    }
  | {
      type: 'label';
      id: string;
      label: string;
    };

export interface AvenMenuAnchor {
  rect?: DOMRect | null;
  point?: { x: number; y: number } | null;
}

interface AvenMenuProps {
  open: boolean;
  anchor: AvenMenuAnchor | null;
  items: AvenMenuEntry[];
  onClose: () => void;
  align?: 'left' | 'right';
  width?: number;
  maxHeight?: number;
  ariaLabel?: string;
  returnFocusEl?: HTMLElement | null;
}

export function AvenMenu({
  open,
  anchor,
  items,
  onClose,
  align = 'left',
  width = 200,
  maxHeight = 320,
  ariaLabel = 'Context menu',
  returnFocusEl,
}: AvenMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const selectableIndices = items
    .map((item, idx) =>
      (item.type === undefined || item.type === 'item') && !item.disabled ? idx : -1
    )
    .filter((idx) => idx >= 0);

  const updatePosition = () => {
    if (!anchor) return;
    const edgeMargin = 8;
    const gap = 6;
    const menuEl = menuRef.current;
    const measuredHeight = menuEl ? Math.min(maxHeight, menuEl.scrollHeight + 12) : Math.min(maxHeight, items.length * 36 + 16);
    const clampedWidth = Math.min(width, window.innerWidth - edgeMargin * 2);

    let left = edgeMargin;
    let top: number | undefined;
    let bottom: number | undefined;

    if (anchor.point) {
      const { x, y } = anchor.point;
      left = x;
      if (left + clampedWidth > window.innerWidth - edgeMargin) {
        left = Math.max(edgeMargin, x - clampedWidth);
      }
      const spaceBelow = window.innerHeight - y - edgeMargin;
      const spaceAbove = y - edgeMargin;
      if (spaceBelow < measuredHeight && spaceAbove > spaceBelow) {
        bottom = Math.max(edgeMargin, window.innerHeight - y);
      } else {
        top = Math.min(y, Math.max(edgeMargin, window.innerHeight - edgeMargin - measuredHeight));
      }
    } else if (anchor.rect) {
      const rect = anchor.rect;
      left = align === 'right' ? rect.right - clampedWidth : rect.left;
      if (left + clampedWidth > window.innerWidth - edgeMargin) {
        left = window.innerWidth - edgeMargin - clampedWidth;
      }
      if (left < edgeMargin) left = edgeMargin;

      const spaceBelow = window.innerHeight - rect.bottom - edgeMargin;
      const spaceAbove = rect.top - edgeMargin;
      if (spaceBelow < measuredHeight && spaceAbove > spaceBelow) {
        bottom = window.innerHeight - rect.top + gap;
      } else {
        top = rect.bottom + gap;
      }
    }

    setMenuStyle({
      position: 'fixed',
      left,
      top,
      bottom,
      width: clampedWidth,
      maxHeight,
      zIndex: 95,
    });
  };

  useLayoutEffect(() => {
    if (!open || !anchor) return;
    updatePosition();
    setActiveIndex(-1);
    // Re-run once mounted to use real measured height for crisp edge clamping
    const raf = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, anchor?.rect?.left, anchor?.rect?.top, anchor?.point?.x, anchor?.point?.y, width, align, items.length]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        returnFocusEl?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (selectableIndices.length === 0) return;
        const pos = selectableIndices.indexOf(activeIndex);
        const nextIdx = selectableIndices[(pos + 1) % selectableIndices.length];
        setActiveIndex(nextIdx);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (selectableIndices.length === 0) return;
        const pos = selectableIndices.indexOf(activeIndex);
        const nextIdx =
          selectableIndices[(pos - 1 + selectableIndices.length) % selectableIndices.length];
        setActiveIndex(nextIdx);
      } else if (e.key === 'Home') {
        e.preventDefault();
        if (selectableIndices.length > 0) setActiveIndex(selectableIndices[0]);
      } else if (e.key === 'End') {
        e.preventDefault();
        if (selectableIndices.length > 0) {
          setActiveIndex(selectableIndices[selectableIndices.length - 1]);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (activeIndex >= 0) {
          const item = items[activeIndex];
          if (item && (item.type === undefined || item.type === 'item') && !item.disabled) {
            e.preventDefault();
            e.stopPropagation();
            onClose();
            item.onSelect();
          }
        }
      } else if (e.key === 'Tab') {
        onClose();
      }
    };

    const handleWindowDismiss = (e: Event) => {
      // Allow scrolling inside the menu itself without dismissing
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleWindowDismiss);
    window.addEventListener('scroll', handleWindowDismiss, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleWindowDismiss);
      window.removeEventListener('scroll', handleWindowDismiss, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex, items, onClose, returnFocusEl]);

  if (!open || !anchor) return null;

  return createPortal(
    <>
      {/* Transparent shield absorbs outside clicks/right-clicks so underlying cards don't trigger */}
      <div
        className="fixed inset-0"
        style={{ zIndex: 94 }}
        onMouseDown={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      />
      <div
        ref={menuRef}
        role="menu"
        aria-label={ariaLabel}
        style={menuStyle}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        className="aven-overlay rounded-[16px] p-1.5 space-y-0.5 overflow-y-auto animate-modal-in text-[var(--text-primary)]"
      >
        {items.map((item, idx) => {
          if (item.type === 'separator') {
            return (
              <div
                key={item.id}
                role="separator"
                className="my-1 mx-1 border-t border-[var(--border-hairline)]"
              />
            );
          }

          if (item.type === 'label') {
            return (
              <div
                key={item.id}
                className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)] select-none"
              >
                {item.label}
              </div>
            );
          }

          const isActive = activeIndex === idx;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onMouseEnter={() => !item.disabled && setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(-1)}
              onClick={(e) => {
                e.stopPropagation();
                if (item.disabled) return;
                onClose();
                item.onSelect();
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[10px] text-left text-xs transition-colors duration-[120ms] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                item.danger
                  ? isActive
                    ? 'bg-red-500/12 text-red-500'
                    : 'text-red-500 hover:bg-red-500/10'
                  : isActive
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {item.icon && (
                  <span
                    className={`shrink-0 flex items-center ${
                      item.danger ? 'text-red-500' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {item.icon}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </span>
              {item.trailing && <span className="shrink-0">{item.trailing}</span>}
            </button>
          );
        })}
      </div>
    </>,
    document.body
  );
}
