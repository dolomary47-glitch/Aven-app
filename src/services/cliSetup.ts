import { listen } from '@tauri-apps/api/event';
import { invokeAven } from './tauriBridge';
import type { GenerationLogKind } from '../types/aven';

/**
 * Real framework CLI setup execution (Tauri only). Runs scaffold/install
 * commands off the UI thread in Rust; output streams back on
 * `veyn://generation-log` and is forwarded through `onEvent`.
 */

export interface CliSetupStepArg {
  label: string;
  command: string;
}

export interface GenerationLogPayload {
  jobId: string;
  stage?: string;
  label?: string;
  percent?: number;
  command?: string;
  logLine?: string;
  logKind?: GenerationLogKind;
}

export interface CliSetupResult {
  ok: boolean;
  cancelled?: boolean;
  executedCommands: string[];
  failedCommand?: string;
  missingTool?: string;
  error?: string;
}

export async function runCliSetup(opts: {
  jobId: string;
  projectPath: string;
  steps: CliSetupStepArg[];
  signal?: AbortSignal;
  onEvent?: (ev: GenerationLogPayload) => void;
}): Promise<CliSetupResult> {
  // Subscribe BEFORE invoking so no early output is dropped.
  const unlisten = await listen<GenerationLogPayload>('veyn://generation-log', (e) => {
    if (e.payload.jobId === opts.jobId) {
      opts.onEvent?.(e.payload);
    }
  });

  const onAbort = () => {
    void invokeAven('cancel_project_setup', { jobId: opts.jobId }).catch(() => {});
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    return await invokeAven<CliSetupResult>('run_project_setup', {
      jobId: opts.jobId,
      projectPath: opts.projectPath,
      steps: opts.steps,
    });
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    unlisten();
  }
}
