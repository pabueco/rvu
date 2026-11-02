import type { PullRequest } from '../domain/types'

export interface IndexDiff {
  added: PullRequest[]
  /** Listed PRs whose `updatedAt` moved. Includes every entry of `pushed`. */
  updated: PullRequest[]
  /** Updated PRs whose head commit moved. */
  pushed: PullRequest[]
  /** Cached open PRs that have left the open list. */
  gone: string[]
}

export interface DiffInput {
  cached: PullRequest[]
  listed: PullRequest[]
  /** True when `listed` covers every open PR, not just the newest pages. */
  complete: boolean
}

/**
 * The list is sorted by `updatedAt`, newest first, so every open PR updated at
 * or after the oldest listed entry has to be in the list. A cached PR in that
 * window that's missing has left the open list, even on a partial walk.
 * Closing bumps `updatedAt`, so PRs older than the window are only caught by
 * the periodic full walk.
 */
export function diffIndex({ cached, listed, complete }: DiffInput): IndexDiff {
  const cachedOpen = new Map(cached.filter(p => p.status === 'open').map(p => [p.key, p]))
  const known = new Map(cached.map(p => [p.key, p]))
  const listedKeys = new Set(listed.map(p => p.key))

  const added: PullRequest[] = []
  const updated: PullRequest[] = []
  const pushed: PullRequest[] = []

  for (const pr of listed) {
    const prior = known.get(pr.key)
    if (!prior) {
      added.push(pr)
      continue
    }
    if (prior.status !== 'open' || prior.updatedAt !== pr.updatedAt || prior.headOid !== pr.headOid) {
      updated.push(pr)
      if (prior.headOid !== pr.headOid) pushed.push(pr)
    }
  }

  const windowStart = listed.reduce<string | null>(
    (oldest, p) => (oldest === null || p.updatedAt < oldest ? p.updatedAt : oldest),
    null,
  )
  const gone: string[] = []
  for (const [key, pr] of cachedOpen) {
    if (listedKeys.has(key)) continue
    if (complete || (windowStart !== null && pr.updatedAt >= windowStart)) gone.push(key)
  }

  return { added, updated, pushed, gone }
}
