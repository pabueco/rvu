import type { ThreadView } from '../domain/threadView'
import { newestFirst } from './threadViews'

export interface StepInput {
  threads: ThreadView[]
  currentKey: string | null
  /** Where the selection was, for when it has just left the list. */
  lastIndex: number
}

/** The thread `j` or `k` lands on, stopping at the ends of the list. */
export function stepThread({ threads, currentKey, lastIndex }: StepInput, direction: 1 | -1): ThreadView | null {
  if (!threads.length) return null
  const index = threads.findIndex(t => t.thread.key === currentKey)
  if (index === -1) {
    // Replying can move the open thread out of the list. Stay at the same spot,
    // which now holds the next one, rather than jumping back to the top.
    const position = currentKey ? Math.min(lastIndex, threads.length - 1) : 0
    return threads[Math.max(position, 0)] ?? null
  }
  return threads[Math.min(Math.max(index + direction, 0), threads.length - 1)] ?? null
}

/** The next thread that needs the viewer, wrapping around. */
export function nextNeedingYou(threads: ThreadView[], currentKey: string | null): ThreadView | null {
  const start = threads.findIndex(t => t.thread.key === currentKey)
  for (let offset = 1; offset <= threads.length; offset++) {
    const candidate = threads[(start + offset) % threads.length]!
    if (candidate.state === 'needs_you' && candidate.thread.key !== currentKey) return candidate
  }
  return null
}

/** What selecting a PR opens: the newest thread that needs the viewer, otherwise the main one. */
export function defaultThreadForPr(threads: ThreadView[], prKey: string): ThreadView | null {
  const onPr = threads.filter(t => t.pr.key === prKey)
  const [newest] = onPr.filter(t => t.state === 'needs_you').sort(newestFirst)
  return newest ?? onPr.find(t => t.thread.kind === 'main') ?? null
}
