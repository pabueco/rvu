import { diffArrays } from 'diff'
import { isGenerated, type FileChange } from '../domain/prFiles'
import { placeOfRegion } from './answer'
import { changeBlocks, type ChangeBlock } from './diff'
import type { Mechanical, Move, Part } from './parts'
import type { Region, Version } from './regions'

export interface PartContext {
  /** The ids of the parts reported so far, this part's own included. */
  partIds: ReadonlySet<string>
  files: readonly FileChange[]
  /** A checked region's lines, from its file at its version. */
  linesOf: (region: Region) => readonly string[]
}

/** Changed lines no part covers. */
export interface ChangedRange {
  path: string
  at: Version
  start: number
  end: number
}

type MechanicalPart = Extract<Part, { kind: 'mechanical' }>

const MAX_UNCOVERED_LISTED = 30

/** Why the part can't be taken as reported; empty when it can. */
export function checkPart(part: Part, context: PartContext): string[] {
  return [
    ...unchangedChangeErrors(part.changes),
    ...part.moves.flatMap((move, index) => moveErrors(move, index, context)),
    ...(part.kind === 'tests' ? coversErrors(part.covers, context.partIds) : []),
    ...(part.kind === 'mechanical' ? mechanicalErrors(part, context.files) : []),
  ]
}

function unchangedChangeErrors(changes: readonly Region[]): string[] {
  return changes.flatMap((change, index) => {
    if (change.changed) return []

    return [
      `changes[${index}] has no changed lines: changes are lines this PR changes. Put moved code in moves, and leave unchanged code out.`,
    ]
  })
}

function moveErrors(move: Move, index: number, context: PartContext): string[] {
  const name = `moves[${index}]`
  const errors: string[] = []

  if (move.from.at !== 'base' || move.to.at !== 'head') {
    errors.push(`${name}.from must be at base, and ${name}.to at head.`)
  }

  const { same, of } = moveMatch(context.linesOf(move.from), context.linesOf(move.to))
  if (same * 2 < of) errors.push(`${name} isn't a move: only ${same} of ${of} lines match.`)

  return errors
}

/** How many lines are the same, in order, ignoring each line's surrounding whitespace, out of the longer side. */
export function moveMatch(from: readonly string[], to: readonly string[]): { same: number; of: number } {
  // Trimmed, so code re-indented into a new block, or with trailing spaces or CRLF, still matches.
  const changes = diffArrays(
    from.map(line => line.trim()),
    to.map(line => line.trim()),
  )
  const same = changes
    .filter(change => !change.added && !change.removed)
    .reduce((sum, change) => sum + change.value.length, 0)

  return { same, of: Math.max(from.length, to.length) }
}

function coversErrors(covers: readonly string[], partIds: ReadonlySet<string>): string[] {
  return covers
    .filter(id => !partIds.has(id))
    .map(id => `covers names ${id}, which isn't a part yet. Report the parts it tests first.`)
}

interface MechanicalCheck {
  /** What the part claims to be, as the error names it. */
  name: string
  holds: (block: ChangeBlock) => boolean
}

function mechanicalErrors(part: MechanicalPart, files: readonly FileChange[]): string[] {
  const check = mechanicalCheck(part.mechanical)
  if (!check) return []

  return files.flatMap(file =>
    changeBlocks(file.patch)
      .filter(block => part.changes.some(region => touches(region, file, block)))
      .filter(block => !check.holds(block))
      .map(block => notOnlyError(part.id, check.name, blockRange(file, block))),
  )
}

function mechanicalCheck(mechanical: Mechanical): MechanicalCheck | null {
  switch (mechanical.kind) {
    case 'rename':
      return {
        name: `a rename of ${mechanical.from} to ${mechanical.to}`,
        holds: block => isOnlyRename(block, mechanical.from, mechanical.to),
      }
    case 'formatting':
      return { name: 'formatting', holds: isOnlyFormatting }
    case 'imports':
      return { name: 'imports', holds: isOnlyImports }
    case 'other':
      // Comment and doc typos can't be told from other edits by their text.
      return null
  }
}

/** Whether the block has an added line inside a head region, or a removed line inside a base region. */
function touches(region: Region, file: FileChange, block: ChangeBlock): boolean {
  if (region.path !== pathAt(file, region.at)) return false

  return linesAt(block, region.at).some(line => line >= region.start && line <= region.end)
}

const squash = (text: string) => text.replace(/\s+/g, '')
const textOf = (lines: ChangeBlock['removed']) => lines.map(line => line.text).join('\n')

function isOnlyRename(block: ChangeBlock, from: string, to: string): boolean {
  const added = squash(textOf(block.added))

  return renamed(textOf(block.removed), from, to).some(text => squash(text) === added)
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/**
 * The text with `from` replaced by `to`, everywhere and, for an identifier, only as a whole word:
 * renaming `row` to `line` leaves `rows` as it is, while a rename of part of a name changes it too.
 */
function renamed(text: string, from: string, to: string): string[] {
  // A replacer function, so `$&` or `$$` in the new name are taken as they are.
  const plain = text.replaceAll(from, () => to)
  if (!IDENTIFIER.test(from)) return [plain]

  // An identifier's only character with a meaning in a pattern is `$`.
  const wholeWord = new RegExp(`(?<![\\w$])${from.replaceAll('$', '\\$')}(?![\\w$])`, 'g')

  return [plain, text.replace(wholeWord, () => to)]
}

function isOnlyFormatting(block: ChangeBlock): boolean {
  return squash(textOf(block.removed)) === squash(textOf(block.added))
}

function isOnlyImports(block: ChangeBlock): boolean {
  return [...block.removed, ...block.added].every(line => isImportLine(line.text))
}

const IMPORT_LINES = [
  /^$/,
  /^(import |use |#include|require\()/,
  /^(const|let|var) [\w$]+ = require\(/,
  /^from \S+ import/,
  /^export .* from /,
  /^\} from /,
  // The parts of an import that spans lines: its entries, Go's quoted paths, and its closing brackets.
  /^(type )?[\w$]+( as [\w$]+)?,?$/,
  /^(["'])[^"']*\1,?$/,
  /^[)\]}]+;?$/,
]

const isImportLine = (text: string) => IMPORT_LINES.some(pattern => pattern.test(text.trim()))

function notOnlyError(partId: string, name: string, { path, at, start, end }: ChangedRange): string {
  // Base lines are numbered as the file was, as mapDoneReply marks them.
  const file = at === 'base' ? `${path} before this PR` : path

  if (start === end) {
    return `${partId} isn't only ${name}: line ${start} of ${file} changes more. Put it in the part whose behavior it changes.`
  }

  return `${partId} isn't only ${name}: lines ${start}-${end} of ${file} change more. Put them in the part whose behavior they change.`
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

  const listed = uncovered.slice(0, MAX_UNCOVERED_LISTED).map(range => `- ${placeOfRegion(range)}`)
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

function blockRange(file: FileChange, block: ChangeBlock): ChangedRange {
  const at = namedSide(block)
  const lines = linesAt(block, at)

  return { path: pathAt(file, at), at, start: Math.min(...lines), end: Math.max(...lines) }
}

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
