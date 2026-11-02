import { STATE_LABELS, STATE_ORDER, type ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'

export interface ViewGroup {
  key: string
  label: string | null
  threads: ThreadView[]
  collapsedByDefault?: boolean
  dimmed?: boolean
}

/**
 * A view is a filter, a sort and optionally a grouping over the same list of
 * threads. Adding one, such as a timeline, doesn't touch sync or storage.
 */
export interface ViewDefinition {
  id: string
  title: string
  filter(t: ThreadView): boolean
  sort(a: ThreadView, b: ThreadView): number
  group?(threads: ThreadView[]): ViewGroup[]
}

export function runView(view: ViewDefinition, threads: ThreadView[]): ViewGroup[] {
  const selected = threads.filter(view.filter).sort(view.sort)
  return view.group ? view.group(selected) : [{ key: 'all', label: null, threads: selected }]
}

const lastActivity = (t: ThreadView) => t.lastMessage?.at ?? t.awaitingSince ?? t.pr.updatedAt

export const inboxView: ViewDefinition = {
  id: 'inbox',
  title: 'Inbox',
  filter: t => t.state === 'needs_you',
  // Oldest first: what's been waiting on the viewer longest comes up first.
  sort: (a, b) => (a.awaitingSince ?? '').localeCompare(b.awaitingSince ?? ''),
}

export const waitingView: ViewDefinition = {
  id: 'waiting',
  title: 'Waiting',
  filter: t => t.state === 'waiting',
  // Oldest first, because the longest silence is what's worth a nudge.
  sort: (a, b) => lastActivity(a).localeCompare(lastActivity(b)),
}

/** The main conversation pinned on top, then one section per state. */
export function prView(prKey: string, title: string): ViewDefinition {
  return {
    id: `pr:${prKey}`,
    title,
    filter: t => t.pr.key === prKey,
    sort: (a, b) => lastActivity(b).localeCompare(lastActivity(a)),
    group(threads) {
      const pinned = threads.filter(t => t.thread.kind === 'main')
      const rest = threads.filter(t => t.thread.kind !== 'main')
      const section = (state: ThreadState): ViewGroup => ({
        key: state,
        label: STATE_LABELS[state],
        threads: rest.filter(t => t.state === state),
        collapsedByDefault: state === 'resolved',
        dimmed: state === 'resolved',
      })
      return [
        { key: 'main', label: null, threads: pinned },
        ...STATE_ORDER.map(section).filter(g => g.threads.length > 0),
      ]
    },
  }
}

export function needsYouByPr(threads: ThreadView[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const t of threads) {
    if (t.state === 'needs_you') counts.set(t.pr.key, (counts.get(t.pr.key) ?? 0) + 1)
  }
  return counts
}
