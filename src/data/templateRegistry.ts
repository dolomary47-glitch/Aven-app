import {
  FileNode,
  ProjectColorId,
  ProjectType,
  ProjectTypeId,
  TemplateId,
} from '../types/aven';

export interface ProjectTypeMeta {
  id: ProjectTypeId;
  label: ProjectType;
}

export const PROJECT_TYPES: ProjectTypeMeta[] = [
  { id: 'web_app', label: 'Web App' },
  { id: 'desktop_app', label: 'Desktop App' },
  { id: 'mobile_app', label: 'Mobile App' },
  { id: 'api_backend', label: 'API / Backend' },
  { id: 'cli_tool', label: 'CLI Tool' },
  { id: 'library', label: 'Library' },
  { id: 'general', label: 'General' },
];

export const PROJECT_TYPE_LABELS: ProjectType[] = PROJECT_TYPES.map((t) => t.label);

export function projectTypeIdToLabel(id: ProjectTypeId): ProjectType {
  return PROJECT_TYPES.find((t) => t.id === id)?.label ?? 'General';
}

export function projectTypeLabelToId(label: string): ProjectTypeId {
  const normalized = label.trim().toLowerCase();
  const byId = PROJECT_TYPES.find((t) => t.id === normalized);
  if (byId) return byId.id;
  const byLabel = PROJECT_TYPES.find((t) => t.label.toLowerCase() === normalized);
  if (byLabel) return byLabel.id;
  if (normalized.includes('web')) return 'web_app';
  if (normalized.includes('desktop')) return 'desktop_app';
  if (normalized.includes('mobile')) return 'mobile_app';
  if (normalized.includes('api') || normalized.includes('backend')) return 'api_backend';
  if (normalized.includes('cli')) return 'cli_tool';
  if (normalized.includes('lib')) return 'library';
  return 'general';
}

export interface ProjectColorMeta {
  id: ProjectColorId;
  label: string;
  hex: string;
}

export const PROJECT_COLORS: ProjectColorMeta[] = [
  { id: 'cobalt', label: 'Cobalt', hex: '#3B82F6' },
  { id: 'sky', label: 'Sky', hex: '#0EA5E9' },
  { id: 'emerald', label: 'Emerald', hex: '#10B981' },
  { id: 'amber', label: 'Amber', hex: '#F59E0B' },
  { id: 'rose', label: 'Rose', hex: '#EC4899' },
  { id: 'violet', label: 'Violet', hex: '#8B5CF6' },
  { id: 'slate', label: 'Slate', hex: '#64748B' },
];

export const ACCENT_SWATCHES = PROJECT_COLORS.map((c) => c.hex);

export function colorIdToHex(id: ProjectColorId): string {
  return PROJECT_COLORS.find((c) => c.id === id)?.hex ?? PROJECT_COLORS[0].hex;
}

export function hexToColorId(hex: string): ProjectColorId {
  const found = PROJECT_COLORS.find((c) => c.hex.toLowerCase() === hex.trim().toLowerCase());
  return found?.id ?? 'cobalt';
}

export type GenerationStrategy = 'builtin_files' | 'builtin_with_optional_install';

export interface ProjectTemplate {
  id: TemplateId;
  name: string;
  version: string;
  description: string;
  suggestedTypeId: ProjectTypeId;
  defaultType: ProjectType;
  compatibleTypes: ProjectTypeId[];
  technologies: string[];
  requiredTools: string[];
  packageManagers: string[];
  generationStrategy: GenerationStrategy;
  requiresInstall: boolean;
  requiresNetworkForInstall: boolean;
  scaffoldCommand?: string;
  installCommand?: string;
  runCommand?: string;
  installNote: string;
  expectedEntryFiles: string[];
  buildFiles: (projectName: string, description: string) => FileNode[];
  validateOutput: (files: FileNode[]) => string[];
}

function makeFile(path: string, content: string, updatedAt: string): FileNode {
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  return {
    id: `f_${path.replace(/[^a-zA-Z0-9]/g, '_')}`,
    name,
    type: 'file',
    path,
    content,
    size: new TextEncoder().encode(content).length,
    updatedAt,
  };
}

function makeFolder(path: string, children: FileNode[], updatedAt: string): FileNode {
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  return {
    id: `d_${path.replace(/[^a-zA-Z0-9]/g, '_')}`,
    name,
    type: 'folder',
    path,
    size: children.reduce((acc, c) => acc + c.size, 0),
    updatedAt,
    children,
  };
}

function toSlug(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  );
}

function toPyPkg(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'app'
  );
}

function toJavaPkg(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '') || 'app'
  );
}

function collectPaths(nodes: FileNode[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    out.add(n.path);
    if (n.children) collectPaths(n.children, out);
  }
  return out;
}

function makeValidator(required: string[]) {
  return (files: FileNode[]): string[] => {
    const paths = collectPaths(files);
    return required.filter((req) => !paths.has(req)).map((req) => `Missing expected template file: ${req}`);
  };
}

