import { describe, expect, it } from 'vitest'
import { syncStatusText, type SyncStatusInput } from './syncStatus'

const NOW = 1_000_000
const state = (extra: Partial<SyncStatusInput> = {}): SyncStatusInput => ({
  syncing: false, pending: 0, lastSyncedAt: NOW, offline: false, error: null, ...extra,
})

describe('syncStatusText', () => {
  it('has nothing to say without repos, or before a first sync', () => {
    expect(syncStatusText([], false, NOW)).toBeNull()
    expect(syncStatusText([state({ lastSyncedAt: null })], false, NOW)).toBeNull()
  })

  it('goes by the most recent sync', () => {
    expect(syncStatusText([state({ lastSyncedAt: NOW - 30_000 })], false, NOW)).toBe('Up to date')
    expect(syncStatusText([state({ lastSyncedAt: NOW - 300_000 }), state({ lastSyncedAt: NOW - 120_000 })], false, NOW))
      .toBe('Updated 2 min ago')
  })

  it('puts what\'s wrong or underway ahead of the time', () => {
    expect(syncStatusText([state()], true, NOW)).toBe('Reloading…')
    expect(syncStatusText([state({ offline: true, error: 'x' })], false, NOW)).toBe('Offline, showing saved data')
    expect(syncStatusText([state(), state({ error: 'rate limited' })], false, NOW)).toBe('Sync problem: rate limited')
    expect(syncStatusText([state({ pending: 2 }), state({ pending: 3 })], false, NOW)).toBe('Fetching threads, 5 PRs left')
    expect(syncStatusText([state({ syncing: true, lastSyncedAt: null })], false, NOW)).toBe('Fetching PRs…')
  })
})
