// What the starting point picker says: its labels and what each push did.
import type { PrPush } from '../domain/prPushes'
import type { StartingPointChoice } from '../domain/startingPoint'
import type { ThreadView } from '../domain/threadView'
import type { PullRequest } from '../domain/types'
import { plural } from '../domain/words'
import type { ChangesSince, ChangesSinceResult } from './changesSince'

/** How many pushes the From a push menu lists. */
export const MENU_PUSHES = 10

const NOTHING_NEW = 'Nothing new'

/** The changed files the comment steps don't already cover, given all the PR's threads. */
export function otherFiles(threads: ThreadView[], changes: ChangesSince): string[] {
  const changedKeys = new Set(changes.threads)
  const covered = new Set(threads.filter(view => changedKeys.has(view.thread.key)).map(view => view.thread.path))

  return changes.files.filter(path => !covered.has(path))
}

/** Who pushed, for a push the PR's pushes still list. */
export const pushActorOf = (key: string, pushes: PrPush[]) => pushes.find(push => push.key === key)?.actor

export function pointLabel(choice: StartingPointChoice, pushes: PrPush[]): string {
  switch (choice.kind) {
    case 'all':
      return 'All changes'
    case 'review':
      return 'Since your review'
    case 'looked':
      return 'Since you looked'
    case 'push': {
      const actor = pushActorOf(choice.key, pushes)
      return actor ? `From ${actor}’s push` : 'From a push'
    }
  }
}

/** What a push did, for the From a push menu. Undefined while it loads. */
export function pushDescription(
  result: ChangesSinceResult | undefined,
  pr: PullRequest,
  own: boolean,
  threads: ThreadView[],
): string | undefined {
  if (!result) return undefined
  if (result.kind === 'unknown_parent') return 'Can’t tell: GitHub is missing the parent’s push'
  if (result.kind !== 'ready') return 'Couldn’t compare'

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

type PushMenuEntry = { kind: 'push'; push: PrPush; label: string } | { kind: 'restacks'; count: number; text: string }

/**
 * The From a push entries, newest first, numbered past restacks; runs of restacks fold into one line.
 * `changes` is keyed by the push each result starts at, and `base` is the branch the PR targets.
 */
export function pushMenuEntries(
  pushes: PrPush[],
  changes: ReadonlyMap<string, ChangesSinceResult>,
  base: string,
): PushMenuEntry[] {
  const listed = pushes
    .filter(push => push.before !== null)
    .reverse()
    .slice(0, MENU_PUSHES)
  const entries: PushMenuEntry[] = []
  let steps = 0

  for (const push of listed) {
    if (!onlyRestacked(push, changes.get(push.key))) {
      steps += 1
      entries.push({ kind: 'push', push, label: stepLabel(steps) })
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

const stepLabel = (steps: number) => (steps === 1 ? 'Last push' : `Last ${steps} pushes`)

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
