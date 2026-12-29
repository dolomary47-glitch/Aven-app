import { EditorConfig } from '../../types/aven';

interface EditorIconProps {
  editor: Pick<EditorConfig, 'id' | 'name'>;
  size?: 'xs' | 'sm' | 'md';
}

function sizeClass(size: 'xs' | 'sm' | 'md'): string {
  switch (size) {
    case 'xs':
      return 'h-4 w-4';
    case 'sm':
      return 'h-[18px] w-[18px]';
    case 'md':
      return 'h-6 w-6';
  }
}

const STATIC_EDITOR_ICONS: Record<string, string> = {
  vscode: '/assets/editors/vscode.svg',
  antigravity: '/assets/editors/antigravity.svg',
  devin: '/assets/editors/devin.svg',
  zed: '/assets/editors/zed.svg',
  intellij: '/assets/editors/intellij.svg',
  pycharm: '/assets/editors/pycharm.svg',
  webstorm: '/assets/editors/webstorm.svg',
  'android-studio': '/assets/editors/android-studio.svg',
  sublime: '/assets/editors/sublime.svg',
  notepadpp: '/assets/editors/notepadpp.svg',
  neovim: '/assets/editors/neovim.svg',
  vim: '/assets/editors/vim.svg',
  nano: '/assets/editors/nano.svg',
  xcode: '/assets/editors/xcode.svg',
};

const THEMED_EDITOR_ICONS: Record<string, { light: string; dark: string }> = {
  cursor: {
    light: '/assets/editors/cursor-light.svg',
    dark: '/assets/editors/cursor-dark.svg',
  },
  windsurf: {
    light: '/assets/editors/windsurf-light.svg',
    dark: '/assets/editors/windsurf-dark.svg',
  },
  qoder: {
    light: '/assets/editors/qoder-light.svg',
    dark: '/assets/editors/qoder-dark.svg',
  },
};

function CustomEditorGlyph({ name, className }: { name: string; className: string }) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('')
      .slice(0, 2) || 'ED';

  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="6" fill="#27272A" />
      <text
        x="12"
        y="15"
        textAnchor="middle"
        fill="#F7F9FA"
        fontSize="8.5"
        fontWeight="700"
        fontFamily="ui-monospace, monospace"
      >
        {initials}
      </text>
    </svg>
  );
}

export function EditorIcon({ editor, size = 'sm' }: EditorIconProps) {
  const cls = `${sizeClass(size)} shrink-0 select-none`;

  const themed = THEMED_EDITOR_ICONS[editor.id];
  if (themed) {
    return (
      <>
        <img
          src={themed.light}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`${cls} object-contain dark:hidden`}
        />
        <img
          src={themed.dark}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`${cls} object-contain hidden dark:block`}
        />
      </>
    );
  }

  // Official Trae desktop app icon renders #32F08C mark inside a dark rounded square
  if (editor.id === 'trae') {
    const pad = size === 'xs' ? 'p-[2px] rounded-[4px]' : size === 'sm' ? 'p-[2.5px] rounded-[5px]' : 'p-[3px] rounded-[6px]';
    return (
      <span className={`${cls} ${pad} inline-flex items-center justify-center bg-[#0A0D0C]`}>
        <img
          src="/assets/editors/trae.svg"
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  const staticSrc = STATIC_EDITOR_ICONS[editor.id];
  if (staticSrc) {
    return (
      <img
        src={staticSrc}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`${cls} object-contain`}
      />
    );
  }

  return <CustomEditorGlyph name={editor.name} className={cls} />;
}
