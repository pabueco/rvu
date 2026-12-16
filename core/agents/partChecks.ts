import { isGenerated, type FileChange } from '../domain/prFiles'
import { changeBlocks, type ChangeBlock } from './diff'
import type { Move, Part } from './parts'
import { placeOfLines, type Version } from './references'
import type { Region } from './regions'

/** Changed lines no part covers. */
export interface ChangedRange {
  path: string
  at: Version
  start: number
  end: number
}

const MAX_UNCOVERED_LISTED = 30

/**
 * Why the part can't be taken as reported; empty when it can. Only what drawing it needs: changes on
 * changed lines, and moves from base to head. What the part says about the code is the agent's word.
 */
export function checkPart(part: Part): string[] {
  return [...unchangedChangeErrors(part.changes), ...part.moves.flatMap(moveErrors)]
}

function unchangedChangeErrors(changes: readonly Region[]): string[] {
  return changes.flatMap((change, index) => {
    if (change.changed) return []

    return [
      `changes[${index}] has no changed lines: changes are lines this PR changes. Put moved code in moves, and leave unchanged code out.`,
    ]
  })
}

function moveErrors(move: Move, index: number): string[] {
  if (move.from.at === 'base' && move.to.at === 'head') return []

  return [`moves[${index}].from must be at base, and moves[${index}].to at head.`]
}

/** Changed lines no part covers. */
export function uncoveredLines(files: readonly FileChange[], parts: readonly Part[]): ChangedRange[] {
  const regions = parts.flatMap(part => [...part.changes, ...part.moves.flatMap(move => [move.from, move.to])])
  const isCovered = (path: string, at: Version, line: number) =>
    regions.some(region => region.path === path && region.at === at && line >= region.start && line <= region.end)

  return files
    .filter(file => !isGenerated(file.path))
    .flatMap(file =>
      changeBlocks(file.patch).flatMap(block => {
        const at = namedSide(block)
        const path = pathAt(file, at)
        const uncovered = linesAt(block, at).filter(line => !isCovered(path, at, line))

        return spansOf(uncovered).map(span => ({ path, at, ...span }))
      }),
    )
}

export function generatedPaths(files: readonly FileChange[]): string[] {
  return files.filter(file => isGenerated(file.path)).map(file => file.path)
}

/** map_done's answer. */
export function mapDoneReply(uncovered: readonly ChangedRange[]): string {
  if (uncovered.length === 0) return 'The map is complete.'

  const listed = uncovered.slice(0, MAX_UNCOVERED_LISTED).map(range => `- ${placeOfLines(range)}`)
  const rest = uncovered.length - listed.length
  if (rest > 0) listed.push(`- …and ${rest} more`)

  return [
    "These changed lines are in no part yet. Add each to a part (report_part with a part's id replaces it), then call map_done again.",
    ...listed,
  ].join('\n')
}

/**
 * The side a block's lines are named by. A changed line is named by its new side, and its removed
 * lines go with it; only a pure deletion has nothing there to name.
 */
const namedSide = (block: ChangeBlock): Version => (block.added.length > 0 ? 'head' : 'base')

/** The block's line numbers at a version: its added lines at head, its removed ones at base. */
function linesAt(block: ChangeBlock, at: Version): number[] {
  if (at === 'head') return block.added.flatMap(line => line.newLine ?? [])

  return block.removed.flatMap(line => line.oldLine ?? [])
}

/** A file's path at a version: a renamed file is at its old path at base. */
const pathAt = (file: FileChange, at: Version) => (at === 'head' ? file.path : (file.previousPath ?? file.path))

/** Consecutive line numbers, as one span each. */
function spansOf(lines: readonly number[]): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = []

  for (const line of lines) {
    const last = spans.at(-1)

    if (last && last.end === line - 1) last.end = line
    else spans.push({ start: line, end: line })
  }

  return spans
}
