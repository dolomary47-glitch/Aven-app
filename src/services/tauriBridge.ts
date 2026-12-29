import { invoke } from '@tauri-apps/api/core';

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
    __TAURI__?: unknown;
  }
}

/** Mirrors `commands::window::WindowChromeState` in Rust. */
export interface WindowChromeState {
  maximized: boolean;
  fullscreen: boolean;
  visible: boolean;
  scaleFactor: number;
}

/**
 * Runtime adapter: true only inside the Tauri 2 webview. All native-backed
 * services must branch on this so `npm run dev` keeps working in a browser.
 */
export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.__TAURI_INTERNALS__?.invoke === 'function'
  );
}

/**
 * Typed wrapper around Tauri `invoke` for Veyn commands.
 * Throws a clear error when called outside the desktop runtime so callers
 * can fall back to browser-preview behavior.
 */
export async function invokeAven<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(
      `Veyn command "${cmd}" requires the Tauri desktop runtime.`
    );
  }
  return invoke<T>(cmd, args);
}
