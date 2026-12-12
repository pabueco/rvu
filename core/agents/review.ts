import { plural } from '../domain/words'
import type { NotificationContent, NotificationSettings } from '../domain/notifications'
import type { ThreadView } from '../domain/threadView'
import { placeOfRegion } from './answer'
import { sectionOf, toCheckText, type Finding, type FindingSection } from './findings'
import type { Part } from './parts'
import type { Region } from './regions'
import type { ChangedRange } from './partChecks'
import type { ReviewScope } from './reviewType'
import type { VerdictKind } from './reviewTools'

export type ReviewStatus = 'running' | 'done' | 'failed' | 'stopped' | 'interrupted'

export interface ThreadVerdict {
  threadKey: string
  verdict: VerdictKind
  reason: string
  regions: Region[]
  /** The thread's newest message when it was judged. A newer one makes it due again. */
  threadAt: string
  at: string
}

/** The map's coverage: what no part covers, and what rvu leaves out. */
export interface Mapped {
  uncovered: ChangedRange[]
  /** Generated files, which rvu leaves out of the map. */
  generated: string[]
}

/** One run of a review type on a PR. It has no messages: follow-ups are conversations about its findings. */
export interface Review {
  id: string
  prKey: string
  typeId: string
  typeName: string
  scope: ReviewScope
  agentId: string
  runId: string
  sessionId: string
  /** Where it ran, as RunSetup has it. */
  worktree: string
  own: boolean
  base: string
  head: string
  startedAt: string
  status: ReviewStatus
  endedAt: string | null
  exitCode: number | null
  finished: { summary: string; notCovered: string } | null
  verdicts: ThreadVerdict[]
  /** In the order first reported. A part reported again keeps its place. */
  parts: Part[]
  /** Set by map_done, and kept up to date by later parts. Null until the map is done. */
  mapped: Mapped | null
  readAt: string | null
}

type Started = Omit<Review, 'status' | 'endedAt' | 'exitCode' | 'finished' | 'verdicts' | 'parts' | 'mapped' | 'readAt'>

export const newReview = (run: Started): Review => ({
  ...run,
  status: 'running',
  endedAt: null,
  exitCode: null,
  finished: null,
  verdicts: [],
  parts: [],
  mapped: null,
  readAt: null,
})

/**
 * What it reported is complete once it finished, whatever the exit code says. Stopping it is the
 * viewer's own doing, so it's no news to them, as a cancelled action run isn't.
 */
export function endReview(review: Review, end: { exitCode: number | null; stopped: boolean }, at: string): Review {
  const ended = { ...review, endedAt: at, exitCode: end.exitCode }
  if (review.finished) return { ...ended, status: 'done' }
  if (end.stopped) return { ...ended, status: 'stopped', readAt: at }

  return { ...ended, status: 'failed' }
}

/** After a load, a run that was going is no longer. Quitting cut it off, which is no news, as for an action run. */
export const interruptReview = (review: Review, at: string): Review =>
  review.status === 'running' ? { ...review, status: 'interrupted', endedAt: at, readAt: at } : review

export const withVerdict = (review: Review, verdict: ThreadVerdict): Review => ({
  ...review,
  verdicts: [...review.verdicts.filter(({ threadKey }) => threadKey !== verdict.threadKey), verdict],
})

export function withPart(review: Review, part: Part): { review: Review; replaced: boolean } {
  const replaced = review.parts.some(({ id }) => id === part.id)
  const parts = replaced ? review.parts.map(other => (other.id === part.id ? part : other)) : [...review.parts, part]

  return { review: { ...review, parts }, replaced }
}

export const withMapped = (review: Review, mapped: Mapped): Review => ({ ...review, mapped })

export const withFinish = (review: Review, finished: { summary: string; notCovered: string }): Review => ({
  ...review,
  finished,
})

export const isReviewUnread = (review: Review): boolean => review.endedAt !== null && review.readAt === null

export function latestVerdict(
  reviews: readonly Review[],
  threadKey: string,
): { verdict: ThreadVerdict; review: Review } | null {
  const all = reviews.flatMap(review =>
    review.verdicts.filter(verdict => verdict.threadKey === threadKey).map(verdict => ({ verdict, review })),
  )

  return all.reduce<(typeof all)[number] | null>(
    (newest, entry) => (newest === null || entry.verdict.at > newest.verdict.at ? entry : newest),
    null,
  )
}

/** Bot threads whose newest verdict is newer than their newest message: verdicts.json. */
export function judgedThreads(
  reviews: readonly Review[],
  views: readonly ThreadView[],
): { thread: string; verdict: VerdictKind; reason: string }[] {
  return views.flatMap(view => {
    const latest = latestVerdict(reviews, view.thread.key)
    const changedSince = latest !== null && (view.lastMessage?.at ?? '') > latest.verdict.threadAt
    if (latest === null || changedSince) return []

    return [{ thread: view.thread.key, verdict: latest.verdict.verdict, reason: latest.verdict.reason }]
  })
}

export interface ReviewContext {
  summary: string
  findings: { key: string; kind: string; section: FindingSection; title: string }[]
}

export const newestReview = (reviews: readonly Review[]): Review | null =>
  reviews.reduce<Review | null>(
    (latest, review) => (latest && latest.startedAt > review.startedAt ? latest : review),
    null,
  )

/** For prompts: the newest finished review's summary and the PR's findings. Null when there's neither. */
export function reviewContext(reviews: readonly Review[], findings: readonly Finding[]): ReviewContext | null {
  const newest = newestReview(reviews.filter(review => review.status === 'done'))
  if (!newest && findings.length === 0) return null

  return {
    summary: newest?.finished?.summary ?? '',
    findings: findings.map(finding => ({
      key: finding.key,
      kind: finding.kind,
      section: sectionOf(finding),
      title: finding.title,
    })),
  }
}

/** What a finished review left: its findings to check, or a map-only review's parts. */
export const reviewNews = (review: Review, toCheck: number): string =>
  review.scope === 'map' ? plural(review.parts.length, 'part') : toCheckText(toCheck)

/** Only a result or a run that ended without one is news. Stopping and interrupting are the viewer's own doing. */
export function reviewNotification(
  review: Review,
  toCheck: number,
  pr: { number: number; title: string },
  setting: NotificationSettings['runs'],
): NotificationContent | null {
  const target = { kind: 'review', prKey: review.prKey, reviewId: review.id } as const

  if (review.status === 'done' && setting === 'always') {
    return { title: `Review done · ${reviewNews(review, toCheck)}`, body: pr.title, target }
  }
  if (review.status === 'failed' && setting !== 'never') {
    return { title: `The review stopped without finishing · #${pr.number}`, body: pr.title, target }
  }

  return null
}

/** "Every account gets a plan when it's created.\n\nSee `a.ts:3`, `b.ts:9`." */
export function verdictReply({ reason, regions }: ThreadVerdict): string {
  if (regions.length === 0) return reason

  return `${reason}\n\nSee ${regions.map(placeOfRegion).join(', ')}.`
}

const VERDICT_WORDS: Record<VerdictKind, string> = { 'doesnt-hold': 'doesn’t hold', 'cant-tell': 'can’t tell' }

/** "The review: doesn’t hold", on the thread's line and above its reason in the side panel. */
export const verdictTitle = (kind: VerdictKind): string => `The review: ${VERDICT_WORDS[kind]}`
