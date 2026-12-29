import { ActivityEvent, AppSettings, AvenStoreState, FileNode, Project } from '../types/aven';
import { buildBuiltinEditorsForOS } from './editors';
import {
  detectHostOS,
  getDefaultProjectDir,
  getDefaultShellForOS,
  joinOsPath,
} from '../services/platform';

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3600 * 1000).toISOString();
}

function daysAgo(d: number): string {
  return new Date(Date.now() - d * 24 * 3600 * 1000).toISOString();
}

function f(path: string, content: string, updatedAt: string): FileNode {
  const name = path.split('/').pop() || path;
  return {
    id: `f_${path.replace(/[^a-zA-Z0-9]/g, '_')}_${Math.abs(content.length)}`,
    name,
    type: 'file',
    path,
    content,
    size: new TextEncoder().encode(content).length,
    updatedAt,
  };
}

function d(path: string, children: FileNode[], updatedAt: string): FileNode {
  const name = path.split('/').pop() || path;
  return {
    id: `d_${path.replace(/[^a-zA-Z0-9]/g, '_')}`,
    name,
    type: 'folder',
    path,
    size: children.reduce((sum, item) => sum + item.size, 0),
    updatedAt,
    children,
  };
}

function flattenContents(nodes: FileNode[], out: Record<string, string> = {}): Record<string, string> {
  for (const node of nodes) {
    if (node.type === 'file' && typeof node.content === 'string') {
      out[node.path] = node.content;
    } else if (node.children) {
      flattenContents(node.children, out);
    }
  }
  return out;
}

const DETECTED_OS = detectHostOS();
const DEFAULT_USER = 'Alex';
const INITIAL_PROJECTS_DIR = getDefaultProjectDir(DETECTED_OS, DEFAULT_USER);

export const DEFAULT_SETTINGS: AppSettings = {
  userName: DEFAULT_USER,
  osPathProfile: 'auto',
  defaultProjectDir: INITIAL_PROJECTS_DIR,
  defaultEditorId: 'cursor',
  preferredShell: getDefaultShellForOS(DETECTED_OS),
  theme: 'light',
  startupSection: 'home',
  restoreTerminalSessions: true,
  confirmBeforeFileDelete: true,
  monitorExternalChanges: true,
  debounceMs: 250,
  ignoredDirs: ['node_modules', '.git', 'dist', 'build', '.next', 'target', '__pycache__'],
  language: 'English',
  autoCheckUpdates: true,
  playLaunchAnimation: true,
  editors: buildBuiltinEditorsForOS(DETECTED_OS, DEFAULT_USER),
  shortcuts: [
    { id: 'search', action: 'Global command & search', keys: 'Ctrl + K', description: 'Find projects, files, tasks, or run actions' },
    { id: 'new', action: 'New project', keys: 'Ctrl + N', description: 'Open the guided project creation wizard' },
    { id: 'open', action: 'Import project folder', keys: 'Ctrl + O', description: 'Register an existing folder on disk' },
    { id: 'terminal', action: 'Open workspace terminal', keys: 'Ctrl + `', description: 'Jump directly to the integrated terminal' },
    { id: 'sidebar', action: 'Toggle sidebar', keys: 'Ctrl + B', description: 'Collapse or expand the left navigation rail' },
    { id: 'settings', action: 'Settings', keys: 'Ctrl + ,', description: 'Open application preferences' },
  ],
};

