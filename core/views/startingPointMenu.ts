// What the starting point picker says: its labels, and what changed for each review and push row.
import type { PrPush } from '../domain/prPushes'
import { choiceKey, sincePush, type SinceHead, type StartingPointChoice } from '../domain/startingPoint'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ConvEvent, PullRequest } from '../domain/types'
import { plural } from '../domain/words'
import type { ChangesSince, ChangesSinceResult } from './changesSince'

/** How many pushes the From a push menu lists. */
export const MENU_PUSHES = 10

const NOTHING_NEW = 'Nothing new'
const CANT_TELL = 'Can’t tell: GitHub is missing the parent’s push'
const COULDNT_COMPARE = 'Couldn’t compare'

/** A review row's verdict. A comment, or a review since dismissed, reads as commented. */
const REVIEW_VERBS: Record<string, string> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'requested changes',
}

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

/** A review row's words: "You · requested changes", "linus · approved". */
export function reviewRow(review: ConvEvent, viewer: string): string {
  const login = review.actor?.login
  const who = sameLogin(login, viewer) ? 'You' : (login ?? 'Someone')

  const verb = REVIEW_VERBS[review.reviewState ?? ''] ?? 'commented'

  return `${who} · ${verb}`
}

/** A review row's description: "3 files changed since". Undefined while it loads. */
export function filesChangedSince(result: ChangesSinceResult | undefined): string | undefined {
  if (!result) return undefined
  if (result.kind === 'unknown_parent') return CANT_TELL
  if (result.kind === 'gone') return 'Earlier version gone'
  if (result.kind !== 'ready') return COULDNT_COMPARE

  const files = result.changes.files.length
  return files > 0 ? `${plural(files, 'file')} changed since` : NOTHING_NEW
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

/** Each review row, from the head the review was made on to `head`. Keyed as the review's choice. */
export function reviewCompares(reviews: ConvEvent[], head: SinceHead): MenuCompare[] {
  return reviews.flatMap(review => {
    const login = review.actor?.login
    if (!login || !review.commit) return []

    return [{ key: choiceKey({ kind: 'review', login }), from: { head: review.commit, at: review.at }, to: head }]
  })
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
  if (changed > 0) parts.push(`changed code under ${own ? plural(changed, 'comment') : `${changed} of your comments`}`)
  const files = otherFiles(threads, changes).length
  if (files > 0) parts.push(plural(files, changed > 0 ? 'other file' : 'file'))

  return parts.length > 0 ? parts.join(' · ') : NOTHING_NEW
}

/**
 * Whether some push the menu compares has no answer yet. Until all are in, restacks can't be
 * folded, so the section waits instead of showing every push and then collapsing.
 */
export function pushesLoading(pushes: PrPush[], changes: ReadonlyMap<string, ChangesSinceResult>): boolean {
  return pushCompares(pushes).some(compare => !changes.has(compare.key))
}

export type PushMenuEntry = { kind: 'push'; push: PrPush } | { kind: 'restacks'; count: number; text: string }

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
      entries[entries.length - 1] = restacksEntry(previous.count + 1, base)
    } else {
      entries.push(restacksEntry(1, base))
    }
  }

  return entries
}

function onlyRestacked(push: PrPush, result: ChangesSinceResult | undefined): boolean {
  if (result?.kind !== 'ready') return false

  return result.changes.pushes.find(entry => entry.push.key === push.key)?.restacked ?? false
}

function restacksEntry(count: number, base: string): PushMenuEntry {
  const text =
    count === 1
      ? `Restacked onto ${base} · no changes of its own`
      : `Restacked ${count} times onto ${base} · no changes of their own`
  return { kind: 'restacks', count, text }
}