export function normalizeTemplateId(raw: string | undefined | null): TemplateId | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (clean === 'react' || clean === 'react_vite' || clean === 'vite' || clean === 'react+vite') return 'react_vite';
  if (clean === 'next' || clean === 'nextjs' || clean === 'next.js') return 'nextjs';
  if (clean === 'node' || clean === 'nodejs' || clean === 'node.js') return 'nodejs';
  if (clean === 'spring' || clean === 'spring_boot' || clean === 'springboot') return 'spring_boot';
  if (clean === 'empty_project' || clean === 'empty') return 'empty';
  const match = PROJECT_TEMPLATES.find((t) => t.id === clean);
  return match ? match.id : null;
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'empty',
    name: 'Empty Project',
    version: '1.0.0',
    description: 'Clean directory with a minimal README and Veyn workspace folder.',
    suggestedTypeId: 'general',
    defaultType: 'General',
    compatibleTypes: ['general', 'web_app', 'desktop_app', 'mobile_app', 'api_backend', 'cli_tool', 'library'],
    technologies: [],
    requiredTools: [],
    packageManagers: [],
    generationStrategy: 'builtin_files',
    requiresInstall: false,
    requiresNetworkForInstall: false,
    installNote: 'Built-in file generation. No external tools or internet access required.',
    expectedEntryFiles: ['README.md'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      return [
        makeFile(
          'README.md',
          `# ${name}\n\n${description || 'Local project workspace managed in Veyn.'}\n`,
          now
        ),
      ];
    },
    validateOutput: makeValidator(['README.md']),
  },
  {
    id: 'nextjs',
    name: 'Next.js',
    version: '1.0.0',
    description: 'App Router starter structure with TypeScript and Tailwind CSS.',
    suggestedTypeId: 'web_app',
    defaultType: 'Web App',
    compatibleTypes: ['web_app', 'api_backend'],
    technologies: ['Next.js', 'React', 'TypeScript', 'Tailwind CSS'],
    requiredTools: ['Node.js >= 18.18'],
    packageManagers: ['npm', 'pnpm', 'yarn', 'bun'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    scaffoldCommand: 'npx create-next-app@latest ./ --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --skip-install --yes',
    installCommand: 'npm install',
    runCommand: 'npm run dev',
    installNote: 'Runs create-next-app and installs dependencies via your shell when online, or falls back to built-in offline starter files.',
    expectedEntryFiles: ['package.json', 'next.config.ts', 'tsconfig.json', 'src/app/layout.tsx', 'src/app/page.tsx'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'src',
          [
            makeFolder(
              'src/app',
              [
                makeFile(
                  'src/app/layout.tsx',
                  `import type { Metadata } from 'next';\nimport './globals.css';\n\nexport const metadata: Metadata = {\n  title: ${JSON.stringify(name)},\n  description: ${JSON.stringify(description || 'Next.js application')},\n};\n\nexport default function RootLayout({ children }: { children: React.ReactNode }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n`,
                  now
                ),
                makeFile(
                  'src/app/page.tsx',
                  `export default function HomePage() {\n  return (\n    <main className="min-h-screen p-10">\n      <h1 className="text-3xl font-semibold">${name}</h1>\n      <p className="mt-2 text-neutral-600">${description || 'App Router project ready for development.'}</p>\n    </main>\n  );\n}\n`,
                  now
                ),
                makeFile('src/app/globals.css', `@import "tailwindcss";\n`, now),
              ],
              now
            ),
          ],
          now
        ),
        makeFile('next.config.ts', `import type { NextConfig } from 'next';\n\nconst nextConfig: NextConfig = {};\n\nexport default nextConfig;\n`, now),
        makeFile(
          'tsconfig.json',
          JSON.stringify(
            {
              compilerOptions: {
                target: 'ES2022',
                lib: ['dom', 'dom.iterable', 'esnext'],
                allowJs: true,
                skipLibCheck: true,
                strict: true,
                noEmit: true,
                esModuleInterop: true,
                module: 'esnext',
                moduleResolution: 'bundler',
                jsx: 'preserve',
                plugins: [{ name: 'next' }],
                paths: { '@/*': ['./src/*'] },
              },
              include: ['next-env.d.ts', '**/*.ts', '**/*.tsx'],
              exclude: ['node_modules'],
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              private: true,
              version: '0.1.0',
              scripts: {
                dev: 'next dev',
                build: 'next build',
                start: 'next start',
                lint: 'next lint',
              },
              dependencies: {
                next: '^15.2.0',
                react: '^19.0.0',
                'react-dom': '^19.0.0',
              },
              devDependencies: {
                '@types/node': '^22.0.0',
                '@types/react': '^19.0.0',
                '@types/react-dom': '^19.0.0',
                tailwindcss: '^4.0.0',
                typescript: '^5.8.0',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Next.js App Router project.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'next.config.ts', 'src/app/layout.tsx', 'src/app/page.tsx']),
  },
  {
    id: 'react_vite',
    name: 'React + Vite',
    version: '1.0.0',
    description: 'Modern React, TypeScript, Vite, and Tailwind CSS starter layout.',
    suggestedTypeId: 'web_app',
    defaultType: 'Web App',
    compatibleTypes: ['web_app', 'desktop_app', 'library'],
    technologies: ['React', 'TypeScript', 'Vite', 'Tailwind CSS'],
    requiredTools: ['Node.js >= 18'],
    packageManagers: ['npm', 'pnpm', 'yarn', 'bun'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    scaffoldCommand: 'npm create vite@latest ./ -- --template react-ts',
    installCommand: 'npm install',
    runCommand: 'npm run dev',
    installNote: 'Runs create-vite (react-ts) and npm install when online, or generates built-in starter files offline.',
    expectedEntryFiles: ['package.json', 'vite.config.ts', 'tsconfig.json', 'index.html', 'src/main.tsx', 'src/App.tsx'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'src',
          [
            makeFile(
              'src/App.tsx',
              `import { useState } from 'react';\n\nexport default function App() {\n  const [count, setCount] = useState(0);\n\n  return (\n    <main className="p-8">\n      <h1>${name}</h1>\n      <p>${description || 'Built with React and Vite.'}</p>\n      <button onClick={() => setCount((c) => c + 1)}>Count: {count}</button>\n    </main>\n  );\n}\n`,
              now
            ),
            makeFile(
              'src/main.tsx',
              `import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\nimport './index.css';\n\ncreateRoot(document.getElementById('root')!).render(\n  <StrictMode>\n    <App />\n  </StrictMode>\n);\n`,
              now
            ),
            makeFile(
              'src/index.css',
              `@import "tailwindcss";\n\nbody {\n  font-family: system-ui, sans-serif;\n}\n`,
              now
            ),
          ],
          now
        ),
        makeFile(
          'index.html',
          `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${name}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n`,
          now
        ),
        makeFile(
          'vite.config.ts',
          `import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({\n  plugins: [react()],\n});\n`,
          now
        ),
        makeFile(
          'tsconfig.json',
          JSON.stringify(
            {
              compilerOptions: {
                target: 'ES2022',
                lib: ['ES2022', 'DOM', 'DOM.Iterable'],
                module: 'ESNext',
                moduleResolution: 'bundler',
                jsx: 'react-jsx',
                strict: true,
                noEmit: true,
                skipLibCheck: true,
              },
              include: ['src'],
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              private: true,
              version: '0.1.0',
              type: 'module',
              scripts: {
                dev: 'vite',
                build: 'vite build',
                preview: 'vite preview',
              },
              dependencies: {
                react: '^19.0.0',
                'react-dom': '^19.0.0',
              },
              devDependencies: {
                '@types/react': '^19.0.0',
                '@types/react-dom': '^19.0.0',
                '@vitejs/plugin-react': '^4.3.0',
                typescript: '^5.8.0',
                vite: '^6.0.0',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'React + Vite + TypeScript application.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'vite.config.ts', 'index.html', 'src/main.tsx', 'src/App.tsx']),
  },
  {
    id: 'expo',
    name: 'Expo',
    version: '1.0.0',
    description: 'Cross-platform React Native mobile scaffold using Expo Router.',
    suggestedTypeId: 'mobile_app',
    defaultType: 'Mobile App',
    compatibleTypes: ['mobile_app'],
    technologies: ['Expo', 'React Native', 'TypeScript'],
    requiredTools: ['Node.js >= 18', 'Expo Go or Simulator'],
    packageManagers: ['npm', 'pnpm', 'yarn'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    scaffoldCommand: 'npx create-expo-app@latest ./ --template blank-typescript --no-install',
    installCommand: 'npm install',
    runCommand: 'npx expo start',
    installNote: 'Runs create-expo-app and installs packages via npm when online, or generates built-in Expo Router starter files offline.',
    expectedEntryFiles: ['package.json', 'app.json', 'tsconfig.json', 'app/_layout.tsx', 'app/index.tsx'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'app',
          [
            makeFile(
              'app/_layout.tsx',
              `import { Stack } from 'expo-router';\n\nexport default function RootLayout() {\n  return <Stack screenOptions={{ headerShown: true }} />;\n}\n`,
              now
            ),
            makeFile(
              'app/index.tsx',
              `import { Text, View } from 'react-native';\n\nexport default function Index() {\n  return (\n    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}>\n      <Text style={{ fontSize: 22, fontWeight: '600' }}>${name}</Text>\n      <Text style={{ marginTop: 8, textAlign: 'center' }}>${description || 'Expo mobile application.'}</Text>\n    </View>\n  );\n}\n`,
              now
            ),
          ],
          now
        ),
        makeFile(
          'app.json',
          JSON.stringify(
            {
              expo: {
                name,
                slug,
                version: '1.0.0',
                scheme: slug,
                orientation: 'portrait',
                plugins: ['expo-router'],
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile(
          'tsconfig.json',
          JSON.stringify({ extends: 'expo/tsconfig.base', compilerOptions: { strict: true } }, null, 2) + '\n',
          now
        ),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              version: '1.0.0',
              main: 'expo-router/entry',
              scripts: {
                start: 'expo start',
                android: 'expo start --android',
                ios: 'expo start --ios',
              },
              dependencies: {
                expo: '~52.0.0',
                'expo-router': '~4.0.0',
                react: '18.3.1',
                'react-native': '0.76.5',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'React Native Expo application.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'app.json', 'app/index.tsx']),
  },
  {
    id: 'nodejs',
    name: 'Node.js',
    version: '1.0.0',
    description: 'Lightweight TypeScript HTTP service or CLI runtime structure.',
    suggestedTypeId: 'api_backend',
    defaultType: 'API / Backend',
    compatibleTypes: ['api_backend', 'cli_tool', 'library', 'general'],
    technologies: ['Node.js', 'TypeScript'],
    requiredTools: ['Node.js >= 20'],
    packageManagers: ['npm', 'pnpm', 'yarn', 'bun'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    installCommand: 'npm install',
    runCommand: 'npm run dev',
    installNote: 'Creates TypeScript source files locally. Run npm install (requires internet) to install dev tooling.',
    expectedEntryFiles: ['package.json', 'tsconfig.json', 'src/index.ts'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'src',
          [
            makeFile(
              'src/index.ts',
              `import http from 'node:http';\n\nconst port = Number(process.env.PORT ?? 4000);\n\nconst server = http.createServer((_req, res) => {\n  res.writeHead(200, { 'Content-Type': 'application/json' });\n  res.end(JSON.stringify({ service: '${slug}', status: 'ok' }));\n});\n\nserver.listen(port, () => {\n  console.log('${name} listening on http://localhost:' + port);\n});\n`,
              now
            ),
          ],
          now
        ),
        makeFile(
          'tsconfig.json',
          JSON.stringify(
            {
              compilerOptions: {
                target: 'ES2022',
                module: 'NodeNext',
                moduleResolution: 'NodeNext',
                outDir: 'dist',
                rootDir: 'src',
                strict: true,
                esModuleInterop: true,
                skipLibCheck: true,
              },
              include: ['src'],
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              version: '0.1.0',
              type: 'module',
              scripts: {
                dev: 'tsx src/index.ts',
                build: 'tsc',
                start: 'node dist/index.js',
              },
              devDependencies: {
                '@types/node': '^22.0.0',
                tsx: '^4.19.0',
                typescript: '^5.8.0',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Node.js TypeScript service.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'tsconfig.json', 'src/index.ts']),
  },
  {
    id: 'python',
    name: 'Python',
    version: '1.0.0',
    description: 'Clean Python package layout with pyproject.toml and module entry point.',
    suggestedTypeId: 'api_backend',
    defaultType: 'API / Backend',
    compatibleTypes: ['api_backend', 'cli_tool', 'library', 'general'],
    technologies: ['Python'],
    requiredTools: ['Python >= 3.11'],
    packageManagers: ['pip', 'uv', 'poetry'],
    generationStrategy: 'builtin_files',
    requiresInstall: false,
    requiresNetworkForInstall: false,
    scaffoldCommand: 'python3 -m venv .venv',
    runCommand: 'python3 src/main.py',
    installNote: 'Runs with Python standard library out of the box. CLI setup creates an isolated .venv virtual environment.',
    expectedEntryFiles: ['pyproject.toml', 'src/main.py'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const pkg = toPyPkg(name);
      return [
        makeFolder(
          'src',
          [
            makeFile('src/__init__.py', `"""${name} package."""\n`, now),
            makeFile(
              'src/main.py',
              `def main() -> None:\n    print(${JSON.stringify(`${name} is ready.`)})\n\n\nif __name__ == "__main__":\n    main()\n`,
              now
            ),
          ],
          now
        ),
        makeFolder(
          'tests',
          [
            makeFile(
              'tests/test_smoke.py',
              `def test_smoke() -> None:\n    assert True\n`,
              now
            ),
          ],
          now
        ),
        makeFile(
          'pyproject.toml',
          `[build-system]\nrequires = ["setuptools>=68"]\nbuild-backend = "setuptools.build_meta"\n\n[project]\nname = "${pkg}"\nversion = "0.1.0"\ndescription = ${JSON.stringify(description || 'Python workspace')}\nrequires-python = ">=3.11"\ndependencies = []\n`,
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Python project scaffold.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['pyproject.toml', 'src/main.py']),
  },
  {
    id: 'astro',
    name: 'Astro',
    version: '1.0.0',
    description: 'Content-focused Astro site with TypeScript and component islands.',
    suggestedTypeId: 'web_app',
    defaultType: 'Web App',
    compatibleTypes: ['web_app'],
    technologies: ['Astro', 'TypeScript'],
    requiredTools: ['Node.js >= 18.17'],
    packageManagers: ['npm', 'pnpm', 'yarn'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    scaffoldCommand: 'npm create astro@latest ./ -- --template minimal --no-install --no-git --yes',
    installCommand: 'npm install',
    runCommand: 'npm run dev',
    installNote: 'Runs create-astro and npm install when online, or creates built-in Astro starter files offline.',
    expectedEntryFiles: ['package.json', 'astro.config.mjs', 'src/pages/index.astro'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'src',
          [
            makeFolder(
              'src/layouts',
              [
                makeFile(
                  'src/layouts/Layout.astro',
                  `---\ninterface Props { title: string; }\nconst { title } = Astro.props;\n---\n<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>{title}</title>\n  </head>\n  <body>\n    <slot />\n  </body>\n</html>\n`,
                  now
                ),
              ],
              now
            ),
            makeFolder(
              'src/pages',
              [
                makeFile(
                  'src/pages/index.astro',
                  `---\nimport Layout from '../layouts/Layout.astro';\n---\n<Layout title=${JSON.stringify(name)}>\n  <main>\n    <h1>${name}</h1>\n    <p>${description || 'Built with Astro.'}</p>\n  </main>\n</Layout>\n`,
                  now
                ),
              ],
              now
            ),
          ],
          now
        ),
        makeFile('astro.config.mjs', `import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n`, now),
        makeFile('tsconfig.json', JSON.stringify({ extends: 'astro/tsconfigs/strict' }, null, 2) + '\n', now),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              type: 'module',
              version: '0.1.0',
              scripts: {
                dev: 'astro dev',
                build: 'astro build',
                preview: 'astro preview',
              },
              dependencies: {
                astro: '^5.0.0',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Astro content-driven web project.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'astro.config.mjs', 'src/pages/index.astro']),
  },
  {
    id: 'vue',
    name: 'Vue',
    version: '1.0.0',
    description: 'Vue 3 single-page starter with Vite and TypeScript.',
    suggestedTypeId: 'web_app',
    defaultType: 'Web App',
    compatibleTypes: ['web_app', 'desktop_app', 'library'],
    technologies: ['Vue', 'TypeScript', 'Vite'],
    requiredTools: ['Node.js >= 18'],
    packageManagers: ['npm', 'pnpm', 'yarn'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    scaffoldCommand: 'npm create vue@latest ./ -- --typescript --default',
    installCommand: 'npm install',
    runCommand: 'npm run dev',
    installNote: 'Runs create-vue and npm install when online, or generates built-in Vue 3 SFC starter files offline.',
    expectedEntryFiles: ['package.json', 'vite.config.ts', 'index.html', 'src/main.ts', 'src/App.vue'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'src',
          [
            makeFile(
              'src/App.vue',
              `<script setup lang="ts">\nimport { ref } from 'vue';\nconst count = ref(0);\n</script>\n\n<template>\n  <main>\n    <h1>${name}</h1>\n    <p>${description || 'Vue 3 + TypeScript + Vite starter.'}</p>\n    <button type="button" @click="count++">Count: {{ count }}</button>\n  </main>\n</template>\n`,
              now
            ),
            makeFile(
              'src/main.ts',
              `import { createApp } from 'vue';\nimport App from './App.vue';\n\ncreateApp(App).mount('#app');\n`,
              now
            ),
          ],
          now
        ),
        makeFile(
          'index.html',
          `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>${name}</title>\n  </head>\n  <body>\n    <div id="app"></div>\n    <script type="module" src="/src/main.ts"></script>\n  </body>\n</html>\n`,
          now
        ),
        makeFile(
          'vite.config.ts',
          `import { defineConfig } from 'vite';\nimport vue from '@vitejs/plugin-vue';\n\nexport default defineConfig({\n  plugins: [vue()],\n});\n`,
          now
        ),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              private: true,
              version: '0.1.0',
              type: 'module',
              scripts: {
                dev: 'vite',
                build: 'vite build',
                preview: 'vite preview',
              },
              dependencies: {
                vue: '^3.5.0',
              },
              devDependencies: {
                '@vitejs/plugin-vue': '^5.2.0',
                typescript: '^5.8.0',
                vite: '^6.0.0',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Vue 3 application.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'vite.config.ts', 'src/main.ts', 'src/App.vue']),
  },
  {
    id: 'angular',
    name: 'Angular',
    version: '1.0.0',
    description: 'Standalone Angular application workspace with TypeScript config.',
    suggestedTypeId: 'web_app',
    defaultType: 'Web App',
    compatibleTypes: ['web_app'],
    technologies: ['Angular', 'TypeScript'],
    requiredTools: ['Node.js >= 20', 'Angular CLI'],
    packageManagers: ['npm', 'pnpm'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    scaffoldCommand: 'npx @angular/cli@latest new {{slug}} --directory . --standalone --routing --style=css --skip-git --skip-install',
    installCommand: 'npm install',
    runCommand: 'npx ng serve',
    installNote: 'Runs Angular CLI scaffold and npm install when online, or generates built-in standalone component files offline.',
    expectedEntryFiles: ['package.json', 'angular.json', 'src/main.ts', 'src/app/app.component.ts'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'src',
          [
            makeFile(
              'src/index.html',
              `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <title>${name}</title>\n    <base href="/" />\n  </head>\n  <body>\n    <app-root></app-root>\n  </body>\n</html>\n`,
              now
            ),
            makeFile(
              'src/main.ts',
              `import { bootstrapApplication } from '@angular/platform-browser';\nimport { AppComponent } from './app/app.component';\n\nbootstrapApplication(AppComponent).catch((err) => console.error(err));\n`,
              now
            ),
            makeFolder(
              'src/app',
              [
                makeFile(
                  'src/app/app.component.ts',
                  `import { Component } from '@angular/core';\n\n@Component({\n  selector: 'app-root',\n  standalone: true,\n  template: \`\n    <main>\n      <h1>${name}</h1>\n      <p>${description || 'Angular standalone application.'}</p>\n    </main>\n  \`,\n})\nexport class AppComponent {}\n`,
                  now
                ),
              ],
              now
            ),
          ],
          now
        ),
        makeFile(
          'angular.json',
          JSON.stringify(
            {
              $schema: './node_modules/@angular/cli/lib/config/schema.json',
              version: 1,
              projects: {
                [slug]: {
                  projectType: 'application',
                  root: '',
                  sourceRoot: 'src',
                  architect: {
                    build: {
                      builder: '@angular-devkit/build-angular:application',
                      options: {
                        outputPath: 'dist',
                        index: 'src/index.html',
                        browser: 'src/main.ts',
                        tsConfig: 'tsconfig.json',
                      },
                    },
                  },
                },
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile(
          'tsconfig.json',
          JSON.stringify(
            {
              compilerOptions: {
                strict: true,
                target: 'ES2022',
                module: 'ES2022',
                moduleResolution: 'bundler',
                experimentalDecorators: true,
              },
              include: ['src/**/*.ts'],
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              version: '0.1.0',
              private: true,
              scripts: {
                start: 'ng serve',
                build: 'ng build',
              },
              dependencies: {
                '@angular/core': '^19.0.0',
                '@angular/platform-browser': '^19.0.0',
                rxjs: '^7.8.0',
                'zone.js': '^0.15.0',
              },
              devDependencies: {
                '@angular/cli': '^19.0.0',
                typescript: '^5.7.0',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Angular application.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'angular.json', 'src/main.ts', 'src/app/app.component.ts']),
  },
  {
    id: 'java',
    name: 'Java',
    version: '1.0.0',
    description: 'Standard Maven Java 21 project layout with Main entry point and test.',
    suggestedTypeId: 'general',
    defaultType: 'General',
    compatibleTypes: ['general', 'cli_tool', 'library', 'api_backend'],
    technologies: ['Java', 'Maven'],
    requiredTools: ['JDK 21', 'Maven >= 3.9'],
    packageManagers: ['maven'],
    generationStrategy: 'builtin_files',
    requiresInstall: false,
    requiresNetworkForInstall: true,
    installCommand: 'mvn test-compile',
    runCommand: 'mvn exec:java -Dexec.mainClass="com.example.' + 'app.Main"',
    installNote: 'Generates valid Maven directory layout locally. Resolving Maven dependencies on first build requires internet access.',
    expectedEntryFiles: ['pom.xml'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const pkg = toJavaPkg(name);
      const slug = toSlug(name);
      return [
        makeFile(
          'pom.xml',
          `<?xml version="1.0" encoding="UTF-8"?>\n<project xmlns="http://maven.apache.org/POM/4.0.0"\n         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"\n         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">\n  <modelVersion>4.0.0</modelVersion>\n  <groupId>com.example</groupId>\n  <artifactId>${slug}</artifactId>\n  <version>0.1.0-SNAPSHOT</version>\n  <name>${name}</name>\n  <description>${description || 'Java Maven project'}</description>\n  <properties>\n    <maven.compiler.source>21</maven.compiler.source>\n    <maven.compiler.target>21</maven.compiler.target>\n    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>\n  </properties>\n</project>\n`,
          now
        ),
        makeFolder(
          'src',
          [
            makeFolder(
              'src/main',
              [
                makeFolder(
                  'src/main/java',
                  [
                    makeFolder(
                      `src/main/java/com/example/${pkg}`,
                      [
                        makeFile(
                          `src/main/java/com/example/${pkg}/Main.java`,
                          `package com.example.${pkg};\n\npublic class Main {\n    public static void main(String[] args) {\n        System.out.println("${name} is ready.");\n    }\n}\n`,
                          now
                        ),
                      ],
                      now
                    ),
                  ],
                  now
                ),
              ],
              now
            ),
          ],
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Java Maven project.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['pom.xml']),
  },
  {
    id: 'spring_boot',
    name: 'Spring Boot',
    version: '1.0.0',
    description: 'Spring Boot 3 Maven web service with health controller and properties.',
    suggestedTypeId: 'api_backend',
    defaultType: 'API / Backend',
    compatibleTypes: ['api_backend'],
    technologies: ['Java', 'Spring Boot', 'Maven'],
    requiredTools: ['JDK 21', 'Maven >= 3.9'],
    packageManagers: ['maven'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    installCommand: 'mvn dependency:resolve',
    runCommand: 'mvn spring-boot:run',
    installNote: 'Creates Maven pom.xml, application entrypoint, and REST controller. Fetching Spring Boot artifacts requires internet access.',
    expectedEntryFiles: ['pom.xml', 'src/main/resources/application.properties'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const pkg = toJavaPkg(name);
      const slug = toSlug(name);
      return [
        makeFile(
          'pom.xml',
          `<?xml version="1.0" encoding="UTF-8"?>\n<project xmlns="http://maven.apache.org/POM/4.0.0">\n  <modelVersion>4.0.0</modelVersion>\n  <parent>\n    <groupId>org.springframework.boot</groupId>\n    <artifactId>spring-boot-starter-parent</artifactId>\n    <version>3.4.0</version>\n  </parent>\n  <groupId>com.example</groupId>\n  <artifactId>${slug}</artifactId>\n  <version>0.1.0-SNAPSHOT</version>\n  <name>${name}</name>\n  <description>${description || 'Spring Boot API service'}</description>\n  <properties>\n    <java.version>21</java.version>\n  </properties>\n  <dependencies>\n    <dependency>\n      <groupId>org.springframework.boot</groupId>\n      <artifactId>spring-boot-starter-web</artifactId>\n    </dependency>\n  </dependencies>\n</project>\n`,
          now
        ),
        makeFolder(
          'src',
          [
            makeFolder(
              'src/main',
              [
                makeFolder(
                  `src/main/java/com/example/${pkg}`,
                  [
                    makeFile(
                      `src/main/java/com/example/${pkg}/Application.java`,
                      `package com.example.${pkg};\n\nimport org.springframework.boot.SpringApplication;\nimport org.springframework.boot.autoconfigure.SpringBootApplication;\n\n@SpringBootApplication\npublic class Application {\n    public static void main(String[] args) {\n        SpringApplication.run(Application.class, args);\n    }\n}\n`,
                      now
                    ),
                    makeFile(
                      `src/main/java/com/example/${pkg}/HealthController.java`,
                      `package com.example.${pkg};\n\nimport java.util.Map;\nimport org.springframework.web.bind.annotation.GetMapping;\nimport org.springframework.web.bind.annotation.RestController;\n\n@RestController\npublic class HealthController {\n    @GetMapping("/health")\n    public Map<String, String> health() {\n        return Map.of("service", "${slug}", "status", "ok");\n    }\n}\n`,
                      now
                    ),
                  ],
                  now
                ),
                makeFolder(
                  'src/main/resources',
                  [
                    makeFile(
                      'src/main/resources/application.properties',
                      `spring.application.name=${slug}\nserver.port=8080\n`,
                      now
                    ),
                  ],
                  now
                ),
              ],
              now
            ),
          ],
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Spring Boot service.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['pom.xml', 'src/main/resources/application.properties']),
  },
  {
    id: 'quarkus',
    name: 'Quarkus',
    version: '1.0.0',
    description: 'Quarkus REST service scaffold with Maven configuration and resource class.',
    suggestedTypeId: 'api_backend',
    defaultType: 'API / Backend',
    compatibleTypes: ['api_backend'],
    technologies: ['Java', 'Quarkus', 'Maven'],
    requiredTools: ['JDK 21', 'Maven >= 3.9'],
    packageManagers: ['maven'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    installCommand: 'mvn dependency:resolve',
    runCommand: 'mvn quarkus:dev',
    installNote: 'Creates Quarkus Maven layout and JAX-RS resource locally. Downloading Quarkus BOM dependencies requires internet access.',
    expectedEntryFiles: ['pom.xml', 'src/main/resources/application.properties'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const pkg = toJavaPkg(name);
      const slug = toSlug(name);
      return [
        makeFile(
          'pom.xml',
          `<?xml version="1.0" encoding="UTF-8"?>\n<project xmlns="http://maven.apache.org/POM/4.0.0">\n  <modelVersion>4.0.0</modelVersion>\n  <groupId>com.example</groupId>\n  <artifactId>${slug}</artifactId>\n  <version>0.1.0-SNAPSHOT</version>\n  <name>${name}</name>\n  <description>${description || 'Quarkus REST service'}</description>\n  <properties>\n    <maven.compiler.release>21</maven.compiler.release>\n    <quarkus.platform.version>3.17.0</quarkus.platform.version>\n  </properties>\n  <dependencies>\n    <dependency>\n      <groupId>io.quarkus</groupId>\n      <artifactId>quarkus-rest</artifactId>\n    </dependency>\n  </dependencies>\n</project>\n`,
          now
        ),
        makeFolder(
          'src',
          [
            makeFolder(
              'src/main',
              [
                makeFolder(
                  `src/main/java/com/example/${pkg}`,
                  [
                    makeFile(
                      `src/main/java/com/example/${pkg}/HealthResource.java`,
                      `package com.example.${pkg};\n\nimport jakarta.ws.rs.GET;\nimport jakarta.ws.rs.Path;\nimport jakarta.ws.rs.Produces;\nimport jakarta.ws.rs.core.MediaType;\n\n@Path("/health")\npublic class HealthResource {\n    @GET\n    @Produces(MediaType.TEXT_PLAIN)\n    public String health() {\n        return "${slug}: ok";\n    }\n}\n`,
                      now
                    ),
                  ],
                  now
                ),
                makeFolder(
                  'src/main/resources',
                  [
                    makeFile(
                      'src/main/resources/application.properties',
                      `quarkus.application.name=${slug}\nquarkus.http.port=8080\n`,
                      now
                    ),
                  ],
                  now
                ),
              ],
              now
            ),
          ],
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Quarkus API service.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['pom.xml', 'src/main/resources/application.properties']),
  },
  {
    id: 'express',
    name: 'Express',
    version: '1.0.0',
    description: 'TypeScript Express REST API starter with modular health route.',
    suggestedTypeId: 'api_backend',
    defaultType: 'API / Backend',
    compatibleTypes: ['api_backend'],
    technologies: ['Node.js', 'Express', 'TypeScript'],
    requiredTools: ['Node.js >= 18'],
    packageManagers: ['npm', 'pnpm', 'yarn', 'bun'],
    generationStrategy: 'builtin_with_optional_install',
    requiresInstall: true,
    requiresNetworkForInstall: true,
    installCommand: 'npm install',
    runCommand: 'npm run dev',
    installNote: 'Creates Express TypeScript files locally. Run npm install (requires internet) to install express and types.',
    expectedEntryFiles: ['package.json', 'tsconfig.json', 'src/server.ts', 'src/routes/health.ts'],
    buildFiles: (name, description) => {
      const now = new Date().toISOString();
      const slug = toSlug(name);
      return [
        makeFolder(
          'src',
          [
            makeFile(
              'src/server.ts',
              `import express from 'express';\nimport { healthRouter } from './routes/health';\n\nconst app = express();\napp.use(express.json());\napp.use('/health', healthRouter);\n\nconst port = Number(process.env.PORT ?? 4000);\napp.listen(port, () => {\n  console.log('${name} API listening on http://localhost:' + port);\n});\n`,
              now
            ),
            makeFolder(
              'src/routes',
              [
                makeFile(
                  'src/routes/health.ts',
                  `import { Router } from 'express';\n\nexport const healthRouter = Router();\n\nhealthRouter.get('/', (_req, res) => {\n  res.json({ service: '${slug}', status: 'ok' });\n});\n`,
                  now
                ),
              ],
              now
            ),
          ],
          now
        ),
        makeFile(
          'tsconfig.json',
          JSON.stringify(
            {
              compilerOptions: {
                target: 'ES2022',
                module: 'NodeNext',
                moduleResolution: 'NodeNext',
                outDir: 'dist',
                rootDir: 'src',
                strict: true,
                esModuleInterop: true,
                skipLibCheck: true,
              },
              include: ['src'],
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile(
          'package.json',
          JSON.stringify(
            {
              name: slug,
              private: true,
              version: '0.1.0',
              type: 'module',
              scripts: {
                dev: 'tsx watch src/server.ts',
                build: 'tsc',
                start: 'node dist/server.js',
              },
              dependencies: {
                express: '^5.0.0',
              },
              devDependencies: {
                '@types/express': '^5.0.0',
                '@types/node': '^22.0.0',
                tsx: '^4.19.0',
                typescript: '^5.8.0',
              },
            },
            null,
            2
          ) + '\n',
          now
        ),
        makeFile('README.md', `# ${name}\n\n${description || 'Express TypeScript REST API.'}\n`, now),
      ];
    },
    validateOutput: makeValidator(['package.json', 'tsconfig.json', 'src/server.ts', 'src/routes/health.ts']),
  },
];

export function getTemplateById(id: TemplateId): ProjectTemplate {
  return PROJECT_TEMPLATES.find((t) => t.id === id) ?? PROJECT_TEMPLATES[0];
}

export function resolveTemplateScaffoldCommand(
  tpl: ProjectTemplate,
  slug: string
): string | undefined {
  if (!tpl.scaffoldCommand) return undefined;
  return tpl.scaffoldCommand.replace(/\{\{slug\}\}/g, slug || 'my-project');
}

export function templateSupportsCliSetup(tpl: ProjectTemplate): boolean {
  return Boolean(tpl.scaffoldCommand || tpl.installCommand);
}