const avenFiles: FileNode[] = [
  d(
    'src',
    [
      f(
        'src/App.tsx',
        `import { WorkspaceShell } from './components/WorkspaceShell';\n\nexport function App() {\n  return <WorkspaceShell />;\n}\n`,
        hoursAgo(1)
      ),
      f(
        'src/main.tsx',
        `import { createRoot } from 'react-dom/client';\nimport { App } from './App';\n\ncreateRoot(document.getElementById('root')!).render(<App />);\n`,
        hoursAgo(24)
      ),
      d(
        'src/components',
        [
          f(
            'src/components/WorkspaceShell.tsx',
            `export function WorkspaceShell() {\n  return (\n    <div className="aven-shell">\n      <aside>Navigation</aside>\n      <main>Project Workspace</main>\n    </div>\n  );\n}\n`,
            hoursAgo(3)
          ),
          f(
            'src/components/FileTree.tsx',
            `export interface FileTreeProps {\n  rootPath: string;\n  ignoredDirs: string[];\n}\n\nexport function FileTree({ rootPath }: FileTreeProps) {\n  return <section data-root={rootPath}>File Explorer</section>;\n}\n`,
            hoursAgo(2)
          ),
        ],
        hoursAgo(2)
      ),
    ],
    hoursAgo(1)
  ),
  d(
    'src-tauri',
    [
      d(
        'src-tauri/icons',
        [
          f(
            'src-tauri/icons/icon.svg',
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">\n  <rect width="64" height="64" rx="16" fill="#0E0E10"/>\n  <path d="M18 45L29 19h6l11 26h-6.5l-2.1-5.4H26.6L24.5 45H18Zm10.6-10.8h6.8L32 25.4l-3.4 8.8Z" fill="#FFFFFF"/>\n  <circle cx="48" cy="18" r="5" fill="#B7F452"/>\n</svg>\n`,
            daysAgo(3)
          ),
        ],
        daysAgo(3)
      ),
      f(
        'src-tauri/Cargo.toml',
        `[package]\nname = "veyn"\nversion = "1.0.0"\nedition = "2021"\n\n[dependencies]\ntauri = { version = "2" }\nnotify = "7"\nportable-pty = "0.8"\nrusqlite = { version = "0.32", features = ["bundled"] }\n`,
        daysAgo(2)
      ),
      f(
        'src-tauri/src/main.rs',
        `fn main() {\n    println!("Veyn Tauri backend ready");\n}\n`,
        daysAgo(3)
      ),
    ],
    daysAgo(2)
  ),
  d(
    'docs',
    [
      f(
        'docs/architecture.md',
        `# Architecture Notes\n\nVeyn separates the **React + TypeScript** frontend from native **Tauri 2 (Rust)** operations.\n\n## Core Boundaries\n\n- **SQLite** stores project metadata, tasks, notes, and preferences.\n- **notify** handles debounced filesystem monitoring.\n- **portable-pty** powers real shell sessions inside each workspace.\n`,
        daysAgo(1)
      ),
      f(
        'docs/watcher.md',
        `# Filesystem Watcher Rules\n\nHeavy directories are excluded by default to keep memory usage flat:\n\n- \`node_modules\`\n- \`.git\`\n- \`dist\` / \`build\`\n- \`target\`\n`,
        daysAgo(4)
      ),
    ],
    daysAgo(1)
  ),
  f(
    'package.json',
    JSON.stringify(
      {
        name: 'veyn-desktop',
        version: '1.0.0',
        private: true,
        scripts: {
          dev: 'vite',
          build: 'vite build',
          'tauri:dev': 'tauri dev',
        },
        dependencies: {
          react: '^19.0.1',
          'lucide-react': '^0.546.0',
        },
      },
      null,
      2
    ) + '\n',
    hoursAgo(5)
  ),
  f(
    'README.md',
    `# Veyn\n\n> A space for everything you build.\n\nPersonal local-first developer workspace built with **React**, **TypeScript**, **Tailwind CSS**, and **Tauri 2**.\n\n## Development\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n\n## Core Pillars\n\n1. **Project Library** — Organize local folders without moving them.\n2. **Project Workspace** — Browse files, track tasks, notes, and local Git.\n3. **Developer Tools** — Launch external editors and integrated shell sessions.\n`,
    hoursAgo(6)
  ),
];

const avenSnapshot = flattenContents(avenFiles);
const prevWorkspaceShell = `export function WorkspaceShell() {\n  return (\n    <div className="shell">\n      <main>Workspace</main>\n    </div>\n  );\n}\n`;
const prevApp = `import { WorkspaceShell } from './components/WorkspaceShell';\n\nexport function App() {\n  return <WorkspaceShell />;\n}\n`;
avenSnapshot['src/components/WorkspaceShell.tsx'] = prevWorkspaceShell;
avenSnapshot['src/App.tsx'] = prevApp;

