import { parseDiffHunk } from '../domain/diffHunk'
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
  /** A suggestion block of the lines commented on, or null. */
  suggestion: string | null
  /** Opened by "Continue on GitHub". */
  webUrl: string
}

/** What an editor needs to know about where its text goes: to GitHub, or into a comment on a document. */
export type EditorContext = PrEditorContext | { kind: 'document'; documentId: string }

export function editorContextOf(view: {
  pr: Pick<ThreadView['pr'], 'repo'>
  thread: Pick<ThreadRecord, 'kind' | 'diffHunk' | 'lineRange' | 'isOutdated' | 'url'>
  messages: Pick<ThreadView['messages'][number], 'actor'>[]
}): PrEditorContext {
  return {
    kind: 'pr',
    repo: view.pr.repo,
    participants: [...new Set(view.messages.flatMap(m => (m.actor ? [m.actor.login] : [])))],
    suggestion: suggestionBlock(view.thread),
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

/**
 * A suggestion block holding the lines the thread is about. GitHub only applies
 * suggestions to the current version of a line, so there's none for an outdated
 * thread.
 */
export function suggestionBlock(
  thread: Pick<ThreadRecord, 'kind' | 'diffHunk' | 'lineRange' | 'isOutdated'>,
): string | null {
  if (thread.kind !== 'code' || thread.isOutdated || !thread.diffHunk) return null
  const end = thread.lineRange?.end
  if (!end) return null
  const start = thread.lineRange?.start ?? end
  const lines = parseDiffHunk(thread.diffHunk)
    .filter(l => l.type !== 'del' && l.newLine !== null && l.newLine >= start && l.newLine <= end)
    .map(l => l.text)
  if (!lines.length) return null
  // A fence longer than any in the code, so backticks in it can't close the block.
  const longest = Math.max(2, ...lines.map(l => l.match(/`+/g)?.reduce((n, run) => Math.max(n, run.length), 0) ?? 0))
  const fence = '`'.repeat(longest + 1)
  return `${fence}suggestion\n${lines.join('\n')}\n${fence}\n`
}
