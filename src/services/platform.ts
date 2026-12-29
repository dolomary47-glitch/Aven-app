import { FileNode, HostOS, OsPathProfile, ShellType } from '../types/aven';

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    platform?: string;
  };
}

/**
 * Detects the host operating system across browser preview and Tauri 2 desktop runtimes.
 */
export function detectHostOS(): HostOS {
  if (typeof navigator === 'undefined') {
    return 'linux';
  }

  const nav = navigator as NavigatorWithUAData;
  const rawPlatform = [
    nav.userAgentData?.platform,
    navigator.platform,
    navigator.userAgent,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/\b(win32|win64|windows|wow64)\b/.test(rawPlatform)) {
    return 'windows';
  }
  if (/\b(macintosh|macintel|mac os x|macos|darwin)\b/.test(rawPlatform)) {
    return 'macos';
  }
  return 'linux';
}

export function getEffectiveOS(profile?: OsPathProfile): HostOS {
  if (profile && profile !== 'auto') {
    return profile;
  }
  return detectHostOS();
}

export function formatOsLabel(os: HostOS): string {
  switch (os) {
    case 'windows':
      return 'Windows';
    case 'macos':
      return 'macOS';
    case 'linux':
      return 'Linux';
  }
}

export function getPathSeparator(os: HostOS): '\\' | '/' {
  return os === 'windows' ? '\\' : '/';
}

function sanitizeUserFolder(userName = 'Alex'): string {
  const clean = userName
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .toLowerCase();
  return clean || 'dev';
}

export function getDefaultProjectDir(os: HostOS, userName = 'Alex'): string {
  const userDir = sanitizeUserFolder(userName);
  switch (os) {
    case 'windows':
      return `C:\\Users\\${userDir}\\Projects`;
    case 'macos':
      return `/Users/${userDir}/Projects`;
    case 'linux':
      return `/home/${userDir}/Projects`;
  }
}

export function getDefaultShellForOS(os: HostOS): ShellType {
  switch (os) {
    case 'windows':
      return 'pwsh';
    case 'macos':
      return 'zsh';
    case 'linux':
      return 'bash';
  }
}

/**
 * Joins a base path and child segment(s) using the separator appropriate for the target OS
 * (or inferred from an explicit Windows drive/UNC base path).
 */
