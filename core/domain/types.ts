// The host-agnostic model. Nothing here knows about GitHub's API shapes.

export interface Actor {
  login: string
  kind: 'user' | 'bot'
}

export interface Viewer {
  login: string
  /** Teams the viewer belongs to, as "org/team". */
  teams: string[]
}

export type ReviewRequest = { kind: 'user'; login: string } | { kind: 'team'; slug: string }

export type PrStatus = 'open' | 'closed'

/** The kinds of review the viewer can submit. */
export type ReviewVerdict = 'comment' | 'approve' | 'request_changes'

export type ReviewDecision = 'approved' | 'changes_requested' | 'review_required'
export type Mergeable = 'mergeable' | 'conflicting' | 'unknown'

/**
 * `waiting` is a check that won't move on its own: a required status nothing has
 * reported yet, or a job held for someone to approve its deployment.
 */
export type CheckKind = 'failed' | 'cancelled' | 'running' | 'waiting' | 'passed' | 'skipped'

/** A failure that says something beyond the check not passing. */
export type CheckFailure = 'timed_out' | 'startup_failure' | 'action_required' | 'error'

export interface CheckItem {
  /** Null for a commit status, which has no details to fetch. */
  id: string | null
  name: string
  /** Null for a status that doesn't link anywhere. */
  url: string | null
  kind: CheckKind
  failure?: CheckFailure
}

/** What went wrong in a failed check run, as far as it says. */
export interface CheckDetail {
  failedStep: string | null
  message: { location: string; text: string } | null
}

export interface CheckSummary {
  state: 'success' | 'failure' | 'cancelled' | 'pending' | 'waiting'
  total: number
  passed: number
  failed: number
  cancelled: number
  pending: number
  /** Missing from summaries cached before this was added, until the PR is next read. */
  waiting?: number
  /** Missing from summaries cached before this was added, until the PR is next read. */
  items?: CheckItem[]
}

/** What the host says about a PR as a whole. Checks finishing leave `updatedAt` alone. */
export interface PrSignals {
  reviewDecision: ReviewDecision | null
  mergeable: Mergeable
  /** Null for a head commit with no checks at all. */
  checks: CheckSummary | null
}

export interface DiffStats {
  additions: number
  deletions: number
  changedFiles: number
}

/** A branch in the local checkout. Details are null when `git` couldn't supply them. */
export interface LocalBranch {
  name: string
  /** When the branch's first commit was written. */
  createdAt: string | null
  /** When its newest commit last changed, which a restack counts as. */
  updatedAt: string | null
  stats: DiffStats | null
}

/** A label on a PR, as GitHub has it. */
export interface Label {
  id: string
  name: string
  /** Six lowercase hex digits, without `#`. */
  color: string
}

/** A label a repo offers. */
export interface RepoLabel extends Label {
  description: string | null
}

export interface PullRequest {
  /** "owner/name#123" */
  key: string
  nodeId: string
  repo: string
  number: number
  title: string
  url: string
  author: Actor | null
  isDraft: boolean
  isCrossRepository: boolean
  baseRef: string
  /** The base branch's tip. A Graphite-parked base holds the parent's old head. */
  baseOid: string
  headRef: string
  headOid: string
  createdAt: string
  updatedAt: string
  assignees: string[]
  /** Sorted by name. Told apart by id; the name is for showing. */
  labels: Label[]
  reviewRequests: ReviewRequest[]
  status: PrStatus
  /** Only the detail fetch can tell a merged PR from a closed one. */
  merged: boolean
  /**
   * When it was closed or merged, which the detail fetch reads. Missing on a PR that
   * closed while only the open list was read, and on ones stored before this was read.
   */
  closedAt?: string | null
  /** Who merged it, or else closed it. Null while open, missing on PRs stored before this was read. */
  closedBy?: Actor | null
  /** Unknown until the detail fetch has run. Used to spot restacks. */
  stats: DiffStats | null
  /** Unknown until the detail fetch has run. */
  signals: PrSignals | null
}

/** `description` isn't a conversation on the host, only a view of the PR. */
export type ThreadKind = 'main' | 'code' | 'review_summary' | 'description'

/** Which version of a file a line is in: the base (`old`) or the PR's head (`new`). */
export type DiffSide = 'old' | 'new'

/** Where on a file a comment sits, in the commit it's anchored to. */
export type CommentPlace =
  { subject: 'file' } | { subject: 'lines'; side: DiffSide; startSide: DiffSide; start: number; end: number }

/** Where a new comment goes, and the head it was written on. */
export interface NewCommentAnchor {
  path: string
  place: CommentPlace
  commit: string
}

/** The base branch moving under a PR: a force push to it, or the PR pointed at another branch. */
export type BaseChange =
  | { kind: 'force_push'; at: string; before: string | null; after: string | null }
  | { kind: 'retarget'; at: string; from: string; to: string }

export interface ThreadRecord {
  /** "owner/name#123:main", "...:t:<id>" or "...:r:<id>" */
  key: string
  prKey: string
  kind: ThreadKind
  /** The host's id for this thread, where it has one. */
  remoteId: string | null
  isResolved: boolean
  isOutdated: boolean
  path: string | null
  lineRange: { start: number | null; end: number | null } | null
  /** Null when the thread has no current lines, as when outdated. Missing on records stored before this was read. */
  place?: CommentPlace | null
  /** The commented lines on the new side, at the first comment's commit. Null for old-side or whole-file threads. */
  originalRange?: { start: number; end: number } | null
  diffHunk: string | null
  can: { reply: boolean; resolve: boolean; unresolve: boolean }
  url: string
}

