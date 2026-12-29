import { useMemo, useRef, useState } from 'react';

type TokenKind =
  | 'plain'
  | 'keyword'
  | 'decorator'
  | 'fn'
  | 'type'
  | 'string'
  | 'number'
  | 'comment'
  | 'prop'
  | 'tag'
  | 'punct';

interface Token {
  kind: TokenKind;
  text: string;
}

type LangId =
  | 'ts'
  | 'tsx'
  | 'js'
  | 'jsx'
  | 'rust'
  | 'python'
  | 'swift'
  | 'go'
  | 'json'
  | 'toml'
  | 'yaml'
  | 'md'
  | 'css'
  | 'html'
  | 'sql'
  | 'shell'
  | 'env'
  | 'plain';

export function detectLanguage(fileName: string): { id: LangId; label: string } {
  const lower = fileName.toLowerCase();
  if (lower.startsWith('.env')) return { id: 'env', label: 'Env' };
  if (lower === 'dockerfile') return { id: 'shell', label: 'Dockerfile' };
  if (lower === '.gitignore' || lower === '.gitattributes') return { id: 'env', label: 'Git Config' };

  const ext = lower.includes('.') ? lower.split('.').pop() || '' : '';
  switch (ext) {
    case 'tsx':
      return { id: 'tsx', label: 'TypeScript TSX' };
    case 'ts':
    case 'mts':
    case 'cts':
      return { id: 'ts', label: 'TypeScript' };
    case 'jsx':
      return { id: 'jsx', label: 'JavaScript JSX' };
    case 'js':
    case 'mjs':
    case 'cjs':
      return { id: 'js', label: 'JavaScript' };
    case 'rs':
      return { id: 'rust', label: 'Rust' };
    case 'py':
      return { id: 'python', label: 'Python' };
    case 'swift':
      return { id: 'swift', label: 'Swift' };
    case 'go':
      return { id: 'go', label: 'Go' };
    case 'json':
      return { id: 'json', label: 'JSON' };
    case 'toml':
      return { id: 'toml', label: 'TOML' };
    case 'yaml':
    case 'yml':
      return { id: 'yaml', label: 'YAML' };
    case 'md':
    case 'mdx':
      return { id: 'md', label: 'Markdown' };
    case 'css':
    case 'scss':
    case 'sass':
      return { id: 'css', label: ext.toUpperCase() };
    case 'html':
    case 'htm':
    case 'svg':
    case 'xml':
      return { id: 'html', label: ext.toUpperCase() };
    case 'sql':
      return { id: 'sql', label: 'SQL' };
    case 'sh':
    case 'bash':
    case 'zsh':
      return { id: 'shell', label: 'Shell' };
    default:
      return { id: 'plain', label: 'Plain Text' };
  }
}

const JS_KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'as', 'const', 'let', 'var', 'function',
  'return', 'if', 'else', 'switch', 'case', 'break', 'continue', 'for', 'while',
  'do', 'of', 'in', 'try', 'catch', 'finally', 'throw', 'new', 'class', 'extends',
  'implements', 'interface', 'type', 'enum', 'namespace', 'declare', 'readonly',
  'public', 'private', 'protected', 'static', 'async', 'await', 'yield', 'typeof',
  'keyof', 'instanceof', 'void', 'null', 'undefined', 'true', 'false', 'this',
  'super', 'get', 'set', 'satisfies',
]);

const RUST_KEYWORDS = new Set([
  'fn', 'let', 'mut', 'const', 'static', 'pub', 'struct', 'enum', 'impl', 'trait',
  'type', 'use', 'mod', 'crate', 'super', 'self', 'Self', 'where', 'for', 'in',
  'while', 'loop', 'if', 'else', 'match', 'return', 'break', 'continue', 'as',
  'ref', 'move', 'async', 'await', 'unsafe', 'extern', 'true', 'false',
]);

