import type { GitHubAdapter } from '@adapters/github/adapter'
import type { SqliteStore } from '@adapters/store/sqliteStore'
import type { SyncEngine } from '@core/sync/engine'

// Made by `start()`, which is the only one to set them.
let host: GitHubAdapter
let store: SqliteStore
let engine: SyncEngine

const readyCallbacks: (() => void | Promise<void>)[] = []
let ready = false

export function setServices(made: { host: GitHubAdapter; store: SqliteStore; engine: SyncEngine }) {
  ;({ host, store, engine } = made)
}

/** For the composables built on top of the workspace. */
export const services = () => ({ host, store, engine })

/**
 * Lets other composables load their state once the services exist, or at once if they do.
 * A failure after startup has no list to join, so it's logged.
 */
export function whenReady(callback: () => void | Promise<void>) {
  if (ready) void runLogging(callback)
  else readyCallbacks.push(callback)
}

async function runLogging(callback: () => void | Promise<void>) {
  try {
    await callback()
  } catch (e) {
    console.error('A feature failed to start', e)
  }
}

/**
 * One at a time, in the order they were asked for. Later ones run at once. A failing one
 * doesn't stop the rest, and its error is returned for the app to report.
 */
export async function runReadyCallbacks(): Promise<unknown[]> {
  const failures: unknown[] = []
  // Taken off as they run, so running again never repeats one.
  for (let callback = readyCallbacks.shift(); callback; callback = readyCallbacks.shift()) {
    try {
      await callback()
    } catch (e) {
      failures.push(e)
    }
  }
  ready = true
  return failures
}
