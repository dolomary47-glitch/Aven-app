import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  Bold,
  Check,
  Code2,
  GitFork,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Layers,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Plus,
  Quote,
  Redo2,
  Search,
  Strikethrough,
  Table2,
  Trash2,
  Underline,
  Undo2,
  Video,
} from 'lucide-react';
import {
  NoteAlign,
  NoteFontFamily,
  NoteThemeColor,
  Project,
  ProjectNote,
} from '../../types/aven';
import { makeId } from '../../services/storage';
import { AvenSelect } from '../common/AvenSelect';
import {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  saveNoteMedia,
} from '../../services/noteMedia';
import { MarkdownView } from '../common/MarkdownView';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';

interface WorkspaceNotesProps {
  project: Project;
  onAddNote: (note: ProjectNote) => void;
  onUpdateNote: (noteId: string, patch: Partial<ProjectNote>) => void;
  onDeleteNote: (noteId: string) => void;
}

type SortMode = 'updated' | 'created' | 'title';
type EditorMode = 'edit' | 'split' | 'preview';

const NOTE_THEMES: Record<
  NoteThemeColor,
  {
    label: string;
    cardBg: string;
    cardBorder: string;
    sheetBg: string;
    swatchBg: string;
    swatchInk: string;
    pillBg: string;
    titleInk: string;
  }
> = {
  default: {
    label: 'Clean',
    cardBg: 'bg-[#ECEEE9] dark:bg-[#22252A]',
    cardBorder: 'border-[#DCE0D8] dark:border-white/10',
    sheetBg: 'bg-[var(--bg-surface)] dark:bg-[#17191D]',
    swatchBg: 'bg-[var(--bg-surface)] dark:bg-[#1D2025]',
    swatchInk: 'text-[var(--text-primary)]',
    pillBg: 'bg-white/75 text-[#52565E] dark:bg-white/10 dark:text-[#C5CAD3]',
    titleInk: 'text-[#202420] dark:text-[#F3F4F6]',
  },
  sage: {
    label: 'Sage',
    cardBg: 'bg-[#CFE7C4] dark:bg-[#1E3321]',
    cardBorder: 'border-[#BCD9AF] dark:border-emerald-400/20',
    sheetBg: 'bg-[#F8FCF6] dark:bg-[#141E16]',
    swatchBg: 'bg-[#DCF2D2] dark:bg-[#1F3A24]',
    swatchInk: 'text-[#2B5A2E] dark:text-emerald-300',
    pillBg: 'bg-white/70 text-[#2E5431] dark:bg-emerald-400/15 dark:text-emerald-200',
    titleInk: 'text-[#1F3A21] dark:text-[#E5F7E6]',
  },
  lavender: {
    label: 'Lavender',
    cardBg: 'bg-[#D7C9F6] dark:bg-[#2A2240]',
    cardBorder: 'border-[#C5B3EE] dark:border-violet-400/20',
    sheetBg: 'bg-[#FAF8FF] dark:bg-[#181524]',
    swatchBg: 'bg-[#E6DCFB] dark:bg-[#2E2447]',
    swatchInk: 'text-[#5230A0] dark:text-violet-300',
    pillBg: 'bg-white/70 text-[#4B3480] dark:bg-violet-400/15 dark:text-violet-200',
    titleInk: 'text-[#2C1E4D] dark:text-[#EFEAFF]',
  },
  butter: {
    label: 'Butter',
    cardBg: 'bg-[#ECEBB8] dark:bg-[#33311B]',
    cardBorder: 'border-[#DCDB9E] dark:border-amber-400/20',
    sheetBg: 'bg-[#FDFDF4] dark:bg-[#1C1B12]',
    swatchBg: 'bg-[#F7F6CC] dark:bg-[#38361D]',
    swatchInk: 'text-[#6A5E08] dark:text-amber-300',
    pillBg: 'bg-white/70 text-[#5C5318] dark:bg-amber-400/15 dark:text-amber-200',
    titleInk: 'text-[#353011] dark:text-[#F8F6DD]',
  },
  blue: {
    label: 'Sky',
    cardBg: 'bg-[#D3E5FD] dark:bg-[#1B2A40]',
    cardBorder: 'border-[#BCD5F8] dark:border-sky-400/20',
    sheetBg: 'bg-[#F7FAFF] dark:bg-[#131B26]',
    swatchBg: 'bg-[#E3EEFF] dark:bg-[#1D304A]',
    swatchInk: 'text-[#1D5BBF] dark:text-sky-300',
    pillBg: 'bg-white/70 text-[#224A87] dark:bg-sky-400/15 dark:text-sky-200',
    titleInk: 'text-[#162C50] dark:text-[#E6F1FF]',
  },
  sand: {
    label: 'Sand',
    cardBg: 'bg-[#E1D4C6] dark:bg-[#2F2620]',
    cardBorder: 'border-[#D1C1AF] dark:border-orange-300/20',
    sheetBg: 'bg-[#FCFAF7] dark:bg-[#1C1714]',
    swatchBg: 'bg-[#EFE3D6] dark:bg-[#362B23]',
    swatchInk: 'text-[#6D482E] dark:text-orange-200',
    pillBg: 'bg-white/70 text-[#5F432E] dark:bg-orange-300/15 dark:text-orange-100',
    titleInk: 'text-[#38271B] dark:text-[#F6EDE5]',
  },
  pink: {
    label: 'Rose',
    cardBg: 'bg-[#F1D0E4] dark:bg-[#361E2C]',
    cardBorder: 'border-[#E3BAD3] dark:border-pink-400/20',
    sheetBg: 'bg-[#FFF8FC] dark:bg-[#1D1319]',
    swatchBg: 'bg-[#F9E0EF] dark:bg-[#3E2232]',
    swatchInk: 'text-[#9B296E] dark:text-pink-300',
    pillBg: 'bg-white/70 text-[#7A2C5A] dark:bg-pink-400/15 dark:text-pink-200',
    titleInk: 'text-[#421932] dark:text-[#FCEAF4]',
  },
};

