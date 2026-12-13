import { describe, expect, it } from 'vitest'
import type { Part } from '../agents/parts'
import type { ChangedRange } from '../agents/partChecks'
import type { Mapped } from '../agents/review'
import { finding, region, reviewPoint } from '../testing/builders'
import {
  breakdownCount,
  generatedLine,
  groupOf,
  linkedFindings,
  mappedLine,
  partDetail,
  partGroupFoldedByDefault,
  partGroups,
  partOrder,
  uncoveredLine,
} from './partList'

const base = { summary: '', moves: [] }

const claim = (id: string, order: number, over: Partial<Extract<Part, { kind: 'claim' }>> = {}): Part => ({
  ...base,
  id,
  title: `Claim ${id}`,
  changes: [region({ path: `${id}.ts` })],
  kind: 'claim',
  order,
  quote: 'q',
  fit: { kind: 'matches' },
  ...over,
})

const p1 = claim('p1', 1, { title: 'Changes the answer' })
const p3 = claim('p3', 2)
const p2: Part = {
  ...base,
  id: 'p2',
  title: 'Drops the BOM',
  kind: 'unmentioned',
  changes: [region({ path: 'lib/csv.ts', start: 13, end: 14 })],
}
const p4: Part = {
  ...base,
  id: 'p4',
  title: 'Rename',
  kind: 'mechanical',
  mechanical: { kind: 'rename', from: 'parseRow', to: 'parseLine' },
  changes: [region({ path: 'a.ts' }), region({ path: 'b.ts' }), region({ path: 'a.ts', start: 40, end: 40 })],
}
const p5: Part = {
  ...base,
  id: 'p5',
  title: 'Tests',
  kind: 'tests',
  covers: [],
  changes: [region({ path: 'csv.test.ts' })],
}
const parts = [p3, p1, p2, p4, p5]

describe('partGroups', () => {
  it('groups the parts, claims by order, with what each header counts', () => {
    expect(partGroups(parts, ['pnpm-lock.yaml'])).toEqual([
      { group: 'claims', parts: [p1, p3], count: 2 },
      { group: 'unmentioned', parts: [p2], count: 1 },
      { group: 'mechanical', parts: [p4], count: '3 files' },
      { group: 'tests', parts: [p5], count: '1 file' },
    ])
  })

  it('leaves out a group with no parts, but shows Mechanical for generated files alone', () => {
    expect(partGroups([p1], [])).toEqual([{ group: 'claims', parts: [p1], count: 1 }])
    expect(partGroups([p1], ['a.lock', 'b.lock'])).toEqual([
      { group: 'claims', parts: [p1], count: 1 },
      { group: 'mechanical', parts: [], count: '2 files' },
    ])
  })

  it('names each part’s group', () => {
    expect(parts.map(groupOf)).toEqual(['claims', 'claims', 'unmentioned', 'mechanical', 'tests'])
  })
})

it('folds Mechanical and Tests by default', () => {
  expect(partGroupFoldedByDefault('mechanical')).toBe(true)
  expect(partGroupFoldedByDefault('tests')).toBe(true)
  expect(partGroupFoldedByDefault('claims')).toBe(false)
  expect(partGroupFoldedByDefault('unmentioned')).toBe(false)
})

it('counts the claims and the changes not in the description', () => {
  expect(breakdownCount(parts)).toBe(3)
})

it('steps through the groups’ order, skipping folded groups', () => {
  expect(partOrder(parts, group => group === 'mechanical')).toEqual([p1, p3, p2, p5])
})

describe('partDetail', () => {
  it('says how a claim fits, with its findings', () => {
    expect(partDetail(p1, parts, 1)).toBe('Matches · 1 finding')
    expect(partDetail(p1, parts, 0)).toBe('Matches')
    expect(partDetail(claim('p6', 3, { fit: { kind: 'partly', note: 'JSON exports have no limit' } }), parts, 0)).toBe(
      'Partly · JSON exports have no limit',
    )
    expect(partDetail(claim('p7', 4, { fit: { kind: 'missing', note: 'nothing reports progress' } }), parts, 0)).toBe(
      'Missing · nothing reports progress',
    )
  })

  it('points an unmentioned part at its first line', () => {
    expect(partDetail(p2, parts, 0)).toBe('lib/csv.ts:13')
  })

  it('marks an unmentioned part’s first line removed when it’s at base', () => {
    const deletion: Part = { ...p2, changes: [region({ path: 'lib/csv.ts', at: 'base', start: 20, end: 24 })] }
    expect(partDetail(deletion, parts, 0)).toBe('lib/csv.ts:20 (removed)')
  })

  it('counts a mechanical part’s files, naming a rename', () => {
    expect(partDetail(p4, parts, 0)).toBe('parseRow → parseLine · 2 files')

    const imports: Part = { ...p4, mechanical: { kind: 'imports' } }
    expect(partDetail(imports, parts, 0)).toBe('2 files')
  })

  it('names the parts tests cover, in order, skipping unknown ids', () => {
    expect(partDetail({ ...p5, covers: ['p1', 'p9', 'p2'] }, parts, 0)).toBe('Tests Changes the answer, Drops the BOM')
  })

  it('counts the files of tests that cover nothing', () => {
    expect(partDetail(p5, parts, 0)).toBe('1 file')
  })
})

