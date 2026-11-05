import { describe, expect, it } from 'vitest'
import type { PrRole } from '../domain/roles'
import { filterByRole, folderEmptyMessage, matchesRole, roleCounts } from './roleFilter'

const roles: Record<string, PrRole> = { m: 'mine', r: 'reviewing', i: 'involved', o: 'other' }
const roleOf = (prKey: string) => roles[prKey]!
const thread = (key: string) => ({ pr: { key } })
const threads = [thread('m'), thread('r'), thread('i'), thread('o'), thread('m')]

describe('filterByRole', () => {
  it('keeps everything under All, including threads in no other tab', () => {
    expect(filterByRole(threads, 'all', roleOf)).toEqual(threads)
  })

  it('keeps only that role, in the order given', () => {
    expect(filterByRole(threads, 'mine', roleOf).map(t => t.pr.key)).toEqual(['m', 'm'])
    expect(filterByRole(threads, 'reviewing', roleOf).map(t => t.pr.key)).toEqual(['r'])
  })

  it('doesn\'t work out roles it doesn\'t need', () => {
    const asked: string[] = []
    filterByRole(threads, 'all', (key) => {
      asked.push(key)
      return roleOf(key)
    })
    expect(asked).toEqual([])
  })
})

describe('roleCounts', () => {
  it('counts All as every thread, more than the other two add up to', () => {
    expect(roleCounts(threads, roleOf)).toEqual({ all: 5, mine: 2, reviewing: 1 })
  })

  it('counts nothing in an empty list', () => {
    expect(roleCounts([], roleOf)).toEqual({ all: 0, mine: 0, reviewing: 0 })
  })
})

describe('matchesRole', () => {
  it('lets All through whatever the role is', () => {
    expect((['mine', 'reviewing', 'involved', 'other'] as PrRole[]).every(role => matchesRole('all', role))).toBe(true)
  })

  it('otherwise wants that role', () => {
    expect(matchesRole('mine', 'mine')).toBe(true)
    expect(matchesRole('mine', 'reviewing')).toBe(false)
    expect(matchesRole('reviewing', 'involved')).toBe(false)
  })
})

describe('folderEmptyMessage', () => {
  it('keeps the plain wording for All', () => {
    expect(folderEmptyMessage('inbox', 'all')).toBe('Nothing needs you right now.')
    expect(folderEmptyMessage('waiting', 'all')).toBe('You aren’t waiting on anyone.')
  })

  it('says it\'s only about this tab otherwise', () => {
    expect(folderEmptyMessage('inbox', 'mine')).toContain('your PRs')
    expect(folderEmptyMessage('waiting', 'reviewing')).toContain('reviewing')
  })
})
