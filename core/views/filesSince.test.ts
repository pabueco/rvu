import { describe, expect, it } from 'vitest'
import { GONE_NOTE, type ChangesSince } from './changesSince'
import { sinceStatus } from './filesSince'
import { UNKNOWN_PARENT } from './threadChanges'

const changes = {} as ChangesSince

describe('sinceStatus', () => {
  it('counts the pushes once the changes are in', () => {
    expect(sinceStatus({ kind: 'ready', changes }, false, 2)).toEqual({ text: '2 pushes', tip: null })
    expect(sinceStatus({ kind: 'ready', changes }, false, 1)).toEqual({ text: '1 push', tip: null })
  })

  it('counts the pushes on All changes, which compares nothing', () => {
    expect(sinceStatus(null, false, 3)).toEqual({ text: '3 pushes', tip: null })
  })

  it('says it is comparing while the answer is out', () => {
    expect(sinceStatus({ kind: 'loading' }, false, 2)).toEqual({ text: 'Comparing…', tip: null })
  })

  it('says it couldn’t compare, with the reason as its tip', () => {
    expect(sinceStatus({ kind: 'failed', reason: 'git broke' }, false, 2)).toEqual({
      text: 'Couldn’t compare',
      tip: 'git broke',
    })
  })

  it('says it can’t tell what changed on an unknown parent', () => {
    expect(sinceStatus({ kind: 'unknown_parent' }, false, 2)).toEqual({
      text: 'Can’t tell what changed',
      tip: UNKNOWN_PARENT,
    })
  })

  it('says the earlier version is gone once the starting point fell back', () => {
    expect(sinceStatus(null, true, 4)).toEqual({ text: 'Earlier version gone', tip: GONE_NOTE })
  })
})
