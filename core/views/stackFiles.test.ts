import { describe, expect, it } from 'vitest'
import type { CommentPlace } from '../domain/types'
import { fileChange, onlyStack, stackSnapshot } from '../testing/builders'
import { badgeRow, filePlaces, placeInCombined, sideBranchPrs } from './stackFiles'
import { stackPosition } from './stacks'

const forked = [stackSnapshot(1, 'a', 'main'), stackSnapshot(2, 'b', 'a'), stackSnapshot(3, 'c', 'a')]
const chain = [stackSnapshot(1, 'a', 'main'), stackSnapshot(2, 'b', 'a'), stackSnapshot(3, 'c', 'b')]
const five = [1, 2, 3, 4, 5].map(n => stackSnapshot(n, `b${n}`, n === 1 ? 'main' : `b${n - 1}`))
const fivePlaced = filePlaces(onlyStack(five), new Map(five.map(s => [s.pr.key, [fileChange('a.ts')]]))).get('a.ts')!

describe('filePlaces', () => {
  it('gives each file the main-line prs that changed it, bottom first', () => {
    const own = new Map([
      ['o/r#1', [fileChange('a.ts')]],
      ['o/r#2', [fileChange('a.ts'), fileChange('b.ts')]],
      ['o/r#3', [fileChange('c.ts')]],
    ])
    const places = filePlaces(onlyStack(forked), own)

    expect(places.get('a.ts')?.map(p => p.pr.number)).toEqual([1, 2])
    expect(places.get('b.ts')?.map(p => p.place)).toEqual([stackPosition(onlyStack(forked), 'o/r#2')!.place])
    expect(places.has('c.ts')).toBe(false) // PR 3 is on a side branch
  })
})

describe('sideBranchPrs', () => {
  it('lists the side-branch prs with their places', () => {
    expect(sideBranchPrs(onlyStack(forked)).map(p => p.pr.number)).toEqual([3])
    expect(sideBranchPrs(onlyStack(chain))).toEqual([])
  })
})

describe('badgeRow', () => {
  it('shows three badges, then how many more', () => {
    const row = badgeRow(fivePlaced)

    expect(row.shown.map(p => p.place)).toEqual([1, 2, 3])
    expect(row.more).toBe(2)
  })
})

describe('placeInCombined', () => {
  const lines = (start: number, end = start): CommentPlace => ({
    subject: 'lines',
    side: 'new',
    startSide: 'new',
    start,
    end,
  })
  const own = fileChange('a.ts', { status: 'added', patch: '@@ -0,0 +1,3 @@\n+a\n+b\n+c' })

  it('maps a line to where a later pr moved it', () => {
    const combined = fileChange('a.ts', { status: 'added', patch: '@@ -0,0 +1,5 @@\n+x\n+y\n+a\n+b\n+c' })

    expect(placeInCombined(lines(2), own, combined)).toEqual(lines(4))
    expect(placeInCombined(lines(1, 3), own, combined)).toEqual(lines(3, 5))
  })

  it('a line a later pr removed goes above', () => {
    const combined = fileChange('a.ts', { status: 'added', patch: '@@ -0,0 +1,2 @@\n+a\n+c' })

    expect(placeInCombined(lines(2), own, combined)).toBeNull()
  })

  it('keeps old-side and file places, which go above anyway', () => {
    const old: CommentPlace = { subject: 'lines', side: 'old', startSide: 'old', start: 4, end: 4 }

    expect(placeInCombined(old, own, own)).toBe(old)
    expect(placeInCombined({ subject: 'file' }, own, own)).toEqual({ subject: 'file' })
  })

  it("puts a thread above when there's nothing to map it with", () => {
    expect(placeInCombined(lines(2), undefined, own)).toBeNull()
    expect(placeInCombined(lines(2), own, undefined)).toBeNull()
    expect(placeInCombined(null, own, own)).toBeNull()
  })
})