const PY_KEYWORDS = new Set([
  'def', 'class', 'import', 'from', 'as', 'return', 'if', 'elif', 'else', 'for',
  'while', 'in', 'not', 'and', 'or', 'is', 'try', 'except', 'finally', 'raise',
  'with', 'pass', 'break', 'continue', 'lambda', 'yield', 'async', 'await',
  'global', 'nonlocal', 'assert', 'del', 'True', 'False', 'None', 'self',
]);

const SWIFT_KEYWORDS = new Set([
  'import', 'struct', 'class', 'enum', 'protocol', 'extension', 'func', 'var', 'let',
  'private', 'public', 'internal', 'fileprivate', 'static', 'some', 'any', 'return',
  'if', 'else', 'guard', 'switch', 'case', 'default', 'for', 'in', 'while', 'repeat',
  'try', 'catch', 'throw', 'throws', 'async', 'await', 'true', 'false', 'nil', 'self',
  'Self', 'init', 'override',
]);

const GO_KEYWORDS = new Set([
  'package', 'import', 'func', 'type', 'struct', 'interface', 'var', 'const',
  'return', 'if', 'else', 'switch', 'case', 'default', 'for', 'range', 'go',
  'defer', 'select', 'chan', 'map', 'true', 'false', 'nil',
]);

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'TABLE', 'ALTER', 'DROP', 'INDEX', 'PRIMARY', 'KEY', 'FOREIGN',
  'REFERENCES', 'NOT', 'NULL', 'DEFAULT', 'UNIQUE', 'JOIN', 'LEFT', 'RIGHT',
  'INNER', 'ON', 'AND', 'OR', 'ORDER', 'BY', 'GROUP', 'LIMIT', 'AS', 'DISTINCT',
  'TRUE', 'FALSE', 'BEGIN', 'COMMIT', 'ROLLBACK',
]);

const SHELL_KEYWORDS = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'case',
  'esac', 'function', 'return', 'export', 'local', 'readonly', 'source', 'exit',
  'FROM', 'RUN', 'CMD', 'COPY', 'WORKDIR', 'ENV', 'EXPOSE', 'ENTRYPOINT', 'ARG',
]);

const TOKEN_COLOR: Record<TokenKind, string> = {
  plain: 'var(--editor-text)',
  keyword: 'var(--syn-keyword)',
  decorator: 'var(--syn-decorator)',
  fn: 'var(--syn-fn)',
  type: 'var(--syn-type)',
  string: 'var(--syn-string)',
  number: 'var(--syn-number)',
  comment: 'var(--syn-comment)',
  prop: 'var(--syn-prop)',
  tag: 'var(--syn-tag)',
  punct: 'var(--syn-punct)',
};

