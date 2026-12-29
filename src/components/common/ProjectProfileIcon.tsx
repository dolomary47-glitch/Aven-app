import { useMemo } from 'react';
import { FileNode, Project } from '../../types/aven';
import { flattenFiles } from '../../services/storage';

type FrameworkId =
  | 'tauri'
  | 'electron'
  | 'nextjs'
  | 'astro'
  | 'angular'
  | 'vue'
  | 'svelte'
  | 'vite'
  | 'react'
  | 'expo'
  | 'flutter'
  | 'django'
  | 'fastapi'
  | 'flask'
  | 'python'
  | 'nodejs'
  | 'rust'
  | 'generic';

interface ResolvedIcon {
  imageUrl?: string;
  sourcePath?: string;
  framework: FrameworkId;
  frameworkLabel: string;
}

const FRAMEWORK_PRIORITY: Array<{ id: FrameworkId; label: string; patterns: RegExp[] }> = [
  { id: 'tauri', label: 'Tauri', patterns: [/\btauri\b/i] },
  { id: 'electron', label: 'Electron', patterns: [/\belectron\b/i] },
  { id: 'expo', label: 'Expo', patterns: [/\bexpo\b/i, /\breact native\b/i] },
  { id: 'flutter', label: 'Flutter', patterns: [/\bflutter\b/i, /\bdart\b/i] },
  { id: 'nextjs', label: 'Next.js', patterns: [/\bnext\.?js\b/i] },
  { id: 'astro', label: 'Astro', patterns: [/\bastro\b/i] },
  { id: 'angular', label: 'Angular', patterns: [/\bangular\b/i] },
  { id: 'vue', label: 'Vue', patterns: [/\bvue\b/i, /\bnuxt\b/i] },
  { id: 'svelte', label: 'Svelte', patterns: [/\bsvelte\b/i] },
  { id: 'vite', label: 'Vite', patterns: [/\bvite\b/i] },
  { id: 'django', label: 'Django', patterns: [/\bdjango\b/i] },
  { id: 'fastapi', label: 'FastAPI', patterns: [/\bfastapi\b/i] },
  { id: 'flask', label: 'Flask', patterns: [/\bflask\b/i] },
  { id: 'python', label: 'Python', patterns: [/\bpython\b/i] },
  { id: 'react', label: 'React', patterns: [/\breact\b/i] },
  { id: 'nodejs', label: 'Node.js', patterns: [/\bnode\.?js\b/i, /\bexpress\b/i, /\bnestjs\b/i] },
  { id: 'rust', label: 'Rust', patterns: [/\brust\b/i] },
];

function detectFramework(project: Project, files: FileNode[]): { id: FrameworkId; label: string } {
  const techString = [
    ...project.technologies,
    project.templateId,
    project.type,
  ].join(' ');

  for (const fw of FRAMEWORK_PRIORITY) {
    if (fw.patterns.some((p) => p.test(techString))) {
      return { id: fw.id, label: fw.label };
    }
  }

  // Secondary check from files if technologies array is minimal
  const paths = files.map((f) => f.path.toLowerCase());
  if (paths.some((p) => p.includes('src-tauri/'))) return { id: 'tauri', label: 'Tauri' };
  if (paths.some((p) => p === 'pubspec.yaml')) return { id: 'flutter', label: 'Flutter' };
  if (paths.some((p) => p === 'next.config.js' || p === 'next.config.mjs' || p === 'next.config.ts')) {
    return { id: 'nextjs', label: 'Next.js' };
  }
  if (paths.some((p) => p === 'astro.config.mjs' || p === 'astro.config.ts')) {
    return { id: 'astro', label: 'Astro' };
  }
  if (paths.some((p) => p === 'angular.json')) return { id: 'angular', label: 'Angular' };
  if (paths.some((p) => p === 'manage.py')) return { id: 'django', label: 'Django' };
  if (paths.some((p) => p === 'pyproject.toml' || p.endsWith('.py'))) {
    return { id: 'python', label: 'Python' };
  }
  if (paths.some((p) => p === 'cargo.toml')) return { id: 'rust', label: 'Rust' };
  if (paths.some((p) => p === 'package.json')) return { id: 'nodejs', label: 'Node.js' };

  return { id: 'generic', label: project.type };
}

