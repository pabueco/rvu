import type { PrProgress, ProgressTone } from '../domain/prProgress'
import type { TitleParser } from '../domain/prTitle'
import { threadActivity, type ActivityKind } from '../domain/threadActivity'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { PullRequest } from '../domain/types'
import type { DraftStatus } from '../drafts/drafts'
import { waitingSince } from './threadViews'

/**
 * What a thread's card shows. Plain data, so the same card can draw in the app and in
 * the menu bar's panel, which is another webview and only gets what it's sent.
 */
export interface ThreadCardModel {
  threadKey: string
  prKey: string
  title: string
  /** The format took a type off the front, so the rest starts mid-sentence. */
  capitalize: boolean
  kind: ActivityKind
  text: string
  compactText: string
  preview: string
  /** What a card in a PR's own list previews instead. */
  compactPreview: string
  at: string | null
  unread: boolean
  state: ThreadState
  reason: string
  outdated: boolean
  inlineComments: number
  /** How big a review is decides when to do it, and there's no message to preview instead. */
  reviewStats: PullRequest['stats']
  draft?: DraftStatus
  inReview: boolean
}

/** `time`: a list sorted by how long threads wait shows that wait, so the times read in its order. */
export function threadCard(
  view: ThreadView,
  viewerLogin: string,
  parseTitle: TitleParser,
  draft?: DraftStatus,
  time: 'activity' | 'waiting' = 'activity',
): ThreadCardModel {
  const activity = threadActivity(view, viewerLogin)
  const parsed = parseTitle(view.pr.title)
  return {
    threadKey: view.thread.key,
    prKey: view.pr.key,
    title: parsed.description,
    capitalize: parsed.type !== null,
    kind: activity.kind,
    text: activity.text,
    compactText: activity.compactText,
    preview: activity.preview,
    compactPreview: activity.compactPreview ?? activity.preview,
    at: time === 'waiting' ? waitingSince(view) : activity.at,
    unread: view.unread,
    state: view.state,
    reason: view.reason,
    outdated: view.thread.isOutdated,
    inlineComments: view.review?.inlineCommentCount ?? 0,
    reviewStats: activity.kind === 'review_requested' ? view.pr.stats : null,
    draft,
    inReview: view.inReview ?? false,
  }
}

/** What the header over a PR's threads shows. */
export interface PrGroupHeader {
  title: string
  capitalize: boolean
  number: number
  closed: boolean
  fullTitle: string
  /** Only what the PR's glyph needs, as this crosses to the panel too. */
  tone: ProgressTone | null
  approved: boolean
}

export function prGroupHeader(pr: PullRequest, parseTitle: TitleParser, progress: PrProgress | null): PrGroupHeader {
  const parsed = parseTitle(pr.title)
  return {
    title: parsed.description,
    capitalize: parsed.type !== null,
    number: pr.number,
    closed: pr.status !== 'open',
    fullTitle: `${pr.repo} #${pr.number} ${pr.title}`,
    tone: progress?.tone ?? null,
    approved: progress?.approved ?? false,
  }
}
