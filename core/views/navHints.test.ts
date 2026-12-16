import { describe, expect, it } from 'vitest'
import { navHints } from './navHints'

describe('navHints', () => {
  it('says nothing when there is nothing to count', () => {
    expect(navHints.overview(0)).toBeUndefined()
    expect(navHints.inbox(0)).toBeUndefined()
    expect(navHints.waiting(0, 0)).toBeUndefined()
    expect(navHints.drafts(0, 0)).toBeUndefined()
    expect(navHints.documents(0)).toBeUndefined()
    expect(navHints.actions(0)).toBeUndefined()
    expect(navHints.worktrees(0, 0)).toBeUndefined()
  })

  it('names what each number counts', () => {
    expect(navHints.overview(11)).toBe('11 PRs and stacks are your move')
    expect(navHints.overview(1)).toBe('1 PR or stack is your move')
    expect(navHints.inbox(29)).toBe('29 threads need you')
    expect(navHints.inbox(1)).toBe('1 thread needs you')
    expect(navHints.documents(2)).toBe('2 documents changed since you sent')
    expect(navHints.documents(1)).toBe('1 document changed since you sent')
    expect(navHints.actions(2)).toBe('2 runs going')
    expect(navHints.actions(1)).toBe('1 run going')
  })

  it('gives the total beside the number shown', () => {
    expect(navHints.waiting(26, 0)).toBe('26 threads waiting on others')
    expect(navHints.waiting(26, 4)).toBe('26 threads waiting on others, 4 for two days or more')
    expect(navHints.drafts(3, 0)).toBe('3 drafts')
    expect(navHints.drafts(3, 2)).toBe('3 drafts, 2 to send after your next push')
    expect(navHints.worktrees(6, 0)).toBe('6 worktrees')
    expect(navHints.worktrees(6, 2)).toBe('6 worktrees, 2 free to reuse')
  })
})
