import { describe, expect, it } from 'vitest'
import { changesNote, syncLead } from './localSync'

describe('syncLead', () => {
  it('says how the local branch stands against the remote', () => {
    expect(syncLead({ kind: 'behind', commits: 1 })).toBe('Local is 1 commit behind remote')
    expect(syncLead({ kind: 'ahead', commits: 2 })).toBe('Local is 2 commits ahead of remote')
    expect(syncLead({ kind: 'diverged' })).toBe('Local and remote have diverged')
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
