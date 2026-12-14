import { describe, expect, it } from 'vitest'
import type { FileChange } from '../domain/prFiles'
import type { Move, Part } from './parts'
import { checkPart, generatedPaths, mapDoneReply, uncoveredLines, type ChangedRange } from './partChecks'
import type { Region } from './regions'

const region = (over: Partial<Region> = {}): Region => ({
  path: 'a.ts',
  at: 'head',
  start: 1,
  end: 1,
  firstLine: 'x',
  role: 'The change',
  commit: 'c1',
  changed: true,
  ...over,
})

type Base = Pick<Part, 'id' | 'title' | 'summary' | 'changes' | 'moves'>
/** A part's own fields by kind, and optionally its id. */
type KindFields<P = Part> = P extends Part ? Omit<P, keyof Base> & { id?: string } : never

const part = (fields: KindFields, changes: Region[] = [region()], moves: Move[] = []): Part => ({
  id: 'p1',
  title: 'A part',
  summary: '',
  changes,
  moves,
  ...fields,
})

const file = (over: Partial<FileChange>): FileChange => ({
  path: 'a.ts',
  previousPath: null,
  status: 'modified',
  additions: 0,
  deletions: 0,
  blobSha: 'x',
  patch: null,
  ...over,
})

const unmentioned: KindFields = { kind: 'unmentioned' }

const move = (over: Partial<Move> = {}): Move => ({
  from: region({ path: 'old.ts', at: 'base', start: 1, end: 3 }),
  to: region({ path: 'new.ts', at: 'head', start: 1, end: 3 }),
  note: '',
  ...over,
})

describe('checkPart', () => {
  it('a change must have changed lines', () => {
    const changes = [region(), region({ start: 5, end: 6, changed: false })]

    expect(checkPart(part(unmentioned, changes))).toEqual([
      'changes[1] has no changed lines: changes are lines this PR changes. Put moved code in moves, and leave unchanged code out.',
    ])
  })

  it('a move goes from base to head', () => {
    const backwards = move({ from: region({ path: 'old.ts', at: 'head' }) })

    expect(checkPart(part(unmentioned, [], [backwards]))).toEqual([
      'moves[0].from must be at base, and moves[0].to at head.',
    ])
  })

  it('a move whose two sides differ is accepted', () => {
    expect(checkPart(part(unmentioned, [], [move()]))).toEqual([])
  })

  it('a mechanical part needs no sub-kind', () => {
    expect(checkPart(part({ kind: 'mechanical' }))).toEqual([])
  })

  it('a tests part covering an unknown part is accepted', () => {
    expect(checkPart(part({ kind: 'tests', covers: ['p9'] }))).toEqual([])
  })
})

describe('coverage', () => {
  const files = [
    file({ path: 'a.ts', patch: '@@ -3 +3 @@\n-41\n+42' }),
    file({ path: 'b.ts', patch: '@@ -5,2 +4,0 @@\n-x\n-y' }),
    file({ path: 'pnpm-lock.yaml', patch: '@@ -1 +1 @@\n-a\n+b' }),
  ]
  const uncovered: ChangedRange[] = [
    { path: 'a.ts', at: 'head', start: 3, end: 3 },
    { path: 'b.ts', at: 'base', start: 5, end: 6 },
  ]

  describe('uncoveredLines', () => {
    it('lists pure deletions by their base lines, and other blocks by their added lines', () => {
      const onA = part(unmentioned, [region({ start: 3, end: 3 })])

      expect(uncoveredLines(files, [onA])).toEqual([{ path: 'b.ts', at: 'base', start: 5, end: 6 }])
      expect(uncoveredLines(files, [])).toEqual(uncovered)
    })

    it("names a renamed file's deletion by its old path", () => {
      const renamed = [
        file({ path: 'new.ts', previousPath: 'old.ts', status: 'renamed', patch: '@@ -2 +1,0 @@\n-gone' }),
      ]
      const onOld = part(unmentioned, [region({ path: 'old.ts', at: 'base', start: 2, end: 2 })])

      expect(uncoveredLines(renamed, [])).toEqual([{ path: 'old.ts', at: 'base', start: 2, end: 2 }])
      expect(uncoveredLines(renamed, [onOld])).toEqual([])
    })

    it('a move covers both its sides', () => {
      const moved = [
        file({ path: 'old.ts', patch: '@@ -1,2 +0,0 @@\n-a\n-b' }),
        file({ path: 'new.ts', patch: '@@ -0,0 +1,2 @@\n+a\n+b' }),
      ]
      const sides = move({
        from: region({ path: 'old.ts', at: 'base', start: 1, end: 2 }),
        to: region({ path: 'new.ts', at: 'head', start: 1, end: 2 }),
      })

      expect(uncoveredLines(moved, [])).toHaveLength(2)
      expect(uncoveredLines(moved, [part(unmentioned, [], [sides])])).toEqual([])
    })
  })

  it('generatedPaths', () => {
    expect(generatedPaths(files)).toEqual(['pnpm-lock.yaml'])
  })

  describe('mapDoneReply', () => {
    it('says the map is complete when every changed line is in a part', () => {
      expect(mapDoneReply([])).toBe('The map is complete.')
    })

    it('lists the changed lines in no part', () => {
      expect(mapDoneReply(uncovered)).toBe(
        "These changed lines are in no part yet. Add each to a part (report_part with a part's id replaces it), then call map_done again.\n- `a.ts:3`\n- `b.ts:5-6` before this PR",
      )
    })

    it('stops the list at 30 entries', () => {
      const many = Array.from({ length: 33 }, (_, i): ChangedRange => ({ path: 'a.ts', at: 'head', start: i, end: i }))
      const lines = mapDoneReply(many).split('\n')

      expect(lines).toHaveLength(32)
      expect(lines.at(-2)).toBe('- `a.ts:29`')
      expect(lines.at(-1)).toBe('- …and 3 more')
    })
  })
})
