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

/** Dropping a step numbers the ones after it anew, which are still the same steps. */
const withoutStepNumber = (line: string) => line.replace(/^(\s*)\d+(?=[.)]\s)/, '$1')

/** Whitespace only says how the text is laid out. Compared as it is, wrapping a line elsewhere would read as moving a word. */
const withoutLayout = (word: string) => word.trim()

/**
 * What's replaced from one list of pieces to the other: pieces that differ in a row as one, and a piece that differs
 * only in what `comparedAs` leaves out on its own. `offset` is where the first piece starts.
 */
function replacementsIn(
  before: string[],
  after: string[],
  comparedAs: (piece: string) => string,
  offset = 0,
): Replacement[] {
  const replacements: Replacement[] = []
  let at = offset
  let beforeIndex = 0
  let afterIndex = 0
  let open: Replacement | null = null

  for (const { added, removed, count } of diffArrays(before.map(comparedAs), after.map(comparedAs))) {
    const olds = added ? [] : before.slice(beforeIndex, beforeIndex + count)
    const news = removed ? [] : after.slice(afterIndex, afterIndex + count)
    beforeIndex += olds.length
    afterIndex += news.length

    if (added || removed) {
      if (!open) {
        open = { from: at, to: at, insert: '' }
        replacements.push(open)
      }
      at += olds.join('').length
      open.to = at
      open.insert += news.join('')
      continue
    }

    open = null
    for (const [index, old] of olds.entries()) {
      const insert = news[index]!
      if (old !== insert) replacements.push({ from: at, to: at + old.length, insert })
      at += old.length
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
  const lines = replacementsIn(linesOf(before), linesOf(after), withoutStepNumber)
  const words = lines.flatMap(({ from, to, insert }) =>
    joinAcrossSpaces(replacementsIn(wordsOf(before.slice(from, to)), wordsOf(insert), withoutLayout, from), before),
  )

  // By default CodeMirror counts `\r\n` as one character, which would shift every offset after it.
  return ChangeSet.of(words, before.length, '\n')
}

/** Inside replaced words, it goes to their far edge, so the range takes in what replaced them. */
function carry(offset: number, side: 1 | -1, changes: ChangeSet): number {
  // Places saved before comments were carried can lie beyond the text, which `mapPos` throws on.
  const at = Math.min(offset, changes.length)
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

/** The number of a step, which changes when one before it is added or dropped. */
function isStepNumber(text: string, start: number, end: number): boolean {
  const lineBefore = text.slice(text.lastIndexOf('\n', start - 1) + 1, start)
  return !lineBefore.trim() && /^\d+[.)]\s$/.test(text.slice(start, end + 2))
}

/** What to mark in `after`. An empty range is where words were removed inside a line. */
export function changesToMark(before: string, after: string): SourceRange[] {
  const ranges: SourceRange[] = []

  const mark = (fromBefore: number, toBefore: number, fromAfter: number, toAfter: number) => {
    const removed = before.slice(fromBefore, toBefore)
    const added = after.slice(fromAfter, toAfter)
    if (sameWords(removed, added) || isStepNumber(after, fromAfter, toAfter)) return

    const words = added.trim()
    if (words) {
      const start = fromAfter + added.indexOf(words)
      ranges.push({ start, end: start + words.length })
      return
    }

    const isWholeLines = removed.endsWith('\n') && (fromBefore === 0 || before[fromBefore - 1] === '\n')
    if (!isWholeLines) ranges.push({ start: fromAfter, end: fromAfter })
  }

  // One by one, as a dropped step and the next one's number are otherwise one change.
  textChanges(before, after).iterChanges(mark, true)
  return ranges
}
