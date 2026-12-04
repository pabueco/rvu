// What changed in a PR between two of its heads: which pushes only restacked, the counted threads whose code changed, and the files.
import { changesUnderThread, type LineRegion } from '../domain/changeUnderThread'
import { sameChanges, sameFileChanges } from '../domain/ownChanges'
import type { FileChange } from '../domain/prFiles'
import { pushesAfter, type PrPush } from '../domain/prPushes'
import type { SinceHead } from '../domain/startingPoint'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ConvEvent, PullSnapshot } from '../domain/types'
import { HostError, type CompareResult } from '../sync/interfaces'
import { baseAt, compareFailure, type Base, type CompareFn, type HeadOf } from './threadChanges'

export interface ChangesSince {
  /** The pushes after the starting point, oldest first, and whether each only restacked. */
  pushes: Array<{ push: PrPush; restacked: boolean }>
  /** Keys of counted threads whose code changed since, by the latest-message rule. */
  threads: string[]
  /** Every path whose own changes differ between the two sides. */
  files: string[]
  /** A compare listed 300 files, so more may have changed. */
  truncated: boolean
}

export type ChangesSinceResult =
  | { kind: 'ready'; changes: ChangesSince }
  /** GitHub no longer has the starting head (a 404): the starting point falls back to All changes (spec §2). */
  | { kind: 'gone'; note: string }
  | { kind: 'failed'; reason: string }
  /**
   * A side was compared against a parent's head it doesn't hold, so the compare counts the parent's changes too.
   * GitHub left the parent's push it was on off the PR's timeline, and the parent PR's own pushes aren't saved.
   */
  | { kind: 'unknown_parent' }

export const GONE_NOTE = 'The earlier version is gone from GitHub, so this shows all changes.'

export interface ChangesSinceInput {
  s: PullSnapshot
  threads: ThreadView[]
  from: SinceHead
  to: SinceHead
  pushes: PrPush[]
  compare: CompareFn
  headOf?: HeadOf
}

/** Resolved and done threads are over, and quiet ones the viewer isn't part of. */
const UNCOUNTED: ThreadState[] = ['resolved', 'done', 'quiet']

/** Open code threads the viewer is part of: not resolved, not done, not quiet (spec §2, "Which threads count"). */
export function countedThreads(views: ThreadView[]): ThreadView[] {
  return views.filter(view => view.thread.kind === 'code' && !UNCOUNTED.includes(view.state))
}

/** The head a message was written on: its review's commit, else its own. */
export function messageHead(s: PullSnapshot, event: ConvEvent): string | null {
  // A reply's own commit is the one its thread's comment was on, while its review was made on the head of the time.
  const review = event.reviewId ? s.events.find(e => e.kind === 'review' && e.id === event.reviewId) : undefined
  return review?.commit ?? event.commit ?? null
}

export async function loadChangesSince(input: ChangesSinceInput): Promise<ChangesSinceResult> {
  const { s, from, to } = input
  if (from.head === to.head) return { kind: 'ready', changes: { pushes: [], threads: [], files: [], truncated: false } }

  const range = pushesAfter(input.pushes, from.at).filter(push => push.at <= to.at)
  // Heads known to be at or after the starting point, which a thread's side may move up to.
  const sinceFrom = new Set([from.head, ...range.map(push => push.after), to.head])
  const followed = countedThreads(input.threads).flatMap(view => followedThread(s, view, from, to, sinceFrom) ?? [])

  const sides = [from, to, ...range.map(pushSide), ...followed.flatMap(thread => [thread.written, thread.side])]
  const compared = await compareEach(sides, side => baseAt(s, side, input.headOf), input.compare)

  const older = compared(from)
  const newer = compared(to)
  if (older.status === 'rejected') return startFailed(older.reason)
  if (newer.status === 'rejected') return failed(newer.reason)

  const changes: ChangesSince = {
    pushes: restacks(from, range, compared),
    threads: followed.filter(thread => codeChanged(thread, to, compared)).map(thread => thread.key),
    files: changedPaths(older.value.files, newer.value.files),
    truncated: older.value.truncated || newer.value.truncated,
  }
  return { kind: 'ready', changes }
}

type Compared = (side: SinceHead) => PromiseSettledResult<CompareResult>

/** Compares every side against its base, each pair once, and looks the results up by side. */
async function compareEach(
  sides: SinceHead[],
  baseOf: (side: SinceHead) => Base,
  compare: CompareFn,
): Promise<Compared> {
  const idOf = (side: SinceHead) => `${side.head}@${side.at}`
  const unique = new Map(sides.map(side => [idOf(side), side]))
  const pairs = new Map<string, Promise<CompareResult>>()

  const checked = [...unique.values()].map(side => {
    const base = baseOf(side)
    const pair = `${base.ref}...${side.head}`
    const compared = pairs.get(pair) ?? compare(base.ref, side.head)
    pairs.set(pair, compared)
    return compared.then(result => heldParent(base, side.head, result))
  })

  const settled = await Promise.allSettled(checked)
  const byId = new Map([...unique.keys()].map((id, i) => [id, settled[i]!]))
  return side => byId.get(idOf(side))!
}

/** Thrown for a compare against a parent's head the head doesn't hold, which would count the parent's changes too. */
class UnknownParentError extends Error {}

/**
 * A head pushed onto a parent's head holds it, so their merge base is that head, or the parent's
 * last known head before it when the parent only moved forward since. Any other merge base means
 * the parent's head is from a later push than the one the head went onto.
 */
function heldParent(base: Base, head: string, result: CompareResult): CompareResult {
  const unchecked = base.parentHeads.length === 0
  if (unchecked || base.parentHeads.includes(result.mergeBase)) return result

  throw new UnknownParentError(`${head} isn't on ${base.ref}`)
}

function startFailed(error: unknown): ChangesSinceResult {
  // GitHub drops a force-pushed-away head after a while, so there's nothing left to start from.
  if (error instanceof HostError && error.kind === 'not_found') return { kind: 'gone', note: GONE_NOTE }
  return failed(error)
}

function failed(error: unknown): ChangesSinceResult {
  if (error instanceof UnknownParentError) return { kind: 'unknown_parent' }
  return { kind: 'failed', reason: compareFailure(error) }
}

const pushSide = (push: PrPush): SinceHead => ({ head: push.after, at: push.at })

/** Each push against the head before it: one that changed nothing of its own only restacked. */
function restacks(from: SinceHead, range: PrPush[], compared: Compared): ChangesSince['pushes'] {
  let older = compared(from)

  return range.map(push => {
    const newer = compared(pushSide(push))
    const restacked = onlyRestacked(older, newer)
    older = newer
    return { push, restacked }
  })
}

function onlyRestacked(
  older: PromiseSettledResult<CompareResult>,
  newer: PromiseSettledResult<CompareResult>,
): boolean {
  if (older.status === 'rejected' || newer.status === 'rejected') return false
  // A truncated list may hide a file the push did change.
  if (older.value.truncated || newer.value.truncated) return false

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

/** One file on both sides, also when one of them renamed it. */
const sameFile = (a: FileChange, b: FileChange) =>
  a.path === b.path || a.path === b.previousPath || a.previousPath === b.path

/** A counted thread whose code can be followed, and the sides it's compared between. */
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
function codeChanged(thread: FollowedThread, to: SinceHead, compared: Compared): boolean {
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