const lumenFiles: FileNode[] = [
  d(
    'app',
    [
      f(
        'app/icon.svg',
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">\n  <rect width="64" height="64" rx="16" fill="#0F766E"/>\n  <path d="M21 18h10v20h13v8H21V18Z" fill="#FFFFFF"/>\n  <circle cx="44" cy="22" r="4.5" fill="#99F6E4"/>\n</svg>\n`,
        daysAgo(3)
      ),
      f(
        'app/page.tsx',
        `export default function NotesHome() {\n  return (\n    <main>\n      <h1>Lumen Notes</h1>\n      <p>Fast offline Markdown notebook.</p>\n    </main>\n  );\n}\n`,
        hoursAgo(4)
      ),
      f(
        'app/layout.tsx',
        `export default function Layout({ children }: { children: React.ReactNode }) {\n  return <html lang="en"><body>{children}</body></html>;\n}\n`,
        daysAgo(3)
      ),
    ],
    hoursAgo(4)
  ),
  d(
    'lib',
    [
      f(
        'lib/markdown.ts',
        `export function wordCount(input: string): number {\n  return input.trim().split(/\\s+/).filter(Boolean).length;\n}\n`,
        daysAgo(2)
      ),
    ],
    daysAgo(2)
  ),
  f(
    'package.json',
    JSON.stringify({ name: 'lumen-notes', version: '0.8.2', scripts: { dev: 'next dev', build: 'next build' } }, null, 2) + '\n',
    daysAgo(2)
  ),
  f(
    'README.md',
    `# Lumen Notes\n\nMinimal local-first Markdown notebook focused on instant keyboard search and clean reading typography.\n`,
    daysAgo(5)
  ),
];

const pulseFiles: FileNode[] = [
  d(
    'src',
    [
      f(
        'src/server.ts',
        `import express from 'express';\n\nconst app = express();\napp.get('/health', (_req, res) => res.json({ status: 'ok' }));\napp.listen(4040);\n`,
        daysAgo(1)
      ),
      f(
        'src/routes/jobs.ts',
        `export interface Job {\n  id: string;\n  name: string;\n  schedule: string;\n}\n\nexport const defaultJobs: Job[] = [];\n`,
        daysAgo(2)
      ),
    ],
    daysAgo(1)
  ),
  f(
    'package.json',
    JSON.stringify({ name: 'pulse-api', version: '1.4.0', scripts: { dev: 'tsx src/server.ts', test: 'vitest' } }, null, 2) + '\n',
    daysAgo(4)
  ),
  f(
    'README.md',
    `# Pulse API\n\nBackground scheduler and webhook relay written in Node.js and TypeScript.\n`,
    daysAgo(6)
  ),
];

const trailmapFiles: FileNode[] = [
  d(
    'app',
    [
      f(
        'app/index.tsx',
        `import { View, Text } from 'react-native';\n\nexport default function TrailMapScreen() {\n  return (\n    <View>\n      <Text>Offline topographic viewer</Text>\n    </View>\n  );\n}\n`,
        daysAgo(5)
      ),
    ],
    daysAgo(5)
  ),
  f('app.json', JSON.stringify({ expo: { name: 'TrailMap', slug: 'trailmap', version: '0.4.0' } }, null, 2) + '\n', daysAgo(7)),
  f('README.md', `# TrailMap\n\nOffline trail map and GPX route tracker built with Expo.\n`, daysAgo(7)),
];

const pyFiles: FileNode[] = [
  d(
    'src',
    [
      f(
        'src/main.py',
        `from pathlib import Path\n\ndef scan_metrics(root: Path) -> int:\n    return sum(1 for _ in root.rglob("*.py"))\n\nif __name__ == "__main__":\n    print(scan_metrics(Path(".")))\n`,
        daysAgo(8)
      ),
    ],
    daysAgo(8)
  ),
  f('pyproject.toml', `[project]\nname = "glyph-metrics"\nversion = "0.2.1"\nrequires-python = ">=3.11"\n`, daysAgo(9)),
  f('README.md', `# Glyph Metrics\n\nPython CLI utility for inspecting repository structure and line statistics.\n`, daysAgo(9)),
];

