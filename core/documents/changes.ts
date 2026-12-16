import { ChangeSet, MapMode } from '@codemirror/state'
import { diffArrays } from 'diff'
import type { SourceRange } from './sourceText'

/** A stretch of the old text, by its offsets there, and what's there instead. */
interface Replacement {
  from: number
  to: number
  insert: string
}

const linesOf = (text: string) => text.split(/(?<=\n)/)
const wordsOf = (text: string) => text.match(/\s+|[\p{L}\p{M}\p{N}_]+|[^\s]/gu) ?? []

/** Whitespace only says how the text is laid out. Compared as it is, wrapping a line elsewhere would read as moving a word. */
const isSameWord = (a: string, b: string) => a === b || !(a.trim() || b.trim())

/** What's replaced from one list of pieces to the other, each stretch as one. `offset` is where the first piece starts. */
function replacementsIn(
  before: string[],
  after: string[],
  isSame: (a: string, b: string) => boolean,
  offset = 0,
): Replacement[] {
  const replacements: Replacement[] = []
  let at = offset
  let beforeIndex = 0
  let afterIndex = 0

  const take = (removed: string, added: string) => {
    const start = at
    at += removed.length
    if (removed === added) return

    const last = replacements.at(-1)
    if (last?.to === start) {
      last.to = at
      last.insert += added
    } else {
      replacements.push({ from: start, to: at, insert: added })
    }
  }

  for (const { added, removed, count } of diffArrays(before, after, { comparator: isSame })) {
    // Pieces that count as the same can still differ in their whitespace.
    for (let i = 0; i < count; i++) {
      take(added ? '' : before[beforeIndex++]!, removed ? '' : after[afterIndex++]!)
    }
  }
  return replacements
}

/** Several words replaced in a row read as one change, also around a space that stayed. */
function joinAcrossSpaces(replacements: Replacement[], before: string): Replacement[] {
  const joined: Replacement[] = []

  for (const next of replacements) {
    const last = joined.at(-1)
    const between = last && before.slice(last.to, next.from)

    if (last && between !== undefined && /^[ \t]*$/.test(between)) {
      joined[joined.length - 1] = { from: last.from, to: next.to, insert: last.insert + between + next.insert }
    } else {
      joined.push(next)
    }
  }
  return joined
}

/**
 * How one text became the other, by whole words. Lines first, as comparing the words of two long files that have
 * little in common takes too long.
 */
export function textChanges(before: string, after: string): ChangeSet {
  const lines = replacementsIn(linesOf(before), linesOf(after), (a, b) => a === b)
  const words = lines.flatMap(({ from, to, insert }) =>
    replacementsIn(wordsOf(before.slice(from, to)), wordsOf(insert), isSameWord, from),
  )

  // By default CodeMirror counts `\r\n` as one character, which would shift every offset after it.
  return ChangeSet.of(joinAcrossSpaces(words, before), before.length, '\n')
}

/** Inside replaced words, it goes to their far edge, so the range takes in what replaced them. */
function carry(at: number, side: 1 | -1, changes: ChangeSet): number {
  const isReplaced = changes.mapPos(at, side, MapMode.TrackDel) === null
  return changes.mapPos(at, isReplaced ? -side : side)
}

/** Where a range is after the changes: empty when its text was removed. Text added right at its edges stays out. */
export function carryRange(range: SourceRange, changes: ChangeSet): SourceRange {
  const start = carry(range.start, 1, changes)
  // Deleted words would come back on whatever replaces the text around them.
  if (range.start === range.end) return { start, end: start }

  return { start, end: Math.max(start, carry(range.end, -1, changes)) }
}

const unwrapped = (text: string) => text.trim().replace(/\s+/g, ' ')

/** Whether two texts read the same, however their lines are wrapped. */
export const sameWords = (a: string, b: string): boolean => unwrapped(a) === unwrapped(b)

/** What to mark in `after`. An empty range is where words were removed inside a line. */
export function changesToMark(before: string, after: string): SourceRange[] {
  const ranges: SourceRange[] = []

  textChanges(before, after).iterChanges((fromBefore, toBefore, fromAfter, toAfter) => {
    const removed = before.slice(fromBefore, toBefore)
    const added = after.slice(fromAfter, toAfter)
    if (sameWords(removed, added)) return

    const words = added.trim()
    if (words) {
      const start = fromAfter + added.indexOf(words)
      ranges.push({ start, end: start + words.length })
      return
    }

    const isWholeLines = removed.endsWith('\n')
    if (!isWholeLines) ranges.push({ start: fromAfter, end: fromAfter })
  })
  return ranges
}
