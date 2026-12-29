import { AvenStoreState } from '../types/aven';
import { getNoteMediaBlob } from './noteMedia';
import { pruneBuildArtifacts } from './platform';

// Binary envelope layout:
// [0..5]   Magic header: "VEYN\x01\x01"
// [6]      Flags: bit 0 (1) = gzip compressed payload
// [7..22]  PBKDF2 salt (16 random bytes)
// [23..34] AES-GCM IV (12 random bytes)
// [35..]   AES-GCM-256 ciphertext + authentication tag
const MAGIC = new Uint8Array([0x56, 0x45, 0x59, 0x4e, 0x01, 0x01]);
const HEADER_LEN = MAGIC.length + 1 + 16 + 12; // 35 bytes
const PBKDF2_ITERATIONS = 150_000;

export class InvalidAvenArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidAvenArchiveError';
  }
}

export class InvalidPinError extends Error {
  constructor(message = 'Incorrect 4-digit code. Unable to unlock this workspace archive.') {
    super(message);
    this.name = 'InvalidPinError';
  }
}

interface EmbeddedBackground {
  name: string;
  mimeType: string;
  base64: string;
}

interface AvenArchivePayload {
  format: 'veyn-workspace-archive';
  version: 1;
  exportedAt: string;
  excludedDirs: string[];
  reclaimedBytes: number;
  state: AvenStoreState;
  backgroundImage?: EmbeddedBackground;
}

export interface ExportArchiveResult {
  blob: Blob;
  fileName: string;
  removedDirsCount: number;
  reclaimedBytes: number;
}

export interface ImportArchiveResult {
  state: AvenStoreState;
  exportedAt: string;
  excludedDirsCount: number;
  backgroundImageFile?: File;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function compressGzip(data: Uint8Array): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes: data, compressed: false };
  }
  try {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    await writer.write(data as BufferSource);
    await writer.close();
    const compressedBuf = await new Response(cs.readable).arrayBuffer();
    return { bytes: new Uint8Array(compressedBuf), compressed: true };
  } catch {
    return { bytes: data, compressed: false };
  }
}

async function decompressGzip(data: Uint8Array, compressed: boolean): Promise<Uint8Array> {
  if (!compressed) return data;
  if (typeof DecompressionStream === 'undefined') {
    throw new InvalidAvenArchiveError('This environment cannot decompress gzip .veyn archives.');
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  await writer.write(data as BufferSource);
  await writer.close();
  const outBuf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(outBuf);
}

async function deriveAesKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(`veyn-ws-v1:${pin}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function hasAvenMagic(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < HEADER_LEN) return false;
  const view = new Uint8Array(buffer, 0, MAGIC.length);
  for (let i = 0; i < MAGIC.length; i++) {
    if (view[i] !== MAGIC[i]) return false;
  }
  return true;
}

export async function exportWorkspaceArchive(
  state: AvenStoreState,
  pin: string
): Promise<ExportArchiveResult> {
  if (!isValidPin(pin)) {
    throw new Error('Please enter a 4-digit numeric code.');
  }

  const allRemovedDirs: string[] = [];
  let totalReclaimed = 0;

  // Strip node_modules, dist, build, .next, target, etc. from every project while preserving .git
  const cleanedProjects = state.projects.map((project) => {
    const { pruned, removedDirs, reclaimedBytes } = pruneBuildArtifacts(
      project.files,
      state.settings.ignoredDirs
    );
    allRemovedDirs.push(...removedDirs);
    totalReclaimed += reclaimedBytes;
    return {
      ...project,
      files: pruned,
    };
  });

  // Optionally bundle custom background image so the look moves across PCs too
  let backgroundImage: EmbeddedBackground | undefined;
  if (state.settings.backgroundImageId) {
    const media = await getNoteMediaBlob(state.settings.backgroundImageId);
    if (media) {
      const ab = await media.blob.arrayBuffer();
      backgroundImage = {
        name: media.name,
        mimeType: media.mimeType,
        base64: bytesToBase64(new Uint8Array(ab)),
      };
    }
  }

  const payload: AvenArchivePayload = {
    format: 'veyn-workspace-archive',
    version: 1,
    exportedAt: new Date().toISOString(),
    excludedDirs: allRemovedDirs,
    reclaimedBytes: totalReclaimed,
    state: {
      ...state,
      projects: cleanedProjects,
    },
    backgroundImage,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const { bytes: packedBytes, compressed } = await compressGzip(jsonBytes);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(pin, salt);

  const ciphertextBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    packedBytes as BufferSource
  );
  const ciphertext = new Uint8Array(ciphertextBuf);

  const envelope = new Uint8Array(HEADER_LEN + ciphertext.length);
  envelope.set(MAGIC, 0);
  envelope[MAGIC.length] = compressed ? 1 : 0;
  envelope.set(salt, MAGIC.length + 1);
  envelope.set(iv, MAGIC.length + 1 + 16);
  envelope.set(ciphertext, HEADER_LEN);

  return {
    blob: new Blob([envelope], { type: 'application/octet-stream' }),
    fileName: 'Workspace.veyn',
    removedDirsCount: allRemovedDirs.length,
    reclaimedBytes: totalReclaimed,
  };
}

export async function decryptWorkspaceArchive(
  buffer: ArrayBuffer,
  pin: string
): Promise<ImportArchiveResult> {
  if (!isValidPin(pin)) {
    throw new InvalidPinError('Enter the 4-digit numeric code.');
  }
  if (!hasAvenMagic(buffer)) {
    throw new InvalidAvenArchiveError('This file is not a valid Veyn workspace archive (.veyn).');
  }

  const view = new Uint8Array(buffer);
  const flags = view[MAGIC.length];
  const compressed = (flags & 1) === 1;
  const salt = view.slice(MAGIC.length + 1, MAGIC.length + 1 + 16);
  const iv = view.slice(MAGIC.length + 1 + 16, HEADER_LEN);
  const ciphertext = view.slice(HEADER_LEN);

  const key = await deriveAesKey(pin, salt);

  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
  } catch {
    throw new InvalidPinError();
  }

  const rawJsonBytes = await decompressGzip(new Uint8Array(decryptedBuf), compressed);
  const jsonText = new TextDecoder().decode(rawJsonBytes);
  let payload: Partial<AvenArchivePayload>;
  try {
    payload = JSON.parse(jsonText) as Partial<AvenArchivePayload>;
  } catch {
    throw new InvalidAvenArchiveError('Archive contents appear corrupted.');
  }

  if (
    payload.format !== 'veyn-workspace-archive' ||
    !payload.state ||
    !Array.isArray(payload.state.projects) ||
    !payload.state.settings
  ) {
    throw new InvalidAvenArchiveError('Unexpected archive format.');
  }

  let backgroundImageFile: File | undefined;
  if (payload.backgroundImage?.base64) {
    try {
      const imgBytes = base64ToBytes(payload.backgroundImage.base64);
      backgroundImageFile = new File(
        [imgBytes as BlobPart],
        payload.backgroundImage.name || 'background.png',
        { type: payload.backgroundImage.mimeType || 'image/png' }
      );
    } catch {
      backgroundImageFile = undefined;
    }
  }

  return {
    state: payload.state,
    exportedAt: payload.exportedAt || new Date().toISOString(),
    excludedDirsCount: payload.excludedDirs?.length ?? 0,
    backgroundImageFile,
  };
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
