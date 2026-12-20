import { isSettled, itemOutcome, type Item, type ItemAnswer } from '@core/agents/reports'
import type { SideLine } from '@core/domain/codeLocation'
import { parseDiffHunk, type DiffLine } from '@core/domain/diffHunk'
import type { FileChange, FileStatus } from '@core/domain/prFiles'
import { fileOf } from '@core/domain/threadActivity'
import type { ThreadView } from '@core/domain/threadView'
import type { ThreadRecord } from '@core/domain/types'
import { matchLines, matchSpans, textMatcher, type LineMatch, type MatchOptions, type Span } from './textMatch'

/** Whole files searches each changed file's new version and its removed lines, changed lines only the patch's changes. */
export type FileScope = 'whole' | 'changed'

export interface SearchInput {
  term: string
  options: MatchOptions
  scope: FileScope
  threads: ThreadView[]
  /** The agent items, each with who reported it (`reporterName` of its report) and its PR's number. */
  items: { item: Item; reporter: string; prNumber: number }[]
  /** Text: the file's whole new version; null when it isn't read (yet) or couldn't be. */
  files: { file: FileChange; text: string | null }[]
}

/** A matching line. Its side is 'old' only for a removed line. */
export interface LineHit extends SideLine {
  text: string
  change: 'added' | 'removed' | null
  spans: Span[]
}

export interface FileResult {
  path: string
  status: FileStatus
  /** Matches in the path itself, for marking the header. */
  nameSpans: Span[]
  hits: LineHit[]
  /** Whole files was asked for, but only the changed lines could be searched. */
  changedOnly: boolean
  /** Its matches, in its name and its lines. */
  count: number
}

export interface Snippet {
  text: string
  spans: Span[]
}

export interface ThreadResult {
  threadKey: string
  prKey: string
  prNumber: number
  kind: ThreadRecord['kind']
  /** "Description", "Main thread", "Review" or `deliver.ts:41`. */
  place: string
  /** Who wrote in the thread, oldest first, without repeats. */
  people: string[]
  resolved: boolean
  /** The first matching comment, to open the thread at. */
  messageId: string
  snippet: Snippet
  count: number
}

export interface ItemResult {
  prKey: string
  prNumber: number
  key: string
  title: Snippet
  /** The first matching line of its text, as a thread's snippet; null when only the title matches. */
  snippet: Snippet | null
  reporter: string
  /** Dismissed or done. */
  answered: boolean
  outcome: ItemAnswer['kind'] | null
  count: number
}

export interface PrSearchResults {
  files: FileResult[]
  fileMatches: number
  threads: ThreadResult[]
  threadMatches: number
  items: ItemResult[]
  itemMatches: number
}

export type SearchGroup = 'files' | 'conversation' | 'agent'

export type SearchRow =
  | { kind: 'file'; file: FileResult; folded: boolean }
  | { kind: 'hit'; path: string; hit: LineHit }
  | { kind: 'thread'; thread: ThreadResult }
  | { kind: 'item'; item: ItemResult }

/** What picking a result shows: a line of a file, a thread at a comment, or an agent item. */
export type SearchPick =
  | ({ kind: 'file'; path: string } & SideLine)
  | { kind: 'thread'; threadKey: string; messageId: string }
  | { kind: 'item'; prKey: string; key: string }

const MIN_TERM_LENGTH = 2
/** How much of a line a snippet keeps before its first match. */
const SNIPPET_LEAD = 30

const spanCount = (lines: LineMatch[]) => lines.reduce((sum, line) => sum + line.spans.length, 0)
const sum = (counts: number[]) => counts.reduce((total, count) => total + count, 0)

/** The line from shortly before its first match, with `…` where it was cut. */
function snippetOf({ text, spans }: LineMatch): Snippet {
  const cut = Math.max(0, spans[0]!.start - SNIPPET_LEAD)
  if (cut === 0) return { text, spans }

  const shift = cut - 1
  return {
    text: `…${text.slice(cut)}`,
    spans: spans.map(span => ({ start: span.start - shift, end: span.end - shift })),
  }
}

/** The patch's added and removed lines that match, in the patch's order. */
function changedHits(patch: DiffLine[], matcher: RegExp): LineHit[] {
  return patch.flatMap((line): LineHit[] => {
    if (line.type !== 'add' && line.type !== 'del') return []

    const spans = matchSpans(line.text, matcher)
    if (spans.length === 0) return []

    return line.type === 'add'
      ? [{ side: 'new', line: line.newLine!, text: line.text, change: 'added', spans }]
      : [{ side: 'old', line: line.oldLine!, text: line.text, change: 'removed', spans }]
  })
}

/**
 * Where each removed line goes among the new version's lines: before the new line that follows
 * it in the patch, or after the hunk's last new line when nothing follows it there.
 */
function removedPositions(patch: DiffLine[]): Map<number, number> {
  const positions = new Map<number, number>()
  let waiting: number[] = []
  let lastNew: number | null = null

  const place = (position: number) => {
    for (const oldLine of waiting) positions.set(oldLine, position)
    waiting = []
  }

  for (const line of patch) {
    if (line.type === 'hunk') {
      place(lastNew === null ? Infinity : lastNew + 1)
      lastNew = null
    } else if (line.type === 'del') {
      waiting.push(line.oldLine!)
    } else {
      place(line.newLine!)
      lastNew = line.newLine
    }
  }
  place(lastNew === null ? Infinity : lastNew + 1)

  return positions
}

