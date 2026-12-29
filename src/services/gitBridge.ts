import { isTauriRuntime, invokeAven } from './tauriBridge';
import type { GitChange, GitCommit, GitState } from '../types/aven';

/**
 * Typed wrappers for the Rust git commands (`commands/git.rs`), which
 * shell out to the real `git` CLI — SSH agent, GPG signing, credential
 * helpers and `.gitconfig` all behave exactly as in a terminal.
 *
 * Every command returns a fresh `GitState`-shaped payload (or a
 * `{ isRepo: false }` state when the folder isn't a repository).
 */

export interface GitStatusResult extends GitState {
  isRepo: boolean;
  ahead?: number;
  behind?: number;
}

export interface GitBranchesResult {
  isRepo: boolean;
  branches: string[];
  current: string;
}

export interface GitLogResult {
  isRepo: boolean;
  commits: GitCommit[];
}

export interface GitDiffResult {
  isRepo: boolean;
  diff: string;
  truncated: boolean;
}

export function gitSupported(): boolean {
  return isTauriRuntime();
}

export async function gitStatus(projectPath: string): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_status', { projectPath });
}

export async function gitInit(projectPath: string): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_init', { projectPath });
}

export async function gitStage(
  projectPath: string,
  paths: string[]
): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_stage', { projectPath, paths });
}

export async function gitUnstage(
  projectPath: string,
  paths: string[]
): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_unstage', { projectPath, paths });
}

export async function gitStageAll(projectPath: string): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_stage_all', { projectPath });
}

export async function gitUnstageAll(projectPath: string): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_unstage_all', { projectPath });
}

export async function gitCommit(
  projectPath: string,
  message: string
): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_commit', { projectPath, message });
}

export async function gitBranches(projectPath: string): Promise<GitBranchesResult> {
  return invokeAven<GitBranchesResult>('git_branches', { projectPath });
}

export async function gitSwitchBranch(
  projectPath: string,
  branch: string
): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_switch_branch', { projectPath, branch });
}

export async function gitCreateBranch(
  projectPath: string,
  name: string
): Promise<GitStatusResult> {
  return invokeAven<GitStatusResult>('git_create_branch', { projectPath, name });
}

export async function gitLog(
  projectPath: string,
  limit = 30
): Promise<GitLogResult> {
  return invokeAven<GitLogResult>('git_log', { projectPath, limit });
}

export async function gitDiff(
  projectPath: string,
  filePath?: string,
  commitHash?: string
): Promise<GitDiffResult> {
  return invokeAven<GitDiffResult>('git_diff', {
    projectPath,
    filePath: filePath ?? null,
    commitHash: commitHash ?? null,
  });
}

export type { GitChange, GitCommit };
