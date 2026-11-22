import type { ThreadView } from './threadView'

/** What a notification was about. A new message, or being asked to review again, means a new notification. */
export function notificationFingerprint(view: ThreadView): string {
  const fingerprint = view.lastMessage?.id ?? view.thread.kind
  return view.reviewRequest ? `${fingerprint}@${view.reviewRequest.at}` : fingerprint
}

export interface InboxDiff {
  /** Threads to notify about. */
  fresh: ThreadView[]
  /** Fingerprints to remember, including ones that stay silent. */
  record: Record<string, string>
}

/**
 * Threads that moved into Needs you since last time. A repo's first sync only
 * records what's there, because all of that is old news, and a 470-PR repo
 * shouldn't announce itself with a burst of notifications.
 */
export function diffInbox(
  views: ThreadView[],
  notified: Record<string, string>,
  baselined: ReadonlySet<string>,
): InboxDiff {
  const fresh: ThreadView[] = []
  const record: Record<string, string> = {}
  for (const view of views) {
    if (view.state !== 'needs_you') continue
    const fingerprint = notificationFingerprint(view)
    if (notified[view.thread.key] === fingerprint) continue
    record[view.thread.key] = fingerprint
    if (baselined.has(view.pr.repo)) fresh.push(view)
  }
  return { fresh, record }
}

/** What the app notifies about. Everything is on until it's turned off in Settings. */
export interface NotificationSettings {
  threads: boolean
  reviewRequests: boolean
  runs: 'always' | 'failures' | 'never'
  /** The inbox count on the Dock icon. */
  dockBadge: boolean
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = { threads: true, reviewRequests: true, runs: 'always', dockBadge: true }

/** The threads whose kind of notification is on. A review request is its own kind. */
export function wantedThreads(fresh: ThreadView[], settings: NotificationSettings): ThreadView[] {
  return fresh.filter(view => view.reviewRequest ? settings.reviewRequests : settings.threads)
}

/** What clicking a notification opens. */
export type NotificationTarget =
  | { kind: 'thread', threadKey: string }
  | { kind: 'inbox' }
  | { kind: 'run', runId: string }

export interface NotificationContent {
  title: string
  body: string
  target: NotificationTarget
}

const MAX_SEPARATE = 3

function describe(view: ThreadView): NotificationContent {
  const { thread, pr, lastMessage } = view
  const target = { kind: 'thread', threadKey: thread.key } as const
  if (view.reviewRequest) {
    return { title: `Review requested: #${pr.number}`, body: pr.title, target }
  }
  const where = thread.kind === 'code'
    ? `${thread.path?.split('/').pop() ?? 'file'}${thread.lineRange?.end ? `:${thread.lineRange.end}` : ''}`
    : thread.kind === 'main' ? 'main thread' : 'review'
  const who = lastMessage?.actor ? `@${lastMessage.actor.login}: ` : ''
  const text = (lastMessage?.body ?? '').replace(/\s+/g, ' ').trim()
  return {
    title: `#${pr.number} · ${where}`,
    body: `${who}${text.length > 120 ? `${text.slice(0, 119)}…` : text}`,
    target,
  }
}

/** A few get their own notification. More than that becomes one summary. */
export function notificationsFor(fresh: ThreadView[]): NotificationContent[] {
  if (fresh.length > MAX_SEPARATE) {
    return [{ title: `${fresh.length} threads need you`, body: 'Open your inbox to see them.', target: { kind: 'inbox' } }]
  }
  return fresh.map(describe)
}