export type ConvEventKind = 'description' | 'comment' | 'review' | 'push' | 'force_push'

export type ReactionContent =
  'THUMBS_UP' | 'THUMBS_DOWN' | 'LAUGH' | 'HOORAY' | 'CONFUSED' | 'HEART' | 'ROCKET' | 'EYES'

export interface Reaction {
  content: ReactionContent
  count: number
  viewerReacted: boolean
}

/** The logins behind a message's reactions. Only the first few of a popular one. */
export type ReactorLists = Partial<Record<ReactionContent, string[]>>

/**
 * What the host needs to act on a message. Its id isn't always the event's, as a PR's
 * description belongs to the PR, and each kind has its own way of being changed.
 */
export interface MessageRemote {
  kind: 'pull' | 'issue_comment' | 'review_comment' | 'review'
  id: string
  can: { edit: boolean; delete: boolean; react: boolean }
}

/**
 * One thing that happened on a PR. Comments, reviews and pushes share this
 * shape, so a timeline is only another view over the same list.
 */
export interface ConvEvent {
  id: string
  kind: ConvEventKind
  prKey: string
  /** Absent for PR-wide events such as pushes. */
  threadKey?: string
  at: string
  /** The time is a best guess, such as a commit date standing in for a push. */
  atApprox?: boolean
  actor: Actor | null
  body?: string
  bodyHtml?: string
  url?: string
  /**
   * On a push, the new head. On a comment, the commit it was written on, and on a review,
   * the commit it was made on.
   */
  commit?: string
  /** On a force-push, the head it replaced. `commit` is the new one. */
  replacedCommit?: string
  reviewState?: string
  /** On a review, how many inline comments it was submitted with. */
  inlineCommentCount?: number
  /** On an inline comment, the review it was submitted with. */
  reviewId?: string
  /** In the viewer's unsubmitted review, so nobody else has seen it. */
  pending?: boolean
  /** Shown before GitHub has it, so it may still fail. Not `pending`, which is the viewer's unsubmitted review. */
  unconfirmed?: boolean
  minimized?: boolean
  /** Absent on what isn't a message, such as a push. */
  remote?: MessageRemote
  reactions?: Reaction[]
  editedAt?: string
}

/** A comment in the viewer's own review that isn't submitted yet, which only they can see. */
export interface PendingReviewComment {
  id: string
  /** Null when its thread so far exists only in the pending review. */
  threadKey: string | null
  path: string
  line: number | null
  /** As on `ThreadRecord`. */
  place?: CommentPlace | null
  body: string
  bodyHtml: string
  url: string
}

/** The viewer's unsubmitted review, started on the host. Submitting a review sends it. */
export interface PendingReview {
  id: string
  comments: PendingReviewComment[]
}

export interface PushActivity {
  at: string
  after: string
  actor: string | null
  forced: boolean
  /** The head this push replaced. Null for the push that created the branch. Missing on activity stored before this was read. */
  before?: string | null
}

export interface PullSnapshot {
  pr: PullRequest
  threads: ThreadRecord[]
  events: ConvEvent[]
  /** `pr.updatedAt` at the last detail fetch. Null until the first one. */
  detailUpdatedAt: string | null
  /** Exact push times, kept between fetches while the head doesn't change. */
  pushActivity: PushActivity[]
  /** Head commit that `pushActivity` was fetched for. */
  pushActivityHead: string | null
  /** Force pushes to the base branch and retargets, oldest first. Missing on snapshots saved before this was read. */
  baseChanges?: BaseChange[]
  /** When each reviewer was last asked, by lowercase login or team slug. */
  reviewRequestedAt?: Record<string, string>
  /** Who last asked each reviewer, by the same keys. */
  reviewRequestedBy?: Record<string, string>
  /** Missing on snapshots saved before this was added, until the PR is next read. */
  pendingReview?: PendingReview | null
  /** The viewer opened this PR, so it stays fresh even though they aren't involved. */
  followed?: boolean
}

/**
 * GitHub says a thread can't be resolved while it's already resolved, and the
 * other way around, so permission is either flag being true. Those flags are also
 * out of date right after a toggle, which is why nothing should read them alone.
 */
export const canToggleResolved = (t: Pick<ThreadRecord, 'can'>) => t.can.resolve || t.can.unresolve

/** Still open on the host, and the viewer may resolve it. */
export const canResolve = (t: Pick<ThreadRecord, 'can' | 'isResolved' | 'remoteId'>) =>
  t.can.resolve && !t.isResolved && t.remoteId !== null

export const canReplyIn = (t: Pick<ThreadRecord, 'can' | 'kind'>) => t.can.reply && t.kind !== 'description'

export const repoOfPrKey = (prKey: string) => prKey.slice(0, prKey.lastIndexOf('#'))
/** Every thread's key starts with its PR's, as `ThreadRecord.key` says. */
export const prKeyOfThread = (threadKey: string) => threadKey.slice(0, threadKey.indexOf(':'))
/** The PRs' keys under each repo, in the order given. */
export function keysByRepo(prs: readonly Pick<PullRequest, 'repo' | 'key'>[]): Map<string, string[]> {
  const byRepo = new Map<string, string[]>()
  for (const { repo, key } of prs) byRepo.set(repo, [...(byRepo.get(repo) ?? []), key])
  return byRepo
}

export const makePrKey = (repo: string, number: number) => `${repo}#${number}`

/** The PR's details were saved before GitHub's last `updatedAt` for it, or never. */
export const detailsBehind = (s: PullSnapshot) => s.detailUpdatedAt !== s.pr.updatedAt

export function needsDetail(s: PullSnapshot): boolean {
  return s.pr.status === 'open' && detailsBehind(s)
}
