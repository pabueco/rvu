export interface SyncStatusInput {
  syncing: boolean
  pending: number
  lastSyncedAt: number | null
  offline: boolean
  error: string | null
}

/** One line on where syncing stands across all repos, or null with nothing to say yet. */
export function syncStatusText(states: SyncStatusInput[], reloading: boolean, now: number): string | null {
  if (!states.length) return null
  if (reloading) return 'Reloading…'
  if (states.some(s => s.offline)) return 'Offline, showing saved data'
  const failed = states.find(s => s.error)
  if (failed) return `Sync problem: ${failed.error}`
  const pending = states.reduce((n, s) => n + s.pending, 0)
  if (pending) return `Fetching threads, ${pending} PRs left`
  if (states.some(s => s.syncing && s.lastSyncedAt === null)) return 'Fetching PRs…'
  const last = Math.max(...states.map(s => s.lastSyncedAt ?? 0))
  if (!last) return null
  const seconds = Math.max(0, Math.round((now - last) / 1000))
  return seconds < 60 ? 'Up to date' : `Updated ${Math.round(seconds / 60)} min ago`
}