/** Every matching line of the new version, with the removed lines placed where the diff shows them. */
function wholeHits(text: string, patch: DiffLine[], matcher: RegExp): LineHit[] {
  const added = new Set(patch.flatMap(line => (line.type === 'add' ? [line.newLine!] : [])))
  const newHits: LineHit[] = matchLines(text, matcher).map(({ line, text: lineText, spans }) => ({
    side: 'new',
    line,
    text: lineText,
    change: added.has(line) ? 'added' : null,
    spans,
  }))
  const removed = changedHits(patch, matcher).filter(hit => hit.side === 'old')

  // A removed line goes just before the new line it's placed at. The sort is stable, so removed
  // lines at one place keep their order in the patch.
  const positions = removedPositions(patch)
  const at = (hit: LineHit) => (hit.side === 'old' ? (positions.get(hit.line) ?? Infinity) - 0.5 : hit.line)

  return [...removed, ...newHits].sort((a, b) => at(a) - at(b))
}

function searchFile(
  { file, text }: SearchInput['files'][number],
  scope: FileScope,
  matcher: RegExp,
): FileResult | null {
  const patch = parseDiffHunk(file.patch)
  // A removed file has no new version: its removed lines are all of it.
  const whole = scope === 'whole' && file.status !== 'removed'
  const hits = whole && text !== null ? wholeHits(text, patch, matcher) : changedHits(patch, matcher)
  const nameSpans = matchSpans(file.path, matcher)

  if (hits.length === 0 && nameSpans.length === 0) return null

  return {
    path: file.path,
    status: file.status,
    nameSpans,
    hits,
    changedOnly: whole && text === null && file.patch !== null,
    count: nameSpans.length + sum(hits.map(hit => hit.spans.length)),
  }
}

function placeOf(thread: ThreadRecord): string {
  if (thread.kind === 'description') return 'Description'
  if (thread.kind === 'review_summary') return 'Review'
  return fileOf(thread) ?? 'Main thread'
}

function searchThread(view: ThreadView, matcher: RegExp): ThreadResult | null {
  // The description opens the main thread too, but it's found as the description.
  const messages = view.messages.filter(message => message.kind !== 'description' || view.thread.kind === 'description')

  let first: { messageId: string; snippet: Snippet } | null = null
  let count = 0
  for (const message of messages) {
    const lines = matchLines(message.body ?? '', matcher)
    if (lines.length === 0) continue

    count += spanCount(lines)
    first ??= { messageId: message.id, snippet: snippetOf(lines[0]!) }
  }
  if (!first) return null

  const logins = messages.flatMap(message => (message.actor ? [message.actor.login] : []))
  return {
    threadKey: view.thread.key,
    prKey: view.pr.key,
    prNumber: view.pr.number,
    kind: view.thread.kind,
    place: placeOf(view.thread),
    people: [...new Set(logins)],
    resolved: view.thread.isResolved,
    ...first,
    count,
  }
}

function searchItem({ item, reporter, prNumber }: SearchInput['items'][number], matcher: RegExp): ItemResult | null {
  const titleSpans = matchSpans(item.title, matcher)
  const lines = matchLines(item.text, matcher)
  const count = titleSpans.length + spanCount(lines)
  if (count === 0) return null

  return {
    prKey: item.prKey,
    prNumber,
    key: item.key,
    title: { text: item.title, spans: titleSpans },
    snippet: lines[0] ? snippetOf(lines[0]) : null,
    reporter,
    answered: isSettled(item),
    outcome: itemOutcome(item),
    count,
  }
}

/** Every match of the term in the PR's files, threads and agent items, in their order. Null below two characters. */
export function searchPr({ term, options, scope, threads, items, files }: SearchInput): PrSearchResults | null {
  if (term.trim().length < MIN_TERM_LENGTH) return null
  const matcher = textMatcher(term, options)!

  const fileResults = files.flatMap(file => searchFile(file, scope, matcher) ?? [])
  const threadResults = threads.flatMap(view => searchThread(view, matcher) ?? [])
  const itemResults = items.flatMap(entry => searchItem(entry, matcher) ?? [])

  return {
    files: fileResults,
    fileMatches: sum(fileResults.map(file => file.count)),
    threads: threadResults,
    threadMatches: sum(threadResults.map(thread => thread.count)),
    items: itemResults,
    itemMatches: sum(itemResults.map(entry => entry.count)),
  }
}

/** The rows of one group in order, a folded file without its hits. The list draws them and the keys step through them. */
export function searchRows(results: PrSearchResults, group: SearchGroup, folded: ReadonlySet<string>): SearchRow[] {
  if (group === 'conversation') return results.threads.map(thread => ({ kind: 'thread', thread }))
  if (group === 'agent') return results.items.map(item => ({ kind: 'item', item }))

  return results.files.flatMap(file => {
    const isFolded = folded.has(file.path)
    const header: SearchRow = { kind: 'file', file, folded: isFolded }
    if (isFolded) return [header]

    return [header, ...file.hits.map(hit => ({ kind: 'hit' as const, path: file.path, hit }))]
  })
}

/** What picking a row shows. A file's header isn't a result. */
export function pickFor(row: SearchRow): SearchPick | null {
  if (row.kind === 'hit') return { kind: 'file', path: row.path, side: row.hit.side, line: row.hit.line }
  if (row.kind === 'thread') return { kind: 'thread', threadKey: row.thread.threadKey, messageId: row.thread.messageId }
  if (row.kind === 'item') return { kind: 'item', prKey: row.item.prKey, key: row.item.key }
  return null
}

/** Tells picks apart, and rows by the pick they make. */
export function pickKey(target: SearchPick): string {
  if (target.kind === 'file') return `file:${target.path}:${target.side}:${target.line}`
  if (target.kind === 'thread') return `thread:${target.threadKey}`
  return `item:${target.prKey}:${target.key}`
}