function isIdentStart(ch: string): boolean {
  return /[a-zA-Z_$]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[a-zA-Z0-9_$]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isPascalCase(word: string): boolean {
  return word.length > 1 && /^[A-Z][a-zA-Z0-9_]*$/.test(word) && /[a-z]/.test(word);
}

function pushToken(out: Token[], kind: TokenKind, text: string) {
  if (!text) return;
  const prev = out[out.length - 1];
  if (prev && prev.kind === kind) {
    prev.text += text;
  } else {
    out.push({ kind, text });
  }
}

function tokenizeMarkdownLine(line: string): Token[] {
  const out: Token[] = [];
  if (/^\s*```/.test(line)) {
    return [{ kind: 'comment', text: line }];
  }
  if (/^\s*#{1,6}\s/.test(line)) {
    return [{ kind: 'keyword', text: line }];
  }
  if (/^\s*>\s?/.test(line)) {
    return [{ kind: 'comment', text: line }];
  }

  let i = 0;
  const bulletMatch = line.match(/^(\s*(?:[-*+]|\d+\.)\s+)/);
  if (bulletMatch) {
    pushToken(out, 'fn', bulletMatch[1]);
    i = bulletMatch[1].length;
  }

  while (i < line.length) {
    if (line[i] === '`') {
      const end = line.indexOf('`', i + 1);
      if (end !== -1) {
        pushToken(out, 'fn', line.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    if (line.startsWith('**', i)) {
      const end = line.indexOf('**', i + 2);
      if (end !== -1) {
        pushToken(out, 'type', line.slice(i, end + 2));
        i = end + 2;
        continue;
      }
    }
    if (line[i] === '[') {
      const closeBracket = line.indexOf('](', i + 1);
      if (closeBracket !== -1) {
        const closeParen = line.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          pushToken(out, 'prop', line.slice(i, closeBracket + 1));
          pushToken(out, 'punct', '(');
          pushToken(out, 'string', line.slice(closeBracket + 2, closeParen));
          pushToken(out, 'punct', ')');
          i = closeParen + 1;
          continue;
        }
      }
    }
    pushToken(out, 'plain', line[i]);
    i += 1;
  }
  return out;
}

function tokenizeCodeLine(line: string, lang: LangId): Token[] {
  if (lang === 'plain') return [{ kind: 'plain', text: line }];
  if (lang === 'md') return tokenizeMarkdownLine(line);

  const out: Token[] = [];
  const n = line.length;
  let i = 0;

  const isHashComment = lang === 'python' || lang === 'toml' || lang === 'yaml' || lang === 'shell' || lang === 'env';
  const isSlashComment = lang === 'ts' || lang === 'tsx' || lang === 'js' || lang === 'jsx' || lang === 'rust' || lang === 'swift' || lang === 'go' || lang === 'css';
  const isDashComment = lang === 'sql';

  const keywords =
    lang === 'rust'
      ? RUST_KEYWORDS
      : lang === 'python'
        ? PY_KEYWORDS
        : lang === 'swift'
          ? SWIFT_KEYWORDS
          : lang === 'go'
            ? GO_KEYWORDS
            : lang === 'sql'
              ? SQL_KEYWORDS
              : lang === 'shell'
                ? SHELL_KEYWORDS
                : JS_KEYWORDS;

  // Whole-line section headers for TOML / ENV
  if (lang === 'toml' && /^\s*\[[^\]]+\]\s*$/.test(line)) {
    return [{ kind: 'type', text: line }];
  }

  // Leading key highlighting for JSON / YAML / TOML / ENV
  if (lang === 'yaml' || lang === 'toml' || lang === 'env') {
    const trimmedStart = line.search(/\S/);
    if (trimmedStart >= 0 && line[trimmedStart] === '#') {
      return [{ kind: 'comment', text: line }];
    }
    const kv = line.match(/^(\s*)([a-zA-Z0-9_.-]+)(\s*[:=]\s*)(.*)$/);
    if (kv) {
      pushToken(out, 'plain', kv[1]);
      pushToken(out, 'prop', kv[2]);
      pushToken(out, 'punct', kv[3]);
      const rest = tokenizeValue(kv[4]);
      out.push(...rest);
      return out;
    }
  }

  // CSS property line
  if (lang === 'css') {
    const propMatch = line.match(/^(\s*)([a-zA-Z-]+)(\s*:\s*)(.*)$/);
    if (propMatch && !line.trimStart().startsWith('@')) {
      pushToken(out, 'plain', propMatch[1]);
      pushToken(out, 'prop', propMatch[2]);
      pushToken(out, 'punct', propMatch[3]);
      out.push(...tokenizeValue(propMatch[4]));
      return out;
    }
  }

  let prevNonSpace = '';

  while (i < n) {
    const ch = line[i];
    const next = line[i + 1] ?? '';

    // Comments
    if (isSlashComment && ch === '/' && next === '/') {
      pushToken(out, 'comment', line.slice(i));
      break;
    }
    if (isSlashComment && ch === '/' && next === '*') {
      const end = line.indexOf('*/', i + 2);
      if (end !== -1) {
        pushToken(out, 'comment', line.slice(i, end + 2));
        i = end + 2;
        continue;
      }
      pushToken(out, 'comment', line.slice(i));
      break;
    }
    if (isHashComment && ch === '#') {
      pushToken(out, 'comment', line.slice(i));
      break;
    }
    if (isDashComment && ch === '-' && next === '-') {
      pushToken(out, 'comment', line.slice(i));
      break;
    }
    if (lang === 'html' && line.startsWith('<!--', i)) {
      const end = line.indexOf('-->', i + 4);
      if (end !== -1) {
        pushToken(out, 'comment', line.slice(i, end + 3));
        i = end + 3;
        continue;
      }
      pushToken(out, 'comment', line.slice(i));
      break;
    }

    // Rust attributes #[derive(...)]
    if (lang === 'rust' && ch === '#' && next === '[') {
      const end = line.indexOf(']', i + 2);
      if (end !== -1) {
        pushToken(out, 'decorator', line.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }

    // Decorators & CSS at-rules
    if ((ch === '@' && isIdentStart(next)) || (lang === 'css' && ch === '@')) {
      let j = i + 1;
      while (j < n && (isIdentPart(line[j]) || line[j] === '-')) j += 1;
      pushToken(out, 'decorator', line.slice(i, j));
      prevNonSpace = line[j - 1];
      i = j;
      continue;
    }

    // Strings & template literals
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      const strToken = line.slice(i, j);
      // In JSON, quoted text followed by ":" is a property key
      let k = j;
      while (k < n && (line[k] === ' ' || line[k] === '\t')) k += 1;
      if (lang === 'json' && line[k] === ':') {
        pushToken(out, 'prop', strToken);
      } else {
        pushToken(out, 'string', strToken);
      }
      prevNonSpace = quote;
      i = j;
      continue;
    }

    // HTML / JSX tags (<div, </section, <WorkspaceShell)
    if (
      (lang === 'tsx' || lang === 'jsx' || lang === 'html') &&
      ch === '<' &&
      (/[a-zA-Z/]/.test(next))
    ) {
      const isClosing = next === '/';
      let j = isClosing ? i + 2 : i + 1;
      while (j < n && /[a-zA-Z0-9_.-]/.test(line[j])) j += 1;
      const tagName = line.slice(isClosing ? i + 2 : i + 1, j);
      if (tagName) {
        pushToken(out, 'punct', isClosing ? '</' : '<');
        pushToken(out, isPascalCase(tagName) ? 'type' : 'tag', tagName);
        prevNonSpace = tagName[tagName.length - 1];
        i = j;
        continue;
      }
    }

    // Numbers
    if (isDigit(ch) && !isIdentPart(prevNonSpace)) {
      let j = i;
      if (ch === '0' && (next === 'x' || next === 'X')) {
        j += 2;
        while (j < n && /[0-9a-fA-F]/.test(line[j])) j += 1;
      } else {
        while (j < n && (isDigit(line[j]) || line[j] === '.' || line[j] === '_')) j += 1;
      }
      pushToken(out, 'number', line.slice(i, j));
      prevNonSpace = line[j - 1];
      i = j;
      continue;
    }

    // Shell variables $VAR
    if (lang === 'shell' && ch === '$') {
      let j = i + 1;
      while (j < n && (isIdentPart(line[j]) || line[j] === '{' || line[j] === '}')) j += 1;
      pushToken(out, 'prop', line.slice(i, j));
      prevNonSpace = line[j - 1];
      i = j;
      continue;
    }

    // Identifiers, keywords, functions, methods, types
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < n && isIdentPart(line[j])) j += 1;
      const word = line.slice(i, j);
      const after = line[j] ?? '';
      let k = j;
      while (k < n && (line[k] === ' ' || line[k] === '\t')) k += 1;
      const nextNonSpace = line[k] ?? '';

      // Rust macros like println!
      if (lang === 'rust' && after === '!') {
        pushToken(out, 'tag', `${word}!`);
        prevNonSpace = '!';
        i = j + 1;
        continue;
      }

      if (lang === 'sql' ? keywords.has(word.toUpperCase()) : keywords.has(word)) {
        pushToken(out, 'keyword', word);
      } else if (prevNonSpace === '.' && (nextNonSpace === '(' || lang === 'swift' || lang === 'ts' || lang === 'tsx' || lang === 'js' || lang === 'jsx' || lang === 'rust' || lang === 'python')) {
        // Method calls & chained properties (.init, .map, .render, .padding)
        pushToken(out, 'fn', word);
      } else if (nextNonSpace === '(') {
        // Function calls & declarations
        pushToken(out, isPascalCase(word) ? 'type' : 'fn', word);
      } else if (isPascalCase(word)) {
        pushToken(out, 'type', word);
      } else if (nextNonSpace === ':' && line[k + 1] !== ':') {
        // Object literal keys, labeled args, type fields (red: 246, title: string)
        pushToken(out, 'prop', word);
      } else {
        pushToken(out, 'plain', word);
      }

      prevNonSpace = word[word.length - 1];
      i = j;
      continue;
    }

    // Whitespace
    if (ch === ' ' || ch === '\t') {
      pushToken(out, 'plain', ch);
      i += 1;
      continue;
    }

    // Punctuation / operators
    if ('{}[]().,;:+-*/%=&|!<>?^~'.includes(ch)) {
      pushToken(out, 'punct', ch);
      prevNonSpace = ch;
      i += 1;
      continue;
    }

    pushToken(out, 'plain', ch);
    prevNonSpace = ch;
    i += 1;
  }

  return out;
}

