import {
  BookOpen,
  Boxes,
  Braces,
  Cloud,
  Code2,
  Database,
  Flame,
  FlaskConical,
  Folder,
  FolderOpen,
  Image,
  Package,
  Palette,
  Server,
  Settings2,
  Terminal,
  Wrench,
} from 'lucide-react';

interface ExtMeta {
  code: string;
  colorClass: string;
}

const SPECIAL_FILE_META: Record<string, ExtMeta> = {
  dockerfile: { code: 'DOCK', colorClass: 'text-sky-600 dark:text-sky-400' },
  makefile: { code: 'MAKE', colorClass: 'text-amber-600 dark:text-amber-400' },
  license: { code: 'LIC', colorClass: 'text-slate-500 dark:text-slate-400' },
  '.gitignore': { code: 'GIT', colorClass: 'text-orange-600 dark:text-orange-400' },
  '.gitattributes': { code: 'GIT', colorClass: 'text-orange-600 dark:text-orange-400' },
  '.env': { code: 'ENV', colorClass: 'text-amber-600 dark:text-amber-400' },
  '.env.example': { code: 'ENV', colorClass: 'text-amber-600 dark:text-amber-400' },
  '.env.local': { code: 'ENV', colorClass: 'text-amber-600 dark:text-amber-400' },
  'package.json': { code: 'JSON', colorClass: 'text-amber-600 dark:text-amber-400' },
  'package-lock.json': { code: 'LOCK', colorClass: 'text-slate-500 dark:text-slate-400' },
  'cargo.toml': { code: 'TOML', colorClass: 'text-orange-600 dark:text-orange-400' },
  'cargo.lock': { code: 'LOCK', colorClass: 'text-slate-500 dark:text-slate-400' },
  'pyproject.toml': { code: 'TOML', colorClass: 'text-emerald-600 dark:text-emerald-400' },
};

