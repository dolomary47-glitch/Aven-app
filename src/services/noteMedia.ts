import { invokeAven, isTauriRuntime } from './tauriBridge';

const DB_NAME = 'veyn_note_media_v1';
const STORE_NAME = 'media';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB

export interface StoredMediaMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'video';
  createdAt: string;
}

interface StoredMediaRecord extends StoredMediaMeta {
  blob: Blob;
}

// In the desktop app, media lives in the Rust vault
// (<data_dir>/media + `media` table) and is served over the
// `veyn-media://` protocol — no IndexedDB, no base64 in the DOM.
function tauriMedia(): boolean {
  return isTauriRuntime();
}

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBlob(b64: string, mimeType: string): Blob {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

const urlCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open media storage.'));
  });
  return dbPromise;
}

function makeMediaId(): string {
  return `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function saveNoteMedia(
  file: File,
  kind: 'image' | 'video'
): Promise<StoredMediaMeta> {
  const maxBytes = kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (file.size > maxBytes) {
    const limitLabel = kind === 'image' ? '10 MB' : '25 MB';
    throw new Error(`"${file.name}" exceeds the ${limitLabel} ${kind} limit.`);
  }

  if (tauriMedia()) {
    const res = await invokeAven<StoredMediaMeta>('save_media_bytes', {
      args: {
        name: file.name,
        kind,
        dataBase64: await fileToBase64(file),
      },
    });
    return res;
  }

  const db = await openMediaDb();
  const id = makeMediaId();
  const record: StoredMediaRecord = {
    id,
    name: file.name,
    mimeType: file.type || (kind === 'image' ? 'image/png' : 'video/mp4'),
    size: file.size,
    kind,
    createdAt: new Date().toISOString(),
    blob: file,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store media file.'));
  });

  const objectUrl = URL.createObjectURL(file);
  urlCache.set(id, objectUrl);

  const { blob: _unused, ...meta } = record;
  return meta;
}

/**
 * Ingest a media file straight from a filesystem path (native open
 * dialog flow) — no need to read it into a `File` first. Tauri only;
 * the Rust side sniffs magic bytes and enforces size limits.
 */
export async function saveNoteMediaFromPath(
  path: string,
  kind: 'image' | 'video',
  name?: string
): Promise<StoredMediaMeta> {
  if (!tauriMedia()) {
    throw new Error('Path-based media import is only available in the desktop app.');
  }
  return invokeAven<StoredMediaMeta>('save_media_from_path', {
    args: { sourcePath: path, name: name ?? null, kind },
  });
}

export async function getNoteMediaUrl(id: string): Promise<string | null> {
  const cached = urlCache.get(id);
  if (cached) return cached;

  if (tauriMedia()) {
    try {
      const url = await invokeAven<string>('get_media_url', { id });
      urlCache.set(id, url);
      return url;
    } catch {
      return null;
    }
  }

  try {
    const db = await openMediaDb();
    const record = await new Promise<StoredMediaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as StoredMediaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record?.blob) return null;
    const url = URL.createObjectURL(record.blob);
    urlCache.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export async function deleteNoteMedia(id: string): Promise<void> {
  const cached = urlCache.get(id);
  if (cached) {
    URL.revokeObjectURL(cached);
    urlCache.delete(id);
  }
  if (tauriMedia()) {
    try {
      await invokeAven('delete_media', { id });
    } catch {
      // ignore cleanup failures
    }
    return;
  }
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore cleanup failures
  }
}

export async function getNoteMediaBlob(id: string): Promise<{ blob: Blob; mimeType: string; name: string } | null> {
  if (tauriMedia()) {
    try {
      const res = await invokeAven<{
        name: string;
        mimeType: string;
        dataBase64: string;
      }>('read_media_bytes', { id });
      return {
        blob: base64ToBlob(res.dataBase64, res.mimeType),
        mimeType: res.mimeType,
        name: res.name,
      };
    } catch {
      return null;
    }
  }
  try {
    const db = await openMediaDb();
    const record = await new Promise<StoredMediaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as StoredMediaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record?.blob) return null;
    return { blob: record.blob, mimeType: record.mimeType, name: record.name };
  } catch {
    return null;
  }
}

export async function clearAllNoteMedia(): Promise<void> {
  for (const url of urlCache.values()) {
    URL.revokeObjectURL(url);
  }
  urlCache.clear();
  if (tauriMedia()) {
    try {
      await invokeAven('clear_all_media');
    } catch {
      // ignore cleanup failures
    }
    return;
  }
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore cleanup failures
  }
}
