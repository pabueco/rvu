import type { SyncStage } from '@core/sync/engine'
import type { RepoSyncState } from '~/composables/workspace/state'

const idle: RepoSyncState = {
  syncing: false,
  pending: 0,
  lastSyncedAt: null,
  error: null,
  offline: false,
  nextSyncAt: null,
  progress: null,
}

export const synced = (minutes = 2): RepoSyncState => ({
  ...idle,
  lastSyncedAt: Date.now() - minutes * 60_000,
  nextSyncAt: Date.now() + 60_000,
})

/** An initial sync partway through `stage`, with `done` of `total` PRs handled. */
export const firstSync = (repo: string, stage: SyncStage, done: number, total: number | null): RepoSyncState => ({
  ...idle,
  syncing: stage !== 'done',
  lastSyncedAt: stage === 'done' ? Date.now() : null,
  progress: { repo, stage, done, total },
})

export const syncFailed = (message: string): RepoSyncState => ({
  ...synced(14),
  error: message,
})

export const offline = (): RepoSyncState => ({ ...synced(25), offline: true })
