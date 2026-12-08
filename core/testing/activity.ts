import { DEFAULT_POLICY } from '../domain/threadState'
import { emptyLocalState } from '../domain/threadView'
import type { Actor, ConvEvent, PullRequest, ThreadRecord, Viewer } from '../domain/types'
import type { ActivityLine, LineContext } from '../views/activityLines'
import { codeThread, comment } from './builders'

// Events and threads for the Activity page's tests, on Thursday 2026-12-03.

export const viewer: Viewer = { login: 'me', teams: [] }
export const jonas: Actor = { login: 'jonas', kind: 'user' }
export const ben: Actor = { login: 'ben', kind: 'user' }
export const ciBot: Actor = { login: 'ci-bot', kind: 'bot' }

export const context: LineContext = { viewer, local: emptyLocalState(), policy: DEFAULT_POLICY }

export const t = (minute: number) => `2026-12-03T10:${String(minute).padStart(2, '0')}:00Z`

export function mainThread(p: PullRequest): ThreadRecord {
  return { ...codeThread(p, 'main'), key: `${p.key}:main`, kind: 'main', path: null, lineRange: null }
}

let eventCount = 0

export function review(
  p: PullRequest,
  actor: Actor,
  at: string,
  state: string,
  extra: Partial<ConvEvent> = {},
): ConvEvent {
  const id = `review${eventCount++}`
  const shown = Boolean(extra.body?.trim()) || state !== 'COMMENTED'
  return {
    id,
    kind: 'review',
    prKey: p.key,
    at,
    actor,
    body: '',
    reviewState: state,
    inlineCommentCount: 0,
    ...(shown ? { threadKey: `${p.key}:r:${id}` } : {}),
    ...extra,
  }
}

/** The thread GitHub gives a review that says something. */
export function summaryThread(p: PullRequest, event: ConvEvent): ThreadRecord {
  return { ...mainThread(p), key: event.threadKey!, kind: 'review_summary' }
}

export function push(p: PullRequest, actor: Actor | null, at: string, extra: Partial<ConvEvent> = {}): ConvEvent {
  return { id: `${p.key}:push${eventCount++}`, kind: 'push', prKey: p.key, at, actor, commit: 'abcdef1234', ...extra }
}

/** An inline comment filed in a review. */
export function inline(thread: ThreadRecord, actor: Actor, at: string, reviewId: string): ConvEvent {
  return { ...comment(thread.key, thread.prKey, actor, at), reviewId }
}

export const reviewLine = (line: ActivityLine | undefined) => {
  if (line?.kind !== 'review') throw new Error(`Expected a review line, got ${line?.kind}`)
  return line
}
