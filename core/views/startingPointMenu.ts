// What the starting point picker says: its labels, and what changed for each review and push row.
import type { FileChange } from '../domain/prFiles'
import type { PrPush } from '../domain/prPushes'
import {
  choiceKey,
  sincePush,
  type SinceHead,
  type StartingPoint,
  type StartingPointChoice,
} from '../domain/startingPoint'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ConvEvent, PullRequest } from '../domain/types'
import { plural } from '../domain/words'
import type { ChangesSince, ChangesSinceResult } from './changesSince'
import { allThreadsCount, filterGroups } from './conversationSince'
import { changedFiles } from './fileTree'
import type { ViewGroup } from './threadViews'

/** How many pushes the From a push menu lists. */
export const MENU_PUSHES = 10

/** A row's description when picking it would show nothing, which dims the row. */
export const NOTHING_NEW = 'Nothing new'
const CANT_TELL = 'Can’t tell: GitHub is missing the parent’s push'
const COULDNT_COMPARE = 'Couldn’t compare'

/** The changed files the comment steps don't already cover, given all the PR's threads. */
function otherFiles(threads: ThreadView[], changes: ChangesSince): string[] {
  const changedKeys = new Set(changes.threads)
  const covered = new Set(threads.filter(view => changedKeys.has(view.thread.key)).map(view => view.thread.path))

  return changes.files.filter(path => !covered.has(path))
}

/** Who pushed, for a push the PR's pushes still list. */
export const pushActorOf = (key: string, pushes: PrPush[]) => pushes.find(push => push.key === key)?.actor

/** What a starting point's words name: who pushed, and who's reading. */
export interface PointWords {
  pushes: PrPush[]
  viewer: string
}

/** "Since your review", "Since linus’s review", … */
export function pointLabel(choice: StartingPointChoice, words: PointWords): string {
  switch (choice.kind) {
    case 'all':
      return 'All changes'
    case 'review':
      return sameLogin(choice.login, words.viewer) ? 'Since your review' : `Since ${choice.login}’s review`
    case 'looked':
      return 'Since you looked'
    case 'push': {
      const actor = pushActorOf(choice.key, words.pushes)
      return actor ? `From ${actor}’s push` : 'From a push'
    }
  }
}

/** A review row's words: "You", "linus". Its verdict shows as a glyph. */
export function reviewerName(review: ConvEvent, viewer: string): string {
  const login = review.actor?.login
  return sameLogin(login, viewer) ? 'You' : (login ?? 'Someone')
}

/** Joins a count to the word after it, so a description wraps between its parts or words, never after a number. */
const NUMBER_SPACE = '\u00A0'

/** As `plural`, its number joined to its word. */
const counted = (count: number, word: string) => plural(count, word).replace(' ', NUMBER_SPACE)

/** What picking a row shows, as the tabs count it: "4 files · 5 threads", leaving out what's 0. */
function countsDescription(files: number, threads: number): string {
  const parts: string[] = []
  if (files > 0) parts.push(counted(files, 'file'))
  if (threads > 0) parts.push(counted(threads, 'thread'))

  return parts.length > 0 ? parts.join(' · ') : NOTHING_NEW
}

/** The All changes row's description: the whole change, of `changedFiles` files. */
export function allChangesDescription(changedFiles: number | undefined, threads: ThreadView[]): string {
  return countsDescription(changedFiles ?? 0, allThreadsCount(threads))
}

/**
 * A row's description for a point that starts at a head: the files changed since, and the threads
 * the Conversation tab lists from `since`, given `result` as what changed. The files count as the
 * Files tab does once `prFiles`, the PR's own, are in. Undefined while it loads.
 */
export function sinceDescription(
  result: ChangesSinceResult | undefined,
  groups: ViewGroup[],
  since: string,
  prFiles: FileChange[] | null,
): string | undefined {
  if (!result) return undefined
  if (result.kind === 'unknown_parent') return CANT_TELL
  if (result.kind === 'gone') return 'Earlier version gone'
  if (result.kind !== 'ready') return COULDNT_COMPARE

  const { files, threads } = result.changes
  const fileCount = prFiles ? changedFiles(prFiles, new Set(files)).length : files.length
  const { listed } = filterGroups(groups, { since, changedThreads: new Set(threads) })
  return countsDescription(fileCount, listed)
}

