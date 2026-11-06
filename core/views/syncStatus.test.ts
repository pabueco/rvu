import { describe, expect, it } from 'vitest'
import { rateLimitRows, repoSyncRow, syncStatusText, type SyncStatusInput } from './syncStatus'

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

describe('rateLimitRows', () => {
  it('names the resources and puts the most used first', () => {
    const rows = rateLimitRows({
      core: { limit: 5000, remaining: 4000, resetAt: NOW + 30 * 60_000 },
      graphql: { limit: 5000, remaining: 400, resetAt: NOW + 90_000 },
      code_search: { limit: 10, remaining: 10, resetAt: NOW },
    }, NOW)
    expect(rows).toEqual([
      { label: 'GraphQL', used: 4600, limit: 5000, ratio: 0.92, low: true, resetsIn: '1m' },
      { label: 'REST', used: 1000, limit: 5000, ratio: 0.2, low: false, resetsIn: '30m' },
      { label: 'code_search', used: 0, limit: 10, ratio: 0, low: false, resetsIn: '0s' },
    ])
  })
})

describe('repoSyncRow', () => {
  it('says when it synced and when it checks next', () => {
    expect(repoSyncRow('o/r', { ...state({ lastSyncedAt: NOW - 120_000 }), nextSyncAt: NOW + 40_000 }, 3, NOW))
      .toEqual({ repo: 'o/r', openPrs: 3, synced: '2m ago', next: 'in 40s', error: null })
  })

  it('has no next check while syncing, and no sync before the first', () => {
    expect(repoSyncRow('o/r', { ...state({ syncing: true, lastSyncedAt: null, error: 'x' }), nextSyncAt: NOW }, 0, NOW))
      .toEqual({ repo: 'o/r', openPrs: 0, synced: 'never', next: null, error: 'x' })
  })
})
