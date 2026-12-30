import { isTauriRuntime, invokeAven } from './tauriBridge';

/**
 * Typed wrappers for the Rust PTY commands (`commands/terminal.rs`).
 * Output arrives on the `veyn://pty-out` event as
 * `{ sessionId, data }` where `data` is base64-encoded bytes — decode
 * with `decodePtyChunk` before handing to xterm.
 */

export interface PtyOutPayload {
  sessionId: string;
  data: string; // base64
}

export function ptySupported(): boolean {
  return isTauriRuntime();
}

export async function ptySpawn(
  sessionId: string,
  cwd: string,
  shell: string | null,
  cols: number,
  rows: number,
  resume = false
): Promise<void> {
  await invokeAven('pty_spawn', {
    sessionId,
    cwd,
    shell,
    cols,
    rows,
    resume,
  });
}

export async function ptyWrite(sessionId: string, data: string): Promise<void> {
  await invokeAven('pty_write', { sessionId, data });
}

export async function ptyResize(
  sessionId: string,
  cols: number,
  rows: number
): Promise<void> {
  await invokeAven('pty_resize', { sessionId, cols, rows });
}

export async function ptyClose(sessionId: string): Promise<void> {
  await invokeAven('pty_close', { sessionId });
}

/** Decode a base64 PTY chunk into bytes for `terminal.write()`. */
export function decodePtyChunk(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
