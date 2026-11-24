import { Channel, invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { LiveRun } from '@core/actions/run'

export interface RunSpec {
  runId: string
  command: string
  /** The repo's checkout. Rust checks it's a folder. */
  cwd: string
  /** Over the user's terminal environment. */
  env: Record<string, string>
  cols: number
  rows: number
}

export interface RunEnded {
  runId: string
  exitCode: number | null
  signal: string | null
}

export const runStart = (spec: RunSpec): Promise<void> => invoke('run_start', { spec })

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

/** Deletes the logs of every run not in `keep`. */
export const runsPrune = (keep: string[]): Promise<void> => invoke('runs_prune', { keep })

/** For every run, whether or not a terminal ever showed it. */
export const onRunEnded = (handler: (ended: RunEnded) => void): Promise<UnlistenFn> =>
  listen<RunEnded>('run-ended', event => handler(event.payload))

/** Stops every run, then exits. For after the person confirmed quitting. */
export const appQuit = (): Promise<void> => invoke('app_quit')

/** Stops every run, then starts the app again. For once an update is installed. */
export const appRestart = (): Promise<void> => invoke('app_restart')

/** Quitting with runs going asks first. The payload is how many are running. */
export const onQuitRequested = (handler: (running: number) => void): Promise<UnlistenFn> =>
  listen<number>('quit-requested', event => handler(event.payload))
