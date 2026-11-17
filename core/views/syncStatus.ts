import { shortDuration } from '../domain/preview'
import { LOW_BUDGET_RATIO } from '../sync/schedule'

export interface SyncStatusInput {
  syncing: boolean
  pending: number
  lastSyncedAt: number | null
  offline: boolean
  error: string | null
}

/** What's being read again on request: every repo, or one PR, by its number. */
export type Reloading = 'everything' | { prNumber: number } | null

/** One line on where syncing stands across all repos, or null with nothing to say yet. */
export function syncStatusText(states: SyncStatusInput[], reloading: Reloading, now: number): string | null {
  if (!states.length) return null
  if (reloading === 'everything') return 'Reloading…'
  if (reloading) return `Refreshing #${reloading.prNumber}…`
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

export interface RateBudgetInput {
  remaining: number
  limit: number
  resetAt: number
}

export interface RateLimitRow {
  label: string
  used: number
  limit: number
  /** Share used, from 0 to 1. */
  ratio: number
  /** Low enough that syncing slows down. */
  low: boolean
  resetsIn: string
}

const RESOURCE_LABELS: Record<string, string> = { graphql: 'GraphQL', core: 'REST', search: 'Search' }

/** GitHub's rate limits by resource, the most used first. */
export function rateLimitRows(budgets: Record<string, RateBudgetInput>, now: number): RateLimitRow[] {
  return Object.entries(budgets)
    .map(([resource, { remaining, limit, resetAt }]) => ({
      label: RESOURCE_LABELS[resource] ?? resource,
      used: limit - remaining,
      limit,
      ratio: (limit - remaining) / limit,
      low: remaining < limit * LOW_BUDGET_RATIO,
      resetsIn: shortDuration(resetAt - now),
    }))
    .sort((a, b) => b.ratio - a.ratio)
}

export interface RepoSyncRow {
  repo: string
  openPrs: number
  /** "2m ago", or "never". */
  synced: string
  /** "in 40s", or null while a sync runs or before one is planned. */
  next: string | null
  error: string | null
}

export function repoSyncRow(
  repo: string,
  state: SyncStatusInput & { nextSyncAt: number | null },
  openPrs: number,
  now: number,
): RepoSyncRow {
  return {
    repo,
    openPrs,
    synced: state.lastSyncedAt === null ? 'never' : `${shortDuration(now - state.lastSyncedAt)} ago`,
    next: state.syncing || state.nextSyncAt === null ? null : `in ${shortDuration(state.nextSyncAt - now)}`,
    error: state.error,
  }
}
