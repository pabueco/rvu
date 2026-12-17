import { describe, expect, it } from 'vitest'
import {
  changesNote,
  commitsMark,
  contentFor,
  localMark,
  syncSummary,
  versionNote,
  worktreeSyncNote,
} from './localSync'

describe('commitsMark', () => {
  it('marks the commits only one side has', () => {
    expect(commitsMark({ ahead: 1, behind: 42 }, { kind: 'diverged' })).toBe('↑1 ↓42')
    expect(commitsMark({ ahead: 0, behind: 3 }, { kind: 'behind', commits: 3 })).toBe('↓3')
  })

  it('marks nothing when they match or can’t be counted', () => {
    expect(commitsMark({ ahead: 0, behind: 0 }, { kind: 'in_sync' })).toBeNull()
    expect(commitsMark(null, { kind: 'unknown' })).toBeNull()
  })
})

describe('changesNote', () => {
  it('counts what isn’t committed', () => {
    expect(changesNote(0)).toBe('No uncommitted changes')
    expect(changesNote(15)).toBe('15 changes not committed')
  })

  it('says nothing when git couldn’t tell', () => {
    expect(changesNote(null)).toBeNull()
  })
})

describe('worktreeSyncNote', () => {
  it('says how local stands, then what isn’t committed', () => {
    expect(worktreeSyncNote({ kind: 'diverged' }, 3)).toBe('Local and remote have diverged\n3 changes not committed')
    expect(worktreeSyncNote({ kind: 'in_sync' }, 0)).toBe('Local is on the remote commit\nNo uncommitted changes')
  })

  it('says it can’t count when the remote commit isn’t here', () => {
    expect(worktreeSyncNote({ kind: 'unknown' }, 0)).toBe('Local isn’t on the remote commit\nNo uncommitted changes')
  })

  it('leaves out the changes when git couldn’t tell', () => {
    expect(worktreeSyncNote({ kind: 'ahead', commits: 2 }, null)).toBe('Local is 2 commits ahead of remote')
  })
})

describe('versionNote', () => {
  it('says which version of the PR a folder has', () => {
    expect(versionNote({ kind: 'in_sync' })).toBe('newest commit')
    expect(versionNote({ kind: 'ahead', commits: 1 })).toBe('1 commit ahead')
    expect(versionNote({ kind: 'behind', commits: 2 })).toBe('2 commits behind')
    expect(versionNote({ kind: 'diverged' })).toBe('diverged from what’s pushed')
    expect(versionNote({ kind: 'unknown' })).toBe('not at the newest commit')
  })
})

describe('syncSummary', () => {
  it('leads with how the commits stand', () => {
    expect(syncSummary({ kind: 'behind', commits: 1 }, null)).toBe('Local is 1 commit behind remote')
    expect(syncSummary({ kind: 'ahead', commits: 2 }, null)).toBe('Local is 2 commits ahead of remote')
    expect(syncSummary({ kind: 'diverged' }, null)).toBe('Local and remote have diverged')
    expect(syncSummary({ kind: 'unknown' }, null)).toBe('Local isn’t on the remote commit')
  })

  it('adds whether the changes differ', () => {
    expect(syncSummary({ kind: 'diverged' }, { kind: 'same' })).toBe('Local and remote have diverged · same changes')
    expect(syncSummary({ kind: 'diverged' }, { kind: 'differs', files: 1 })).toBe(
      'Local and remote have diverged · 1 file differs',
    )
    expect(syncSummary({ kind: 'ahead', commits: 2 }, { kind: 'differs', files: 3 })).toBe(
      'Local is 2 commits ahead of remote · 3 files differ',
    )
    expect(syncSummary({ kind: 'unknown' }, { kind: 'same' })).toBe('Local isn’t on the remote commit · same changes')
    expect(syncSummary({ kind: 'behind', commits: 1 }, { kind: 'checking' })).toBe(
      'Local is 1 commit behind remote · checking files…',
    )
  })

  it('needs no qualifier on the remote commit', () => {
    expect(syncSummary({ kind: 'in_sync' }, { kind: 'same' })).toBe('Local is on the remote commit')
  })
})

describe('contentFor', () => {
  const same = { kind: 'same' } as const

  it('takes a check made at the same tip', () => {
    expect(contentFor('tip', { tip: 'tip', content: same }, null, 'pr')).toEqual(same)
  })

  it('knows nothing from a check made at another tip', () => {
    expect(contentFor('new', { tip: 'old', content: same }, null, 'pr')).toBeNull()
    expect(contentFor('new', { tip: 'old', content: same }, 'pr', 'pr')).toEqual({ kind: 'checking' })
  })

  it('is checking only while a check runs for this PR', () => {
    expect(contentFor('tip', null, 'pr', 'pr')).toEqual({ kind: 'checking' })
    expect(contentFor('tip', null, 'other', 'pr')).toBeNull()
  })
})

describe('localMark', () => {
  it('marks the commits local is ahead, behind or both', () => {
    expect(localMark({ kind: 'ahead', commits: 2 }, { ahead: 2, behind: 0 })).toBe('↑2')
    expect(localMark({ kind: 'behind', commits: 1 }, { ahead: 0, behind: 1 })).toBe('↓1')
    expect(localMark({ kind: 'diverged' }, { ahead: 1, behind: 2 })).toBe('↑1 ↓2')
  })

  it('marks nothing in sync or uncounted', () => {
    expect(localMark({ kind: 'in_sync' }, { ahead: 0, behind: 0 })).toBeNull()
    expect(localMark({ kind: 'unknown' }, null)).toBeNull()
  })
})