describe('linkedFindings', () => {
  const part: Part = { ...p2, changes: [region({ path: 'a.ts', start: 2, end: 4 })] }
  const onA = (extra: Parameters<typeof finding>[0] = {}) =>
    finding({ regions: [region({ path: 'a.ts', start: 3, end: 3 })], ...extra })

  it('links a finding found at the head whose region overlaps the part', () => {
    const linked = onA()
    expect(linkedFindings(part, [linked], 'h1')).toEqual([linked])
  })

  it('leaves out one found at another head', () => {
    expect(linkedFindings(part, [onA({ found: reviewPoint({ head: 'h0' }) })], 'h1')).toEqual([])
  })

  it('does not link a base region to a head change', () => {
    expect(
      linkedFindings(part, [onA({ regions: [region({ path: 'a.ts', at: 'base', start: 3, end: 3 })] })], 'h1'),
    ).toEqual([])
  })

  it('leaves out a dismissed finding', () => {
    const dismissed = onA({ decision: { kind: 'dismissed', at: 'x', reason: null, note: '' } })
    expect(linkedFindings(part, [dismissed], 'h1')).toEqual([])
  })

  it('links through the lines a move arrived at', () => {
    const moved: Part = {
      ...p2,
      changes: [],
      moves: [
        { from: region({ path: 'old.ts', at: 'base' }), to: region({ path: 'a.ts', start: 3, end: 5 }), note: '' },
      ],
    }
    const linked = onA()
    expect(linkedFindings(moved, [linked], 'h1')).toEqual([linked])
  })

  it('links through the lines a move came from', () => {
    const moved: Part = {
      ...p2,
      changes: [],
      moves: [
        { from: region({ path: 'old.ts', at: 'base', start: 10, end: 20 }), to: region({ path: 'a.ts' }), note: '' },
      ],
    }
    const linked = onA({ regions: [region({ path: 'old.ts', at: 'base', start: 12, end: 12 })] })
    expect(linkedFindings(moved, [linked], 'h1')).toEqual([linked])
  })
})

describe('uncoveredLine', () => {
  const range = (over: Partial<ChangedRange>): ChangedRange => ({ path: 'a.ts', at: 'head', start: 3, end: 3, ...over })
  const mapped = (uncovered: ChangedRange[]): Mapped => ({ uncovered, generated: [] })

  it('is null when nothing is uncovered', () => {
    expect(uncoveredLine(null)).toBeNull()
    expect(uncoveredLine(mapped([]))).toBeNull()
  })

  it('names the lines, marking removed ones', () => {
    expect(uncoveredLine(mapped([range({}), range({ path: 'b.ts', at: 'base', start: 5, end: 6 })]))).toBe(
      'Changed lines in no part: a.ts:3, b.ts:5-6 (removed)',
    )
  })

  it('lists ten, then how many more', () => {
    const many = Array.from({ length: 12 }, (_, index) => range({ start: index + 1, end: index + 1 }))
    expect(uncoveredLine(mapped(many))).toBe(
      'Changed lines in no part: a.ts:1, a.ts:2, a.ts:3, a.ts:4, a.ts:5, a.ts:6, a.ts:7, a.ts:8, a.ts:9, a.ts:10, and 2 more',
    )
  })
})

describe('generatedLine', () => {
  it('names the generated files', () => {
    expect(generatedLine(['pnpm-lock.yaml', 'api/schema.gen.ts'])).toBe(
      '2 generated files, not mapped: pnpm-lock.yaml, api/schema.gen.ts',
    )
    expect(generatedLine([])).toBeNull()
  })
})

describe('mappedLine', () => {
  it("names the head the review read, or the checkout when it was the viewer's own", () => {
    expect(mappedLine({ own: false, head: '4f2a1c9d0e8b' })).toBe('Mapped at 4f2a1c9')
    expect(mappedLine({ own: true, head: '4f2a1c9d0e8b' })).toBe('Mapped in your checkout')
  })
})
