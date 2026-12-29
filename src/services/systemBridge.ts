import { invokeAven, isTauriRuntime } from './tauriBridge';

export interface SystemProfile {
  os: 'linux' | 'macos' | 'windows';
  userName: string;
  homeDir: string;
}

/** Real OS account profile — only meaningful inside the Tauri shell. */
export async function getSystemProfile(): Promise<SystemProfile | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invokeAven<SystemProfile>('get_system_profile');
  } catch {
    return null;
  }
}
