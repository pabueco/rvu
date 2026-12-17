import { describe, expect, it } from 'vitest'
import {
  folderName,
  hasAllPushed,
  prOf,
  worktreeOf,
  worktreesOf,
  worktreeSync,
  type LocalWorktree,
  type Worktree,
} from './worktrees'
import type { PullRequest } from './types'

const MAIN = 'a'.repeat(40)
const FEAT = 'b'.repeat(40)

const tree = (path: string, branch: string | null, head: string, isMain = false): Worktree => ({
  path,
  branch,
  head,
  isMain,
})
const worktrees = [tree('/w/code', 'main', MAIN, true), tree('/w/detached', null, FEAT), tree('/w/site3', 'feat', FEAT)]

const pr = (extra: Partial<PullRequest> = {}) =>
  ({
    headRef: 'feat',
    headOid: FEAT,
    isCrossRepository: false,
    status: 'open',
    updatedAt: '2026-11-01T00:00:00Z',
    ...extra,
  }) as PullRequest

describe('worktreeOf', () => {
  it('finds the worktree on the PR’s branch before a detached one at its head', () => {
    expect(worktreeOf(worktrees, pr())?.path).toBe('/w/site3')
  })

  it('otherwise takes a detached worktree at the head', () => {
    expect(worktreeOf(worktrees, pr({ headRef: 'elsewhere' }))?.path).toBe('/w/detached')
  })

  it('finds nothing for a PR checked out nowhere', () => {
    expect(worktreeOf(worktrees, pr({ headRef: 'elsewhere', headOid: 'c'.repeat(40) }))).toBeNull()
  })

  it('doesn’t take a fork’s branch for this repo’s branch of the same name', () => {
    expect(worktreeOf(worktrees, pr({ headRef: 'main', headOid: 'c'.repeat(40), isCrossRepository: true }))).toBeNull()
  })

  it('finds a fork’s PR at its head, on whatever branch it was checked out as', () => {
    expect(worktreeOf(worktrees, pr({ headRef: 'patch-1', isCrossRepository: true }))?.path).toBe('/w/site3')
  })
})

describe('worktreesOf', () => {
  it('finds every folder the PR is in, the ones on its branch first', () => {
    expect(worktreesOf(worktrees, pr()).map(({ path }) => path)).toEqual(['/w/site3', '/w/detached'])
  })
})

describe('prOf', () => {
  it('takes the open PR on the branch over an older closed one', () => {
    const closed = pr({ status: 'closed', updatedAt: '2026-11-20T00:00:00Z' })
    const open = pr({ updatedAt: '2026-10-01T00:00:00Z' })
    expect(prOf(worktrees[2]!, [closed, open])).toBe(open)
  })

  it('takes the newest of closed ones', () => {
    const older = pr({ status: 'closed', updatedAt: '2026-10-01T00:00:00Z' })
    const newer = pr({ status: 'closed', updatedAt: '2026-11-01T00:00:00Z' })
    expect(prOf(worktrees[2]!, [older, newer])).toBe(newer)
  })

  it('finds a PR for a detached worktree by its head', () => {
    expect(prOf(worktrees[1]!, [pr({ headRef: 'other' })])?.headRef).toBe('other')
    expect(prOf(worktrees[1]!, [pr({ headOid: MAIN })])).toBeNull()
  })
})

describe('worktreeSync', () => {
  const local = (head: string, counts: LocalWorktree['counts']): LocalWorktree => ({
    ...tree('/w/site3', 'feat', head),
    repo: 'o/r',
    changes: 0,
    counts,
    lastCommitAt: null,
  })

  it('matches when HEAD is the PR’s head', () => {
    expect(worktreeSync(local(FEAT, null), pr())).toEqual({ kind: 'in_sync' })
  })

  it('counts against the PR’s head', () => {
    expect(worktreeSync(local(MAIN, { ahead: 1, behind: 2 }), pr())).toEqual({ kind: 'diverged' })
    expect(worktreeSync(local(MAIN, null), pr())).toEqual({ kind: 'unknown' })
  })

  it('has everything pushed at the PR’s head or ahead of it, and not when that can’t be told', () => {
    expect(hasAllPushed(local(FEAT, null), pr())).toBe(true)
    expect(hasAllPushed(local(MAIN, { ahead: 1, behind: 0 }), pr())).toBe(true)
    expect(hasAllPushed(local(MAIN, { ahead: 0, behind: 2 }), pr())).toBe(false)
    expect(hasAllPushed(local(MAIN, { ahead: 1, behind: 2 }), pr())).toBe(false)
    expect(hasAllPushed(local(MAIN, null), pr())).toBe(false)
  })
})

describe('folderName', () => {
  it('is the last part of the path', () => {
    expect(folderName('/w/acme/site3/')).toBe('site3')
  })
})
