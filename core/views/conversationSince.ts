import type { PrPush } from '../domain/prPushes'
import type { StartingPointChoice, SinceHead } from '../domain/startingPoint'
import { isAuthor } from '../domain/roles'
import { sameLogin } from '../domain/threadState'
import type { TimelineItem } from '../domain/threadTimeline'
import type { ThreadView } from '../domain/threadView'
import { capitalizeFirst, plural } from '../domain/words'
import type { ChangesState } from './changesSince'
import { OVERVIEW_GROUP, type ViewGroup } from './threadViews'

/**
 * Needs you's code threads whose code didn't change, for Copy for agent. Given the groups before
 * the starting point filters them, so the quiet ones count too (spec §4). Empty while comparing or after a failure.
 */
export function forAgentThreads(groups: ViewGroup[], changes: ChangesState | null): ThreadView[] {
  const needsYou = groups.find(group => group.key === 'needs_you')?.threads ?? []
  const codeThreads = needsYou.filter(view => view.thread.kind === 'code')

  // A gone starting head has fallen back to All changes, where no comment's code changed.
  if (changes === null || changes.kind === 'gone') return codeThreads
  if (changes.kind !== 'ready') return []

  const changedKeys = new Set(changes.changes.threads)
  return codeThreads.filter(view => !changedKeys.has(view.thread.key))
}

/** On a stack, as on a PR, but only the threads on the PRs the viewer wrote. */
export function stackForAgentThreads(
  groups: ViewGroup[],
  changes: ChangesState | null,
  viewer: { login: string },
): ThreadView[] {
  return forAgentThreads(groups, changes).filter(view => isAuthor(view.pr, viewer))
}

/** When "since" starts for messages: a push's own time, else the point's. */
export function sinceTime(choice: StartingPointChoice, point: SinceHead, pushes: PrPush[]): string {
  if (choice.kind !== 'push') return point.at

  return pushes.find(push => push.key === choice.key)?.at ?? point.at
}

/** The Conversation tab's count on All changes: every thread, the description left out. */
export const allThreadsCount = (views: ThreadView[]) => views.filter(view => view.thread.kind !== 'description').length

export interface SinceFilter {
  since: string
  /** Followed threads whose code changed. Null until the comparison is in, or when it failed. */
  changedThreads: ReadonlySet<string> | null
}

/** A thread is listed when someone wrote in it since, or its code changed. */
export function isListed(view: ThreadView, filter: SinceFilter): boolean {
  if (view.messages.some(message => message.at > filter.since)) return true

  return filter.changedThreads?.has(view.thread.key) ?? false
}

export interface FilteredGroups {
  /** The overview and main groups as they were. The other sections hold only listed threads, and empty ones go. */
  groups: ViewGroup[]
  /** Those sections' other threads, in their sections and in section order, for below the quiet line. Empty ones go. */
  quietGroups: ViewGroup[]
  /** Listed threads, the description left out, for the tab's count. */
  listed: number
}

const isPinned = (group: ViewGroup) => group.key === OVERVIEW_GROUP || group.key === 'main'

/** A settled section is folded to hide what's done, but its listed threads are the news. */
const isSettled = (group: ViewGroup) => group.key === 'done' || group.key === 'resolved'
const opened = (group: ViewGroup): ViewGroup => ({ ...group, collapsedByDefault: false })

export function filterGroups(groups: ViewGroup[], filter: SinceFilter): FilteredGroups {
  const kept: ViewGroup[] = []
  const quietGroups: ViewGroup[] = []
  let listed = 0

  for (const group of groups) {
    if (isPinned(group)) {
      kept.push(group)
      if (group.key !== OVERVIEW_GROUP) listed += group.threads.filter(view => isListed(view, filter)).length
      continue
    }

    const shown = group.threads.filter(view => isListed(view, filter))
    const quiet = group.threads.filter(view => !isListed(view, filter))
    listed += shown.length

    if (quiet.length > 0) quietGroups.push({ ...group, threads: quiet })
    if (shown.length === 0) continue

    const narrowed = { ...group, threads: shown }
    kept.push(isSettled(group) ? opened(narrowed) : narrowed)
  }

  return { groups: kept, quietGroups, listed }
}

export type CompareStatus = 'loading' | 'failed' | 'ready'

const COULDNT_TELL = 'couldn’t tell whose code changed'

/** The folded line's words. Null when there's nothing to fold and nothing comparing. */
export function quietLine(
  quiet: ThreadView[],
  input: { when: string; viewer: string; status: CompareStatus },
): string | null {
  if (input.status === 'loading') return 'Comparing…'

  const failure = input.status === 'failed' ? COULDNT_TELL : null
  if (quiet.length === 0) return failure && capitalizeFirst(failure)

  const parts = [`${plural(quiet.length, 'thread')} quiet ${input.when}`]
  const waiting = quiet.filter(view => view.state === 'waiting')
  if (waiting.length > 0) parts.push(waitingClause(waiting, input.viewer))
  if (failure) parts.push(failure)

  return parts.join(' · ')
}

function waitingClause(waiting: ThreadView[], viewer: string): string {
  const names = [...new Set(waiting.flatMap(view => waitedOn(view, viewer)))]
  if (names.length === 0) return `${waiting.length} waiting`

  return `${waiting.length} waiting on ${names.join(', ')}`
}

/** Who a waiting thread waits on: the PR's author, or on your own PR the others who wrote in the thread. */
export function waitedOn(view: ThreadView, viewer: string): string[] {
  const author = view.pr.author?.login
  if (author && !sameLogin(author, viewer)) return [author]

  const others = view.messages.flatMap(message =>
    message.actor && !sameLogin(message.actor.login, viewer) ? [message.actor.login] : [],
  )
  return [...new Set(others)]
}

/**
 * The key of the timeline item the "Since…" line sits before: the first one after `since`, or at it when
 * `inclusive`. A push starts at its own marker, while a review's own message shares the review's time.
 */
export function sinceLineBefore(items: TimelineItem[], since: string, { inclusive = false } = {}): string | null {
  const next = items.find(item => {
    const at = item.kind === 'message' ? item.event.at : item.at
    return inclusive ? at >= since : at > since
  })
  return next?.key ?? null
}
