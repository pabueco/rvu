// What changed in a PR between two of its heads: which pushes only restacked, the followed threads whose code changed, and the files.
import { changesUnderThread, type Compared, type LineRegion } from '../domain/changeUnderThread'
import { sameChanges, sameFileChanges } from '../domain/ownChanges'
import { sameFile, type FileChange } from '../domain/prFiles'
import { pushesAfter, type PrPush } from '../domain/prPushes'
import type { SinceHead } from '../domain/startingPoint'
import { sameLogin, type ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ConvEvent, PullSnapshot } from '../domain/types'
import {
  compareFailure,
  compareSides,
  MissingCommitError,
  UnknownParentError,
  type History,
  type ParentHeads,
  type SideResults,
} from './threadChanges'

export interface ChangesSince {
  /** The pushes after the starting point, oldest first, and whether each only restacked. */
  pushes: Array<{ push: PrPush; restacked: boolean }>
  /** Keys of followed threads whose code changed since, by the latest-message rule. */
  threads: string[]
  /** Every path whose own changes differ between the two sides. */
  files: string[]
  /** Both sides' own changes, which the Files tab's diff since the starting point is built from. */
  older: Compared
  newer: Compared
}

export type ChangesSinceResult =
  | { kind: 'ready'; changes: ChangesSince }
  /** GitHub no longer serves the starting head: the starting point falls back to All changes (spec §2). */
  | { kind: 'gone'; note: string }
  | { kind: 'failed'; reason: string }
  /**
   * A side sits on a parent's head no record names, so its changes can't be told from the parent's.
   * GitHub left the parent's push it was on off the PR's timeline, and the parent PR's own pushes aren't saved.
   */
  | { kind: 'unknown_parent' }

export type ChangesState = { kind: 'loading' } | ChangesSinceResult

export const GONE_NOTE = 'The earlier version is gone from GitHub, so this shows all changes.'

export interface ChangesSinceInput {
  s: PullSnapshot
  threads: ThreadView[]
  /** The login of whoever is comparing, whose resolved threads are followed. */
  viewer: string
  from: SinceHead
  to: SinceHead
  pushes: PrPush[]
  history: History
  parentHeads: ParentHeads
}

/** Resolved and done threads are over, quiet ones the viewer isn't part of, and pending ones nobody has seen. */
const UNCOUNTED: ThreadState[] = ['resolved', 'done', 'quiet', 'pending']

/** Open code threads the viewer is part of: not resolved, not done, not quiet (spec §2, "Which threads count"). */
export function countedThreads(views: ThreadView[]): ThreadView[] {
  return views.filter(view => view.thread.kind === 'code' && !UNCOUNTED.includes(view.state))
}

/** Resolved code threads the viewer wrote in: a fix under one of them is worth a look, though it's over. */
function isFollowedResolved(view: ThreadView, viewer: string): boolean {
  if (view.thread.kind !== 'code' || view.state !== 'resolved') return false

  return view.messages.some(message => sameLogin(message.actor?.login, viewer))
}

/** The threads whose code a comparison follows: the counted ones, and resolved code threads the viewer wrote in. */
export function followedThreads(views: ThreadView[], viewer: string): ThreadView[] {
  const counted = new Set(countedThreads(views))

  return views.filter(view => counted.has(view) || isFollowedResolved(view, viewer))
}

/** The head a message was written on: its review's commit, else its own. */
export function messageHead(s: PullSnapshot, event: ConvEvent): string | null {
  // A reply's own commit is the one its thread's comment was on, while its review was made on the head of the time.
  const review = event.reviewId ? s.events.find(e => e.kind === 'review' && e.id === event.reviewId) : undefined
  return review?.commit ?? event.commit ?? null
}

export async function loadChangesSince(input: ChangesSinceInput): Promise<ChangesSinceResult> {
  const { s, from, to } = input
  if (from.head === to.head) {
    // Nothing to diff: neither side changes anything the other doesn't.
    const none: Compared = { base: from.head, files: [] }
    return { kind: 'ready', changes: { pushes: [], threads: [], files: [], older: none, newer: none } }
  }

  const range = pushesAfter(input.pushes, from.at).filter(push => push.at <= to.at)
  // Heads known to be at or after the starting point, which a thread's side may move up to.
  const sinceFrom = new Set([from.head, ...range.map(push => push.after), to.head])
  const followed = followedThreads(input.threads, input.viewer).flatMap(
    view => followedThread(s, view, from, to, sinceFrom) ?? [],
  )

  const sides = [from, to, ...range.map(pushSide), ...followed.flatMap(thread => [thread.written, thread.side])]
  let compared: SideResults
  try {
    compared = await compareSides(s, sides, input.history, input.parentHeads)
  } catch (error) {
    return failed(error)
  }

  const older = compared(from)
  const newer = compared(to)
  if (older.status === 'rejected') return startFailed(older.reason)
  if (newer.status === 'rejected') return failed(newer.reason)

  const changes: ChangesSince = {
    pushes: restacks(from, range, compared),
    threads: followed.filter(thread => codeChanged(thread, to, compared)).map(thread => thread.key),
    files: changedPaths(older.value.files, newer.value.files),
    older: older.value,
    newer: newer.value,
  }
  return { kind: 'ready', changes }
}

