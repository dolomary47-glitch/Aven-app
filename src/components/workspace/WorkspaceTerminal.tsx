import { useEffect, useRef, useState } from 'react';
import { Copy, Eraser, Plus, X } from 'lucide-react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { listen } from '@tauri-apps/api/event';
import { Project, ShellType, TerminalLine, TerminalSession } from '../../types/aven';
import { findNodeByPath, flattenFiles, makeId } from '../../services/storage';
import { detectHostOS } from '../../services/platform';
import { AvenSelect } from '../common/AvenSelect';
import {
  decodePtyChunk,
  ptyClose,
  ptyResize,
  ptySpawn,
  ptySupported,
  ptyWrite,
  PtyOutPayload,
} from '../../services/terminalBridge';

interface WorkspaceTerminalProps {
  project: Project;
  preferredShell: ShellType;
  ignoredDirs: string[];
  restoreSessions: boolean;
  onCreateEntry: (parentPath: string, name: string, type: 'file' | 'folder') => void;
  onDeleteEntry: (path: string) => void;
  onGitInit: () => void;
  onGitStageAll: () => void;
  onGitCommit: (message: string) => void;
  onCopyText: (text: string) => void;
}

function createInitialSession(shell: ShellType, projectPath: string): TerminalSession {
  return {
    id: makeId('term'),
    title: `${shell} · 1`,
    shell,
    cwd: '',
    history: [],
    lines: [
      {
        id: makeId('ln'),
        kind: 'muted',
        text: `Interactive ${shell} preview rooted at ${projectPath}. Type "help" for available commands.`,
      },
      {
        id: makeId('ln'),
        kind: 'muted',
        text: 'When packaged with Tauri 2, this tab attaches directly to a native PTY shell process.',
      },
    ],
  };
}

// ── Real PTY pane (Tauri runtime) ──────────────────────────────────────
// One xterm.js instance per tab, kept mounted (hidden via `invisible`)
// so switching tabs never loses scrollback. The PTY session id equals
// the tab's session id; output arrives on `veyn://pty-out`.

// Session metadata cached per project so `restoreTerminalSessions` can
// reattach panes to still-running PTYs after the component unmounts
// (tab/project switch). Scrollback is not preserved — only the live
// shell process survives.
interface CachedTerminalSession {
  id: string;
  title: string;
  shell: ShellType;
  cwd: string;
  history: string[];
}
const terminalSessionCache = new Map<string, CachedTerminalSession[]>();

function terminalTheme(): NonNullable<ConstructorParameters<typeof Terminal>[0]>['theme'] {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    background: v('--terminal-bg', '#0b0f14'),
    foreground: v('--terminal-text', '#d6dce6'),
    cursor: v('--lime', '#a3e635'),
    cursorAccent: v('--terminal-bg', '#0b0f14'),
    selectionBackground: 'rgba(163, 230, 53, 0.25)',
  };
}

interface XtermSessionPaneProps {
  sessionId: string;
  shell: ShellType;
  cwd: string;
  keepAlive: boolean;
  reattach: boolean;
  onTerminal: (sessionId: string, term: Terminal | null) => void;
}

function XtermSessionPane({ sessionId, shell, cwd, keepAlive, reattach, onTerminal }: XtermSessionPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  // `resume` applies only to the first spawn attempt — later effect
  // re-runs (shell/cwd change) must respawn, not reattach.
  const resumeRef = useRef(reattach);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
      scrollback: 5000,
      theme: terminalTheme(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);

    let disposed = false;
    // `resume` applies only to the first spawn attempt — later effect
    // re-runs (shell/cwd change) must respawn, not reattach.
    const resume = resumeRef.current;
    resumeRef.current = false;
    let spawned = false;

    // Subscribe BEFORE spawning: bytes emitted between openpty and a
    // late listener attach would otherwise be dropped — including the
    // shell's initial prompt.
    const unlistenPromise = listen<PtyOutPayload>('veyn://pty-out', (e) => {
      if (e.payload.sessionId === sessionId) {
        term.write(decodePtyChunk(e.payload.data));
      }
    });
    const dataSub = term.onData((d) => {
      void ptyWrite(sessionId, d).catch(() => {});
    });

    // Only spawn once the container has real layout — a 0×0 or hidden
    // pane makes bash/zsh withhold the prompt until the first keystroke.
    const trySpawn = () => {
      if (disposed || spawned) return;
      try {
        fit.fit();
      } catch {
        return; // not measurable yet — ResizeObserver will retry
      }
      if (term.cols < 40 || term.rows < 10) return;
      spawned = true;
      onTerminal(sessionId, term);
      void ptySpawn(sessionId, cwd, shell, term.cols, term.rows, resume)
        .then(() => {
          // Focus after spawn so the caret sits next to the prompt.
          requestAnimationFrame(() => term.focus());
        })
        .catch((err) => {
          term.write(`\r\n\x1b[31m[veyn] failed to start ${shell}: ${String(err)}\x1b[0m\r\n`);
        });
    };
    requestAnimationFrame(trySpawn);

    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      try {
        fit.fit();
        if (spawned) {
          void ptyResize(sessionId, term.cols, term.rows).catch(() => {});
        } else {
          trySpawn();
        }
      } catch {
        // not measurable while hidden
      }
    });
    resizeObserver.observe(host);

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      dataSub.dispose();
      void unlistenPromise.then((u) => u()).catch(() => {});
      // keepAlive (restoreTerminalSessions): leave the PTY running so a
      // remounted pane can reattach; otherwise close it — the Rust side
      // tombstones the id so a still-in-flight spawn can't orphan it.
      if (!keepAlive) void ptyClose(sessionId).catch(() => {});
      onTerminal(sessionId, null);
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, shell, cwd]);

  return <div ref={hostRef} className="h-full w-full" />;
}

