import React, { useEffect, useState } from 'react';
import { Check, Copy, ImageOff, Video } from 'lucide-react';
import { getNoteMediaUrl } from '../../services/noteMedia';
import { MermaidBlock } from './MermaidBlock';
import { ChartBlock } from './ChartBlock';
import { AvenVideoPlayer } from './AvenVideoPlayer';

interface MarkdownViewProps {
  content: string;
  className?: string;
  onToggleChecklist?: (lineIndex: number) => void;
}

// Vault media refs: `veyn-media://` (current) and `aven-media://`
// (pre-rebrand note content) both resolve through the media vault.
const MEDIA_SCHEMES = ['veyn-media://', 'aven-media://'];

function mediaId(src: string): string | null {
  for (const scheme of MEDIA_SCHEMES) {
    if (src.startsWith(scheme)) return src.slice(scheme.length);
  }
  return null;
}

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (mediaId(trimmed) !== null) return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('#')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function useResolvedMediaUrl(src: string): { url: string | null; loading: boolean } {
  const isMedia = mediaId(src) !== null;
  const [url, setUrl] = useState<string | null>(() =>
    isMedia ? null : isSafeUrl(src) ? src : null
  );
  const [loading, setLoading] = useState<boolean>(isMedia);

  useEffect(() => {
    let active = true;
    const id = mediaId(src);
    if (id === null) {
      setUrl(isSafeUrl(src) ? src : null);
      setLoading(false);
      return;
    }

    setLoading(true);
    getNoteMediaUrl(id).then((resolved) => {
      if (active) {
        setUrl(resolved);
        setLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, [src]);

  return { url, loading };
}

function NoteImage({ alt, src }: { alt: string; src: string }) {
  const { url, loading } = useResolvedMediaUrl(src);

  if (loading) {
    return (
      <div className="my-4 h-36 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-[var(--text-muted)]">
        Loading image…
      </div>
    );
  }

  if (!url) {
    return (
      <div className="my-4 px-4 py-6 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
        <ImageOff className="h-4 w-4" />
        <span>Image unavailable ({alt || 'attachment'})</span>
      </div>
    );
  }

  return (
    <figure className="my-4 space-y-1.5">
      <img
        src={url}
        alt={alt}
        className="max-w-full max-h-[420px] rounded-xl border border-[var(--border-hairline)] object-contain bg-[var(--bg-canvas)]"
      />
      {alt && (
        <figcaption className="text-[11px] text-[var(--text-muted)] italic">
          {alt}
        </figcaption>
      )}
    </figure>
  );
}

function NoteVideo({ title, src }: { title: string; src: string }) {
  const { url, loading } = useResolvedMediaUrl(src);

  if (loading) {
    return (
      <div className="my-4 h-40 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-[var(--text-muted)]">
        Loading video…
      </div>
    );
  }

  if (!url) {
    return (
      <div className="my-4 px-4 py-6 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
        <Video className="h-4 w-4" />
        <span>Video unavailable ({title || 'attachment'})</span>
      </div>
    );
  }

  return (
    <figure className="my-4 space-y-1.5">
      <AvenVideoPlayer src={url} title={title} />
      {title && (
        <figcaption className="text-[11px] text-[var(--text-muted)] italic">
          {title}
        </figcaption>
      )}
    </figure>
  );
}

function CodeFence({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="my-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--terminal-bg)] overflow-hidden">
      <div className="px-3.5 py-1.5 flex items-center justify-between text-[11px] font-mono text-[#8B95A7] border-b border-[var(--terminal-border)]">
        <span>{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 hover:text-[#EEF1F5] transition-colors"
        >
          {copied ? <Check className="h-3 w-3 text-[#B7F452]" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3.5 text-xs font-mono leading-relaxed text-[var(--terminal-text)] m-0 overflow-x-auto">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  // Safe inline parser: bold, italic, underline <u>...</u>, highlight ==...==, strikethrough ~~...~~, inline code, links
  const pattern =
    /(\*\*[^*]+\*\*|~~[^~]+~~|==[^=]+==|<u>[^<]+<\/u>|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];

    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-[var(--text-primary)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      parts.push(
        <del key={`${keyPrefix}-s-${idx}`} className="line-through opacity-75">
          {token.slice(2, -2)}
        </del>
      );
    } else if (token.startsWith('==') && token.endsWith('==')) {
      parts.push(
        <mark
          key={`${keyPrefix}-m-${idx}`}
          className="px-1 py-0.5 rounded bg-[#B7F452]/55 dark:bg-[#B7F452]/30 text-[var(--text-primary)]"
        >
          {token.slice(2, -2)}
        </mark>
      );
    } else if (token.startsWith('<u>') && token.endsWith('</u>')) {
      parts.push(
        <u key={`${keyPrefix}-u-${idx}`} className="underline underline-offset-4 decoration-2 decoration-[var(--lime)]">
          {token.slice(3, -4)}
        </u>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono text-[0.86em] text-[var(--text-primary)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[') && token.includes('](') && token.endsWith(')')) {
      const splitIdx = token.indexOf('](');
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1);
      if (isSafeUrl(href)) {
        parts.push(
          <a
            key={`${keyPrefix}-a-${idx}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-sky-400 underline underline-offset-2 hover:opacity-80"
          >
            {label}
          </a>
        );
      } else {
        parts.push(label);
      }
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }

    lastIndex = pattern.lastIndex;
    idx += 1;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

/**
 * Full safe React-element Markdown renderer supporting formatting, checklists, tables,
 * images (IndexedDB), videos (IndexedDB), Mermaid diagrams, and SVG charts/graphs.
 */
export function MarkdownView({
  content,
  className = '',
  onToggleChecklist,
}: MarkdownViewProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Fenced code / mermaid / chart block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      const lang = trimmed.slice(3).trim().toLowerCase();
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      const body = codeLines.join('\n');

      if (lang === 'mermaid') {
        blocks.push(<MermaidBlock key={`mermaid-${i}`} code={body} />);
      } else if (lang === 'chart' || lang === 'graph') {
        blocks.push(<ChartBlock key={`chart-${i}`} code={body} />);
      } else {
        blocks.push(<CodeFence key={`code-${i}`} lang={lang} code={body} />);
      }
      continue;
    }

    // Blank line
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-6 border-[var(--border-hairline)]" />);
      i += 1;
      continue;
    }

    // Standalone image: ![alt](src)
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      blocks.push(<NoteImage key={`img-${i}`} alt={imgMatch[1]} src={imgMatch[2]} />);
      i += 1;
      continue;
    }

    // Standalone video: @video[title](src)
    const vidMatch = trimmed.match(/^@video\[([^\]]*)\]\(([^)]+)\)$/);
    if (vidMatch) {
      blocks.push(<NoteVideo key={`vid-${i}`} title={vidMatch[1]} src={vidMatch[2]} />);
      i += 1;
      continue;
    }

    // Headings
    if (line.startsWith('#### ')) {
      blocks.push(
        <h4 key={`h4-${i}`} className="mt-5 mb-1.5 text-[0.95em] font-semibold text-[var(--text-primary)]">
          {renderInline(line.slice(5), `h4-${i}`)}
        </h4>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('### ')) {
      blocks.push(
        <h3 key={`h3-${i}`} className="mt-6 mb-2 text-[1.12em] font-semibold text-[var(--text-primary)]">
          {renderInline(line.slice(4), `h3-${i}`)}
        </h3>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push(
        <h2
          key={`h2-${i}`}
          className="mt-7 mb-2.5 pb-1.5 border-b border-[var(--border-hairline)] text-[1.32em] font-semibold tracking-tight text-[var(--text-primary)]"
        >
          {renderInline(line.slice(3), `h2-${i}`)}
        </h2>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push(
        <h1 key={`h1-${i}`} className="mt-1 mb-3 text-[1.68em] font-bold tracking-tight text-[var(--text-primary)]">
          {renderInline(line.slice(2), `h1-${i}`)}
        </h1>
      );
      i += 1;
      continue;
    }

    // GFM Markdown table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\s*\|[\s:-]+\|/.test(lines[i + 1])
    ) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseRow(line);
      i += 2; // skip separator row
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }

      blocks.push(
        <div key={`tbl-${i}`} className="my-4 overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
          <table className="w-full text-left border-collapse text-[0.9em]">
            <thead>
              <tr className="bg-[var(--bg-canvas)] border-b border-[var(--border-hairline)]">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3.5 py-2 font-semibold text-[var(--text-primary)]">
                    {renderInline(h, `th-${i}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {rows.map((r, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3.5 py-2 text-[var(--text-secondary)]">
                      {renderInline(r[cIdx] ?? '', `td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('> ')) {
        quoteLines.push(lines[i].slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-4 pl-4 pr-3 py-2.5 rounded-r-xl border-l-[3px] border-[var(--lime)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)] italic space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx} className="m-0">
              {renderInline(ql, `bq-${i}-${idx}`)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Interactive checklist: - [ ] / - [x]
    if (/^[-*]\s+\[( |x|X)\]\s+/.test(trimmed)) {
      const items: Array<{ lineIdx: number; checked: boolean; text: string }> = [];
      while (i < lines.length && /^[-*]\s+\[( |x|X)\]\s+/.test(lines[i].trim())) {
        const m = lines[i].trim().match(/^[-*]\s+\[( |x|X)\]\s+(.*)$/);
        if (m) {
          items.push({ lineIdx: i, checked: m[1].toLowerCase() === 'x', text: m[2] });
        }
        i += 1;
      }
      blocks.push(
        <div key={`chk-${i}`} className="my-3 space-y-1.5">
          {items.map((item) => (
            <button
              key={item.lineIdx}
              type="button"
              disabled={!onToggleChecklist}
              onClick={() => onToggleChecklist?.(item.lineIdx)}
              className={`w-full flex items-start gap-2.5 text-left ${
                onToggleChecklist ? 'cursor-pointer group' : 'cursor-default'
              }`}
            >
              <span
                className={`mt-1 h-4 w-4 rounded-[5px] flex items-center justify-center shrink-0 border transition-colors ${
                  item.checked
                    ? 'bg-[var(--lime)] border-[var(--lime)] text-[var(--lime-ink)]'
                    : 'border-[var(--border-strong)] group-hover:border-[var(--text-primary)]'
                }`}
              >
                {item.checked && <Check className="h-3 w-3" />}
              </span>
              <span
                className={`${
                  item.checked ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {renderInline(item.text, `chk-${item.lineIdx}`)}
              </span>
            </button>
          ))}
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (
        i < lines.length &&
        /^[-*]\s+/.test(lines[i].trim()) &&
        !/^[-*]\s+\[( |x|X)\]\s+/.test(lines[i].trim())
      ) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-3 space-y-1.5 pl-5 list-disc text-[var(--text-secondary)]">
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInline(item, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-3 space-y-1.5 pl-5 list-decimal text-[var(--text-secondary)]">
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInline(item, `ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const para: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].startsWith('#') &&
      !lines[i].startsWith('>') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('![') &&
      !lines[i].trim().startsWith('@video[') &&
      !lines[i].trim().startsWith('|') &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${i}`} className="my-3 text-[var(--text-secondary)]">
        {renderInline(para.join(' '), `p-${i}`)}
      </p>
    );
  }

  return <div className={`max-w-[74ch] ${className}`}>{blocks}</div>;
}
