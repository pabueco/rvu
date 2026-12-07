import { describe, expect, it } from 'vitest'
import {
  interdiff,
  mapLine,
  MAX_INTERDIFF_CELLS,
  ownChanges,
  reversed,
  sameChanges,
  sameFileChanges,
  type Anchor,
  type ChangedLine,
  type Interdiff,
} from './ownChanges'
import type { FileChange } from './prFiles'

const added = (text: string, at: number): ChangedLine => ({ kind: 'add', text, at })
const bothAdd = (olderAt: number, newerAt: number, olderOnlyBefore = 0, newerOnlyBefore = 0): Anchor => ({
  kind: 'add',
  olderAt,
  newerAt,
  olderOnlyBefore,
  newerOnlyBefore,
})
const bothRemove = (olderAt: number, newerAt: number, olderOnlyBefore = 0, newerOnlyBefore = 0): Anchor => ({
  kind: 'del',
  olderAt,
  newerAt,
  olderOnlyBefore,
  newerOnlyBefore,
})

const file = (path: string, patch: string | null, blobSha: string | null = 'blob'): FileChange => ({
  path,
  previousPath: null,
  status: 'modified',
  additions: 1,
  deletions: 1,
  blobSha,
  patch,
})

describe('ownChanges', () => {
  it('keeps only added and removed lines', () => {
    expect(ownChanges('@@ -10,3 +10,3 @@\n a\n-b\n+B\n c')).toEqual([
      { kind: 'del', text: 'b', at: 11 },
      { kind: 'add', text: 'B', at: 11 },
    ])
  })

  it('reads several hunks', () => {
    const patch = ['@@ -1,3 +1,4 @@', ' a', '+x', ' b', ' c', '@@ -20,3 +21,2 @@', ' p', '-q', ' r'].join('\n')
    expect(ownChanges(patch)).toEqual([
      { kind: 'add', text: 'x', at: 2 },
      { kind: 'del', text: 'q', at: 22 },
    ])
  })
})

describe('interdiff', () => {
  it('is empty for the same changes', () => {
    const lines = [added('x', 3), { kind: 'del', text: 'y', at: 7 } satisfies ChangedLine]
    expect(interdiff(lines, lines)).toEqual({
      onlyOlder: [],
      onlyNewer: [],
      anchors: [bothAdd(3, 3, 0, 0), bothRemove(7, 7, 0, 0)],
    })
  })

  it('finds what each side has alone', () => {
    const older = [added('x', 5), added('y', 6)]
    const newer = [added('x', 8), added('z', 9)]
    expect(interdiff(older, newer)).toEqual({
      onlyOlder: [added('y', 6)],
      onlyNewer: [added('z', 9)],
      anchors: [bothAdd(5, 8, 0, 0)],
    })
  })

  it('gives up on huge inputs', () => {
    const older = Array.from({ length: 2001 }, (_, i) => added('a', i + 1))
    const newer = Array.from({ length: 2000 }, (_, i) => added('a', i + 1))
    expect(older.length * newer.length).toBeGreaterThan(MAX_INTERDIFF_CELLS)
    expect(interdiff(older, newer)).toBeNull()
  })
})

