import type { ConvEvent, PullSnapshot } from './types'

/** The viewer's comments in their unsubmitted review, which nobody else has seen. */
export const pendingComments = ({ events }: Pick<PullSnapshot, 'events'>): ConvEvent[] =>
  events.filter(event => event.pending)

/** The code threads that so far exist only in the viewer's unsubmitted review, by key. */
export function pendingThreadKeys({ threads, events }: Pick<PullSnapshot, 'threads' | 'events'>): Set<string> {
  const pending = new Set(pendingComments({ events }).map(event => event.threadKey))
  const posted = new Set(events.filter(event => !event.pending).map(event => event.threadKey))

  return new Set(
    threads
      .filter(thread => thread.kind === 'code' && pending.has(thread.key) && !posted.has(thread.key))
      .map(thread => thread.key),
  )
}
