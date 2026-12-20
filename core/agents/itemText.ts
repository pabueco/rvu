// An item as text for an agent and for GitHub, and where a comment made from it goes.
import { fenced } from '../domain/codeFence'
import { fileName, linesIn, pathWithLines } from '../domain/codeLocation'
import { shortSha } from '../domain/words'
import { answerForGitHub, type GitHubNames } from './answer'
import {
  markedFirst,
  placeOfLines,
  type CodeLines,
  type ItemReference,
  type LinesCode,
  type Reference,
} from './references'
import { noteOf, type AgentResponse, type Item } from './reports'

function fencedCode(code: LinesCode, lines: CodeLines): string {
  if (code.kind === 'diff') return fenced(code.hunk, 'diff')

  return fenced(linesIn(code.text, lines).join('\n'), '')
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

const RESPONSE_VERBS = { agree: 'agrees', disagree: 'disagrees', done: 'says it’s done' } as const

/** What an agent responded: its note, then what it points at, as `[n] place`. */
function responseForAgent({ agent, kind, note, references }: AgentResponse): string {
  const places = references.map((reference, index) => `[${index + 1}] ${referenceForAgent(reference, () => null)}`)

  return [`${agent.name} ${RESPONSE_VERBS[kind]}: ${note}`, ...places].join('\n')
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
    ...item.responses.map(responseForAgent),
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
