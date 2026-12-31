import { Channel } from '@tauri-apps/api/core';
import { invokeAven, isTauriRuntime } from './tauriBridge';

export { isTauriRuntime };

export const APP_VERSION = '1.0.1';
export const APP_WEBSITE_URL = 'https://veyn.app';

export interface AppUpdateInfo {
  available: boolean;
  currentVersion: string;
  version: string;
  date?: string;
  body?: string;
  rid?: number;
}

interface RawTauriUpdateResult {
  available?: boolean;
  rid?: number;
  currentVersion?: string;
  version?: string;
  date?: string;
  body?: string;
}

/**
 * Checks for updates via the Tauri v2 Updater plugin (`plugin:updater|check`).
 * Returns null cleanly when running in browser preview or when already up to date.
 */
export async function checkForAppUpdate(): Promise<AppUpdateInfo | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  try {
    const res = await invokeAven<RawTauriUpdateResult | null>('plugin:updater|check');
    if (!res || !res.version || res.available === false) {
      return null;
    }
    return {
      available: true,
      currentVersion: res.currentVersion || APP_VERSION,
      version: res.version,
      date: res.date,
      body: res.body,
      rid: res.rid,
    };
  } catch {
    return null;
  }
}

/**
 * Downloads and installs an available update via Tauri v2 Updater plugin
 * (`plugin:updater|download_and_install`).
 */
export async function installAppUpdate(update: AppUpdateInfo): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Updates can only be installed from the Veyn desktop app.');
  }
  if (typeof update.rid !== 'number') {
    throw new Error('Missing updater resource handle. Please re-check for updates.');
  }
  // download_and_install requires an onEvent Channel for progress
  // callbacks — pass a throwaway one (we surface state via the UI
  // spinner, not per-chunk events).
  const onEvent = new Channel();
  await invokeAven('plugin:updater|download_and_install', {
    rid: update.rid,
    onEvent,
    restartAfterInstall: true,
  });
}
