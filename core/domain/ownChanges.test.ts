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
const bothAdd = (olderAt: number, newerAt: number): Anchor => ({ kind: 'add', olderAt, newerAt })
const bothRemove = (olderAt: number, newerAt: number): Anchor => ({ kind: 'del', olderAt, newerAt })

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
      anchors: [bothAdd(3, 3), bothRemove(7, 7)],
    })
  })

  it('finds what each side has alone', () => {
    const older = [added('x', 5), added('y', 6)]
    const newer = [added('x', 8), added('z', 9)]
    expect(interdiff(older, newer)).toEqual({
      onlyOlder: [added('y', 6)],
      onlyNewer: [added('z', 9)],
      anchors: [bothAdd(5, 8)],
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

  it('compare blobs when a patch is missing', () => {
    expect(sameFileChanges(file('a.png', null, 'x'), file('a.png', null, 'x'))).toBe(true)
    expect(sameFileChanges(file('a.png', null, 'x'), file('a.png', null, 'y'))).toBe(false)
  })
})
