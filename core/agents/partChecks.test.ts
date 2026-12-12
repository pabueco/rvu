import { describe, expect, it } from 'vitest'
import type { FileChange } from '../domain/prFiles'
import type { Move, Part } from './parts'
import {
  checkPart,
  generatedPaths,
  mapDoneReply,
  moveMatch,
  uncoveredLines,
  type ChangedRange,
  type PartContext,
} from './partChecks'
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

/** Texts by `path@version`, so a region's lines come from its file at its version. */
const context = (over: Partial<PartContext> & { texts?: Record<string, string[]> } = {}): PartContext => {
  const texts = over.texts ?? {}

  return {
    partIds: new Set(['p1']),
    files: [],
    linesOf: checked => (texts[`${checked.path}@${checked.at}`] ?? []).slice(checked.start - 1, checked.end),
    ...over,
  }
}

const unmentioned: KindFields = { kind: 'unmentioned' }

const moveBetween = (from: string[], to: string[]) => {
  const move: Move = {
    from: region({ path: 'old.ts', at: 'base', start: 1, end: from.length }),
    to: region({ path: 'new.ts', at: 'head', start: 1, end: to.length }),
    note: '',
  }
  const texts = { 'old.ts@base': from, 'new.ts@head': to }

  return { move, texts }
}

