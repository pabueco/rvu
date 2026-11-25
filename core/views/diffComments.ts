import { placeOf } from '../domain/codeLocation'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { Actor, CommentPlace, DiffSide, PendingReviewComment, PullSnapshot, Viewer } from '../domain/types'
import { writtenOnOlderHead, type NewCommentDraft } from '../drafts/drafts'

/** A review thread as a file's diff shows it. */
export interface DiffThread {
  /** The thread's key, or `pending:<comment id>` for a thread that exists only in the pending review. */
  key: string
  path: string
  place: CommentPlace | null
  resolved: boolean
  needsYou: boolean
  /** One per comment, oldest first, the viewer's pending ones included. */
  authors: Actor[]
  /** Null for a thread that so far exists only in the viewer's pending review. */
  view: ThreadView | null
  pending: PendingReviewComment | null
}

export type CommentFilter =
  { kind: 'commented' } | { kind: 'person'; login: string } | { kind: 'people' } | { kind: 'bots' }

export interface CommentOptions {
  filter: CommentFilter | null
  hideResolved: boolean
  /** Bots that count as people. */
  countedBots: string[]
  viewerLogin: string
}

export interface CommentMenu {
  /** Files with a thread. */
  files: number
  /** Comments the viewer wrote. */
  viewer: number
  /** Everyone but the viewer who commented, most comments first, then by login. */
  people: { actor: Actor; comments: number }[]
  /** Comments by people other than the viewer. */
  peopleTotal: number
  botsTotal: number
}

/** The PR's code threads, plus each comment that so far exists only in the viewer's pending review. */
export function diffThreadsOf(snapshot: PullSnapshot, views: ThreadView[], viewer: Viewer): DiffThread[] {
  const codeViews = views.filter(v => v.thread.prKey === snapshot.pr.key && v.thread.kind === 'code' && v.thread.path)
  const threads = codeViews.map((view): DiffThread => ({
    key: view.thread.key,
    path: view.thread.path!,
    place: placeOf(view.thread),
    resolved: view.thread.isResolved,
    needsYou: view.state === 'needs_you',
    authors: authorsOf(snapshot, view.thread.key),
    view,
    pending: null,
  }))
  const viewerActor: Actor = { login: viewer.login, kind: 'user' }
  const pendingOnly = (snapshot.pendingReview?.comments ?? [])
    .filter(c => c.threadKey === null)
    .map((pending): DiffThread => ({
      key: `pending:${pending.id}`,
      path: pending.path,
      place: pending.place ?? null,
      resolved: false,
      needsYou: false,
      authors: [viewerActor],
      view: null,
      pending,
    }))
  return [...threads, ...pendingOnly]
}

/** Hidden comments say nothing about who took part. */
function authorsOf(snapshot: PullSnapshot, threadKey: string): Actor[] {
  return snapshot.events
    .filter(e => e.threadKey === threadKey && e.kind === 'comment' && !e.minimized)
    .sort((a, b) => a.at.localeCompare(b.at))
    .flatMap(e => (e.actor ? [e.actor] : []))
}

const isBot = (actor: Actor, countedBots: string[]) =>
  actor.kind === 'bot' && !countedBots.some(login => sameLogin(actor.login, login))

const isOtherPerson = (actor: Actor, options: Pick<CommentOptions, 'countedBots' | 'viewerLogin'>) =>
  !isBot(actor, options.countedBots) && !sameLogin(actor.login, options.viewerLogin)

function matches(thread: DiffThread, filter: CommentFilter | null, options: CommentOptions): boolean {
  switch (filter?.kind) {
    case undefined:
    case 'commented':
      return true
    case 'person':
      return thread.authors.some(a => sameLogin(a.login, filter.login))
    case 'people':
      return thread.authors.some(a => isOtherPerson(a, options))
    case 'bots':
      return thread.authors.some(a => isBot(a, options.countedBots))
  }
}

export function shownThreads(threads: DiffThread[], options: CommentOptions): DiffThread[] {
  return threads.filter(t => !(options.hideResolved && t.resolved) && matches(t, options.filter, options))
}

export function commentMenu(threads: DiffThread[], options: Omit<CommentOptions, 'filter'>): CommentMenu {
  const counted = shownThreads(threads, { ...options, filter: null })
  const authors = counted.flatMap(t => t.authors)
  const others = new Map<string, { actor: Actor; comments: number }>()
  for (const actor of authors) {
    if (sameLogin(actor.login, options.viewerLogin)) continue
    const key = actor.login.toLowerCase()
    const entry = others.get(key) ?? { actor, comments: 0 }
    entry.comments++
    others.set(key, entry)
  }
  return {
    files: new Set(counted.map(t => t.path)).size,
    viewer: authors.filter(a => sameLogin(a.login, options.viewerLogin)).length,
    people: [...others.values()].sort((a, b) => b.comments - a.comments || a.actor.login.localeCompare(b.actor.login)),
    peopleTotal: authors.filter(a => isOtherPerson(a, options)).length,
    botsTotal: authors.filter(a => isBot(a, options.countedBots)).length,
  }
}

export function threadCountsByPath(threads: DiffThread[]): Map<string, { count: number; needsYou: boolean }> {
  const counts = new Map<string, { count: number; needsYou: boolean }>()
  for (const thread of threads) {
    const entry = counts.get(thread.path) ?? { count: 0, needsYou: false }
    counts.set(thread.path, { count: entry.count + 1, needsYou: entry.needsYou || thread.needsYou })
  }
  return counts
}

export interface CommentLines {
  side: DiffSide
  start: number
  end: number
}

/** Something a file's diff shows: a thread, or a new comment being written. */
export type CommentItem = { key: string; lines: CommentLines | null } & (
  { kind: 'thread'; thread: DiffThread } | { kind: 'draft'; draft: NewCommentDraft }
)
export type PlacedComment = CommentItem & { lines: CommentLines }

const linesOf = (place: CommentPlace | null): CommentLines | null =>
  place?.subject === 'lines' ? { side: place.side, start: place.start, end: place.end } : null

/**
 * What goes at lines, and what goes above the first hunk: file comments, then outdated
 * threads, then drafts written on an earlier version, whose lines may have moved since.
 */
export function commentItems(threads: DiffThread[], drafts: NewCommentDraft[], headOid: string) {
  const ranked = [
    ...threads.map(thread => ({
      item: { kind: 'thread' as const, key: thread.key, thread, lines: linesOf(thread.place) },
      rank: thread.place ? 0 : 1,
    })),
    ...drafts.map(draft => {
      const older = writtenOnOlderHead(draft, { headOid })
      return {
        item: {
          kind: 'draft' as const,
          key: draft.threadKey,
          draft,
          lines: older ? null : linesOf(draft.anchor.place),
        },
        rank: older ? 2 : 0,
      }
    }),
  ]
  const above = ranked.filter(({ item }) => !item.lines).sort((a, b) => a.rank - b.rank)
  return {
    above: above.map(({ item }): CommentItem => item),
    onLines: ranked.flatMap(({ item }): PlacedComment[] => (item.lines ? [{ ...item, lines: item.lines }] : [])),
  }
}
