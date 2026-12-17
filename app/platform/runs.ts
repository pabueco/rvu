import { Channel, invoke } from '@tauri-apps/api/core'
import type { LiveRun } from '@core/actions/run'
import { listenTo } from './tauri'

export interface RunSpec {
  runId: string
  command: string
  /** Where it runs. Rust checks it's a folder. */
  cwd: string
  /** Over the user's terminal environment. */
  env: Record<string, string>
  cols: number
  rows: number
}

/** A run without a terminal. */
export interface PipedSpec {
  runId: string
  command: string
  /** Where it runs. Rust checks it's a folder. */
  cwd: string
  /** Over the user's terminal environment. */
  env: Record<string, string>
  /** Written once, then closed: the prompt. */
  stdin: string
}

export interface RunEnded {
  runId: string
  exitCode: number | null
  signal: string | null
}

export interface RunStateCode {
  runId: string
  /** What's after `7501;` in the program's code: `state=working:app=…`. */
  code: string
}

export const runStart = (spec: RunSpec): Promise<void> => invoke('run_start', { spec })

export const runStartPiped = (spec: PipedSpec): Promise<void> => invoke('run_start_piped', { spec })

/**
 * Sends what the run has printed so far, then each new chunk. Chunks are raw bytes,
 * and one can end partway through a character, so they go to the terminal as they are.
 */
export function runAttach(runId: string, onOutput: (bytes: Uint8Array) => void): Promise<void> {
  const channel = new Channel<ArrayBuffer>()
  channel.onmessage = buffer => onOutput(new Uint8Array(buffer))
  return invoke('run_attach', { runId, channel })
}

export const runInput = (runId: string, data: string): Promise<void> => invoke('run_input', { runId, data })

export const runResize = (runId: string, cols: number, rows: number): Promise<void> =>
  invoke('run_resize', { runId, cols, rows })

/** Resolves once the run has stopped, or was killed after a few seconds. */
export const runCancel = (runId: string): Promise<void> => invoke('run_cancel', { runId })

/** What Rust knows about the runs it started in this session. */
export const runsList = (): Promise<LiveRun[]> => invoke('runs_list')

/** The last part of what the run printed, decoded with replacement characters. */
export const runOutput = (runId: string): Promise<string> => invoke('run_output', { runId })

/** Writes the files into the run's folder, and gives the folder's path. */
export const runDirWrite = (runId: string, files: Record<string, string>): Promise<string> =>
  invoke('run_dir_write', { runId, files })

/** Forgets finished runs and deletes logs and folders, except of the runs in `keep`. */
export const runsPrune = (keep: string[]): Promise<void> => invoke('runs_prune', { keep })

/** For every run, whether or not a terminal ever showed it. */
export const onRunEnded = (handler: (ended: RunEnded) => void): Promise<() => void> =>
  listenTo<RunEnded>('run-ended', handler)

/** Each state code a program prints, in order. */
export const onRunState = (handler: (state: RunStateCode) => void): Promise<() => void> =>
  listenTo<RunStateCode>('run-state', handler)