function tokenizeValue(val: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const n = val.length;
  while (i < n) {
    const ch = val[i];
    if (ch === '#') {
      if (/^#[0-9a-fA-F]{3,8}\b/.test(val.slice(i))) {
        const m = val.slice(i).match(/^#[0-9a-fA-F]{3,8}/)!;
        pushToken(out, 'number', m[0]);
        i += m[0].length;
        continue;
      }
      pushToken(out, 'comment', val.slice(i));
      break;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      let j = i + 1;
      while (j < n) {
        if (val[j] === '\\') {
          j += 2;
          continue;
        }
        if (val[j] === q) {
          j += 1;
          break;
        }
        j += 1;
      }
      pushToken(out, 'string', val.slice(i, j));
      i = j;
      continue;
    }
    if (isDigit(ch)) {
      let j = i;
      while (j < n && /[0-9.%a-zA-Z_-]/.test(val[j])) j += 1;
      pushToken(out, 'number', val.slice(i, j));
      i = j;
      continue;
    }
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < n && (isIdentPart(val[j]) || val[j] === '-')) j += 1;
      const word = val.slice(i, j);
      if (word === 'true' || word === 'false' || word === 'null') {
        pushToken(out, 'keyword', word);
      } else {
        pushToken(out, 'plain', word);
      }
      i = j;
      continue;
    }
    pushToken(out, '{}[](),;=+-*/'.includes(ch) ? 'punct' : 'plain', ch);
    i += 1;
  }
  return out;
}

