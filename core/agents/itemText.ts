// An item as text for an agent and for GitHub, and where a comment made from it goes.
import { fileLines, fileName, pathWithLines } from '../domain/codeLocation'
import { clipChanges, parseDiffHunk, splitHunks } from '../domain/diffHunk'
import { mapLine, ownChanges } from '../domain/ownChanges'
import type { FileChange } from '../domain/prFiles'
import { fenced } from '../domain/threadForAgent'
import type { CommentPlace } from '../domain/types'
import { shortSha } from '../domain/words'
import { answerForGitHub, type GitHubNames } from './answer'
import {
  markedFirst,
  placeOfLines,
  type CodeLines,
  type ItemReference,
  type LinesCode,
  type LinesOrFile,
  type Reference,
} from './references'
import { noteOf, type Item } from './reports'

function fencedCode(code: LinesCode, { start, end }: CodeLines): string {
  if (code.kind === 'diff') return fenced(code.hunk, 'diff')

  return fenced(
    fileLines(code.text)
      .slice(start - 1, end)
      .join('\n'),
    '',
  )
}

function referenceForAgent(reference: Reference, codeOf: (lines: CodeLines) => LinesCode | null): string {
  switch (reference.kind) {
    case 'lines': {
      const code = codeOf(reference)
      const place = placeOfLines(reference)
      return code ? `${place}\n${fencedCode(code, reference)}` : place
    }
    case 'file':
      return `\`${reference.path}\``
    case 'comment':
      return `comment ${reference.threadKey}`
    case 'item':
      return `item ${reference.itemKey}`
  }
}

/**
 * An item as text for a coding agent's prompt, as `threadForAgent` does a thread. `codeOf` gives the code at a
 * reference's lines, as the item's agent read it.
 */
export function itemForAgent(
  item: Item,
  pr: { number: number },
  codeOf: (lines: CodeLines) => LinesCode | null,
): string {
  // The checkout may have moved on since. A snapshot's commit would tell the agent nothing.
  const readAt = item.code && !item.code.snapshot ? `, read at ${shortSha(item.code.head)}` : ''
  const note = noteOf(item)

  return [
    `${item.key}: ${item.title} (PR #${pr.number}${readAt})`,
    ...(item.labels.length > 0 ? [`Labels: ${item.labels.join(', ')}`] : []),
    item.text,
    ...item.references.map((reference, index) => `[${index + 1}] ${referenceForAgent(reference, codeOf)}`),
    ...(note ? [`The developer's note: ${note}`] : []),
  ].join('\n\n')
}

/**
 * The first lines or file an item points at, the marked ones first: "export.ts:20", and "before this PR" for lines at
 * base.
 */
export const itemPlace = ({ references }: { references: readonly ItemReference[] }): string | null =>
  markedFirst(references, firstPlace)

function firstPlace(references: readonly ItemReference[]): string | null {
  const lines = references.find(reference => reference.kind === 'lines')
  if (lines) {
    const place = pathWithLines(fileName(lines.path), lines)
    return lines.at === 'base' ? `${place} before this PR` : place
  }

  const file = references.find(reference => reference.kind === 'file')
  return file ? fileName(file.path) : null
}

const asSentence = (title: string): string => (/[.!?]$/.test(title) ? title : `${title}.`)

/** The title as a sentence, then the text with what it points at: Comment on the PR's text. */
export const itemForGitHub = (item: Item, names: GitHubNames): string =>
  `${asSentence(item.title)}\n\n${answerForGitHub(item, names)}`

/** The changed file that has them. Lines from before the PR are in a renamed file under its old name. */
export const fileOfTarget = (target: LinesOrFile, files: readonly FileChange[]): FileChange | undefined =>
  files.find(
    ({ path, previousPath }) =>
      path === target.path || (target.kind === 'lines' && target.at === 'base' && previousPath === target.path),
  )

/** The lines clipped to the diff hunk they touch, so GitHub takes the comment. */
export function commentPlace({ at, start, end }: CodeLines, patch: string | null): CommentPlace {
  const side = at === 'head' ? 'new' : 'old'

  const numbersInRange = splitHunks(parseDiffHunk(patch)).map(({ lines }) =>
    lines
      .map(line => (side === 'new' ? line.newLine : line.oldLine))
      .filter((number): number is number => number !== null && number >= start && number <= end),
  )
  const numbers = numbersInRange.find(inHunk => inHunk.length > 0)
  if (!numbers) return { subject: 'file' }

  return { subject: 'lines', side, startSide: side, start: Math.min(...numbers), end: Math.max(...numbers) }
}

/** Where the lines are once these changes are made. Only their file if they change any of them, or don't say. */
export function linesAfter(lines: CodeLines, changes: readonly FileChange[]): LinesOrFile {
  const { start, end } = lines
  const file = changes.find(file => (file.previousPath ?? file.path) === lines.path)
  if (!file) return { ...lines, kind: 'lines' }

  const { path, patch, status } = file
  // Git has no patch for a file that was only renamed.
  if (patch === null && status === 'renamed') return { ...lines, kind: 'lines', path }
  if (patch === null || clipChanges(patch, 'old', start, end)) return { kind: 'file', path }

  const movedTo = mapLine(start, { onlyOlder: [], onlyNewer: ownChanges(patch), anchors: [] })
  return { ...lines, kind: 'lines', path, start: movedTo, end: movedTo + end - start }
}

export type CommentTarget =
  { kind: 'reply'; threadKey: string } | { kind: 'lines'; lines: CodeLines } | { kind: 'file'; path: string }

/** Where a comment made from the item goes: where the item shows, if it's marked anywhere. */
export const commentTarget = ({ references }: Pick<Item, 'references'>): CommentTarget | null =>
  markedFirst(references, firstTarget)

/** In the thread it's about, else on its first lines, else on its first file. */
function firstTarget(references: readonly ItemReference[]): CommentTarget | null {
  const comment = references.find(reference => reference.kind === 'comment')
  if (comment) return { kind: 'reply', threadKey: comment.threadKey }

  const lines = references.find(reference => reference.kind === 'lines')
  if (lines) return { kind: 'lines', lines }

  const file = references.find(reference => reference.kind === 'file')
  return file ? { kind: 'file', path: file.path } : null
}
