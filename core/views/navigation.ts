import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import { newestFirst } from './threadViews'

export interface StepInput<T> {
  items: T[]
  keyOf: (item: T) => string
  currentKey: string | null
  /** Where the selection was, for when it has just left the list. */
  lastIndex: number
}

/** The item `j` or `k` lands on, stopping at the ends of the list. */
export function stepItem<T>({ items, keyOf, currentKey, lastIndex }: StepInput<T>, direction: 1 | -1): T | null {
  if (!items.length) return null
  const index = items.findIndex(item => keyOf(item) === currentKey)
  if (index === -1) {
    // Replying or marking can move the open item out of the list. Stay at the same
    // spot, which now holds the next one, rather than jumping back to the top.
    const position = currentKey ? Math.min(lastIndex, items.length - 1) : 0
    return items[Math.max(position, 0)] ?? null
  }
  return items[Math.min(Math.max(index + direction, 0), items.length - 1)] ?? null
}

/** The next item after the current one that matches, wrapping around. */
export function nextMatching<T>(
  items: T[],
  keyOf: (item: T) => string,
  currentKey: string | null,
  matches: (item: T) => boolean,
): T | null {
  const start = items.findIndex(item => keyOf(item) === currentKey)
  for (let offset = 1; offset <= items.length; offset++) {
    const candidate = items[(start + offset) % items.length]!
    if (matches(candidate) && keyOf(candidate) !== currentKey) return candidate
  }
  return null
}

export const threadKeyOf = (view: ThreadView) => view.thread.key

/** The next thread that needs the viewer, wrapping around. */
export function nextNeedingYou(threads: ThreadView[], currentKey: string | null): ThreadView | null {
  return nextMatching(threads, threadKeyOf, currentKey, t => t.state === 'needs_you')
}

const CANT_SETTLE: ThreadState[] = ['done', 'resolved', 'pending']

/** The next thread that can still be marked done or resolved, wrapping around. Where settling one goes on to. */
export function nextUnsettled(threads: ThreadView[], currentKey: string | null): ThreadView | null {
  return nextMatching(threads, threadKeyOf, currentKey, t => !CANT_SETTLE.includes(t.state))
}

/** What selecting a PR opens: the newest thread that needs the viewer, otherwise the main one. */
export function defaultThreadForPr(threads: ThreadView[], prKey: string): ThreadView | null {
  const onPr = threads.filter(t => t.pr.key === prKey)
  const [newest] = onPr.filter(t => t.state === 'needs_you').sort(newestFirst)
  return newest ?? onPr.find(t => t.thread.kind === 'main') ?? null
}
