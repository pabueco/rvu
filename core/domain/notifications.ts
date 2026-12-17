import type { AgentSelection } from './agentSelection'
import { APPROVAL_LABELS } from './approval'
import { reviewVerdict } from './threadActivity'
import { approvalNews, type ThreadView } from './threadView'

/**
 * What a notification was about. A new message from someone else, being asked to review
 * again, or the viewer's PR being approved again or changing stage or commit means a
 * new notification. The viewer's own messages don't.
 */
export function notificationFingerprint(view: ThreadView): string {
  const fingerprint = view.lastFromOthers?.id ?? view.thread.kind
  if (view.reviewRequest) return `${fingerprint}@${view.reviewRequest.at}`
  if (view.mergeTurn) {
    const { at, stage, headOid } = view.mergeTurn
    return `${fingerprint}@${at}:${stage}:${headOid}`
  }
  return fingerprint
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
  /** The viewer's own PR is approved: ready to merge, or held up by checks or conflicts. */
  approvals: boolean
  runs: 'always' | 'failures' | 'never'
  /** The inbox count on the Dock icon. */
  dockBadge: boolean
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  threads: true,
  reviewRequests: true,
  approvals: true,
  runs: 'always',
  dockBadge: true,
}

/** The threads whose kind of notification is on. A review request and an approved PR are kinds of their own. */
export function wantedThreads(fresh: ThreadView[], settings: NotificationSettings): ThreadView[] {
  return fresh.filter(view => {
    if (view.reviewRequest) return settings.reviewRequests
    if (approvalNews(view)) return settings.approvals
    return settings.threads
  })
}

/** What clicking a notification opens. */
export type NotificationTarget =
  | { kind: 'thread'; threadKey: string }
  | { kind: 'inbox' }
  | { kind: 'run'; runId: string }
  | { kind: 'agent'; prKey: string; entry: AgentSelection }
  | { kind: 'review'; prKey: string; reviewId: string }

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

  const approval = approvalNews(view)
  if (approval) {
    return { title: `#${pr.number} · ${APPROVAL_LABELS[approval.stage]}`, body: pr.title, target }
  }

  const text = (lastMessage?.body ?? '').replace(/\s+/g, ' ').trim()
  const said = text.length > 120 ? `${text.slice(0, 119)}…` : text
  if (thread.kind === 'review_summary') {
    // The verdict is the news, so it leads, and a review without text falls back to the PR.
    const { verb } = reviewVerdict(view.review)
    const who = view.review?.actor?.login ?? lastMessage?.actor?.login ?? 'Someone'
    return { title: `#${pr.number} · ${who} ${verb}`, body: said || pr.title, target }
  }

  const where =
    thread.kind === 'code'
      ? `${thread.path?.split('/').pop() ?? 'file'}${thread.lineRange?.end ? `:${thread.lineRange.end}` : ''}`
      : 'main thread'
  const who = lastMessage?.actor ? `@${lastMessage.actor.login}: ` : ''
  return { title: `#${pr.number} · ${where}`, body: `${who}${said}`, target }
}

/** A few get their own notification. More than that becomes one summary. */
export function notificationsFor(fresh: ThreadView[]): NotificationContent[] {
  if (fresh.length > MAX_SEPARATE) {
    return [
      { title: `${fresh.length} threads need you`, body: 'Open your inbox to see them.', target: { kind: 'inbox' } },
    ]
  }
  return fresh.map(describe)
}
