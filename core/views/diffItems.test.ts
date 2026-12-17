import { describe, expect, it } from 'vitest'
import type { CodeLines, ItemReference } from '../agents/references'
import type { Item } from '../agents/reports'
import { fileChange, item } from '../testing/builders'
import { itemsSince, placedItems, shownReferences } from './diffItems'

const onLines = (path: string, start: number, end = start, at: CodeLines['at'] = 'head'): ItemReference => ({
  kind: 'lines',
  path,
  at,
  start,
  end,
  showHere: true,
})
const onFile = (path: string): ItemReference => ({ kind: 'file', path, showHere: true })

/** Changes only line 3. */
const changed = fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 41\n+const answer = 42' })

/** Placed in a diff whose commits have every line where the item's agent read it. */
function placedWhereRead(items: Item[], files = [changed]) {
  const shown = shownReferences(items)
  const linesNow = new Map(
    shown.flatMap(({ key, reference }) => (reference.kind === 'lines' ? [[key, reference] as const] : [])),
  )
  return placedItems(shown, linesNow, files)
}

describe('shownReferences', () => {
  it('shows only marked lines and files, not marked comments', () => {
    const { showHere: _, ...unmarked } = onLines('a.ts', 1)
    const comment: ItemReference = { kind: 'comment', threadKey: 'T1', showHere: true }
    const reported = item({ references: [unmarked, onLines('a.ts', 3), comment, onFile('b.ts')] })

    expect(shownReferences([reported])).toEqual([
      { key: 'item:o/r#1:i1:1', item: reported, reference: onLines('a.ts', 3) },
      { key: 'item:o/r#1:i1:3', item: reported, reference: onFile('b.ts') },
    ])
  })
})

describe('placedItems', () => {
  it('puts an item on its lines, clipped to the hunk', () => {
    const reported = item({ references: [onLines('a.ts', 1, 5)] })

    expect(placedWhereRead([reported])).toEqual([
      {
        key: 'item:o/r#1:i1:0',
        item: reported,
        path: 'a.ts',
        place: { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 3 },
      },
    ])
  })

  it('finds lines before the PR on the old side, under the file’s old name', () => {
    const renamed = { ...changed, path: 'b.ts', previousPath: 'a.ts' }
    const reported = item({ references: [onLines('a.ts', 3, 3, 'base')] })

    expect(placedWhereRead([reported], [renamed])).toMatchObject([{ path: 'b.ts', place: { side: 'old', start: 3 } }])
  })

  it('leaves out lines that aren’t in the diff, and lines that changed since', () => {
    const elsewhere = item({ references: [onLines('a.ts', 40), onLines('other.ts', 3)] })
    const rewritten = shownReferences([item({ references: [onLines('a.ts', 3)] })])

    expect(placedWhereRead([elsewhere])).toEqual([])
    expect(placedItems(rewritten, new Map(), [changed])).toEqual([])
  })

  it('puts an item on a whole file, and leaves it out if the PR doesn’t change the file', () => {
    const reported = item({ references: [onFile('a.ts'), onFile('other.ts')] })

    expect(placedWhereRead([reported])).toMatchObject([
      { key: 'item:o/r#1:i1:0', path: 'a.ts', place: { subject: 'file' } },
    ])
  })
})

describe('itemsSince', () => {
  /** The PR changes lines 2 and 7, and line 7 only since the starting point. */
  const whole = fileChange('a.ts', {
    patch: '@@ -1,8 +1,8 @@\n one\n-2\n+two\n three\n four\n five\n six\n-7\n+seven\n eight',
  })
  const since = { ...whole, patch: '@@ -4,5 +4,5 @@\n four\n five\n six\n-7\n+seven\n eight' }
  const drawnSince = (reference: ItemReference) =>
    itemsSince(placedWhereRead([item({ references: [reference] })], [whole]), since)

  it('clips an item to the lines this diff has', () => {
    expect(drawnSince(onLines('a.ts', 2, 7))).toMatchObject([{ path: 'a.ts', place: { start: 4, end: 7 } }])
  })

  it('leaves out an item on other lines, or on removed ones, as its old side isn’t the PR’s', () => {
    expect(drawnSince(onLines('a.ts', 2))).toEqual([])
    expect(drawnSince(onLines('a.ts', 7, 7, 'base'))).toEqual([])
  })

  it('keeps an item on the whole file', () => {
    expect(drawnSince(onFile('a.ts'))).toMatchObject([{ place: { subject: 'file' } }])
  })
})
