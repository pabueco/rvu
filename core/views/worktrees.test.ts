import { describe, expect, it } from 'vitest'
import type { PullRequest } from '../domain/types'
import type { LocalWorktree } from '../domain/worktrees'
import { branchesToLookUp, isFree, prsToRecheck, worktreeGroups } from './worktrees'

const HEAD = 'a'.repeat(40)

const tree = (name: string, extra: Partial<LocalWorktree> = {}): LocalWorktree => ({
  path: `/w/${name}`,
  branch: name,
  head: HEAD,
  isMain: false,
  repo: 'o/r',
  changes: 0,
  counts: null,
  lastCommitAt: '2026-11-01T10:00:00+01:00',
  ...extra,
})

const pr = (headRef: string, extra: Partial<PullRequest> = {}) =>
  ({
    key: `o/r#${headRef}`,
    repo: 'o/r',
    headRef,
    headOid: HEAD,
    isCrossRepository: false,
    status: 'open',
    updatedAt: '2026-11-01T00:00:00Z',
    ...extra,
  }) as PullRequest

describe('prsToRecheck', () => {
  const closed = (headRef: string, extra: Partial<PullRequest> = {}) =>
    pr(headRef, { status: 'closed', closedAt: null, ...extra })
  const never = () => false

  it('rechecks a cached PR that closed without saying when, by repo', () => {
    const rows = [
      { pr: closed('a'), cached: true },
      { pr: closed('b', { key: 'x/y#b', repo: 'x/y' }), cached: true },
      { pr: closed('c'), cached: true },
    ]
    expect(prsToRecheck(rows, never)).toEqual(
      new Map([
        ['o/r', ['o/r#a', 'o/r#c']],
        ['x/y', ['x/y#b']],
      ]),
    )
  })

  it('leaves out PRs known to have closed, open ones, ones only looked up, and rows without one', () => {
    const rows = [
      { pr: closed('a', { closedAt: '2026-11-02T00:00:00Z', merged: true }), cached: true },
      { pr: pr('b'), cached: true },
      { pr: closed('c'), cached: false },
      { pr: null, cached: false },
    ]
    expect(prsToRecheck(rows, never)).toEqual(new Map())
  })

  it('leaves out PRs already asked about', () => {
    expect(prsToRecheck([{ pr: closed('a'), cached: true }], key => key === 'o/r#a')).toEqual(new Map())
  })
})

describe('isFree', () => {
  const merged = pr('feat', { status: 'closed', merged: true })

  it('offers a clean worktree whose PR is done', () => {
    expect(isFree({ worktree: tree('feat'), pr: merged })).toBe(true)
  })

  it('keeps one with changes, an open PR or no PR', () => {
    expect(isFree({ worktree: tree('feat', { changes: 2 }), pr: merged })).toBe(false)
    expect(isFree({ worktree: tree('feat', { changes: null }), pr: merged })).toBe(false)
    expect(isFree({ worktree: tree('feat'), pr: pr('feat') })).toBe(false)
    expect(isFree({ worktree: tree('feat'), pr: null })).toBe(false)
  })

  it('keeps one with commits made since the PR closed', () => {
    const later = tree('feat', { head: 'b'.repeat(40), lastCommitAt: '2026-11-20T10:00:00+01:00' })
    expect(isFree({ worktree: later, pr: merged })).toBe(false)
    const earlier = tree('feat', { head: 'b'.repeat(40), lastCommitAt: '2026-10-20T10:00:00+01:00' })
    expect(isFree({ worktree: earlier, pr: merged })).toBe(true)
  })

  it('goes by when the PR closed, not by a comment on it since', () => {
    const commented = pr('feat', {
      status: 'closed',
      merged: true,
      closedAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-30T00:00:00Z',
    })
    const sinceClosing = tree('feat', { head: 'b'.repeat(40), lastCommitAt: '2026-11-20T10:00:00+01:00' })
    expect(isFree({ worktree: sinceClosing, pr: commented })).toBe(false)
  })

  it('never offers the repo’s own checkout, or a detached worktree', () => {
    expect(isFree({ worktree: tree('feat', { isMain: true }), pr: merged })).toBe(false)
    expect(isFree({ worktree: tree('feat', { branch: null }), pr: merged })).toBe(false)
  })
})

describe('worktreeGroups', () => {
  it('puts the repo’s checkout first, then the most recently committed to', () => {
    const worktrees = [
      tree('old', { lastCommitAt: '2026-09-01T00:00:00Z' }),
      tree('main', { isMain: true, lastCommitAt: '2026-08-01T00:00:00Z' }),
      tree('new', { lastCommitAt: '2026-11-20T00:00:00Z' }),
      tree('empty', { lastCommitAt: null }),
    ]
    const [inUse] = worktreeGroups(worktrees, [], [])
    expect(inUse!.rows.map(row => row.key)).toEqual(['/w/main', '/w/new', '/w/old', '/w/empty'])
  })

  it('compares commit times across time zones', () => {
    // 17:00 UTC, written in California, is later than 09:00 UTC written in Berlin.
    const worktrees = [
      tree('berlin', { lastCommitAt: '2026-11-20T10:00:00+01:00' }),
      tree('sf', { lastCommitAt: '2026-11-20T09:00:00-08:00' }),
    ]
    const [inUse] = worktreeGroups(worktrees, [], [])
    expect(inUse!.rows.map(row => row.key)).toEqual(['/w/sf', '/w/berlin'])
  })

  it('takes the app’s PR before one looked up, and says which it is', () => {
    const groups = worktreeGroups(
      [tree('cached'), tree('found'), tree('none')],
      [pr('cached')],
      [pr('found', { status: 'closed' }), pr('cached', { status: 'closed', key: 'o/r#old' })],
    )
    const rows = groups.flatMap(group => group.rows.map(row => [group.id, row.key, row.pr?.key ?? null, row.cached]))
    expect(rows).toEqual([
      ['in_use', '/w/cached', 'o/r#cached', true],
      ['in_use', '/w/none', null, false],
      ['free', '/w/found', 'o/r#found', false],
    ])
  })

  it('doesn’t take another repo’s PR for a branch of the same name', () => {
    const [group] = worktreeGroups([tree('feat')], [pr('feat', { repo: 'o/other' })], [])
    expect(group!.rows[0]!.pr).toBeNull()
  })
})

describe('branchesToLookUp', () => {
  it('asks about linked worktrees whose branch the app has no PR for', () => {
    const worktrees = [
      tree('main', { isMain: true }),
      tree('known'),
      tree('unknown'),
      tree('detached', { branch: null }),
    ]
    expect(branchesToLookUp(worktrees, [pr('known', { status: 'closed' })])).toEqual(['unknown'])
  })
})
