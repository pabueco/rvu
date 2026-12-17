import { fenced } from '../domain/codeFence'
import { linesIn, placeOf, sideLines, type LineSpan } from '../domain/codeLocation'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'

export interface MentionableUser {
  login: string
  name: string | null
}

export interface PrEditorContext {
  kind: 'pr'
  repo: string
  /** Logins to offer first when @-mentioning. */
  participants: string[]
  /** Gets a suggestion block of the lines commented on. Null where there's nothing to suggest on. */
  suggestion: (() => string | Promise<string>) | null
  /** Opened by "Continue on GitHub". */
  webUrl: string
}

/** What an editor needs to know about where its text goes: to GitHub, or into a comment on a document. */
export type EditorContext = PrEditorContext | { kind: 'document'; documentId: string }

type ThreadOfEditor = Pick<ThreadRecord, 'kind' | 'path' | 'place' | 'lineRange' | 'isOutdated' | 'url'>

interface ViewOfEditor {
  pr: Pick<ThreadView['pr'], 'repo' | 'headOid'>
  thread: ThreadOfEditor
  messages: Pick<ThreadView['messages'][number], 'actor'>[]
}

/** A file's text at a commit, or null when it can't be read. */
type ReadFile = (commit: string, path: string) => Promise<string | null>

export function editorContextOf(view: ViewOfEditor, readFile: ReadFile): PrEditorContext {
  return {
    kind: 'pr',
    repo: view.pr.repo,
    participants: [...new Set(view.messages.flatMap(m => (m.actor ? [m.actor.login] : [])))],
    suggestion: threadSuggestion(view, readFile),
    webUrl: view.thread.url,
  }
}

/**
 * Logins typed by hand: one per line, or with commas, with or without the @. A bot's
 * `[bot]` goes too, since logins are stored without it.
 */
export function parseLogins(text: string): string[] {
  const logins = text
    .split(/[\s,]+/)
    .map(login => login.replace(/^@/, '').replace(/\[bot\]$/i, ''))
    .filter(Boolean)
  return [...new Set(logins)]
}

/**
 * Candidates for an @-mention: people already in this thread first, then
 * logins that start with the query, then names or logins containing it.
 */
export function rankMentions(
  query: string,
  users: MentionableUser[],
  participants: string[] = [],
  limit = 8,
): MentionableUser[] {
  const q = query.toLowerCase()
  const inThread = new Set(participants.map(p => p.toLowerCase()))
  const score = (u: MentionableUser) => {
    const login = u.login.toLowerCase()
    const name = u.name?.toLowerCase() ?? ''
    if (login.startsWith(q)) return inThread.has(login) ? 0 : 1
    if (name.split(/\s+/).some(part => part.startsWith(q))) return inThread.has(login) ? 2 : 3
    if (login.includes(q) || name.includes(q)) return 4
    return null
  }
  return users
    .map(u => ({ u, s: score(u) }))
    .filter((x): x is { u: MentionableUser; s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.u.login.localeCompare(b.u.login))
    .slice(0, limit)
    .map(x => x.u)
}

/** Text as a Markdown quote, with a blank line after it for the reply to start on. */
export function quoteBlock(text: string): string {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map(line => (line ? `> ${line}` : '>'))
  return `${lines.join('\n')}\n\n`
}

/** A suggestion block that starts as these lines. */
export const suggestionBlock = (lines: string[]): string => `${fenced(lines.join('\n'), 'suggestion')}\n`

/**
 * The lines a thread is at now, where they can be suggested on: GitHub only applies suggestions to
 * the new side of the current diff.
 */
function suggestibleLines(thread: ThreadOfEditor): LineSpan | null {
  if (thread.isOutdated) return null
  const lines = sideLines(placeOf(thread))
  return lines?.side === 'new' ? lines : null
}

/**
 * Reads a suggestion block of the lines a thread is at now. They come from the file at the PR's
 * head, as the thread's hunk stays as it was at the first comment.
 */
function threadSuggestion({ pr, thread }: ViewOfEditor, readFile: ReadFile): PrEditorContext['suggestion'] {
  const { path } = thread
  const lines = suggestibleLines(thread)
  if (!lines || !path) return null

  return async () => {
    const text = await readFile(pr.headOid, path)
    const code = text === null ? [] : linesIn(text, lines)
    if (!code.length) throw new Error(`Couldn’t read these lines of ${path}.`)
    return suggestionBlock(code)
  }
}