describe('checkPart', () => {
  it('a change must have changed lines', () => {
    const changes = [region(), region({ start: 5, end: 6, changed: false })]

    expect(checkPart(part(unmentioned, changes), context())).toEqual([
      'changes[1] has no changed lines: changes are lines this PR changes. Put moved code in moves, and leave unchanged code out.',
    ])
  })

  it('a move goes from base to head', () => {
    const { move, texts } = moveBetween(['a'], ['a'])
    const backwards = { ...move, from: { ...move.from, at: 'head' as const } }

    expect(
      checkPart(part(unmentioned, [], [backwards]), context({ texts: { ...texts, 'old.ts@head': ['a'] } })),
    ).toEqual(['moves[0].from must be at base, and moves[0].to at head.'])
  })

  it("a rewrite isn't a move", () => {
    const from = Array.from({ length: 20 }, (_, i) => `old ${i}`)
    const to = from.map((line, i) => (i < 3 ? line : `new ${i}`))
    const { move, texts } = moveBetween(from, to)

    expect(checkPart(part(unmentioned, [], [move]), context({ texts }))).toEqual([
      "moves[0] isn't a move: only 3 of 20 lines match.",
    ])
  })

  it('a move re-indented, with trailing spaces and CRLF, is a move', () => {
    const from = ['function a() {', '  return 1', '}', 'function b() {', '  return 2', '}']
    const to = from.map(line => `  ${line}`)
    to[1] = `${to[1]} `
    to[4] = `${to[4]}\r`
    const { move, texts } = moveBetween(from, to)

    expect(checkPart(part(unmentioned, [], [move]), context({ texts }))).toEqual([])
  })

  it('moveMatch counts the lines that match in order', () => {
    expect(moveMatch(['a', 'b', 'c', 'd'], ['a', 'c', 'x', 'd'])).toEqual({ same: 3, of: 4 })
  })

  it('covers names reported parts', () => {
    const tests = part({ kind: 'tests', covers: ['p9'] })

    expect(checkPart(tests, context({ partIds: new Set(['p1', 'p2']) }))).toEqual([
      "covers names p9, which isn't a part yet. Report the parts it tests first.",
    ])
  })

  describe('mechanical parts', () => {
    const renamedPatch = '@@ -1,2 +1,2 @@\n-const parseRow = 1\n-use(parseRow)\n+const parseLine = 1\n+use(parseLine)'
    const rename = part(
      { id: 'p4', kind: 'mechanical', mechanical: { kind: 'rename', from: 'parseRow', to: 'parseLine' } },
      [region({ start: 1, end: 1 })],
    )
    const withPatch = (patch: string) => context({ files: [file({ patch })] })

    it('a rename is only a rename', () => {
      expect(checkPart(rename, withPatch(renamedPatch))).toEqual([])

      const more = renamedPatch.replace('+use(parseLine)', '+use(parseLine, 2)')
      expect(checkPart(rename, withPatch(more))).toEqual([
        "p4 isn't only a rename of parseRow to parseLine: lines 1-2 of a.ts change more. Put them in the part whose behavior they change.",
      ])
    })

    it('a rename is a rename where the name is part of a longer one', () => {
      const renameRow = part({ id: 'p4', kind: 'mechanical', mechanical: { kind: 'rename', from: 'row', to: 'line' } })

      expect(checkPart(renameRow, withPatch('@@ -1 +1 @@\n-const row = rows[0]\n+const line = rows[0]'))).toEqual([])
    })

    it('a rename takes the new name as it is, with its $ signs', () => {
      const renameScope = part({
        id: 'p4',
        kind: 'mechanical',
        mechanical: { kind: 'rename', from: 'scope', to: '$$scope' },
      })

      expect(checkPart(renameScope, withPatch('@@ -1 +1 @@\n-use(scope)\n+use($$scope)'))).toEqual([])
    })

    it('a block that only removes lines is named by its lines before this PR', () => {
      const formatting = part({ id: 'p5', kind: 'mechanical', mechanical: { kind: 'formatting' } }, [
        region({ at: 'base', start: 5, end: 6 }),
      ])

      expect(checkPart(formatting, withPatch('@@ -5,2 +4,0 @@\n-x\n-y'))).toEqual([
        "p5 isn't only formatting: lines 5-6 of a.ts before this PR change more. Put them in the part whose behavior they change.",
      ])
    })

    it('formatting is only whitespace', () => {
      const formatting = part({ id: 'p5', kind: 'mechanical', mechanical: { kind: 'formatting' } })

      expect(checkPart(formatting, withPatch('@@ -1 +1 @@\n-f(a,b)\n+f(a, b)'))).toEqual([])
      expect(checkPart(formatting, withPatch('@@ -1 +1 @@\n-f(a,b)\n+f(b, a)'))).toEqual([
        "p5 isn't only formatting: line 1 of a.ts changes more. Put it in the part whose behavior it changes.",
      ])
    })

    it('imports are only imports', () => {
      const imports = part({ id: 'p6', kind: 'mechanical', mechanical: { kind: 'imports' } })
      const added = '@@ -1,0 +1,2 @@\n+import { y } from "y"\n+import z from "z"'

      expect(checkPart(imports, withPatch(added))).toEqual([])
      expect(checkPart(imports, withPatch(added.replace('+1,2', '+1,3') + '\n+y()'))).toEqual([
        "p6 isn't only imports: lines 1-3 of a.ts change more. Put them in the part whose behavior they change.",
      ])
    })

    it('imports span lines, as in TS, CommonJS, Go and Python', () => {
      const imports = part({ id: 'p6', kind: 'mechanical', mechanical: { kind: 'imports' } })
      const lines = [
        'import {',
        '  a,',
        '  type B,',
        '  c as d',
        '} from "x"',
        'const fs = require("fs")',
        'import (',
        '  "fmt"',
        "  'os',",
        ')',
        '])',
        '};',
      ]
      const added = `@@ -1,0 +1,${lines.length} @@\n${lines.map(line => `+${line}`).join('\n')}`

      expect(checkPart(imports, withPatch(added))).toEqual([])
    })

    it("other mechanical parts aren't checked", () => {
      const other = part({ kind: 'mechanical', mechanical: { kind: 'other' } })

      expect(checkPart(other, withPatch('@@ -1 +1 @@\n-f(a,b)\n+g(b, a)'))).toEqual([])
    })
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
      const { move } = moveBetween(['a', 'b'], ['a', 'b'])

      expect(uncoveredLines(moved, [])).toHaveLength(2)
      expect(uncoveredLines(moved, [part(unmentioned, [], [move])])).toEqual([])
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