const CARD_CYCLE: NoteThemeColor[] = ['sage', 'lavender', 'butter', 'blue', 'sand', 'pink'];
const SWATCH_ORDER: NoteThemeColor[] = ['default', 'blue', 'sage', 'butter', 'lavender', 'pink'];

function resolveCardTheme(note: ProjectNote, index: number): NoteThemeColor {
  if (note.color && NOTE_THEMES[note.color]) return note.color;
  return CARD_CYCLE[index % CARD_CYCLE.length];
}

function extractExcerpt(content: string): string {
  const cleaned = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+.*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/@video\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/==|~~|\*\*|\*|<u>|<\/u>|`/g, '')
    .replace(/^[-*>\d.]+\s+\[[ xX]\]\s+/gm, '')
    .replace(/^[-*>\d.]+\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Empty note — click to start writing.';
}

function countRichBlocks(content: string): number {
  const images = (content.match(/!\[[^\]]*\]\([^)]+\)/g) ?? []).length;
  const videos = (content.match(/@video\[[^\]]*\]\([^)]+\)/g) ?? []).length;
  const diagrams = (content.match(/```(?:mermaid|chart|graph)/gi) ?? []).length;
  const tables = (content.match(/^\s*\|[\s:-]+\|/gm) ?? []).length;
  const checklists = (content.match(/^[-*]\s+\[( |x|X)\]\s+/gm) ?? []).length;
  return images + videos + diagrams + tables + (checklists > 0 ? 1 : 0);
}