function fileContentToDataUrl(node: FileNode): string | undefined {
  const raw = node.content?.trim() ?? '';
  if (!raw) return undefined;
  if (raw.startsWith('data:image/')) return raw;
  if (node.name.toLowerCase().endsWith('.svg') && raw.includes('<svg')) {
    return `data:image/svg+xml;utf8,${encodeURIComponent(raw)}`;
  }
  return undefined;
}

function collectCandidatePaths(framework: FrameworkId, files: FileNode[]): string[] {
  const byLower = new Map(files.map((f) => [f.path.toLowerCase(), f]));
  const candidates: string[] = [];

  // 1. Framework config introspection
  if (framework === 'tauri') {
    const tauriConf = byLower.get('src-tauri/tauri.conf.json')?.content;
    if (tauriConf) {
      try {
        const parsed = JSON.parse(tauriConf) as {
          bundle?: { icon?: string[] };
          tauri?: { bundle?: { icon?: string[] } };
        };
        const icons = parsed.bundle?.icon ?? parsed.tauri?.bundle?.icon ?? [];
        for (const ic of icons) {
          candidates.push(`src-tauri/${ic.replace(/^\.\//, '')}`);
        }
      } catch {
        // ignore invalid JSON
      }
    }
    candidates.push(
      'src-tauri/icons/icon.svg',
      'src-tauri/icons/icon.png',
      'src-tauri/icons/128x128.png',
      'src-tauri/icons/icon.ico'
    );
  }

  if (framework === 'electron') {
    candidates.push(
      'build/icon.svg',
      'build/icon.png',
      'build/icon.ico',
      'assets/icon.svg',
      'assets/icon.png',
      'resources/icon.png',
      'public/icon.svg'
    );
  }

  if (framework === 'expo' || framework === 'flutter') {
    const appJson = byLower.get('app.json')?.content;
    if (appJson) {
      try {
        const parsed = JSON.parse(appJson) as { expo?: { icon?: string } };
        if (parsed.expo?.icon) {
          candidates.push(parsed.expo.icon.replace(/^\.\//, ''));
        }
      } catch {
        // ignore
      }
    }
    candidates.push(
      'assets/images/icon.svg',
      'assets/images/icon.png',
      'assets/icon.svg',
      'assets/icon.png',
      'assets/icon/icon.svg',
      'assets/adaptive-icon.png',
      'web/favicon.png',
      'web/icons/Icon-192.png'
    );
  }

  if (
    framework === 'django' ||
    framework === 'fastapi' ||
    framework === 'flask' ||
    framework === 'python'
  ) {
    candidates.push(
      'static/favicon.svg',
      'static/favicon.png',
      'static/favicon.ico',
      'static/img/logo.svg',
      'app/static/favicon.svg',
      'assets/icon.svg'
    );
  }

  // Website / SPA favicon locations (Next.js, Vite, Angular, Vue, Astro, Svelte, React)
  const indexHtml = byLower.get('index.html')?.content ?? byLower.get('public/index.html')?.content;
  if (indexHtml) {
    const linkMatch = indexHtml.match(/<link[^>]*rel=["'](?:shortcut )?icon["'][^>]*href=["']([^"']+)["']/i);
    if (linkMatch?.[1]) {
      const cleanHref = linkMatch[1].replace(/^\//, '');
      candidates.push(cleanHref, `public/${cleanHref}`);
    }
  }

  candidates.push(
    'app/icon.svg',
    'app/icon.png',
    'app/favicon.ico',
    'src/app/icon.svg',
    'src/app/icon.png',
    'src/app/favicon.ico',
    'public/favicon.svg',
    'public/favicon.png',
    'public/favicon.ico',
    'public/logo.svg',
    'public/logo.png',
    'src/assets/logo.svg',
    'favicon.svg',
    'favicon.png',
    'favicon.ico'
  );

  return candidates;
}

export function resolveProjectProfileIcon(project: Project): ResolvedIcon {
  const files = flattenFiles(project.files);
  const fw = detectFramework(project, files);
  const byLower = new Map(files.map((f) => [f.path.toLowerCase(), f]));

  const candidates = collectCandidatePaths(fw.id, files);
  for (const path of candidates) {
    const found = byLower.get(path.toLowerCase());
    if (found) {
      const url = fileContentToDataUrl(found);
      if (url) {
        return {
          imageUrl: url,
          sourcePath: found.path,
          framework: fw.id,
          frameworkLabel: fw.label,
        };
      }
    }
  }

  return {
    framework: fw.id,
    frameworkLabel: fw.label,
  };
}

function FrameworkBadgeSvg({ framework, className = 'h-5 w-5' }: { framework: FrameworkId; className?: string }) {
  switch (framework) {
    case 'tauri':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <circle cx="9.2" cy="8.8" r="3.2" fill="#24C8DB" />
          <path d="M5.5 13.8a6 6 0 0 0 8.5 3.6" stroke="#24C8DB" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="14.8" cy="15.2" r="3.2" fill="#FFC131" />
          <path d="M18.5 10.2a6 6 0 0 0-8.5-3.6" stroke="#FFC131" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'electron':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(30 12 12)" stroke="#47848F" strokeWidth="1.6" />
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-30 12 12)" stroke="#47848F" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="2.2" fill="#9FEAF9" stroke="#47848F" strokeWidth="1.2" />
        </svg>
      );
    case 'nextjs':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="currentColor" />
          <path
            d="M8.5 16V8l7.8 9.8M15.5 8v5.5"
            stroke="var(--bg-surface)"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'astro':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path d="M12 3.5L17.8 18h-3.1l-1-2.8H10.3L9.3 18H6.2L12 3.5Z" fill="#18181B" className="dark:fill-white" />
          <path d="M10.2 18.2c.9 1.6 2.8 1.6 3.6 0-.8.5-2.8.5-3.6 0Z" fill="#FF5D01" />
        </svg>
      );
    case 'angular':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path d="M12 3L4 6l1.3 10.6L12 21l6.7-4.4L20 6l-8-3Z" fill="#DD0031" />
          <path d="M12 6.8L8.2 15.5h1.8l.8-2h2.4l.8 2h1.8L12 6.8Zm0 3.2l.8 2h-1.6l.8-2Z" fill="#FFFFFF" />
        </svg>
      );
    case 'vue':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path d="M3.5 5.5h3.8L12 13.8l4.7-8.3h3.8L12 20 3.5 5.5Z" fill="#41B883" />
          <path d="M7.3 5.5h3l1.7 3 1.7-3h3L12 13.8 7.3 5.5Z" fill="#35495E" />
        </svg>
      );
    case 'svelte':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M16.5 4.8c-2-1.1-4.6-.7-6.3.9L7.6 8.2a4.6 4.6 0 0 0-.6 6.2c.2.3.5.5.8.7a4.6 4.6 0 0 0-.2 4.3c1.1 1.7 3.4 2.4 5.3 1.7a5 5 0 0 0 1.4-.9l2.6-2.5a4.6 4.6 0 0 0 .6-6.2 4 4 0 0 0-.8-.7 4.6 4.6 0 0 0 .2-4.3 4.3 4.3 0 0 0-.4-.7Z"
            fill="#FF3E00"
          />
          <path
            d="M10.8 14.3l2.9-2.7a1.5 1.5 0 0 0-.1-2.2 1.7 1.7 0 0 0-2.2.1l-1.9 1.8m3.7-1.6l-2.9 2.7a1.5 1.5 0 0 0 .1 2.2 1.7 1.7 0 0 0 2.2-.1l1.9-1.8"
            stroke="#FFFFFF"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'vite':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path d="M20 5.5L12 20 4 5.5l8 2.1L20 5.5Z" fill="#646CFF" />
          <path d="M15.2 4L10.4 11.4h2.8l-1.4 4.8L16.8 9.2h-2.8L15.2 4Z" fill="#FFD02F" />
        </svg>
      );
    case 'react':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="2.1" fill="#0EA5E9" />
          <ellipse cx="12" cy="12" rx="9" ry="3.6" stroke="#0EA5E9" strokeWidth="1.5" />
          <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)" stroke="#0EA5E9" strokeWidth="1.5" />
          <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(-60 12 12)" stroke="#0EA5E9" strokeWidth="1.5" />
        </svg>
      );
    case 'expo':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M4.5 18.2L10.8 6.4c.55-1 1.85-1 2.4 0l6.3 11.8c.35.65-.12 1.3-.82 1.3h-1.9c-.48 0-.92-.27-1.14-.7L12 11.8 8.36 18.8c-.22.43-.66.7-1.14.7h-1.9c-.7 0-1.17-.65-.82-1.3Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'flutter':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path d="M13.5 3.5L5 12l2.6 2.6L18.7 3.5h-5.2Z" fill="#54C5F8" />
          <path d="M13.5 11.2L9 15.7l4.5 4.8h5.2l-4.5-4.8 4.5-4.5h-5.2Z" fill="#01579B" />
          <path d="M9 15.7l2.6-2.6 2.6 2.6-2.6 2.6L9 15.7Z" fill="#29B6F6" />
        </svg>
      );
    case 'django':
    case 'fastapi':
    case 'flask':
    case 'python':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M11.8 3.5c-3 0-2.8 1.3-2.8 1.3v2h3v.7H7.3S4.5 7.2 4.5 11.5s2.4 4.1 2.4 4.1h1.5v-2s-.1-2.4 2.4-2.4h4s2.2 0 2.2-2.2V5.6S17.4 3.5 11.8 3.5Zm-1.5 1.3a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5Z"
            fill="#3776AB"
          />
          <path
            d="M12.2 20.5c3 0 2.8-1.3 2.8-1.3v-2h-3v-.7h4.7s2.8.3 2.8-4-2.4-4.1-2.4-4.1h-1.5v2s.1 2.4-2.4 2.4h-4S7 12.8 7 15v3.4S6.6 20.5 12.2 20.5Zm1.5-1.3a.75.75 0 1 1 0-1.5.75.75 0 0 1 0 1.5Z"
            fill="#FFD43B"
          />
        </svg>
      );
    case 'nodejs':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M12 3.2L19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6L12 3.2Z"
            fill="#539E43"
          />
          <path
            d="M12 7.2l4.2 2.4v4.8L12 16.8l-4.2-2.4V9.6L12 7.2Z"
            fill="#FFFFFF"
            fillOpacity="0.24"
          />
        </svg>
      );
    case 'rust':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#EA580C" strokeWidth="2.4" strokeDasharray="3 1.8" />
          <circle cx="12" cy="12" r="3" fill="#EA580C" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <rect x="4" y="5" width="16" height="14" rx="4" stroke="currentColor" strokeWidth="1.8" />
          <path d="M9.5 9.5L7 12l2.5 2.5M14.5 9.5L17 12l-2.5 2.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