/** Something the open menu compares, to say what changed since a row's head. */
export interface MenuCompare {
  key: string
  from: SinceHead
  to: SinceHead
}

/** Each push the From a push menu lists, from the head it replaced to the head it made. Keyed by push. */
export function pushCompares(pushes: PrPush[]): MenuCompare[] {
  return pushes
    .filter(push => push.before !== null)
    .slice(-MENU_PUSHES)
    .flatMap(push => {
      const from = sincePush(push.key, pushes)
      return from
        ? [{ key: push.key, from: { head: from.head, at: from.at }, to: { head: push.after, at: push.at } }]
        : []
    })
}

/** Each option that starts at a head, Since you looked and the reviews, from there to `head`. Keyed by choice. */
export function optionCompares(
  options: { choice: StartingPointChoice; point: StartingPoint }[],
  head: SinceHead,
): MenuCompare[] {
  return options.flatMap(({ choice, point }) =>
    point.kind === 'all' ? [] : [{ key: choiceKey(choice), from: { head: point.head, at: point.at }, to: head }],
  )
}

/** What a push did, for the From a push menu. Undefined while it loads. */
export function pushDescription(
  result: ChangesSinceResult | undefined,
  pr: PullRequest,
  own: boolean,
  threads: ThreadView[],
): string | undefined {
  if (!result) return undefined
  if (result.kind === 'unknown_parent') return CANT_TELL
  if (result.kind !== 'ready') return COULDNT_COMPARE

  const { changes } = result
  if (changes.pushes.length > 0 && changes.pushes.every(entry => entry.restacked)) {
    return `Restacked onto ${pr.baseRef} · no changes of its own`
  }

  const changed = changes.threads.length
  const parts: string[] = []
  if (changed > 0) {
    const comments = own ? counted(changed, 'comment') : `${changed}${NUMBER_SPACE}of your comments`
    parts.push(`changed code under ${comments}`)
  }
  const files = otherFiles(threads, changes).length
  if (files > 0) parts.push(counted(files, changed > 0 ? 'other file' : 'file'))

  return parts.length > 0 ? parts.join(' · ') : NOTHING_NEW
}

/**
 * Whether some push the menu compares has no answer yet. Until all are in, restacks can't be
 * folded, so the section waits instead of showing every push and then collapsing.
 */
export function pushesLoading(pushes: PrPush[], changes: ReadonlyMap<string, ChangesSinceResult>): boolean {
  return pushCompares(pushes).some(compare => !changes.has(compare.key))
}

/** A push, or a run of restacks folded into one line, which shows when the newest of them was. */
export type PushMenuEntry =
  { kind: 'push'; push: PrPush } | { kind: 'restacks'; count: number; text: string; at: string }

/**
 * The From a push entries, newest first; runs of restacks fold into one line, apart from the
 * `picked` push, which keeps its row so the picker can show it. `changes` is keyed by the push
 * each result starts at, and `base` is the branch the PR targets.
 */
export function pushMenuEntries(
  pushes: PrPush[],
  changes: ReadonlyMap<string, ChangesSinceResult>,
  base: string,
  picked: string | null,
): PushMenuEntry[] {
  const listed = pushes
    .filter(push => push.before !== null)
    .reverse()
    .slice(0, MENU_PUSHES)
  const entries: PushMenuEntry[] = []

  for (const push of listed) {
    if (push.key === picked || !onlyRestacked(push, changes.get(push.key))) {
      entries.push({ kind: 'push', push })
      continue
    }

    const previous = entries.at(-1)
    if (previous?.kind === 'restacks') {
      entries[entries.length - 1] = restacksEntry(previous.count + 1, base, previous.at)
    } else {
      entries.push(restacksEntry(1, base, push.at))
    }
  }

  return entries
}

function onlyRestacked(push: PrPush, result: ChangesSinceResult | undefined): boolean {
  if (result?.kind !== 'ready') return false

  return result.changes.pushes.find(entry => entry.push.key === push.key)?.restacked ?? false
}

function restacksEntry(count: number, base: string, at: string): PushMenuEntry {
  return { kind: 'restacks', count, text: `${plural(count, 'restack')} onto ${base}`, at }
}
