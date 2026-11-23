import { describe, expect, it } from 'vitest'
import { changesNote, commitsMark, syncLead } from './localSync'

describe('syncLead', () => {
  it('says how the local branch stands against the remote', () => {
    expect(syncLead({ kind: 'behind', commits: 1 })).toBe('Local is 1 commit behind remote')
    expect(syncLead({ kind: 'ahead', commits: 2 })).toBe('Local is 2 commits ahead of remote')
    expect(syncLead({ kind: 'diverged' })).toBe('Local and remote have diverged')
  })
})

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
