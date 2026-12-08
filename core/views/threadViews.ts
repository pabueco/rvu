import { STATE_LABELS, STATE_ORDER, type ThreadState } from '../domain/threadState'
import { latestActivityAt, type ThreadView } from '../domain/threadView'
import type { PullRequest } from '../domain/types'
import { isLongWait, type OverviewSort } from './overview'
import { isPage, type Selection } from './selection'

export interface ViewGroup {
  key: string
  label: string | null
  threads: ThreadView[]
  collapsedByDefault?: boolean
  dimmed?: boolean
  /** Its threads are finished with, so those still open on the host can be resolved from here. */
  resolvable?: boolean
}

/**
 * A view is a filter, a sort and optionally a grouping over the same list of
 * threads. Adding one, such as a timeline, doesn't touch sync or storage.
 */
export interface ViewDefinition {
  id: string
  title: string
  filter: (t: ThreadView) => boolean
  sort: (a: ThreadView, b: ThreadView) => number
  group?: (threads: ThreadView[]) => ViewGroup[]
}

export function runView(view: ViewDefinition, threads: ThreadView[]): ViewGroup[] {
  const selected = threads.filter(view.filter).sort(view.sort)
  return view.group ? view.group(selected) : [{ key: 'all', label: null, threads: selected }]
}

/** The time a thread's card shows, so lists read in the order they look. */
const lastActivity = (t: ThreadView) => latestActivityAt(t) ?? t.review?.at ?? t.awaitingSince ?? t.pr.updatedAt
export const newestFirst = (a: ThreadView, b: ThreadView) => lastActivity(b).localeCompare(lastActivity(a))

/**
 * When the thread's turn began, not its last message, so a reply that didn't change whose
 * turn it is doesn't reset the wait. A Waiting thread waits from the last thing said.
 */
export const waitingSince = (t: ThreadView) => t.awaitingSince ?? lastActivity(t)
export const longestWaitingFirst = (a: ThreadView, b: ThreadView) => waitingSince(a).localeCompare(waitingSince(b))

export const THREAD_SORTS: Record<OverviewSort, (a: ThreadView, b: ThreadView) => number> = {
  activity: newestFirst,
  waiting: longestWaitingFirst,
}

export const inboxView: ViewDefinition = {
  id: 'inbox',
  title: 'Inbox',
  filter: t => t.state === 'needs_you',
  sort: newestFirst,
}

export const waitingView: ViewDefinition = {
  id: 'waiting',
  title: 'Waiting',
  filter: t => t.state === 'waiting',
  sort: newestFirst,
}

/** A Waiting thread waits from the last thing said on it, the time its card shows. */
export const isLongWaiting = (t: ThreadView, now: number) => isLongWait(lastActivity(t), now)

/** The group a PR's list draws as its overview: the description, then links. */
export const OVERVIEW_GROUP = 'overview'

/** What a stack's thread list needs to know of the stack. */
export interface StackLookup {
  key: string
  title: string
  prKeys: readonly string[]
}

/** The thread list for what the sidebar picked, if it has one. A PR that's gone has none. */
export function viewOf(
  selection: Selection,
  prOf: (prKey: string) => Pick<PullRequest, 'key' | 'number' | 'title'> | undefined,
  stackOf: (prKey: string) => StackLookup | null,
): ViewDefinition | null {
  if (selection.kind === 'pr') {
    const pr = prOf(selection.prKey)
    return pr ? prView(pr.key, `#${pr.number} ${pr.title}`) : null
  }
  if (selection.kind === 'stack') {
    const stack = stackOf(selection.prKey)
    return stack ? stackView(stack) : null
  }
  if (isPage(selection)) return null
  if (selection.id === 'inbox') return inboxView
  if (selection.id === 'waiting') return waitingView
  return null
}

/** One section per state, the ones with threads only. */
function stateSections(threads: ThreadView[]): ViewGroup[] {
  const section = (state: ThreadState): ViewGroup => {
    const settled = state === 'done' || state === 'resolved'
    return {
      key: state,
      label: STATE_LABELS[state],
      threads: threads.filter(t => t.state === state),
      collapsedByDefault: settled,
      dimmed: settled,
      resolvable: state === 'done' || state === 'addressed',
    }
  }
  return STATE_ORDER.map(section).filter(g => g.threads.length > 0)
}

/** The description and the main conversation pinned on top, then one section per state. */
export function prView(prKey: string, title: string): ViewDefinition {
  return {
    id: `pr:${prKey}`,
    title,
    filter: t => t.pr.key === prKey,
    sort: newestFirst,
    group(threads) {
      const overview = threads.filter(t => t.thread.kind === 'description')
      const pinned = threads.filter(t => t.thread.kind === 'main')
      const rest = threads.filter(t => t.thread.kind !== 'main' && t.thread.kind !== 'description')
      return [
        { key: OVERVIEW_GROUP, label: null, threads: overview },
        { key: 'main', label: null, threads: pinned },
        ...stateSections(rest),
      ]
    },
  }
}

/** Every thread of the stack's PRs, one section per state. Descriptions stay on the PRs' own pages. */
export function stackView(stack: StackLookup): ViewDefinition {
  return {
    id: `stack:${stack.key}`,
    title: stack.title,
    filter: t => stack.prKeys.includes(t.pr.key) && t.thread.kind !== 'description',
    sort: newestFirst,
    group: stateSections,
  }
}

export function needsYouByPr(threads: ThreadView[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const t of threads) {
    if (t.state === 'needs_you') counts.set(t.pr.key, (counts.get(t.pr.key) ?? 0) + 1)
  }
  return counts
}

/** When each PR's longest-waiting needs-you thread started waiting. */
export function needsYouSinceByPr(threads: ThreadView[]): Map<string, string> {
  const since = new Map<string, string>()
  for (const t of threads) {
    if (t.state !== 'needs_you' || !t.awaitingSince) continue
    const prior = since.get(t.pr.key)
    if (!prior || t.awaitingSince < prior) since.set(t.pr.key, t.awaitingSince)
  }
  return since
}