interface ProjectProfileIconProps {
  project: Project;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export function ProjectProfileIcon({ project, size = 'md' }: ProjectProfileIconProps) {
  const resolved = useMemo(() => resolveProjectProfileIcon(project), [project]);

  const dims =
    size === 'xs'
      ? 'w-6 h-6 rounded-full'
      : size === 'sm'
        ? 'w-8 h-8 rounded-lg'
        : size === 'lg'
          ? 'w-12 h-12 rounded-2xl'
          : 'w-11 h-11 rounded-xl';

  const imgPad = size === 'xs' ? 'p-0.5' : size === 'sm' ? 'p-1' : 'p-1.5';
  const svgSize = size === 'xs' ? 'h-3.5 w-3.5' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';

  const title = resolved.sourcePath
    ? `${project.name} icon (${resolved.sourcePath})`
    : `${resolved.frameworkLabel} framework icon`;

  return (
    <div
      title={title}
      className={`${dims} shrink-0 flex items-center justify-center overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] select-none`}
    >
      {resolved.imageUrl ? (
        <img
          src={resolved.imageUrl}
          alt={`${project.name} icon`}
          className={`w-full h-full object-contain ${imgPad}`}
        />
      ) : (
        <FrameworkBadgeSvg framework={resolved.framework} className={svgSize} />
      )}
    </div>
  );
}
