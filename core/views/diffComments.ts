import { placeOf, sideLines, type SideLines } from '../domain/codeLocation'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { Actor, CommentPlace, PendingReviewComment, PullSnapshot, Viewer } from '../domain/types'
import { writtenOnOlderHead, type NewCommentDraft } from '../drafts/drafts'

/** A review thread as a file's diff shows it. */
export interface DiffThread {
  /** The thread's key, or `pending:<comment id>` for a thread that exists only in the pending review. */
  key: string
  path: string
  place: CommentPlace | null
  resolved: boolean
  /** The viewer marked it done here, until someone writes again. */
  done: boolean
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

/** What each author did, counted for a menu that picks people: the Comments menu, Activity's People. */
export interface AuthorCounts {
  /** By the viewer. */
  viewer: number
  /** Everyone but the viewer, most first, then by login. */
  people: { actor: Actor; count: number }[]
  /** By people other than the viewer and uncounted bots. */
  peopleTotal: number
  botsTotal: number
}

export interface CommentMenu extends AuthorCounts {
  /** Files with a thread. */
  files: number
}

/**
 * The PR's code threads, plus each comment that so far exists only in the viewer's pending
 * review. Logins the viewer ignores don't count as taking part.
 */
export function diffThreadsOf(
  snapshot: PullSnapshot,
  views: ThreadView[],
  viewer: Viewer,
  ignoredLogins: string[],
): DiffThread[] {
  const codeViews = views.filter(v => v.thread.prKey === snapshot.pr.key && v.thread.kind === 'code' && v.thread.path)
  const threads = codeViews.map((view): DiffThread => ({
    key: view.thread.key,
    path: view.thread.path!,
    place: placeOf(view.thread),
    resolved: view.thread.isResolved,
    done: view.state === 'done',
    needsYou: view.state === 'needs_you',
    authors: authorsOf(snapshot, view.thread.key, ignoredLogins),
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
      done: false,
      needsYou: false,
      authors: [viewerActor],
      view: null,
      pending,
    }))
  return [...threads, ...pendingOnly]
}

/**
 * Outdated on its own PR: GitHub no longer has its lines at the PR's head. Not the same as having
 * no place in the diff on screen, which a stack's combined diff can't always give it.
 */
export const isOutdated = (thread: DiffThread) => thread.view !== null && placeOf(thread.view.thread) === null

/** Hidden comments say nothing about who took part. */
function authorsOf(snapshot: PullSnapshot, threadKey: string, ignoredLogins: string[]): Actor[] {
  return snapshot.events
    .filter(e => e.threadKey === threadKey && e.kind === 'comment' && !e.minimized)
    .sort((a, b) => a.at.localeCompare(b.at))
    .flatMap(({ actor }) => (actor && !ignoredLogins.some(login => sameLogin(actor.login, login)) ? [actor] : []))
}

/** A bot nobody asked to count, so its comments don't make a thread a conversation. */
export const isBot = (actor: Actor, countedBots: string[]) =>
  actor.kind === 'bot' && !countedBots.some(login => sameLogin(actor.login, login))

/** Someone who isn't the viewer or an uncounted bot. */
export const isOtherPerson = (actor: Actor, options: Pick<CommentOptions, 'countedBots' | 'viewerLogin'>) =>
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
  return { files: new Set(counted.map(t => t.path)).size, ...countAuthors(authors, options) }
}

/** Counts each actor once per time they appear. */
export function countAuthors(
  authors: Actor[],
  options: Pick<CommentOptions, 'countedBots' | 'viewerLogin'>,
): AuthorCounts {
  const others = new Map<string, { actor: Actor; count: number }>()
  for (const actor of authors) {
    if (sameLogin(actor.login, options.viewerLogin)) continue
    const key = actor.login.toLowerCase()
    const entry = others.get(key) ?? { actor, count: 0 }
    entry.count++
    others.set(key, entry)
  }

  return {
    viewer: authors.filter(a => sameLogin(a.login, options.viewerLogin)).length,
    people: [...others.values()].sort((a, b) => b.count - a.count || a.actor.login.localeCompare(b.actor.login)),
    peopleTotal: authors.filter(a => isOtherPerson(a, options)).length,
    botsTotal: authors.filter(a => isBot(a, options.countedBots)).length,
  }
}

/** Per file, its threads and how many of them need the viewer. */
export interface ThreadCount {
  count: number
  needsYou: number
}

export function threadCountsByPath(threads: DiffThread[]): Map<string, ThreadCount> {
  const counts = new Map<string, ThreadCount>()
  for (const thread of threads) {
    const entry = counts.get(thread.path) ?? { count: 0, needsYou: 0 }
    counts.set(thread.path, { count: entry.count + 1, needsYou: entry.needsYou + (thread.needsYou ? 1 : 0) })
  }
  return counts
}

/** Something a file's diff shows: a thread, or a new comment being written. */
export type CommentItem = { key: string; lines: SideLines | null } & (
  { kind: 'thread'; thread: DiffThread } | { kind: 'draft'; draft: NewCommentDraft }
)
export type PlacedComment = CommentItem & { lines: SideLines }

/**
 * What goes at lines, and what goes above the first hunk: file comments, then outdated
 * threads, then drafts written on an earlier version, whose lines may have moved since.
 */
export function commentItems(threads: DiffThread[], drafts: NewCommentDraft[], headOid: string) {
  const ranked = [
    ...threads.map(thread => ({
      item: { kind: 'thread' as const, key: thread.key, thread, lines: sideLines(thread.place) },
      rank: thread.place ? 0 : 1,
    })),
    ...drafts.map(draft => {
      const older = writtenOnOlderHead(draft, { headOid })
      return {
        item: {
          kind: 'draft' as const,
          key: draft.threadKey,
          draft,
          lines: older ? null : sideLines(draft.anchor.place),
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