export const SEED_PROJECTS: Project[] = [
  {
    id: 'proj_veyn',
    name: 'Veyn Desktop',
    slug: 'veyn-desktop',
    description: 'Local-first personal developer workspace wrapping real project folders, file monitoring, terminal sessions, and external editors.',
    path: joinOsPath(INITIAL_PROJECTS_DIR, 'veyn-desktop', DETECTED_OS),
    type: 'Desktop App',
    category: 'Developer Tools',
    templateId: 'react_vite',
    status: 'Active',
    favorite: true,
    technologies: ['Tauri 2', 'React', 'TypeScript', 'Rust', 'SQLite'],
    accentColor: '#3B82F6',
    preferredEditorId: 'cursor',
    createdAt: daysAgo(18),
    lastOpenedAt: hoursAgo(0.5),
    folderAvailable: true,
    files: avenFiles,
    tasks: [
      {
        id: 't_1',
        title: 'Wire Tauri notify watcher into File Explorer',
        description: 'Debounce filesystem events by 250ms and exclude node_modules and .git.',
        status: 'in_progress',
        priority: 'high',
        category: 'Native Bridge',
        tags: ['tauri', 'rust'],
        color: 'amber',
        subtasks: [
          { id: 'st_1', title: 'Add notify crate to Cargo.toml', done: true },
          { id: 'st_2', title: 'Emit debounced events to frontend', done: true },
          { id: 'st_3', title: 'Skip ignored build directories', done: false },
        ],
        dueDate: '2026-12-30',
        createdAt: daysAgo(3),
        updatedAt: hoursAgo(2),
      },
      {
        id: 't_2',
        title: 'Add SQLite migration runner on startup',
        description: 'Ensure schema v1 creates projects, tasks, notes, and activity tables safely.',
        status: 'todo',
        priority: 'medium',
        category: 'Storage',
        tags: ['sqlite', 'core'],
        color: 'violet',
        subtasks: [
          { id: 'st_4', title: 'Define v1 SQL schema', done: true },
          { id: 'st_5', title: 'Create projects & tasks tables', done: true },
          { id: 'st_6', title: 'Write rollback safety check', done: false },
          { id: 'st_7', title: 'Verify local persistence', done: false },
        ],
        dueDate: '2027-01-04',
        createdAt: daysAgo(2),
        updatedAt: daysAgo(2),
      },
      {
        id: 't_3',
        title: 'Verify Linux & macOS external editor flags',
        description: 'Confirm Cursor, VS Code, and Antigravity launch with the project root path.',
        status: 'in_review',
        priority: 'medium',
        category: 'Integrations',
        tags: ['editors', 'cli'],
        color: 'pink',
        progress: 80,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(1),
      },
      {
        id: 't_4',
        title: 'Design dual-theme surface tokens',
        description: 'Establish crisp hairline borders and high contrast across dark and light modes.',
        status: 'done',
        priority: 'low',
        category: 'Design',
        tags: ['theme', 'ui'],
        color: 'cyan',
        subtasks: [
          { id: 'st_8', title: 'Alabaster light palette', done: true },
          { id: 'st_9', title: 'Charcoal dark palette', done: true },
          { id: 'st_10', title: 'Syntax highlight tokens', done: true },
        ],
        createdAt: daysAgo(6),
        updatedAt: daysAgo(1),
      },
    ],
    notes: [
      {
        id: 'n_1',
        title: 'Tauri Migration Checklist',
        content: `# Tauri Migration Checklist\n\nWhen wrapping this frontend inside **Tauri 2**, replace the adapter functions in \`src/services/storage.ts\`:\n\n- Replace \`localStorage\` CRUD with **SQLite** commands via \`invoke()\`. \n- Wire \`notify\` crate for live directory watching.\n- Connect \`portable-pty\` to the Terminal tab.\n- Map external editor buttons to \`std::process::Command\`.\n\n> Keep project files on disk untouched when unregistering a project.\n`,
        createdAt: daysAgo(4),
        updatedAt: hoursAgo(3),
      },
      {
        id: 'n_2',
        title: 'Linux Packaging Notes',
        content: `# Linux Packaging\n\nTarget **AppImage** and **.deb** first. Test GTK dark theme syncing and font fallbacks with JetBrains Mono.\n`,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
      },
    ],
    git: {
      initialized: true,
      branch: 'main',
      branches: ['main', 'feat/pty-tabs', 'chore/linux-build'],
      changes: [
        {
          path: 'src/components/WorkspaceShell.tsx',
          status: 'modified',
          staged: false,
          previousContent: prevWorkspaceShell,
          currentContent: avenFiles[0].children![2].children![0].content,
        },
        {
          path: 'src/components/FileTree.tsx',
          status: 'added',
          staged: true,
          previousContent: '',
          currentContent: avenFiles[0].children![2].children![1].content,
        },
      ],
      commits: [
        {
          hash: 'a8f31c2',
          message: 'feat: define modular workspace shell layout',
          author: 'Alex',
          createdAt: hoursAgo(8),
          filesChanged: 3,
          files: [
            {
              path: 'src/App.tsx',
              status: 'modified',
              previousContent: `import { AppShell } from './Shell';\n\nexport function App() {\n  return <AppShell />;\n}\n`,
              currentContent: prevApp,
            },
            {
              path: 'src/components/WorkspaceShell.tsx',
              status: 'added',
              previousContent: '',
              currentContent: prevWorkspaceShell,
            },
            {
              path: 'src/main.tsx',
              status: 'modified',
              previousContent: `import { createRoot } from 'react-dom/client';\nimport { App } from './App';\n\ncreateRoot(document.getElementById('root')!).render(<App />);\n`,
              currentContent: `import { createRoot } from 'react-dom/client';\nimport { App } from './App';\n\ncreateRoot(document.getElementById('root')!).render(<App />);\n`,
            },
          ],
        },
        {
          hash: 'e42b09d',
          message: 'docs: add filesystem watcher exclusion rules',
          author: 'Alex',
          createdAt: daysAgo(1),
          filesChanged: 2,
          files: [
            {
              path: 'docs/watcher.md',
              status: 'added',
              previousContent: '',
              currentContent: `# Filesystem Watcher Rules\n\nHeavy directories are excluded by default to keep memory usage flat:\n\n- \`node_modules\`\n- \`.git\`\n- \`dist\` / \`build\`\n- \`target\`\n`,
            },
            {
              path: 'docs/architecture.md',
              status: 'modified',
              previousContent: `# Architecture Notes\n\nVeyn separates the **React + TypeScript** frontend from native **Tauri 2 (Rust)** operations.\n`,
              currentContent: `# Architecture Notes\n\nVeyn separates the **React + TypeScript** frontend from native **Tauri 2 (Rust)** operations.\n\n## Core Boundaries\n\n- **SQLite** stores project metadata, tasks, notes, and preferences.\n- **notify** handles debounced filesystem monitoring.\n- **portable-pty** powers real shell sessions inside each workspace.\n`,
            },
          ],
        },
        {
          hash: '91cd7fa',
          message: 'chore: initialize Tauri 2 Cargo manifest',
          author: 'Alex',
          createdAt: daysAgo(3),
          filesChanged: 2,
          files: [
            {
              path: 'src-tauri/Cargo.toml',
              status: 'added',
              previousContent: '',
              currentContent: `[package]\nname = "veyn"\nversion = "1.0.0"\nedition = "2021"\n\n[dependencies]\ntauri = { version = "2" }\nnotify = "7"\nportable-pty = "0.8"\nrusqlite = { version = "0.32", features = ["bundled"] }\n`,
            },
            {
              path: 'src-tauri/src/main.rs',
              status: 'added',
              previousContent: '',
              currentContent: `fn main() {\n    println!("Veyn Tauri backend ready");\n}\n`,
            },
          ],
        },
      ],
      lastCommittedSnapshot: avenSnapshot,
    },
  },
  {
    id: 'proj_lumen',
    name: 'Lumen Notes',
    slug: 'lumen-notes',
    description: 'Distraction-free Markdown notebook with instant local search and keyboard-first navigation.',
    path: joinOsPath(INITIAL_PROJECTS_DIR, 'lumen-notes', DETECTED_OS),
    type: 'Web App',
    category: 'Productivity',
    templateId: 'nextjs',
    status: 'Active',
    favorite: true,
    technologies: ['Next.js', 'React', 'TypeScript', 'Tailwind CSS'],
    accentColor: '#0EA5E9',
    preferredEditorId: 'vscode',
    createdAt: daysAgo(34),
    lastOpenedAt: hoursAgo(4),
    folderAvailable: true,
    files: lumenFiles,
    tasks: [
      {
        id: 't_l1',
        title: 'Support wiki-style backlinks',
        description: 'Parse [[note-title]] references and highlight broken links.',
        status: 'in_progress',
        priority: 'high',
        category: 'Editor',
        createdAt: daysAgo(4),
        updatedAt: hoursAgo(5),
      },
      {
        id: 't_l2',
        title: 'Export folder as static HTML',
        description: 'Generate clean standalone output with inline typography.',
        status: 'todo',
        priority: 'low',
        category: 'Export',
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
      },
    ],
    notes: [
      {
        id: 'n_l1',
        title: 'Keyboard Navigation Map',
        content: `# Keyboard Map\n\n- **Ctrl + P** — Quick switcher\n- **Ctrl + E** — Toggle edit/preview\n- **Ctrl + Shift + F** — Search all notes\n`,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(2),
      },
    ],
    git: {
      initialized: true,
      branch: 'main',
      branches: ['main', 'exp/backlinks'],
      changes: [],
      commits: [
        {
          hash: '7c441aa',
          message: 'feat: add word count utility for note footer',
          author: 'Alex',
          createdAt: daysAgo(2),
          filesChanged: 1,
          files: [
            {
              path: 'lib/markdown.ts',
              status: 'added',
              previousContent: '',
              currentContent: `export function wordCount(input: string): number {\n  return input.trim().split(/\\s+/).filter(Boolean).length;\n}\n`,
            },
          ],
        },
        {
          hash: '2b18d0e',
          message: 'feat: scaffold Next.js App Router layout',
          author: 'Alex',
          createdAt: daysAgo(9),
          filesChanged: 2,
          files: [
            {
              path: 'app/layout.tsx',
              status: 'added',
              previousContent: '',
              currentContent: `export default function Layout({ children }: { children: React.ReactNode }) {\n  return <html lang="en"><body>{children}</body></html>;\n}\n`,
            },
            {
              path: 'app/page.tsx',
              status: 'added',
              previousContent: '',
              currentContent: `export default function NotesHome() {\n  return (\n    <main>\n      <h1>Lumen Notes</h1>\n      <p>Fast offline Markdown notebook.</p>\n    </main>\n  );\n}\n`,
            },
          ],
        },
      ],
      lastCommittedSnapshot: flattenContents(lumenFiles),
    },
  },
  {
    id: 'proj_pulse',
    name: 'Pulse API',
    slug: 'pulse-api',
    description: 'Lightweight webhook relay and cron job runner for internal developer services.',
    path: joinOsPath(INITIAL_PROJECTS_DIR, 'pulse-api', DETECTED_OS),
    type: 'API / Backend',
    category: 'Infrastructure',
    templateId: 'nodejs',
    status: 'Planning',
    favorite: false,
    technologies: ['Node.js', 'TypeScript', 'Express'],
    accentColor: '#10B981',
    preferredEditorId: 'cursor',
    createdAt: daysAgo(42),
    lastOpenedAt: daysAgo(1),
    folderAvailable: true,
    files: pulseFiles,
    tasks: [
      {
        id: 't_p1',
        title: 'Define retry backoff configuration',
        description: 'Support exponential retry intervals with jitter per webhook target.',
        status: 'todo',
        priority: 'medium',
        category: 'Reliability',
        createdAt: daysAgo(5),
        updatedAt: daysAgo(5),
      },
    ],
    notes: [],
    git: {
      initialized: true,
      branch: 'main',
      branches: ['main'],
      changes: [],
      commits: [
        {
          hash: '5f92e1b',
          message: 'feat: expose /health endpoint and job types',
          author: 'Alex',
          createdAt: daysAgo(1),
          filesChanged: 2,
          files: [
            {
              path: 'src/server.ts',
              status: 'added',
              previousContent: '',
              currentContent: `import express from 'express';\n\nconst app = express();\napp.get('/health', (_req, res) => res.json({ status: 'ok' }));\napp.listen(4040);\n`,
            },
            {
              path: 'src/routes/jobs.ts',
              status: 'added',
              previousContent: '',
              currentContent: `export interface Job {\n  id: string;\n  name: string;\n  schedule: string;\n}\n\nexport const defaultJobs: Job[] = [];\n`,
            },
          ],
        },
      ],
      lastCommittedSnapshot: flattenContents(pulseFiles),
    },
  },
  {
    id: 'proj_trailmap',
    name: 'TrailMap',
    slug: 'trailmap',
    description: 'Offline topographic map and GPX route tracker designed for weekend hikes.',
    path: joinOsPath(INITIAL_PROJECTS_DIR, 'trailmap', DETECTED_OS),
    type: 'Mobile App',
    category: 'Personal',
    templateId: 'expo',
    status: 'Paused',
    favorite: false,
    technologies: ['Expo', 'React Native', 'TypeScript'],
    accentColor: '#F59E0B',
    preferredEditorId: 'antigravity',
    createdAt: daysAgo(65),
    lastOpenedAt: daysAgo(5),
    folderAvailable: true,
    files: trailmapFiles,
    tasks: [
      {
        id: 't_tr1',
        title: 'Parse GPX elevation profiles',
        description: 'Render compact ascent chart below route summary.',
        status: 'todo',
        priority: 'low',
        category: 'Maps',
        createdAt: daysAgo(10),
        updatedAt: daysAgo(10),
      },
    ],
    notes: [],
    git: {
      initialized: false,
      branch: 'main',
      branches: ['main'],
      changes: [],
      commits: [],
      lastCommittedSnapshot: {},
    },
  },
  {
    id: 'proj_glyph',
    name: 'Glyph Metrics',
    slug: 'glyph-metrics',
    description: 'Zero-dependency Python CLI tool for inspecting file counts and language distribution.',
    path: joinOsPath(INITIAL_PROJECTS_DIR, 'glyph-metrics', DETECTED_OS),
    type: 'CLI Tool',
    category: 'Developer Tools',
    templateId: 'python',
    status: 'Completed',
    favorite: false,
    technologies: ['Python'],
    accentColor: '#8B5CF6',
    preferredEditorId: 'vscode',
    createdAt: daysAgo(90),
    lastOpenedAt: daysAgo(8),
    folderAvailable: true,
    files: pyFiles,
    tasks: [],
    notes: [],
    git: {
      initialized: true,
      branch: 'main',
      branches: ['main'],
      changes: [],
      commits: [
        { hash: '1a09bc4', message: 'release: v0.2.1 with recursive python scan', author: 'Alex', createdAt: daysAgo(8), filesChanged: 2 },
      ],
      lastCommittedSnapshot: flattenContents(pyFiles),
    },
  },
];