function startFailed(error: unknown): ChangesSinceResult {
  // GitHub drops a force-pushed-away head after a while, so there's nothing left to start from.
  if (error instanceof MissingCommitError) return { kind: 'gone', note: GONE_NOTE }
  return failed(error)
}

function failed(error: unknown): ChangesSinceResult {
  if (error instanceof UnknownParentError) return { kind: 'unknown_parent' }
  // A starting head that can't be had is `gone`, so a missing commit here is the newer head's.
  return { kind: 'failed', reason: compareFailure(error, 'newer') }
}

const pushSide = (push: PrPush): SinceHead => ({ head: push.after, at: push.at })

/** Each push against the head before it: one that changed nothing of its own only restacked. */
function restacks(from: SinceHead, range: PrPush[], compared: SideResults): ChangesSince['pushes'] {
  let older = compared(from)

  return range.map(push => {
    const newer = compared(pushSide(push))
    const restacked = onlyRestacked(older, newer)
    older = newer
    return { push, restacked }
  })
}

function onlyRestacked(older: PromiseSettledResult<Compared>, newer: PromiseSettledResult<Compared>): boolean {
  if (older.status === 'rejected' || newer.status === 'rejected') return false
  return sameChanges(older.value.files, newer.value.files)
}

/**
 * Each file once, by its newer name, whose own changes differ, that only one side changes,
 * or that one side renamed, as `sameChanges` counts a rename.
 */
function changedPaths(older: FileChange[], newer: FileChange[]): string[] {
  const removed = new Set(older)
  const changed: string[] = []

  for (const file of newer) {
    const before = older.find(other => sameFile(other, file))
    if (before) removed.delete(before)
    if (before?.path !== file.path || !sameFileChanges(before, file)) changed.push(file.path)
  }

  return [...changed, ...[...removed].map(file => file.path)]
}

/** A thread on a line of code, where it was written, and the sides its code is compared between. */
interface FollowedThread {
  key: string
  path: string
  region: LineRegion
  /** The head its first comment was written on, where `region` is. */
  written: SinceHead
  /** The later of the starting point and its latest message. */
  side: SinceHead
}

/** Null when the thread can't be followed, or when nothing can have changed under it since its side. */
function followedThread(
  s: PullSnapshot,
  view: ThreadView,
  from: SinceHead,
  to: SinceHead,
  sinceFrom: Set<string>,
): FollowedThread | null {
  const { thread, lastMessage } = view
  const first = s.events.find(e => e.threadKey === thread.key && e.kind === 'comment')
  if (!thread.path || !thread.originalRange || !first?.commit) return null

  // Answered after `to`, so whoever answered had already seen what `to` did.
  if (lastMessage && lastMessage.at > to.at) return null

  const side = latestSide(s, lastMessage, from, sinceFrom)
  if (side.head === to.head) return null

  return {
    key: thread.key,
    path: thread.path,
    region: thread.originalRange,
    written: { head: first.commit, at: first.at },
    side,
  }
}

/** The later of the starting point and the head the thread's latest message was written on. */
function latestSide(
  s: PullSnapshot,
  lastMessage: ConvEvent | null,
  from: SinceHead,
  sinceFrom: Set<string>,
): SinceHead {
  if (!lastMessage || lastMessage.at <= from.at) return from

  // A review begun on an older head can be submitted after the starting point, as a bot's often is,
  // and moving back to that head would count changes the starting point already had.
  const head = messageHead(s, lastMessage)
  return head && sinceFrom.has(head) ? { head, at: lastMessage.at } : from
}

/** Whether `to` changed the code under the thread since its side. Its lines are carried from where it was written first. */
function codeChanged(thread: FollowedThread, to: SinceHead, compared: SideResults): boolean {
  const heads = thread.written.head === thread.side.head ? [thread.side, to] : [thread.written, thread.side, to]
  const results = heads.map(compared)
  const loaded = results.flatMap(result => (result.status === 'fulfilled' ? [result.value] : []))
  if (loaded.length < heads.length) return false

  const steps = loaded.slice(1).map((newer, i) => {
    const before = heads[i]!
    const after = heads[i + 1]!
    return { step: { key: `${i}`, before: before.head, after: after.head, at: after.at }, older: loaded[i]!, newer }
  })

  const verdicts = changesUnderThread(thread.path, thread.region, steps)
  return verdicts.get(`${steps.length - 1}`)?.kind === 'changed'
}