/** Dump the visible+scrollback buffer as plain text (for Copy). */
function termBufferText(term: Terminal): string {
  const buf = term.buffer.active;
  const lines: string[] = [];
  for (let i = 0; i < buf.length; i++) {
    lines.push(buf.getLine(i)?.translateToString(true) ?? '');
  }
  return lines.join('\n');
}

export function WorkspaceTerminal({
  project,
  preferredShell,
  ignoredDirs,
  restoreSessions,
  onCreateEntry,
  onDeleteEntry,
  onGitInit,
  onGitStageAll,
  onGitCommit,
  onCopyText,
}: WorkspaceTerminalProps) {
  const ptyMode = ptySupported();
  const restoreOn = restoreSessions && ptyMode;
  const hostOs = detectHostOS();
  const termsRef = useRef(new Map<string, Terminal>());
  const sessionsRef = useRef<TerminalSession[]>([]);

  const [sessions, setSessions] = useState<TerminalSession[]>(() => {
    if (!restoreOn) {
      terminalSessionCache.delete(project.id);
      return [createInitialSession(preferredShell, project.path)];
    }
    const cached = terminalSessionCache.get(project.id);
    if (cached?.length) {
      return cached.map((c) => ({
        id: c.id,
        title: c.title,
        shell: c.shell,
        cwd: c.cwd,
        history: c.history,
        lines: [
          {
            id: makeId('ln'),
            kind: 'muted' as const,
            text: 'Session restored — the shell is still running; scrollback was cleared.',
          },
        ],
      }));
    }
    return [createInitialSession(preferredShell, project.path)];
  });
  sessionsRef.current = sessions;
  const [activeId, setActiveId] = useState<string>(() => sessions[0]?.id ?? '');
  const [input, setInput] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const activeSession = sessions.find((s) => s.id === activeId) ?? sessions[0];

  const handleTerminalReady = (sessionId: string, term: Terminal | null) => {
    if (term) termsRef.current.set(sessionId, term);
    else termsRef.current.delete(sessionId);
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.lines.length]);

  // Focus the prompt input on mount and whenever the active tab/project
  // changes so the caret is visible before the user types.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [activeId, project.id]);

  // On unmount (tab/project switch): with restore on, cache session
  // metadata and leave PTYs running — panes skip ptyClose via keepAlive.
  // With restore off, panes already closed their PTYs during unmount.
  useEffect(() => {
    const pid = project.id;
    return () => {
      if (!restoreOn) return;
      terminalSessionCache.set(
        pid,
        sessionsRef.current.map((s) => ({
          id: s.id,
          title: s.title,
          shell: s.shell,
          cwd: s.cwd,
          history: s.history,
        }))
      );
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, restoreOn]);

  const appendLines = (sessionId: string, lines: TerminalLine[], nextCwd?: string, cmd?: string) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          cwd: nextCwd !== undefined ? nextCwd : s.cwd,
          lines: [...s.lines, ...lines],
          history: cmd ? [...s.history, cmd] : s.history,
        };
      })
    );
  };

  const addTab = () => {
    const nextNum = sessions.length + 1;
    const session: TerminalSession = {
      ...createInitialSession(preferredShell, project.path),
      title: `${preferredShell} · ${nextNum}`,
    };
    setSessions((prev) => [...prev, session]);
    setActiveId(session.id);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const closeTab = (id: string) => {
    if (sessions.length <= 1) return;
    // With session restore on, the pane won't close the PTY itself —
    // do it explicitly and drop the cached metadata.
    if (restoreOn && ptyMode) {
      void ptyClose(id).catch(() => {});
      const cached = terminalSessionCache.get(project.id);
      if (cached) {
        terminalSessionCache.set(project.id, cached.filter((s) => s.id !== id));
      }
    }
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    if (activeId === id) setActiveId(next[0].id);
  };

  const clearActive = () => {
    if (ptyMode) {
      termsRef.current.get(activeSession.id)?.clear();
      return;
    }
    setSessions((prev) => prev.map((s) => (s.id === activeSession.id ? { ...s, lines: [] } : s)));
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleCopyOutput = () => {
    if (ptyMode) {
      const term = termsRef.current.get(activeSession.id);
      if (term) onCopyText(termBufferText(term));
      return;
    }
    const text = activeSession.lines.map((l) => l.text).join('\n');
    onCopyText(text);
  };

  const resolveRel = (cwd: string, target: string): string => {
    if (!target || target === '.') return cwd;
    if (target === '/' || target === '~') return '';
    const baseParts = cwd ? cwd.split('/') : [];
    for (const part of target.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') baseParts.pop();
      else baseParts.push(part);
    }
    return baseParts.join('/');
  };

  const runCommand = (raw: string) => {
    const trimmed = raw.trim();
    const promptLine: TerminalLine = {
      id: makeId('ln'),
      kind: 'command',
      text: trimmed,
      cwd: activeSession.cwd,
    };

    if (!trimmed) {
      appendLines(activeSession.id, [promptLine]);
      return;
    }

    const parts = trimmed.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((p) => p.replace(/^"|"$/g, '')) ?? [];
    const cmd = parts[0];
    const args = parts.slice(1);
    const out: TerminalLine[] = [promptLine];
    let nextCwd: string | undefined;

    const push = (kind: TerminalLine['kind'], text: string) => {
      out.push({ id: makeId('ln'), kind, text });
    };

    switch (cmd) {
      case 'clear':
        clearActive();
        return;

      case 'help':
        push(
          'output',
          [
            'Available commands:',
            '  ls, pwd, cd <dir>, cat <file>, find',
            '  mkdir <dir>, touch <file>, rm <path>, echo <text>',
            '  git status | init | add . | commit -m "msg" | log | branch',
            '  clear, help',
          ].join('\n')
        );
        break;

      case 'pwd':
        push('output', activeSession.cwd ? `${project.path}/${activeSession.cwd}` : project.path);
        break;

      case 'echo':
        push('output', args.join(' '));
        break;

      case 'ls': {
        const targetDir = args.find((a) => !a.startsWith('-')) ?? '';
        const resolved = resolveRel(activeSession.cwd, targetDir);
        const nodes = resolved ? findNodeByPath(project.files, resolved)?.children ?? [] : project.files;
        const visible = nodes.filter((n) => !(n.type === 'folder' && ignoredDirs.includes(n.name)));
        if (visible.length === 0) {
          push('muted', '(empty directory)');
        } else {
          push('output', visible.map((n) => (n.type === 'folder' ? `${n.name}/` : n.name)).join('  '));
        }
        break;
      }

      case 'find': {
        const all = flattenFiles(project.files, ignoredDirs).map((f) => f.path);
        push('output', all.length ? all.join('\n') : '(no files)');
        break;
      }

      case 'cd': {
        const target = args[0] ?? '';
        const resolved = resolveRel(activeSession.cwd, target);
        if (!resolved) {
          nextCwd = '';
        } else {
          const node = findNodeByPath(project.files, resolved);
          if (!node || node.type !== 'folder') {
            push('error', `cd: no such directory: ${target}`);
          } else {
            nextCwd = resolved;
          }
        }
        break;
      }

      case 'cat': {
        if (!args[0]) {
          push('error', 'cat: missing file operand');
          break;
        }
        const resolved = resolveRel(activeSession.cwd, args[0]);
        const node = findNodeByPath(project.files, resolved);
        if (!node || node.type !== 'file') {
          push('error', `cat: ${args[0]}: No such file`);
        } else {
          push('output', node.content ?? '');
        }
        break;
      }

      case 'mkdir': {
        if (!args[0]) {
          push('error', 'mkdir: missing folder name');
          break;
        }
        onCreateEntry(activeSession.cwd, args[0], 'folder');
        push('success', `Created folder ${args[0]}/`);
        break;
      }

      case 'touch': {
        if (!args[0]) {
          push('error', 'touch: missing file name');
          break;
        }
        onCreateEntry(activeSession.cwd, args[0], 'file');
        push('success', `Created file ${args[0]}`);
        break;
      }

      case 'rm': {
        if (!args[0]) {
          push('error', 'rm: missing target path');
          break;
        }
        const resolved = resolveRel(activeSession.cwd, args[0]);
        const node = findNodeByPath(project.files, resolved);
        if (!node) {
          push('error', `rm: cannot remove '${args[0]}': No such file or directory`);
        } else {
          onDeleteEntry(resolved);
          push('muted', `Removed ${resolved}`);
        }
        break;
      }

      case 'git': {
        const sub = args[0];
        if (sub === 'init') {
          onGitInit();
          push('success', `Initialized empty Git repository in ${project.path}/.git/`);
        } else if (!project.git.initialized) {
          push('error', 'fatal: not a git repository (run "git init")');
        } else if (sub === 'status') {
          if (project.git.changes.length === 0) {
            push('output', `On branch ${project.git.branch}\nnothing to commit, working tree clean`);
          } else {
            const list = project.git.changes
              .map((c) => `  ${c.staged ? '[staged]  ' : '[unstaged]'} ${c.status.padEnd(8)} ${c.path}`)
              .join('\n');
            push('output', `On branch ${project.git.branch}\n\n${list}`);
          }
        } else if (sub === 'branch') {
          push(
            'output',
            project.git.branches.map((b) => (b === project.git.branch ? `* ${b}` : `  ${b}`)).join('\n')
          );
        } else if (sub === 'log') {
          if (project.git.commits.length === 0) {
            push('muted', 'No commits yet.');
          } else {
            push(
              'output',
              project.git.commits
                .slice(0, 6)
                .map((c) => `${c.hash}  ${c.message} (${c.author})`)
                .join('\n')
            );
          }
        } else if (sub === 'add') {
          onGitStageAll();
          push('success', 'Staged all modified files.');
        } else if (sub === 'commit') {
          const mIdx = args.indexOf('-m');
          const msg = mIdx !== -1 ? args[mIdx + 1] : '';
          if (!msg) {
            push('error', 'error: commit message required (git commit -m "message")');
          } else {
            onGitCommit(msg);
            push('success', `[${project.git.branch}] ${msg}`);
          }
        } else {
          push('error', `git: '${sub ?? ''}' is not supported in preview mode.`);
        }
        break;
      }

      case 'npm':
      case 'pnpm':
      case 'yarn':
        push(
          'muted',
          `Preview mode does not spawn external package managers. In Tauri 2, "${trimmed}" executes directly in your system ${activeSession.shell}.`
        );
        break;

      default:
        push('error', `${activeSession.shell}: command not found: ${cmd} (type "help")`);
        break;
    }

    appendLines(activeSession.id, out, nextCwd, trimmed);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runCommand(input);
    setInput('');
    setHistoryIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const hist = activeSession.history;
      if (hist.length === 0) return;
      const nextIdx = historyIndex === -1 ? hist.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setInput(hist[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const hist = activeSession.history;
      if (historyIndex === -1) return;
      const nextIdx = historyIndex + 1;
      if (nextIdx >= hist.length) {
        setHistoryIndex(-1);
        setInput('');
      } else {
        setHistoryIndex(nextIdx);
        setInput(hist[nextIdx]);
      }
    }
  };

  const renderPrompt = (relCwd: string, shell: ShellType) => {
    const pathTail = relCwd ? `${project.slug}/${relCwd}` : project.slug;
    if (shell === 'pwsh' || hostOs === 'windows') {
      const fullPath = relCwd ? `${project.path}\\${relCwd.replace(/\//g, '\\')}` : project.path;
      return (
        <span className="shrink-0 select-none">
          <span className="text-[var(--lime)]">PS </span>
          <span className="text-blue-400">{fullPath}</span>
          <span className="text-[#8B95A7]">&gt;</span>
        </span>
      );
    }
    const userHost = hostOs === 'macos' ? 'dev@macbook' : 'dev@linux';
    const sigil = shell === 'zsh' ? '%' : shell === 'fish' ? '>' : '$';
    return (
      <span className="shrink-0 select-none">
        <span className="text-[var(--lime)]">{userHost}</span>
        <span className="text-[#8B95A7]">:</span>
        <span className="text-blue-400">~/{pathTail}</span>
        <span className="text-[#8B95A7]">{sigil}</span>
      </span>
    );
  };

  return (
    <div className="h-full flex flex-col bg-[var(--terminal-bg)] text-[var(--terminal-text)]">
      {/* Terminal tab bar */}
      <div className="h-10 px-3 flex items-center justify-between gap-3 bg-[var(--terminal-header)] border-b border-[var(--terminal-border)] shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          {sessions.map((s) => {
            const active = s.id === activeSession.id;
            return (
              <div
                key={s.id}
                onClick={() => setActiveId(s.id)}
                className={`group flex items-center gap-2 px-3 h-7 rounded-lg text-xs font-mono cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white/10 text-[var(--terminal-text)]'
                    : 'text-[#8B95A7] hover:text-[var(--terminal-text)] hover:bg-white/5'
                }`}
              >
                <span>{s.title}</span>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(s.id);
                    }}
                    className="opacity-60 hover:opacity-100"
                    aria-label={`Close ${s.title}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={addTab}
            className="aven-press p-1.5 rounded-lg text-[#8B95A7] hover:text-[var(--terminal-text)] hover:bg-white/5"
            title="New terminal tab"
            aria-label="New terminal tab"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <AvenSelect<ShellType>
            value={activeSession.shell}
            onChange={(shell) =>
              setSessions((prev) =>
                prev.map((s) => (s.id === activeSession.id ? { ...s, shell } : s))
              )
            }
            variant="terminal"
            align="right"
            minMenuWidth={136}
            ariaLabel="Select shell"
            options={[
              { value: 'zsh', label: 'zsh' },
              { value: 'bash', label: 'bash' },
              { value: 'fish', label: 'fish' },
              { value: 'pwsh', label: 'pwsh' },
            ]}
          />
          <button
            type="button"
            onClick={handleCopyOutput}
            className="aven-press p-1.5 rounded-lg text-[#8B95A7] hover:text-[var(--terminal-text)] hover:bg-white/5"
            title="Copy terminal output"
            aria-label="Copy terminal output"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={clearActive}
            className="aven-press p-1.5 rounded-lg text-[#8B95A7] hover:text-[var(--terminal-text)] hover:bg-white/5"
            title="Clear terminal"
            aria-label="Clear terminal"
          >
            <Eraser className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Terminal buffer — real PTY (xterm.js) in Tauri, simulated lines in browser */}
      {ptyMode ? (
        <div className="relative flex-1 min-h-0">
          {sessions.map((s) => (
            <div
              key={s.id}
              className={`absolute inset-0 ${s.id === activeSession.id ? '' : 'invisible pointer-events-none'}`}
            >
              <XtermSessionPane
                sessionId={s.id}
                shell={s.shell}
                cwd={project.path}
                keepAlive={restoreOn}
                reattach={restoreOn}
                onTerminal={handleTerminalReady}
              />
            </div>
          ))}
        </div>
      ) : (
      <div
        className="flex-1 overflow-y-auto p-4 font-mono text-[13px] leading-relaxed space-y-1.5 cursor-text"
        onClick={() => inputRef.current?.focus()}
      >
        {activeSession.lines.map((line) => {
          if (line.kind === 'command') {
            return (
              <div key={line.id} className="flex gap-2">
                {renderPrompt(line.cwd ?? '', activeSession.shell)}
                <span className="text-[var(--terminal-text)] break-all">{line.text}</span>
              </div>
            );
          }
          const colorClass =
            line.kind === 'error'
              ? 'text-red-400'
              : line.kind === 'success'
                ? 'text-emerald-400'
                : line.kind === 'muted'
                  ? 'text-[#7C8698]'
                  : 'text-[#D6DCE6]';
          return (
            <pre key={line.id} className={`whitespace-pre-wrap break-words font-mono m-0 ${colorClass}`}>
              {line.text}
            </pre>
          );
        })}

        <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1 min-h-[1.5rem]">
          {renderPrompt(activeSession.cwd, activeSession.shell)}
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            aria-label="Terminal command input"
            className="flex-1 min-w-0 bg-transparent text-[var(--terminal-text)] caret-[var(--lime)] focus:outline-none font-mono text-[13px]"
          />
        </form>
        <div ref={bottomRef} />
      </div>
      )}
    </div>
  );
}
