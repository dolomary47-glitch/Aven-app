import { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';

interface MermaidBlockProps {
  code: string;
}

let lastTheme: 'dark' | 'default' | null = null;

function isDarkMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

export function MermaidBlock({ code }: MermaidBlockProps) {
  const rawId = useId();
  const safeId = `mermaid_${rawId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const trimmed = code.trim();
    if (!trimmed) {
      setSvg('');
      setError(null);
      return;
    }

    const theme = isDarkMode() ? 'dark' : 'default';
    if (lastTheme !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        theme,
        securityLevel: 'strict',
        fontFamily: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
      });
      lastTheme = theme;
    }

    const renderId = `${safeId}_${Date.now()}`;
    mermaid
      .render(renderId, trimmed)
      .then((res) => {
        if (!cancelled) {
          setSvg(res.svg);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSvg('');
          setError(err instanceof Error ? err.message : 'Invalid Mermaid syntax');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, safeId]);

  if (error) {
    return (
      <div className="my-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs space-y-1.5">
        <div className="font-semibold text-amber-700 dark:text-amber-300">
          Mermaid diagram syntax issue
        </div>
        <div className="font-mono text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap">
          {error.slice(0, 220)}
        </div>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="my-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-6 text-center text-xs text-[var(--text-muted)]">
        Rendering diagram…
      </div>
    );
  }

  return (
    <div className="my-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-4 overflow-x-auto">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
          Mermaid Diagram
        </span>
      </div>
      {/* mermaid.render runs with securityLevel: 'strict' which sanitizes output SVG */}
      <div
        className="flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
}