export const SEED_ACTIVITIES: ActivityEvent[] = [
  {
    id: 'act_1',
    projectId: 'proj_veyn',
    projectName: 'Veyn Desktop',
    category: 'file',
    action: 'modified',
    target: 'src/App.tsx',
    detail: 'Filesystem change detected',
    timestamp: hoursAgo(1),
  },
  {
    id: 'act_2',
    projectId: 'proj_veyn',
    projectName: 'Veyn Desktop',
    category: 'file',
    action: 'created',
    target: 'src/components/FileTree.tsx',
    detail: 'Filesystem change detected',
    timestamp: hoursAgo(2),
  },
  {
    id: 'act_3',
    projectId: 'proj_veyn',
    projectName: 'Veyn Desktop',
    category: 'editor',
    action: 'opened in Cursor',
    target: joinOsPath(INITIAL_PROJECTS_DIR, 'veyn-desktop', DETECTED_OS),
    timestamp: hoursAgo(2.5),
  },
  {
    id: 'act_4',
    projectId: 'proj_lumen',
    projectName: 'Lumen Notes',
    category: 'file',
    action: 'modified',
    target: 'app/page.tsx',
    detail: 'Filesystem change detected',
    timestamp: hoursAgo(4),
  },
  {
    id: 'act_5',
    projectId: 'proj_veyn',
    projectName: 'Veyn Desktop',
    category: 'git',
    action: 'committed',
    target: 'a8f31c2',
    detail: 'feat: define modular workspace shell layout',
    timestamp: hoursAgo(8),
  },
  {
    id: 'act_6',
    projectId: 'proj_pulse',
    projectName: 'Pulse API',
    category: 'git',
    action: 'committed',
    target: '5f92e1b',
    detail: 'feat: expose /health endpoint and job types',
    timestamp: daysAgo(1),
  },
  {
    id: 'act_7',
    projectId: 'proj_veyn',
    projectName: 'Veyn Desktop',
    category: 'task',
    action: 'completed',
    target: 'Design dual-theme surface tokens',
    timestamp: daysAgo(1),
  },
];

export const INITIAL_STORE: AvenStoreState = {
  version: 2,
  projects: SEED_PROJECTS,
  drafts: [],
  activities: SEED_ACTIVITIES,
  settings: DEFAULT_SETTINGS,
  lastSection: 'home',
  sidebarCollapsed: false,
};
