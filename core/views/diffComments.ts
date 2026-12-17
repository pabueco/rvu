import { awaitsYou, isSettled } from '../agents/reports'
import { placeOf, sideLines, type SideLines } from '../domain/codeLocation'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { Actor, CommentPlace, PullSnapshot } from '../domain/types'
import { writtenOnOlderHead, type NewCommentDraft } from '../drafts/drafts'
import type { DiffItem } from './diffItems'

/** A review thread as a file's diff shows it. */
export interface DiffThread {
  key: string
  path: string
  place: CommentPlace | null
  resolved: boolean
  /** The viewer marked it done here, until someone writes again. */
  done: boolean
  needsYou: boolean
  /** One per comment, oldest first, the viewer's pending ones included. */
  authors: Actor[]
  view: ThreadView
}

export type CommentFilter =
  | { kind: 'commented' }
  | { kind: 'person'; login: string }
  | { kind: 'people' }
  | { kind: 'bots' }
  /** The items agents reported here. They aren't comments, so every other pick leaves them out. */
  | { kind: 'agent' }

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
  items: number
}

/** The PR's code threads. Logins the viewer ignores don't count as taking part. */
export function diffThreadsOf(snapshot: PullSnapshot, views: ThreadView[], ignoredLogins: string[]): DiffThread[] {
  const codeViews = views.filter(v => v.thread.prKey === snapshot.pr.key && v.thread.kind === 'code' && v.thread.path)
  return codeViews.map(view => ({
    key: view.thread.key,
    path: view.thread.path!,
    place: placeOf(view.thread),
    resolved: view.thread.isResolved,
    done: view.state === 'done',
    needsYou: view.state === 'needs_you',
    authors: authorsOf(snapshot, view.thread.key, ignoredLogins),
    view,
  }))
}

/**
 * Outdated on its own PR: GitHub no longer has its lines at the PR's head. Not the same as having
 * no place in the diff on screen, which a stack's combined diff can't always give it.
 */
export const isOutdated = (thread: DiffThread) => placeOf(thread.view.thread) === null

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
    case 'agent':
      return false
  }
}

export function shownThreads(threads: DiffThread[], options: CommentOptions): DiffThread[] {
  return threads.filter(t => !(options.hideResolved && t.resolved) && matches(t, options.filter, options))
}

export function shownItems(
  items: DiffItem[],
  { filter, hideResolved }: Pick<CommentOptions, 'filter' | 'hideResolved'>,
): DiffItem[] {
  if (filter && filter.kind !== 'agent') return []

  return hideResolved ? items.filter(({ item }) => !isSettled(item)) : items
}

export function commentMenu(
  threads: DiffThread[],
  items: DiffItem[],
  options: Omit<CommentOptions, 'filter'>,
): CommentMenu {
  const counted = shownThreads(threads, { ...options, filter: null })
  const authors = counted.flatMap(t => t.authors)
  // An item can have more than one card.
  const countedItems = new Set(shownItems(items, { ...options, filter: null }).map(({ item }) => item))

  return {
    files: new Set(counted.map(t => t.path)).size,
    items: countedItems.size,
    ...countAuthors(authors, options),
  }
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

/** What a file has of threads or of items, and how many of them need the viewer. */
export interface PathCount {
  count: number
  needsYou: number
}

export function countsByPath(entries: { path: string; needsYou: boolean }[]): Map<string, PathCount> {
  const counts = new Map<string, PathCount>()
  for (const { path, needsYou } of entries) {
    const entry = counts.get(path) ?? { count: 0, needsYou: 0 }
    counts.set(path, { count: entry.count + 1, needsYou: entry.needsYou + (needsYou ? 1 : 0) })
  }
  return counts
}

/** An item counts once in a file, also with more than one card there. */
export function itemCountsByPath(items: DiffItem[]): Map<string, PathCount> {
  const onePerFile = new Map(items.map(({ path, item }) => [`${path}:${item.prKey}:${item.key}`, { path, item }]))
  return countsByPath([...onePerFile.values()].map(({ path, item }) => ({ path, needsYou: awaitsYou(item) })))
}

/** Something a file's diff shows: a thread, a new comment being written, or an item an agent reported. */
export type CommentContent =
  | { kind: 'thread'; thread: DiffThread }
  | { kind: 'draft'; draft: NewCommentDraft }
  | { kind: 'agent'; placed: DiffItem }
export type CommentItem = { key: string; lines: SideLines | null } & CommentContent
export type PlacedComment = CommentItem & { lines: SideLines }

/** With its place among what goes above the first hunk, lowest first. */
interface Ranked {
  item: CommentItem
  rank: number
}

const rankedThread = (thread: DiffThread): Ranked => ({
  item: { kind: 'thread', key: thread.key, thread, lines: sideLines(thread.place) },
  rank: thread.place ? 0 : 1,
})

const rankedItem = (placed: DiffItem): Ranked => ({
  item: { kind: 'agent', key: placed.key, placed, lines: sideLines(placed.place) },
  rank: 0,
})

function rankedDraft(draft: NewCommentDraft, headOid: string): Ranked {
  const older = writtenOnOlderHead(draft, { headOid })
  const lines = older ? null : sideLines(draft.anchor.place)

  return { item: { kind: 'draft', key: draft.threadKey, draft, lines }, rank: older ? 2 : 0 }
}

const isPlaced = (item: CommentItem): item is PlacedComment => item.lines !== null

/** Comments without lines in the diff go above the first hunk rather than nowhere. Items are on the Agent tab too. */
const withoutLines = (items: PlacedComment[]): CommentItem[] =>
  items.filter(({ kind }) => kind !== 'agent').map(item => ({ ...item, lines: null }))

/**
 * What goes at lines, and what goes above the first hunk: file comments, then outdated threads, then drafts written on
 * an earlier version, whose lines may have moved since. With `newSideOnly` the old side takes nothing, and its comments
 * come last above.
 */
export function commentItems(
  shown: { threads: DiffThread[]; items: DiffItem[]; drafts: NewCommentDraft[] },
  { headOid, newSideOnly }: { headOid: string; newSideOnly: boolean },
): { above: CommentItem[]; onLines: PlacedComment[] } {
  const ranked = [
    ...shown.threads.map(rankedThread),
    ...shown.items.map(rankedItem),
    ...shown.drafts.map(draft => rankedDraft(draft, headOid)),
  ]
  const above = ranked.filter(({ item }) => !item.lines).sort((a, b) => a.rank - b.rank)
  const placed = ranked.map(({ item }) => item).filter(isPlaced)
  const isTaken = ({ lines }: PlacedComment) => !newSideOnly || lines.side === 'new'

  return {
    above: [...above.map(({ item }) => item), ...withoutLines(placed.filter(item => !isTaken(item)))],
    onLines: placed.filter(isTaken),
  }
}

/** The same once the diff is drawn: it may not have the lines at `undrawn` keys, such as ones shown only once expanded. */
export function drawnComments(
  onLines: PlacedComment[],
  undrawn: ReadonlySet<string>,
): { above: CommentItem[]; atLines: PlacedComment[] } {
  return {
    above: withoutLines(onLines.filter(({ key }) => undrawn.has(key))),
    atLines: onLines.filter(({ key }) => !undrawn.has(key)),
  }
}