interface CodeEditorProps {
  fileName: string;
  value: string;
  isDirty?: boolean;
  onChange: (nextValue: string) => void;
  onSave?: () => void;
}

export function CodeEditor({
  fileName,
  value,
  isDirty = false,
  onChange,
  onSave,
}: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const lang = useMemo(() => detectLanguage(fileName), [fileName]);
  const lines = useMemo(() => value.split('\n'), [value]);

  const tokenizedLines = useMemo(
    () => lines.map((line) => tokenizeCodeLine(line, lang.id)),
    [lines, lang.id]
  );

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const updateCursor = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const before = ta.value.slice(0, ta.selectionStart);
    const split = before.split('\n');
    setCursor({ line: split.length, col: (split[split.length - 1]?.length ?? 0) + 1 });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave?.();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        ta.selectionStart = start + 2;
        ta.selectionEnd = start + 2;
        updateCursor();
      });
    }
  };

  const lineHeightPx = 22;

  return (
    <div
      className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden"
      style={{ backgroundColor: 'var(--editor-bg)' }}
    >
      {/* Main synchronized code surface */}
      <div className="relative flex-1 flex min-h-0 min-w-0 overflow-hidden">
        {/* Line number gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-12 shrink-0 overflow-hidden select-none pt-4 pb-10 pr-3 text-right font-mono text-[12px] border-r border-[var(--border-hairline)]"
          style={{
            lineHeight: `${lineHeightPx}px`,
          }}
        >
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const isActiveLine = lineNum === cursor.line;
            return (
              <div
                key={lineNum}
                className="tabular-nums transition-colors"
                style={{
                  color: isActiveLine
                    ? 'var(--editor-gutter-active)'
                    : 'var(--editor-gutter-text)',
                  fontWeight: isActiveLine ? 600 : 400,
                }}
              >
                {lineNum}
              </div>
            );
          })}
        </div>

        {/* Overlay container: highlighted code layer beneath transparent editable textarea */}
        <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="absolute inset-0 m-0 pt-4 pb-10 px-5 overflow-hidden pointer-events-none font-mono text-[13px] whitespace-pre"
            style={{
              lineHeight: `${lineHeightPx}px`,
              tabSize: 2,
              color: 'var(--editor-text)',
            }}
          >
            <code className="block font-mono">
              {tokenizedLines.map((tokens, idx) => {
                const isActiveLine = idx + 1 === cursor.line;
                return (
                  <div
                    key={idx}
                    className="-mx-5 px-5"
                    style={{
                      minHeight: `${lineHeightPx}px`,
                      backgroundColor: isActiveLine
                        ? 'var(--editor-line-active)'
                        : 'transparent',
                    }}
                  >
                    {tokens.length === 0 ? (
                      ' '
                    ) : (
                      tokens.map((tok, tIdx) => (
                        <span
                          key={tIdx}
                          style={{
                            color: TOKEN_COLOR[tok.kind],
                            fontStyle: tok.kind === 'comment' ? 'italic' : 'normal',
                          }}
                        >
                          {tok.text}
                        </span>
                      ))
                    )}
                  </div>
                );
              })}
            </code>
          </pre>

          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              requestAnimationFrame(updateCursor);
            }}
            onScroll={syncScroll}
            onClick={updateCursor}
            onKeyUp={updateCursor}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            aria-label={`Code editor for ${fileName}`}
            className="absolute inset-0 w-full h-full m-0 pt-4 pb-10 px-5 bg-transparent font-mono text-[13px] text-transparent resize-none focus:outline-none overflow-auto whitespace-pre"
            style={{
              lineHeight: `${lineHeightPx}px`,
              tabSize: 2,
              caretColor: 'var(--editor-caret)',
            }}
          />
        </div>
      </div>

      {/* Quiet bottom status bar */}
      <div className="h-7 px-4 border-t border-[var(--border-hairline)] flex items-center justify-between gap-4 text-[11px] font-mono text-[var(--text-muted)] shrink-0 select-none">
        <div className="flex items-center gap-3 tabular-nums">
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span className="hidden sm:inline">{lines.length} lines</span>
          <span className={isDirty ? 'text-amber-500' : 'text-emerald-600 dark:text-emerald-400'}>
            {isDirty ? 'Unsaved changes' : 'Saved'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">Spaces: 2</span>
          <span className="hidden sm:inline">UTF-8</span>
          <span className="text-[var(--text-secondary)]">{lang.label}</span>
        </div>
      </div>
    </div>
  );
}