export function joinOsPath(base: string, child: string, os: HostOS = detectHostOS()): string {
  const useWindows = os === 'windows' || /^[a-zA-Z]:\\|^\\\\/.test(base);
  const sep = useWindows ? '\\' : '/';
  const normalizedBase = base
    .replace(useWindows ? /\//g : /\\/g, sep)
    .replace(/[\\/]+$/, '');
  const normalizedChild = child
    .replace(useWindows ? /\//g : /\\/g, sep)
    .replace(/^[\\/]+/, '');
  if (!normalizedBase) return normalizedChild;
  if (!normalizedChild) return normalizedBase;
  return `${normalizedBase}${sep}${normalizedChild}`;
}

/**
 * Translates standard home/default project paths across Windows, macOS, and Linux
 * while preserving truly custom absolute drives or mount paths.
 */
export function adaptPathToOS(rawPath: string, os: HostOS, userName = 'Alex'): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return getDefaultProjectDir(os, userName);

  const userDir = sanitizeUserFolder(userName);
  const forward = trimmed.replace(/\\/g, '/');

  // Match ~/Projects[/...], /Users/<name>/Projects[/...], /home/<name>/Projects[/...], or C:/Users/<name>/Projects[/...]
  const standardMatch = forward.match(
    /^(?:~|\/Users\/[^/]+|\/home\/[^/]+|[a-zA-Z]:\/Users\/[^/]+)(\/.*)?$/i
  );

  if (standardMatch) {
    const tail = (standardMatch[1] ?? '').replace(/^\/+/, '');
    if (os === 'windows') {
      const home = `C:\\Users\\${userDir}`;
      return tail ? `${home}\\${tail.replace(/\//g, '\\')}` : home;
    }
    const home = os === 'macos' ? `/Users/${userDir}` : `/home/${userDir}`;
    return tail ? `${home}/${tail}` : home;
  }

  // Otherwise normalize separators for the active OS
  if (os === 'windows') {
    return trimmed.replace(/\//g, '\\');
  }
  return trimmed.replace(/\\/g, '/');
}

export function getSampleImportFolders(
  os: HostOS,
  userName = 'Alex'
): Array<{ name: string; path: string; type: 'Library' | 'CLI Tool'; techs: string }> {
  const base = getDefaultProjectDir(os, userName);
  const codeBase =
    os === 'windows'
      ? `C:\\Users\\${sanitizeUserFolder(userName)}\\Code`
      : os === 'macos'
        ? `/Users/${sanitizeUserFolder(userName)}/Code`
        : `/home/${sanitizeUserFolder(userName)}/Code`;

  return [
    {
      name: 'design-tokens',
      path: joinOsPath(base, 'design-tokens', os),
      type: 'Library',
      techs: 'TypeScript, CSS',
    },
    {
      name: 'habit-cli',
      path: joinOsPath(codeBase, 'habit-cli', os),
      type: 'CLI Tool',
      techs: 'Rust, SQLite',
    },
  ];
}

export const ARCHIVE_PRUNE_DIRS = [
  'node_modules',
  'dist',
  'build',
  '.next',
  'target',
  '.turbo',
  '.nuxt',
  '.svelte-kit',
  '.cache',
  'out',
  '__pycache__',
  '.venv',
  'venv',
  'coverage',
  '.gradle',
  'bin',
  'obj',
];

/**
 * Returns the OS-appropriate Veyn archive root directory.
 * - Linux:   ~/.local/veyn/archive
 * - macOS:   ~/Library/Application Support/Veyn/archive
 * - Windows: %LOCALAPPDATA%\Veyn\archive
 */
export function getArchiveDir(os: HostOS, userName = 'dev'): string {
  const userDir = sanitizeUserFolder(userName);
  switch (os) {
    case 'windows':
      return `C:\\Users\\${userDir}\\AppData\\Local\\Veyn\\archive`;
    case 'macos':
      return `/Users/${userDir}/Library/Application Support/Veyn/archive`;
    case 'linux':
      return `/home/${userDir}/.local/veyn/archive`;
  }
}

export function getArchivedProjectPath(slug: string, os: HostOS, userName = 'dev'): string {
  return joinOsPath(getArchiveDir(os, userName), slug, os);
}

function measureNodeBytes(node: FileNode): number {
  if (node.type === 'file') return node.size || 0;
  return (node.children ?? []).reduce((sum, child) => sum + measureNodeBytes(child), 0);
}

/**
 * Strips heavy/reproducible build & dependency folders (node_modules, dist, build, .next, target, etc.)
 * while ALWAYS preserving `.git` so commit history and branches survive archiving and export.
 */
export function pruneBuildArtifacts(
  files: FileNode[],
  extraIgnoredDirs: string[] = []
): { pruned: FileNode[]; removedDirs: string[]; reclaimedBytes: number } {
  const pruneSet = new Set(
    [...ARCHIVE_PRUNE_DIRS, ...extraIgnoredDirs].map((d) => d.trim().toLowerCase())
  );
  // Never strip .git history
  pruneSet.delete('.git');

  const removedDirs: string[] = [];
  let reclaimedBytes = 0;

  const walk = (nodes: FileNode[]): FileNode[] => {
    const out: FileNode[] = [];
    for (const node of nodes) {
      if (node.type === 'folder' && pruneSet.has(node.name.toLowerCase())) {
        removedDirs.push(node.path || node.name);
        reclaimedBytes += measureNodeBytes(node);
        continue;
      }
      if (node.type === 'folder' && node.children) {
        out.push({ ...node, children: walk(node.children) });
      } else {
        out.push(node);
      }
    }
    return out;
  };

  return { pruned: walk(files), removedDirs, reclaimedBytes };
}