export function WorkspaceNotes({
  project,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}: WorkspaceNotesProps) {
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('updated');
  const [searchQuery, setSearchQuery] = useState('');
  const [editorMode, setEditorMode] = useState<EditorMode>('split');
  const [mediaNotice, setMediaNotice] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  // Per-note undo/redo stacks for content edits
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const activeNote = project.notes.find((n) => n.id === activeNoteId) ?? null;

  useEffect(() => {
    if (activeNoteId && !project.notes.find((n) => n.id === activeNoteId)) {
      setActiveNoteId(null);
    }
  }, [project.notes, activeNoteId]);

  useEffect(() => {
    if (!mediaNotice) return;
    const t = setTimeout(() => setMediaNotice(null), 3500);
    return () => clearTimeout(t);
  }, [mediaNotice]);

  const sortedNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = project.notes.filter((n) => {
      if (!q) return true;
      return `${n.title} ${n.category ?? ''} ${n.content}`.toLowerCase().includes(q);
    });
    return [...list].sort((a, b) => {
      if (sortMode === 'title') return a.title.localeCompare(b.title);
      if (sortMode === 'created') return b.createdAt.localeCompare(a.createdAt);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [project.notes, sortMode, searchQuery]);

  const sortLabel =
    sortMode === 'updated'
      ? 'Recently accessed'
      : sortMode === 'created'
        ? 'Newest created'
        : 'Title A–Z';

  const cycleSort = () => {
    setSortMode((prev) =>
      prev === 'updated' ? 'created' : prev === 'created' ? 'title' : 'updated'
    );
  };

  const openNote = (id: string) => {
    setActiveNoteId(id);
    setUndoStack([]);
    setRedoStack([]);
  };

  const handleCreate = () => {
    const now = new Date().toISOString();
    const color = CARD_CYCLE[project.notes.length % CARD_CYCLE.length];
    const note: ProjectNote = {
      id: makeId('note'),
      title: 'Untitled Note',
      category: project.category || 'Notes',
      color,
      fontFamily: 'serif',
      fontSize: 15,
      lineHeight: 1.7,
      align: 'left',
      content: `## Introduction\n\nStart writing with **bold**, *italic*, <u>underline</u>, and ==highlight== formatting.\n\n- [ ] Capture your first idea\n- [ ] Add a diagram or image\n`,
      createdAt: now,
      updatedAt: now,
    };
    onAddNote(note);
    setActiveNoteId(note.id);
    setEditorMode('split');
    setUndoStack([]);
    setRedoStack([]);
  };

  const commitContent = (nextContent: string, pushUndo = true) => {
    if (!activeNote) return;
    if (pushUndo && nextContent !== activeNote.content) {
      setUndoStack((prev) => [...prev.slice(-39), activeNote.content]);
      setRedoStack([]);
    }
    onUpdateNote(activeNote.id, {
      content: nextContent,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUndo = () => {
    if (!activeNote || undoStack.length === 0) return;
    const prevContent = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, activeNote.content]);
    onUpdateNote(activeNote.id, {
      content: prevContent,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRedo = () => {
    if (!activeNote || redoStack.length === 0) return;
    const nextContent = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, activeNote.content]);
    onUpdateNote(activeNote.id, {
      content: nextContent,
      updatedAt: new Date().toISOString(),
    });
  };

  const wrapSelection = (before: string, after: string, placeholder: string) => {
    if (!activeNote) return;
    const ta = textareaRef.current;
    if (!ta || editorMode === 'preview') {
      commitContent(`${activeNote.content}\n${before}${placeholder}${after}`);
      return;
    }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = activeNote.content.slice(start, end) || placeholder;
    const next = `${activeNote.content.slice(0, start)}${before}${selected}${after}${activeNote.content.slice(end)}`;
    commitContent(next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const insertBlock = (snippet: string) => {
    if (!activeNote) return;
    const ta = textareaRef.current;
    if (!ta || editorMode === 'preview') {
      const sep = activeNote.content.endsWith('\n') ? '\n' : '\n\n';
      commitContent(`${activeNote.content}${sep}${snippet}\n`);
      return;
    }
    const start = ta.selectionStart;
    const before = activeNote.content.slice(0, start);
    const after = activeNote.content.slice(ta.selectionEnd);
    const lead = before.length > 0 && !before.endsWith('\n') ? '\n\n' : '';
    const trail = after.length > 0 && !after.startsWith('\n') ? '\n\n' : '\n';
    const next = `${before}${lead}${snippet}${trail}${after}`;
    commitContent(next);
    requestAnimationFrame(() => {
      ta.focus();
      const caret = (before + lead + snippet).length;
      ta.setSelectionRange(caret, caret);
    });
  };

  const handleToggleChecklist = (lineIndex: number) => {
    if (!activeNote) return;
    const lines = activeNote.content.replace(/\r\n/g, '\n').split('\n');
    const line = lines[lineIndex];
    if (!line) return;
    lines[lineIndex] = line.replace(/\[([ xX])\]/, (_, state: string) =>
      state.toLowerCase() === 'x' ? '[ ]' : '[x]'
    );
    commitContent(lines.join('\n'));
  };

  const handleMediaFile = async (file: File, kind: 'image' | 'video') => {
    if (!activeNote) return;
    const maxBytes = kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (file.size > maxBytes) {
      setMediaNotice({
        tone: 'error',
        text: `File too large. Max ${kind === 'image' ? '10 MB for images' : '25 MB for videos'}.`,
      });
      return;
    }

    setUploading(true);
    try {
      const meta = await saveNoteMedia(file, kind);
      const token =
        kind === 'image'
          ? `![${meta.name}](veyn-media://${meta.id})`
          : `@video[${meta.name}](veyn-media://${meta.id})`;
      insertBlock(token);
      setMediaNotice({
        tone: 'success',
        text: `Inserted ${kind}: ${meta.name}`,
      });
    } catch (err) {
      setMediaNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : `Could not save ${kind}.`,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleDropOnEditor = (e: React.DragEvent) => {
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    e.preventDefault();
    if (file.type.startsWith('image/')) void handleMediaFile(file, 'image');
    else if (file.type.startsWith('video/')) void handleMediaFile(file, 'video');
  };

  // =========================================================================
  // VIEW 1: Pastel Scholarly Card Grid Library (Reference Image 1)
  // =========================================================================
  if (!activeNote) {
    return (
      <div className="h-full flex flex-col min-h-0 overflow-hidden">
        {/* Top bar matching reference: Items (N) | + Add | ⇅ Recently accessed */}
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-[var(--text-secondary)] tabular-nums">
              Items ({sortedNotes.length})
            </span>

            <button
              type="button"
              onClick={handleCreate}
              className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] hover:border-transparent transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>

            <button
              type="button"
              onClick={cycleSort}
              className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <ArrowUpDown className="h-3 w-3" />
              {sortLabel}
            </button>
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes..."
              className="w-full pl-8 pr-3 py-1.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
        </div>

        {/* Cards Grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {sortedNotes.length === 0 ? (
            <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center space-y-3">
              <EmptyStateIllustration kind={searchQuery ? 'search' : 'notes'} size="md" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {searchQuery ? 'No matching notes' : 'Keep local project notes'}
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-xs">
                Write rich Markdown documents with images, videos, tables, checklists, Mermaid diagrams, and charts.
              </p>
              <button
                type="button"
                onClick={handleCreate}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Create First Note
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {sortedNotes.map((note, idx) => {
                const themeKey = resolveCardTheme(note, idx);
                const theme = NOTE_THEMES[themeKey];
                const year = new Date(note.createdAt).getFullYear();
                const richCount = countRichBlocks(note.content);
                const wordCount = note.content.trim()
                  ? note.content.trim().split(/\s+/).length
                  : 0;

                return (
                  <article
                    key={note.id}
                    onClick={() => openNote(note.id)}
                    className={`aven-press group relative rounded-[24px] border p-5 flex flex-col justify-between min-h-[230px] cursor-pointer transition-all hover:-translate-y-0.5 hover:border-[var(--border-strong)] ${theme.cardBg} ${theme.cardBorder}`}
                  >
                    <div className="space-y-3">
                      {/* Top Year Pill + Category */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums shrink-0 ${theme.pillBg}`}
                          >
                            {year}
                          </span>
                          <span className="text-xs font-medium text-[var(--text-secondary)] truncate">
                            {note.category || project.category || 'Notes'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteNote(note.id);
                          }}
                          title="Delete note"
                          aria-label={`Delete ${note.title}`}
                          className="p-1 rounded-lg opacity-0 group-hover:opacity-100 text-[var(--text-secondary)] hover:text-red-500 hover:bg-[var(--bg-hover)] transition-all"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Scholarly Title */}
                      <h3
                        className={`text-lg leading-[1.28] font-semibold tracking-[-0.02em] line-clamp-3 ${theme.titleInk}`}
                        style={{
                          fontFamily:
                            note.fontFamily === 'mono'
                              ? 'var(--font-mono)'
                              : note.fontFamily === 'sans'
                                ? 'var(--font-sans)'
                                : 'Georgia, Cambria, "Times New Roman", serif',
                        }}
                      >
                        {note.title || 'Untitled Note'}
                      </h3>

                      {/* Excerpt */}
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-3">
                        {extractExcerpt(note.content)}
                      </p>
                    </div>

                    {/* Bottom count + subtle progress ring indicator */}
                    <div className="pt-4 mt-2 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                        <Layers className="h-3.5 w-3.5 opacity-75" />
                        {richCount > 0 ? `${richCount} blocks` : `${wordCount} words`}
                      </span>
                      <span
                        className="h-4 w-4 rounded-full border-2 border-current/25 border-t-current/80 shrink-0"
                        title={`Updated ${new Date(note.updatedAt).toLocaleDateString()}`}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: Scribe-Style Rich Markdown Editor (Reference Image 2)
  // =========================================================================
  const themeKey: NoteThemeColor = activeNote.color ?? 'default';
  const theme = NOTE_THEMES[themeKey];
  const fontFamily: NoteFontFamily = activeNote.fontFamily ?? 'serif';
  const fontSize = activeNote.fontSize ?? 15;
  const lineHeight = activeNote.lineHeight ?? 1.7;
  const align: NoteAlign = activeNote.align ?? 'left';

  const fontStack =
    fontFamily === 'mono'
      ? 'var(--font-mono)'
      : fontFamily === 'sans'
        ? 'var(--font-sans)'
        : 'Georgia, Cambria, "Times New Roman", serif';

  const alignClass =
    align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden bg-[var(--bg-canvas)]/45">
      {/* Hidden File Inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleMediaFile(f, 'image');
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleMediaFile(f, 'video');
          e.target.value = '';
        }}
      />

      {/* Top Editor Breadcrumb & Undo/Redo Bar */}
      <header className="h-14 px-6 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setActiveNoteId(null)}
            className="aven-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>My Notes</span>
          </button>
          <span className="text-[var(--text-muted)]">/</span>
          <span className="text-xs font-medium text-[var(--text-primary)] truncate">
            {activeNote.title || 'Untitled Note'}
          </span>
          {mediaNotice && (
            <span
              className={`ml-2 px-2.5 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                mediaNotice.tone === 'error'
                  ? 'bg-red-500/12 text-red-600 dark:text-red-300'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {mediaNotice.text}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Undo / Redo circular controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo"
              aria-label="Undo"
              className="aven-press h-8 w-8 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 hover:bg-[var(--bg-hover)] transition-colors"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo"
              aria-label="Redo"
              className="aven-press h-8 w-8 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 hover:bg-[var(--bg-hover)] transition-colors"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center p-0.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)]">
            {(['edit', 'split', 'preview'] as EditorMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setEditorMode(m)}
                className={`aven-press px-3 py-1 text-[11px] font-medium rounded-full capitalize transition-colors ${
                  editorMode === m
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              onDeleteNote(activeNote.id);
              setActiveNoteId(null);
            }}
            title="Delete note"
            aria-label="Delete note"
            className="aven-press h-8 w-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Document Sheet + Right Scribe Inspector */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Document Canvas */}
        <div
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) e.preventDefault();
          }}
          onDrop={handleDropOnEditor}
          className="flex-1 overflow-y-auto p-4 sm:p-6 min-w-0"
        >
          <div
            className={`max-w-[960px] mx-auto min-h-full rounded-[24px] border border-[var(--border-hairline)] flex flex-col overflow-hidden transition-colors ${theme.sheetBg}`}
          >
            {/* Title Header */}
            <div className="px-6 sm:px-8 pt-7 pb-3">
              <input
                type="text"
                value={activeNote.title}
                onChange={(e) =>
                  onUpdateNote(activeNote.id, {
                    title: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                placeholder="Note title…"
                className={`w-full bg-transparent text-2xl sm:text-[28px] font-bold tracking-[-0.025em] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none ${alignClass}`}
                style={{ fontFamily: fontStack }}
              />
            </div>

            {/* Editor / Split / Preview Body */}
            <div
              className={`flex-1 flex min-h-[460px] ${
                editorMode === 'split' ? 'flex-col md:flex-row border-t border-[var(--border-hairline)]' : ''
              }`}
            >
              {(editorMode === 'edit' || editorMode === 'split') && (
                <textarea
                  ref={textareaRef}
                  value={activeNote.content}
                  onChange={(e) => commitContent(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
                      e.preventDefault();
                      if (e.shiftKey) handleRedo();
                      else handleUndo();
                    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
                      e.preventDefault();
                      wrapSelection('**', '**', 'bold text');
                    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
                      e.preventDefault();
                      wrapSelection('*', '*', 'italic text');
                    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'u') {
                      e.preventDefault();
                      wrapSelection('<u>', '</u>', 'underlined');
                    }
                  }}
                  placeholder="Write Markdown here… drop images (≤10MB) or videos (≤25MB) anytime."
                  spellCheck
                  className={`flex-1 w-full px-6 sm:px-8 py-5 bg-transparent text-[var(--text-primary)] focus:outline-none resize-none ${alignClass} ${
                    editorMode === 'split'
                      ? 'border-b md:border-b-0 md:border-r border-[var(--border-hairline)] font-mono'
                      : ''
                  }`}
                  style={{
                    fontFamily: editorMode === 'split' ? 'var(--font-mono)' : fontStack,
                    fontSize: `${editorMode === 'split' ? 12.5 : fontSize}px`,
                    lineHeight: editorMode === 'split' ? 1.65 : lineHeight,
                  }}
                />
              )}

              {(editorMode === 'preview' || editorMode === 'split') && (
                <div
                  className={`flex-1 px-6 sm:px-8 py-5 overflow-y-auto ${alignClass}`}
                  style={{
                    fontFamily: fontStack,
                    fontSize: `${fontSize}px`,
                    lineHeight,
                  }}
                >
                  <MarkdownView
                    content={activeNote.content}
                    onToggleChecklist={handleToggleChecklist}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Scribe-Style Inspector Sidebar */}
        <aside className="w-full lg:w-[276px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-y-auto p-5 space-y-6">
          {/* Theme Style Swatches */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-[var(--text-primary)]">Theme Style</h4>
            <div className="grid grid-cols-6 gap-1.5">
              {SWATCH_ORDER.map((key) => {
                const sw = NOTE_THEMES[key];
                const active = themeKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onUpdateNote(activeNote.id, { color: key })}
                    title={sw.label}
                    className={`aven-press relative h-11 rounded-xl flex items-center justify-center text-xs font-semibold transition-transform border ${
                      sw.swatchBg
                    } ${sw.swatchInk} ${
                      active
                        ? 'border-[var(--text-primary)] scale-[1.03]'
                        : 'border-[var(--border-hairline)] hover:scale-[1.03]'
                    }`}
                  >
                    Aa
                    {active && (
                      <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <hr className="border-[var(--border-hairline)] border-dashed" />

          {/* Text Editor Controls */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text-primary)]">Text Editor</h4>

            <div className="grid grid-cols-[1fr_auto] gap-2.5">
              {/* Font family card + inline formatting row */}
              <div className="space-y-2.5">
                <div className="p-3 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] space-y-2">
                  <div
                    className="text-xl leading-none text-[var(--text-primary)] underline underline-offset-4 decoration-[var(--lime)]"
                    style={{ fontFamily: fontStack }}
                  >
                    Aa
                  </div>
                  <AvenSelect<NoteFontFamily>
                    value={fontFamily}
                    onChange={(nextFont) =>
                      onUpdateNote(activeNote.id, { fontFamily: nextFont })
                    }
                    variant="ghost"
                    ariaLabel="Font family"
                    minMenuWidth={164}
                    className="w-full -ml-1 px-1.5 py-1 text-[11px] font-medium"
                    options={[
                      { value: 'serif', label: 'Serif' },
                      { value: 'sans', label: 'Sans (DM Sans)' },
                      { value: 'mono', label: 'Mono (JetBrains)' },
                    ]}
                  />
                </div>

                {/* Circular Bold / Italic / Underline / Highlight / Strike */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => wrapSelection('**', '**', 'bold')}
                    title="Bold (Ctrl+B)"
                    className="aven-press h-9 w-9 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--bg-active)] flex items-center justify-center text-[var(--text-primary)] transition-colors"
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => wrapSelection('*', '*', 'italic')}
                    title="Italic (Ctrl+I)"
                    className="aven-press h-9 w-9 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--bg-active)] flex items-center justify-center text-[var(--text-primary)] transition-colors"
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => wrapSelection('<u>', '</u>', 'underline')}
                    title="Underline (Ctrl+U)"
                    className="aven-press h-9 w-9 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--bg-active)] flex items-center justify-center text-[var(--text-primary)] transition-colors"
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => wrapSelection('==', '==', 'highlighted')}
                    title="Highlight (surligne)"
                    className="aven-press h-9 w-9 rounded-full bg-[var(--lime)]/35 hover:bg-[var(--lime)]/60 flex items-center justify-center text-[var(--text-primary)] transition-colors"
                  >
                    <Highlighter className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => wrapSelection('~~', '~~', 'strike')}
                    title="Strikethrough"
                    className="aven-press h-9 w-9 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--bg-active)] flex items-center justify-center text-[var(--text-primary)] transition-colors"
                  >
                    <Strikethrough className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next: NoteAlign =
                        align === 'left' ? 'center' : align === 'center' ? 'right' : 'left';
                      onUpdateNote(activeNote.id, { align: next });
                    }}
                    title={`Alignment: ${align}`}
                    className="aven-press h-9 w-9 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--bg-active)] flex items-center justify-center text-[var(--text-primary)] transition-colors"
                  >
                    {align === 'center' ? (
                      <AlignCenter className="h-3.5 w-3.5" />
                    ) : align === 'right' ? (
                      <AlignRight className="h-3.5 w-3.5" />
                    ) : (
                      <AlignLeft className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Compact Size & Spacing vertical pills */}
              <div className="flex flex-col gap-2 w-14">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateNote(activeNote.id, {
                      fontSize: fontSize >= 19 ? 13 : fontSize + 1,
                    })
                  }
                  title="Cycle font size"
                  className="aven-press flex-1 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] flex flex-col items-center justify-between py-2.5 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <span className="text-[9px] font-medium text-[var(--text-muted)]">Size</span>
                  <div className="w-2 flex-1 my-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden flex items-end">
                    <div
                      className="w-full rounded-full bg-[var(--accent)]"
                      style={{ height: `${Math.round(((fontSize - 12) / 8) * 100)}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-primary)] tabular-nums">
                    {fontSize}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateNote(activeNote.id, {
                      lineHeight: lineHeight >= 2.0 ? 1.4 : Number((lineHeight + 0.15).toFixed(2)),
                    })
                  }
                  title="Cycle line spacing"
                  className="aven-press flex-1 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] flex flex-col items-center justify-between py-2.5 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <span className="text-[9px] font-medium text-[var(--text-muted)]">Space</span>
                  <div className="w-2 flex-1 my-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden flex items-end">
                    <div
                      className="w-full rounded-full bg-[var(--accent)]"
                      style={{ height: `${Math.round(((lineHeight - 1.3) / 0.8) * 100)}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-primary)] tabular-nums">
                    {lineHeight.toFixed(1)}
                  </span>
                </button>
              </div>
            </div>
          </div>

          <hr className="border-[var(--border-hairline)] border-dashed" />

          {/* Insert Blocks Grid ("Others" equivalent) */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text-primary)]">Insert Blocks</h4>
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: 'H1', icon: Heading1, action: () => insertBlock('# Heading 1') },
                { label: 'H2', icon: Heading2, action: () => insertBlock('## Heading 2') },
                { label: 'H3', icon: Heading3, action: () => insertBlock('### Heading 3') },
                { label: 'Quote', icon: Quote, action: () => insertBlock('> Key insight or quote') },
                { label: 'Bullets', icon: List, action: () => insertBlock('- First item\n- Second item') },
                { label: 'List', icon: ListOrdered, action: () => insertBlock('1. Step one\n2. Step two') },
                { label: 'Check', icon: ListTodo, action: () => insertBlock('- [ ] Task item\n- [x] Completed item') },
                { label: 'Link', icon: Link2, action: () => wrapSelection('[', '](https://example.com)', 'link text') },
                {
                  label: 'Code',
                  icon: Code2,
                  action: () =>
                    insertBlock('```ts\nexport function greet(name: string) {\n  return `Hello, ${name}`;\n}\n```'),
                },
                {
                  label: 'Table',
                  icon: Table2,
                  action: () =>
                    insertBlock('| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n| Value 3 | Value 4 |'),
                },
                {
                  label: 'Image',
                  icon: ImagePlus,
                  action: () => imageInputRef.current?.click(),
                  title: 'Upload image (max 10 MB)',
                },
                {
                  label: 'Video',
                  icon: Video,
                  action: () => videoInputRef.current?.click(),
                  title: 'Upload video (max 25 MB)',
                },
                {
                  label: 'Mermaid',
                  icon: GitFork,
                  action: () =>
                    insertBlock('```mermaid\nflowchart LR\n  Idea --> Design --> Build --> Ship\n```'),
                },
                {
                  label: 'Graph',
                  icon: BarChart3,
                  action: () =>
                    insertBlock('```chart\ntype: bar\ntitle: Sprint Progress\nUI: 90\nAPI: 65\nTests: 45\nDocs: 80\n```'),
                },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.label}
                    type="button"
                    disabled={uploading && (tool.label === 'Image' || tool.label === 'Video')}
                    onClick={tool.action}
                    title={tool.title ?? `Insert ${tool.label}`}
                    className="aven-press flex flex-col items-center gap-1 group"
                  >
                    <span className="h-10 w-10 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-primary)] group-hover:bg-[var(--lime)] group-hover:text-[var(--lime-ink)] group-hover:border-transparent transition-colors">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] group-hover:text-[var(--text-primary)]">
                      {tool.label}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-[var(--text-muted)]">
              Media stored locally in IndexedDB · Image ≤ 10 MB · Video ≤ 25 MB
            </p>
          </div>

          <hr className="border-[var(--border-hairline)] border-dashed" />

          {/* Category Metadata */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-[var(--text-secondary)]">
              Card Category
            </label>
            <input
              type="text"
              value={activeNote.category ?? ''}
              onChange={(e) =>
                onUpdateNote(activeNote.id, {
                  category: e.target.value,
                  updatedAt: new Date().toISOString(),
                })
              }
              placeholder="Architecture, Research, Notes…"
              className="w-full px-3 py-1.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