describe('mapLine', () => {
  const removed = (text: string, at: number): ChangedLine => ({ kind: 'del', text, at })
  const addedFrom = (first: number, count: number) =>
    Array.from({ length: count }, (_, i) => added(`inserted ${i + 1}`, first + i))

  it('shifts by the nearest anchor before it', () => {
    const diff: Interdiff = { onlyOlder: [], onlyNewer: [], anchors: [bothAdd(10, 14), bothAdd(30, 30)] }
    expect(mapLine(5, diff)).toBe(5)
    expect(mapLine(12, diff)).toBe(16)
    expect(mapLine(31, diff)).toBe(31)
  })

  it('counts lines the newer head inserts between the anchor and the line', () => {
    const diff: Interdiff = { onlyOlder: [], onlyNewer: addedFrom(11, 10), anchors: [bothAdd(2, 2)] }
    expect(mapLine(10, diff)).toBe(10)
    expect(mapLine(30, diff)).toBe(40)
    expect(mapLine(40, reversed(diff))).toBe(30)
  })

  it('counts lines only one head adds or removes', () => {
    const anchors = [bothAdd(2, 2)]
    expect(mapLine(30, { onlyOlder: [added('gone', 5)], onlyNewer: [], anchors })).toBe(29)
    expect(mapLine(30, { onlyOlder: [removed('kept', 5)], onlyNewer: [], anchors })).toBe(31)
    expect(mapLine(30, { onlyOlder: [], onlyNewer: [removed('dropped', 5)], anchors })).toBe(29)
  })

  it('maps a replaced line to the start of its replacement, or just past it', () => {
    const diff: Interdiff = { onlyOlder: [added('old', 11)], onlyNewer: addedFrom(11, 5), anchors: [bothAdd(2, 2)] }
    expect(mapLine(11, diff)).toBe(11)
    expect(mapLine(11, diff, 'end')).toBe(16)
  })

  it('counts from just before a line both heads remove, not from the line after it', () => {
    // Both replace base line 42; the newer head also inserts six lines above its version.
    const diff: Interdiff = {
      onlyOlder: [added('pr 42', 42)],
      onlyNewer: addedFrom(42, 7),
      anchors: [bothRemove(42, 42)],
    }
    expect(mapLine(42, diff)).toBe(42)
    expect(mapLine(42, diff, 'end')).toBe(49)
    expect(mapLine(43, diff)).toBe(49)
  })

  it('a push restoring the first lines of a deleted block maps past them once', () => {
    const older = [removed('a', 10), removed('b', 10), removed('c', 10)]
    const newer = [removed('c', 12)]
    expect(mapLine(12, interdiff(older, newer)!)).toBe(14)
  })

  it('maps back past lines the newer head removes above a line both remove', () => {
    const older = [removed('a', 10), removed('b', 10), removed('c', 10)]
    const newer = [removed('c', 12)]
    expect(mapLine(14, reversed(interdiff(older, newer)!))).toBe(12)
  })

  it('maps lines the newer head removes to the start of what it put there, or just past it', () => {
    // The older head adds `x` between base lines `a` and `b`; the newer head replaces all three with `y`.
    const diff = interdiff([added('x', 2)], [removed('a', 1), removed('b', 1), added('y', 1)])!
    expect([1, 2, 3].map(line => mapLine(line, diff))).toEqual([1, 1, 1])
    expect([1, 2, 3].map(line => mapLine(line, diff, 'end'))).toEqual([2, 2, 2])
  })
})

