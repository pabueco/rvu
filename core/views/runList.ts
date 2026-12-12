import { shortAgo } from '../domain/preview'
import type { PrRole } from '../domain/roles'
import { plural } from '../domain/words'
import { isUnread, runStatus, type ActionRun, type RunStatus } from '../actions/run'
import { isReviewUnread, type Review, type ReviewStatus } from '../agents/review'
import { filterByRole, roleCounts, type RoleCounts, type RoleFilter } from './roleFilter'

const newestFirst = (a: ActionRun, b: ActionRun) => b.startedAt.localeCompare(a.startedAt)

/** The runs the panel shows for a PR, newest first. */
export const panelRuns = (runs: readonly ActionRun[], prKey: string): ActionRun[] =>
  runs.filter(run => run.prKey === prKey && !run.dismissed).sort(newestFirst)

/** What the Actions folder lists: action runs, and reviews, which link to their PR's Agent tab. */
export type FolderEntry = { kind: 'run'; run: ActionRun } | { kind: 'review'; review: Review }

const recordOf = (entry: FolderEntry) => (entry.kind === 'run' ? entry.run : entry.review)

/** Unique across both kinds, for list keys. */
export const entryKey = (entry: FolderEntry) => `${entry.kind}:${recordOf(entry).id}`

export const entryPrKey = (entry: FolderEntry) => recordOf(entry).prKey

/** Shaped like a thread for the role filter, which goes by `pr.key`. */
function byPr(runs: readonly ActionRun[], reviews: readonly Review[]) {
  const entries: FolderEntry[] = [
    ...runs.map(run => ({ kind: 'run' as const, run })),
    ...reviews.map(review => ({ kind: 'review' as const, review })),
  ]
  return entries.map(entry => ({ entry, pr: { key: entryPrKey(entry) } }))
}

/** The Actions folder: every run and review in the history, newest first, by the viewer's role on its PR. */
export function folderEntries(
  runs: readonly ActionRun[],
  reviews: readonly Review[],
  filter: RoleFilter,
  roleOf: (prKey: string) => PrRole,
): FolderEntry[] {
  const newest = byPr(runs, reviews).sort((a, b) =>
    recordOf(b.entry).startedAt.localeCompare(recordOf(a.entry).startedAt),
  )
  return filterByRole(newest, filter, roleOf).map(({ entry }) => entry)
}

/** Counted before filtering, so each tab says what it would show. */
export const entryRoleCounts = (
  runs: readonly ActionRun[],
  reviews: readonly Review[],
  roleOf: (prKey: string) => PrRole,
): RoleCounts => roleCounts(byPr(runs, reviews), roleOf)

/** The number in a PR key, "owner/name#123", for a run whose PR is no longer cached. */
export const prNumberOf = (prKey: string) => Number(prKey.slice(prKey.lastIndexOf('#') + 1))

export interface RunCardModel {
  status: RunStatus
  name: string
  /** What the status icon can't say, such as the exit code. */
  detail: string | null
  /** How long it's been running, or how long ago it ended. */
  time: string
  unread: boolean
}

/** "0:42", or "1:02:03" past an hour, as a terminal's clock reads. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

function detailOf(run: ActionRun): string | null {
  const end = run.end
  if (end?.status !== 'failed') return null
  if (end.error) return 'couldn’t start'
  return end.exitCode === null ? 'killed' : `exit ${end.exitCode}`
}

const timeOf = (startedAt: string, endedAt: string | null, now: number) =>
  endedAt ? shortAgo(endedAt, now) : formatElapsed(now - new Date(startedAt).getTime())

export function runCard(run: ActionRun, now: number): RunCardModel {
  return {
    status: runStatus(run),
    name: run.actionName,
    detail: detailOf(run),
    time: timeOf(run.startedAt, run.end?.at ?? null, now),
    unread: isUnread(run),
  }
}

/** A review in a run's words: done is a success, and stopping it a cancel. */
const REVIEW_RUN_STATUSES: Record<ReviewStatus, RunStatus> = {
  running: 'running',
  done: 'succeeded',
  failed: 'failed',
  stopped: 'cancelled',
  interrupted: 'interrupted',
}

function reviewDetail(review: Review, toCheck: number): string | null {
  if (review.status === 'failed') return 'stopped without finishing'
  if (review.status !== 'done') return null

  return toCheck === 0 ? 'nothing to check' : `${plural(toCheck, 'finding')} to check`
}

/** `toCheck` is its PR's findings to check, which is what's left of a review to look at. */
export function reviewCard(review: Review, toCheck: number, now: number): RunCardModel {
  return {
    status: REVIEW_RUN_STATUSES[review.status],
    name: `Review · ${review.typeName}`,
    detail: reviewDetail(review, toCheck),
    time: timeOf(review.startedAt, review.endedAt, now),
    unread: isReviewUnread(review),
  }
}

export const STATUS_LABELS: Record<RunStatus, string> = {
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
}