const EXT_META: Record<string, ExtMeta> = {
  tsx: { code: 'TSX', colorClass: 'text-sky-600 dark:text-sky-400' },
  ts: { code: 'TS', colorClass: 'text-sky-600 dark:text-sky-400' },
  mts: { code: 'TS', colorClass: 'text-sky-600 dark:text-sky-400' },
  cts: { code: 'TS', colorClass: 'text-sky-600 dark:text-sky-400' },
  jsx: { code: 'JSX', colorClass: 'text-amber-600 dark:text-amber-400' },
  js: { code: 'JS', colorClass: 'text-amber-600 dark:text-amber-400' },
  mjs: { code: 'JS', colorClass: 'text-amber-600 dark:text-amber-400' },
  cjs: { code: 'JS', colorClass: 'text-amber-600 dark:text-amber-400' },
  json: { code: 'JSON', colorClass: 'text-amber-600 dark:text-amber-400' },
  toml: { code: 'TOML', colorClass: 'text-orange-600 dark:text-orange-400' },
  yaml: { code: 'YAML', colorClass: 'text-rose-600 dark:text-rose-400' },
  yml: { code: 'YML', colorClass: 'text-rose-600 dark:text-rose-400' },
  html: { code: 'HTML', colorClass: 'text-orange-600 dark:text-orange-400' },
  htm: { code: 'HTML', colorClass: 'text-orange-600 dark:text-orange-400' },
  css: { code: 'CSS', colorClass: 'text-violet-600 dark:text-violet-400' },
  scss: { code: 'SCSS', colorClass: 'text-pink-600 dark:text-pink-400' },
  sass: { code: 'SASS', colorClass: 'text-pink-600 dark:text-pink-400' },
  md: { code: 'MD', colorClass: 'text-blue-600 dark:text-blue-400' },
  mdx: { code: 'MDX', colorClass: 'text-blue-600 dark:text-blue-400' },
  rs: { code: 'RS', colorClass: 'text-orange-600 dark:text-orange-400' },
  py: { code: 'PY', colorClass: 'text-emerald-600 dark:text-lime-400' },
  go: { code: 'GO', colorClass: 'text-cyan-600 dark:text-cyan-400' },
  java: { code: 'JAVA', colorClass: 'text-red-600 dark:text-red-400' },
  kt: { code: 'KT', colorClass: 'text-violet-600 dark:text-violet-400' },
  swift: { code: 'SWFT', colorClass: 'text-orange-600 dark:text-orange-400' },
  c: { code: 'C', colorClass: 'text-blue-600 dark:text-blue-400' },
  cpp: { code: 'CPP', colorClass: 'text-blue-600 dark:text-blue-400' },
  h: { code: 'H', colorClass: 'text-indigo-600 dark:text-indigo-400' },
  sql: { code: 'SQL', colorClass: 'text-teal-600 dark:text-teal-400' },
  prisma: { code: 'PRSM', colorClass: 'text-teal-600 dark:text-teal-400' },
  sh: { code: 'SH', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  bash: { code: 'SH', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  zsh: { code: 'ZSH', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  ps1: { code: 'PS1', colorClass: 'text-blue-600 dark:text-blue-400' },
  svg: { code: 'SVG', colorClass: 'text-pink-600 dark:text-pink-400' },
  png: { code: 'PNG', colorClass: 'text-pink-600 dark:text-pink-400' },
  jpg: { code: 'JPG', colorClass: 'text-pink-600 dark:text-pink-400' },
  jpeg: { code: 'JPG', colorClass: 'text-pink-600 dark:text-pink-400' },
  webp: { code: 'WEBP', colorClass: 'text-pink-600 dark:text-pink-400' },
  gif: { code: 'GIF', colorClass: 'text-pink-600 dark:text-pink-400' },
  ico: { code: 'ICO', colorClass: 'text-pink-600 dark:text-pink-400' },
  lock: { code: 'LOCK', colorClass: 'text-slate-500 dark:text-slate-400' },
  txt: { code: 'TXT', colorClass: 'text-slate-500 dark:text-slate-400' },
  env: { code: 'ENV', colorClass: 'text-amber-600 dark:text-amber-400' },
  xml: { code: 'XML', colorClass: 'text-orange-600 dark:text-orange-400' },
  csv: { code: 'CSV', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  graphql: { code: 'GQL', colorClass: 'text-pink-600 dark:text-pink-400' },
  gql: { code: 'GQL', colorClass: 'text-pink-600 dark:text-pink-400' },
};

export function getFileExtMeta(fileName: string): ExtMeta {
  const lower = fileName.toLowerCase();
  if (SPECIAL_FILE_META[lower]) return SPECIAL_FILE_META[lower];
  if (lower.startsWith('.env')) return { code: 'ENV', colorClass: 'text-amber-600 dark:text-amber-400' };

  const lastDot = lower.lastIndexOf('.');
  if (lastDot > 0 && lastDot < lower.length - 1) {
    const ext = lower.slice(lastDot + 1);
    if (EXT_META[ext]) return EXT_META[ext];
    return {
      code: ext.slice(0, 4).toUpperCase(),
      colorClass: 'text-[var(--text-muted)]',
    };
  }

  return { code: 'FILE', colorClass: 'text-[var(--text-muted)]' };
}

interface FileExtBadgeProps {
  fileName: string;
  active?: boolean;
  inline?: boolean;
  onLime?: boolean;
}

export function FileExtBadge({
  fileName,
  active = false,
  inline = false,
  onLime = false,
}: FileExtBadgeProps) {
  const meta = getFileExtMeta(fileName);
  return (
    <span
      className={`${inline ? 'shrink-0 px-1.5 py-0.5 rounded bg-[var(--bg-canvas)]' : 'w-[34px] shrink-0 text-right'} font-mono text-[10px] font-bold tracking-[0.03em] leading-none uppercase select-none transition-opacity ${
        onLime ? 'text-[var(--lime-ink)] opacity-100' : `${meta.colorClass} ${active ? 'opacity-100' : 'opacity-70 group-hover/row:opacity-100'}`
      }`}
    >
      {meta.code}
    </span>
  );
}

interface SemanticFolderIconProps {
  folderName: string;
  isOpen: boolean;
  active?: boolean;
}

export function SemanticFolderIcon({
  folderName,
  isOpen,
  active = false,
}: SemanticFolderIconProps) {
  const key = folderName.toLowerCase();
  const base = 'h-4 w-4 shrink-0 transition-transform duration-150';

  if (key === 'src' || key === 'source') {
    return <Code2 className={`${base} text-emerald-600 dark:text-lime-400`} />;
  }
  if (key === 'app' || key === 'pages' || key === 'api' || key === 'server' || key === 'backend' || key === 'routes' || key === 'endpoints' || key === 'cloud') {
    return <Cloud className={`${base} text-emerald-500 dark:text-emerald-400 fill-current`} />;
  }
  if (key === 'components' || key === 'ui' || key === 'views' || key === 'widgets' || key === 'screens') {
    return <Boxes className={`${base} text-sky-600 dark:text-sky-400`} />;
  }
  if (key === 'src-tauri' || key === 'tauri' || key === 'native' || key === 'rust' || key === 'lib' || key === 'utils' || key === 'helpers' || key === 'services' || key === 'core' || key === 'tools') {
    return <Wrench className={`${base} text-blue-600 dark:text-blue-400`} />;
  }
  if (key === 'docs' || key === 'doc' || key === 'documentation' || key === 'guides' || key === 'notes') {
    return <BookOpen className={`${base} text-indigo-600 dark:text-indigo-400`} />;
  }
  if (key === 'hooks' || key === 'state' || key === 'store' || key === 'context' || key === 'providers') {
    return <Flame className={`${base} text-orange-500 dark:text-orange-400 fill-current`} />;
  }
  if (key === 'assets' || key === 'public' || key === 'static' || key === 'images' || key === 'img' || key === 'icons' || key === 'media') {
    return <Image className={`${base} text-amber-500 dark:text-amber-400`} />;
  }
  if (key === 'styles' || key === 'css' || key === 'theme' || key === 'themes') {
    return <Palette className={`${base} text-violet-600 dark:text-violet-400`} />;
  }
  if (key === 'tests' || key === 'test' || key === '__tests__' || key === 'spec' || key === 'e2e') {
    return <FlaskConical className={`${base} text-teal-600 dark:text-teal-400`} />;
  }
  if (key === 'db' || key === 'database' || key === 'prisma' || key === 'drizzle' || key === 'migrations') {
    return <Database className={`${base} text-amber-600 dark:text-amber-400`} />;
  }
  if (key === 'scripts' || key === 'bin' || key === 'cli') {
    return <Terminal className={`${base} text-emerald-600 dark:text-emerald-400`} />;
  }
  if (key === 'types' || key === 'models' || key === 'schemas' || key === 'interfaces') {
    return <Braces className={`${base} text-cyan-600 dark:text-cyan-400`} />;
  }
  if (key === 'config' || key === 'configs' || key === 'settings' || key === '.vscode' || key === '.github') {
    return <Settings2 className={`${base} text-slate-500 dark:text-slate-400`} />;
  }
  if (key === 'build' || key === 'dist' || key === 'out' || key === 'target' || key === 'node_modules') {
    return <Package className={`${base} text-slate-500 dark:text-slate-400`} />;
  }
  if (key === 'infra' || key === 'deploy' || key === 'docker') {
    return <Server className={`${base} text-cyan-600 dark:text-cyan-400`} />;
  }

  // Default solid rounded folder glyph
  const FolderIcon = isOpen ? FolderOpen : Folder;
  return (
    <FolderIcon
      className={`${base} ${
        active
          ? 'text-[var(--text-primary)] fill-[var(--text-primary)]/20'
          : isOpen
            ? 'text-[var(--text-secondary)] fill-[var(--text-secondary)]/18'
            : 'text-[var(--text-muted)] fill-[var(--text-muted)]/30'
      }`}
    />
  );
}
