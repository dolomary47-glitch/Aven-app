import { EditorCategory, EditorConfig, HostOS } from '../types/aven';

export interface BuiltinEditorDefinition {
  id: string;
  name: string;
  command: string;
  category: EditorCategory;
  osPaths: Record<HostOS, string>;
  supportedOS: HostOS[];
  defaultDetectedOn: HostOS[];
}

function personalizeOsPath(template: string, os: HostOS, userName = 'Alex'): string {
  const cleanUser =
    userName
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .toLowerCase() || 'dev';

  if (os === 'windows') {
    return template.replace(/%USERNAME%/g, cleanUser);
  }
  if (os === 'macos') {
    return template.replace(/^~\//, `/Users/${cleanUser}/`);
  }
  return template.replace(/^~\//, `/home/${cleanUser}/`);
}

export const BUILTIN_EDITORS: BuiltinEditorDefinition[] = [
  {
    id: 'cursor',
    name: 'Cursor',
    command: 'cursor',
    category: 'ai',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\cursor\\Cursor.exe',
      macos: '/Applications/Cursor.app/Contents/Resources/app/bin/cursor',
      linux: '/usr/bin/cursor',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    command: 'code',
    category: 'ide',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
      macos: '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
      linux: '/usr/bin/code',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    command: 'antigravity',
    category: 'ai',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe',
      macos: '/Applications/Antigravity.app/Contents/Resources/app/bin/antigravity',
      linux: '/usr/local/bin/antigravity',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'qoder',
    name: 'Qoder',
    command: 'qoder',
    category: 'ai',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\Qoder\\Qoder.exe',
      macos: '/Applications/Qoder.app/Contents/MacOS/Qoder',
      linux: '/usr/local/bin/qoder',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'devin',
    name: 'Devin Desktop',
    command: 'devin',
    category: 'ai',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\Devin\\Devin.exe',
      macos: '/Applications/Devin.app/Contents/MacOS/Devin',
      linux: '/usr/local/bin/devin',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos'],
  },
  {
    id: 'trae',
    name: 'Trae IDE',
    command: 'trae',
    category: 'ai',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\Trae\\Trae.exe',
      macos: '/Applications/Trae.app/Contents/Resources/app/bin/trae',
      linux: '/usr/bin/trae',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    command: 'windsurf',
    category: 'ai',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\Windsurf\\Windsurf.exe',
      macos: '/Applications/Windsurf.app/Contents/Resources/app/bin/windsurf',
      linux: '/usr/bin/windsurf',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'zed',
    name: 'Zed',
    command: 'zed',
    category: 'editor',
    osPaths: {
      windows: 'C:\\Users\\%USERNAME%\\AppData\\Local\\Programs\\Zed\\Zed.exe',
      macos: '/Applications/Zed.app/Contents/MacOS/cli',
      linux: '~/.local/bin/zed',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['macos', 'linux'],
  },
  {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    command: 'idea',
    category: 'ide',
    osPaths: {
      windows: 'C:\\Program Files\\JetBrains\\IntelliJ IDEA\\bin\\idea64.exe',
      macos: '/Applications/IntelliJ IDEA.app/Contents/MacOS/idea',
      linux: '~/.local/share/JetBrains/Toolbox/scripts/idea',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'pycharm',
    name: 'PyCharm',
    command: 'pycharm',
    category: 'ide',
    osPaths: {
      windows: 'C:\\Program Files\\JetBrains\\PyCharm\\bin\\pycharm64.exe',
      macos: '/Applications/PyCharm.app/Contents/MacOS/pycharm',
      linux: '~/.local/share/JetBrains/Toolbox/scripts/pycharm',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'webstorm',
    name: 'WebStorm',
    command: 'webstorm',
    category: 'ide',
    osPaths: {
      windows: 'C:\\Program Files\\JetBrains\\WebStorm\\bin\\webstorm64.exe',
      macos: '/Applications/WebStorm.app/Contents/MacOS/webstorm',
      linux: '~/.local/share/JetBrains/Toolbox/scripts/webstorm',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos'],
  },
  {
    id: 'android-studio',
    name: 'Android Studio',
    command: 'studio',
    category: 'ide',
    osPaths: {
      windows: 'C:\\Program Files\\Android\\Android Studio\\bin\\studio64.exe',
      macos: '/Applications/Android Studio.app/Contents/MacOS/studio',
      linux: '/opt/android-studio/bin/studio.sh',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'sublime',
    name: 'Sublime Text',
    command: 'subl',
    category: 'editor',
    osPaths: {
      windows: 'C:\\Program Files\\Sublime Text\\subl.exe',
      macos: '/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl',
      linux: '/usr/bin/subl',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'notepadpp',
    name: 'Notepad++',
    command: 'notepad++',
    category: 'editor',
    osPaths: {
      windows: 'C:\\Program Files\\Notepad++\\notepad++.exe',
      macos: '/Applications/Notepad++.app/Contents/MacOS/notepad++',
      linux: '/usr/bin/notepadqq',
    },
    supportedOS: ['windows'],
    defaultDetectedOn: ['windows'],
  },
  {
    id: 'neovim',
    name: 'Neovim',
    command: 'nvim',
    category: 'terminal',
    osPaths: {
      windows: 'C:\\Program Files\\Neovim\\bin\\nvim.exe',
      macos: '/opt/homebrew/bin/nvim',
      linux: '/usr/bin/nvim',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['windows', 'macos', 'linux'],
  },
  {
    id: 'vim',
    name: 'Vim',
    command: 'vim',
    category: 'terminal',
    osPaths: {
      windows: 'C:\\Program Files\\Git\\usr\\bin\\vim.exe',
      macos: '/usr/bin/vim',
      linux: '/usr/bin/vim',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['macos', 'linux'],
  },
  {
    id: 'nano',
    name: 'Nano',
    command: 'nano',
    category: 'terminal',
    osPaths: {
      windows: 'C:\\Program Files\\Git\\usr\\bin\\nano.exe',
      macos: '/usr/bin/nano',
      linux: '/usr/bin/nano',
    },
    supportedOS: ['windows', 'macos', 'linux'],
    defaultDetectedOn: ['macos', 'linux'],
  },
  {
    id: 'xcode',
    name: 'Xcode',
    command: 'xed',
    category: 'ide',
    osPaths: {
      windows: 'C:\\Program Files\\Xcode\\xed.exe',
      macos: '/Applications/Xcode.app/Contents/Developer/usr/bin/xed',
      linux: '/usr/bin/xed',
    },
    supportedOS: ['macos'],
    defaultDetectedOn: ['macos'],
  },
];

export function getBuiltinOsPath(editorId: string, os: HostOS, userName = 'Alex'): string | undefined {
  const def = BUILTIN_EDITORS.find((e) => e.id === editorId);
  if (!def) return undefined;
  return personalizeOsPath(def.osPaths[os], os, userName);
}

export function getDefaultEditorExecutablePath(command: string, os: HostOS, userName = 'Alex'): string {
  const cleanCmd = command.trim() || 'editor';
  const exe = cleanCmd.endsWith('.exe') ? cleanCmd : `${cleanCmd}.exe`;
  const cleanUser =
    userName
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .toLowerCase() || 'dev';

  switch (os) {
    case 'windows':
      return `C:\\Users\\${cleanUser}\\AppData\\Local\\Programs\\${cleanCmd}\\${exe}`;
    case 'macos':
      return `/usr/local/bin/${cleanCmd}`;
    case 'linux':
      return `/usr/bin/${cleanCmd}`;
  }
}

export function buildBuiltinEditorsForOS(os: HostOS, userName = 'Alex'): EditorConfig[] {
  return BUILTIN_EDITORS.map((def) => ({
    id: def.id,
    name: def.name,
    command: def.command,
    executablePath: personalizeOsPath(def.osPaths[os], os, userName),
    osPaths: {
      windows: personalizeOsPath(def.osPaths.windows, 'windows', userName),
      macos: personalizeOsPath(def.osPaths.macos, 'macos', userName),
      linux: personalizeOsPath(def.osPaths.linux, 'linux', userName),
    },
    category: def.category,
    detected: def.defaultDetectedOn.includes(os),
  }));
}

/**
 * Merges saved editor preferences with the full built-in catalog and refreshes
 * non-custom executable paths dynamically for the active host OS.
 */
export function resolveEditorsForOS(
  existingEditors: EditorConfig[] | undefined,
  os: HostOS,
  userName = 'Alex',
  refreshDetectionForOsChange = false
): EditorConfig[] {
  const freshBuiltins = buildBuiltinEditorsForOS(os, userName);
  if (!existingEditors || existingEditors.length === 0) {
    return freshBuiltins;
  }

  const existingById = new Map(existingEditors.map((e) => [e.id, e]));

  const mergedBuiltins = freshBuiltins.map((builtin) => {
    const prev = existingById.get(builtin.id);
    if (!prev) return builtin;

    const useCustomPath = Boolean(prev.isCustomPath);
    return {
      ...builtin,
      executablePath: useCustomPath ? prev.executablePath : builtin.executablePath,
      detected: refreshDetectionForOsChange ? builtin.detected : prev.detected,
      isCustomPath: useCustomPath || undefined,
    };
  });

  const builtinIds = new Set(freshBuiltins.map((b) => b.id));
  const customEditors = existingEditors.filter((e) => e.isCustom || !builtinIds.has(e.id));

  return [...mergedBuiltins, ...customEditors];
}