describe('mapLine on random pushes', () => {
  const BASE_LINES = 8
  const removed = (text: string, at: number): ChangedLine => ({ kind: 'del', text, at })

  /** What a head does to the base: which lines it removes, and how many it adds above each line, or at the end. */
  interface Edit {
    removed: boolean[]
    addedAbove: number[]
  }

  /** A small deterministic generator (mulberry32), so a failure replays. */
  function seeded(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  // Lines go only above a line the head keeps. A patch lists a block's removals before
  // its additions, so lines added above a removed one would be in a place no patch shows.
  const keptOnly = (edit: Edit): Edit => ({
    ...edit,
    addedAbove: edit.addedAbove.map((count, i) => (edit.removed[i] ? 0 : count)),
  })

  /** The head's lines, and its changes as `ownChanges` reads them from its patch. */
  function apply(edit: Edit) {
    const lines: string[] = []
    const changes: ChangedLine[] = []
    let removedRun: string[] = []
    let addedRun: string[] = []

    for (let i = 0; i <= BASE_LINES; i++) {
      for (let k = 0; k < edit.addedAbove[i]!; k++) addedRun.push(`added ${i}.${k}`)
      if (edit.removed[i]) {
        removedRun.push(`base ${i}`)
        continue
      }

      const at = lines.length + 1
      changes.push(...removedRun.map(text => removed(text, at)))
      changes.push(...addedRun.map((text, k) => added(text, at + k)))
      lines.push(...addedRun)
      if (i < BASE_LINES) lines.push(`base ${i}`)
      removedRun = []
      addedRun = []
    }

    return { lines, changes }
  }

  const random = seeded(42)
  const randomEdit = (): Edit =>
    keptOnly({
      removed: Array.from({ length: BASE_LINES }, () => random() < 0.35),
      addedAbove: Array.from({ length: BASE_LINES + 1 }, () => (random() < 0.3 ? Math.ceil(random() * 3) : 0)),
    })
  // A push redoes some of what the older head did.
  const pushed = (edit: Edit): Edit =>
    keptOnly({
      removed: edit.removed.map(was => (random() < 0.3 ? random() < 0.35 : was)),
      addedAbove: edit.addedAbove.map(was => (random() < 0.3 ? Math.floor(random() * 3) : was)),
    })

  const cases = Array.from({ length: 1000 }, () => {
    const olderEdit = randomEdit()
    return { older: apply(olderEdit), newer: apply(pushed(olderEdit)) }
  })

  it('keeps lines in order', () => {
    for (const { older, newer } of cases) {
      const diff = interdiff(older.changes, newer.changes)!
      const mapped = older.lines.map((_, i) => mapLine(i + 1, diff))
      const mappedEnds = older.lines.map((_, i) => mapLine(i + 1, diff, 'end'))
      expect(mapped).toEqual(mapped.toSorted((a, b) => a - b))
      expect(mappedEnds).toEqual(mappedEnds.toSorted((a, b) => a - b))
    }
  })

  it('maps a line both heads have to it, and back', () => {
    for (const { older, newer } of cases) {
      const diff = interdiff(older.changes, newer.changes)!
      older.lines.forEach((text, i) => {
        const newerAt = newer.lines.indexOf(text) + 1
        if (newerAt === 0) return

        expect(mapLine(i + 1, diff)).toBe(newerAt)
        expect(mapLine(newerAt, reversed(diff))).toBe(i + 1)
      })
    }
  })

  it('maps a line only the older head has back into the lines it has alone', () => {
    for (const { older, newer } of cases) {
      const diff = interdiff(older.changes, newer.changes)!
      const alone = older.lines.map(text => !newer.lines.includes(text))
      older.lines.forEach((_, i) => {
        if (!alone[i]) return

        const first = alone.lastIndexOf(false, i) + 2
        const last = alone.indexOf(false, i) === -1 ? older.lines.length : alone.indexOf(false, i)
        const back = mapLine(mapLine(i + 1, diff), reversed(diff))
        expect(back).toBeGreaterThanOrEqual(first)
        expect(back).toBeLessThanOrEqual(last + 1)
      })
    }
  })
})

describe('sameFileChanges and sameChanges', () => {
  it('count a restack with a parent that touched the same file as no change', () => {
    const before = file('a.ts', '@@ -10,3 +10,3 @@\n a\n-b\n+B\n c')
    const restacked = file('a.ts', '@@ -14,4 +14,4 @@\n moved\n a2\n-b\n+B\n c2', 'other blob')
    expect(sameFileChanges(before, restacked)).toBe(true)
    expect(sameChanges([before], [restacked])).toBe(true)
  })

  it('count a file only one side changes as a change', () => {
    const a = file('a.ts', '@@ -1,1 +1,1 @@\n-a\n+A')
    const b = file('b.ts', '@@ -1,1 +1,1 @@\n-b\n+B')
    expect(sameChanges([a], [a, b])).toBe(false)
  })

  it('count renaming a file the first head only modified as a change', () => {
    const modified = file('a.ts', '@@ -1,1 +1,1 @@\n-a\n+A')
    const renamed: FileChange = { ...modified, path: 'b.ts', previousPath: 'a.ts', status: 'renamed' }
    expect(sameChanges([modified], [renamed])).toBe(false)
    expect(sameChanges([renamed], [renamed])).toBe(true)
  })

  it('count the same changes as no change, however many lines they are', () => {
    const lines = Array.from({ length: 2001 }, (_, i) => `+line ${String(i)}`)
    const before = file('a.ts', ['@@ -0,0 +1,2001 @@', ...lines].join('\n'))
    const restacked = file('a.ts', ['@@ -4,0 +5,2001 @@', ...lines].join('\n'), 'other blob')
    expect(sameFileChanges(before, restacked)).toBe(true)
  })

  it('count two removals of a file whose base content differs as the same change', () => {
    // #13150: the base's stores.ts grew between the reviews, and both heads remove it.
    const removed = (patch: string | null): FileChange => ({ ...file('stores.ts', patch, null), status: 'removed' })
    const older = removed('@@ -1,2 +0,0 @@\n-a\n-b')
    const newer = removed('@@ -1,3 +0,0 @@\n-a\n-b\n-c')

    expect(sameFileChanges(older, newer)).toBe(true)
    expect(sameFileChanges(removed(null), removed(null))).toBe(true)
  })

  it('compare blobs when a patch is missing', () => {
    expect(sameFileChanges(file('a.png', null, 'x'), file('a.png', null, 'x'))).toBe(true)
    expect(sameFileChanges(file('a.png', null, 'x'), file('a.png', null, 'y'))).toBe(false)
  })
})
