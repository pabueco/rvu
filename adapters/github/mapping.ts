// Pure translation from GitHub's shapes to the domain model. No I/O.
import type { ViewedState } from '../../core/domain/fileSeen'
import type { FileChange, FileStatus } from '../../core/domain/prFiles'
import type {
  Actor,
  BaseChange,
  CheckDetail,
  CheckFailure,
  CheckItem,
  CheckKind,
  CheckSummary,
  CommentPlace,
  Commit,
  ConvEvent,
  DiffSide,
  Label,
  Mergeable,
  MessageRemote,
  PendingReview,
  PrSignals,
  PullRequest,
  PullSnapshot,
  PushActivity,
  Reaction,
  ReactionContent,
  ReactorLists,
  ReviewDecision,
  ReviewRequest,
  ThreadRecord,
} from '../../core/domain/types'
import { makePrKey } from '../../core/domain/types'

export interface RawActor {
  login: string
  __typename?: string
}
export interface RawConnection<T> {
  pageInfo?: { hasNextPage: boolean; endCursor: string | null }
  nodes: (T | null)[]
}
export interface RawReactionGroup {
  content: ReactionContent
  viewerHasReacted: boolean
  reactors: { totalCount: number }
}
export interface RawReactorGroup {
  content: ReactionContent
  reactors: { nodes: ({ login?: string } | null)[] | null }
}
export interface RawMessage {
  viewerCanUpdate: boolean
  viewerCanReact: boolean
  lastEditedAt: string | null
  reactionGroups: RawReactionGroup[] | null
}
export interface RawThreadComment extends RawMessage {
  id: string
  author: RawActor | null
  createdAt: string
  body: string
  bodyHTML: string
  diffHunk: string
  url: string
  state: string
  isMinimized: boolean
  viewerCanDelete: boolean
  pullRequestReview: { id: string } | null
  originalCommit: { oid: string } | null
}
export interface RawThread {
  id: string
  isResolved: boolean
  isOutdated: boolean
  path: string
  line: number | null
  startLine: number | null
  originalLine: number | null
  originalStartLine: number | null
  diffSide: 'LEFT' | 'RIGHT'
  startDiffSide: 'LEFT' | 'RIGHT' | null
  subjectType: 'LINE' | 'FILE'
  viewerCanReply: boolean
  viewerCanResolve: boolean
  viewerCanUnresolve: boolean
  comments: RawConnection<RawThreadComment>
}
export interface RawIssueComment extends RawMessage {
  id: string
  author: RawActor | null
  createdAt: string
  body: string
  bodyHTML: string
  url: string
  isMinimized: boolean
  viewerCanDelete: boolean
}
export interface RawReview extends RawMessage {
  id: string
  state: string
  author: RawActor | null
  submittedAt: string | null
  createdAt: string
  body: string
  bodyHTML: string
  url: string
  isMinimized: boolean
  comments: { totalCount: number }
  commit: { oid: string } | null
}
export type RawTimelineItem =
  | { __typename: 'PullRequestCommit'; commit: { oid: string; committedDate: string } }
  | {
      __typename: 'HeadRefForcePushedEvent'
      createdAt: string
      actor: RawActor | null
      beforeCommit: { oid: string } | null
      afterCommit: { oid: string } | null
    }
export type RawBaseRefEvent =
  | {
      __typename: 'BaseRefForcePushedEvent'
      createdAt: string
      beforeCommit: { oid: string } | null
      afterCommit: { oid: string } | null
    }
  | { __typename: 'BaseRefChangedEvent'; createdAt: string; previousRefName: string; currentRefName: string }
export interface RawReviewRequestEvent {
  createdAt: string
  actor?: RawActor | null
  requestedReviewer: { login?: string; combinedSlug?: string } | null
}
export type RawCheckContext =
  | {
      __typename: 'CheckRun'
      id: string
      name: string
      status: string
      conclusion: string | null
      startedAt: string | null
      url: string
      checkSuite: { app: { slug: string } | null; workflowRun: { workflow: { name: string } } | null }
    }
  | { __typename: 'StatusContext'; context: string; state: string; targetUrl: string | null }
export interface RawCheckDetail {
  id?: string
  steps: { nodes: ({ name: string; conclusion: string | null } | null)[] | null } | null
  annotations: {
    nodes:
      | ({
          path: string
          message: string
          annotationLevel: string | null
          location: { start: { line: number } }
        } | null)[]
      | null
  } | null
}
export interface RawSignals {
  reviewDecision: string | null
  mergeable: string
}
export interface RawLabel {
  id: string
  name: string
  color: string
}

export interface RawCommit {
  oid: string
  messageHeadline: string
  messageBody: string
  committedDate: string
  additions: number
  deletions: number
  changedFilesIfAvailable: number | null
  author: { name: string; user: RawActor | null }
}

/** A PR without its conversation: `PULL_SUMMARY`. */
export interface RawPullSummary {
  id: string
  number: number
  title: string
  url: string
  isDraft: boolean
  isCrossRepository: boolean
  state: string
  merged: boolean
  closedAt: string | null
  createdAt: string
  updatedAt: string
  additions: number
  deletions: number
  changedFiles: number
  baseRefName: string
  baseRefOid: string
  headRefName: string
  headRefOid: string
  author: RawActor | null
  repository: { nameWithOwner: string }
  assignees: RawConnection<{ login: string }>
  labels: RawConnection<RawLabel>
  reviewRequests: RawConnection<{
    requestedReviewer: { __typename: string; login?: string; combinedSlug?: string } | null
  }>
}
export interface RawPull extends RawMessage, RawPullSummary {
  body: string
  bodyHTML: string
  locked: boolean
  reviewThreads: RawConnection<RawThread>
  comments: RawConnection<RawIssueComment>
  reviews: RawConnection<RawReview>
  timelineItems: RawConnection<RawTimelineItem>
  reviewRequestEvents?: { nodes: (RawReviewRequestEvent | null)[] }
  baseRefEvents?: { nodes: (RawBaseRefEvent | null)[] }
  mergedBy?: RawActor | null
  closedEvents?: { nodes: ({ actor: RawActor | null } | null)[] }
}

const present = <T>(items: (T | null)[]): T[] => items.filter((x): x is T => x !== null)

/** GitHub's six hex digits, lowercased. Anything else gets its default grey, so no stray text reaches a style. */
export function labelColor(raw: string): string {
  return /^[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : 'ededed'
}

/** Sorted by name, as GitHub lists them, whichever source they came from. */
export function mapLabels(raw: RawLabel[]): Label[] {
  return raw
    .map(label => ({ id: label.id, name: label.name, color: labelColor(label.color) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export function mapPullRequest(raw: RawPullSummary): PullRequest {
  const repo = raw.repository.nameWithOwner
  return {
    key: makePrKey(repo, raw.number),
    nodeId: raw.id,
    repo,
    number: raw.number,
    title: raw.title,
    url: raw.url,
    author: mapActor(raw.author),
    isDraft: raw.isDraft,
    isCrossRepository: raw.isCrossRepository,
    baseRef: raw.baseRefName,
    baseOid: raw.baseRefOid,
    headRef: raw.headRefName,
    headOid: raw.headRefOid,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    closedAt: raw.closedAt,
    assignees: present(raw.assignees.nodes).map(a => a.login),
    labels: mapLabels(present(raw.labels.nodes)),
    reviewRequests: mapReviewRequests(raw.reviewRequests),
    status: raw.state === 'OPEN' ? 'open' : 'closed',
    merged: raw.merged,
    stats: { additions: raw.additions, deletions: raw.deletions, changedFiles: raw.changedFiles },
    signals: null,
  }
}

/** GraphQL says "cursor" with type Bot, REST says "cursor[bot]". One spelling here. */
export function mapActor(raw: { login: string; __typename?: string; type?: string } | null): Actor | null {
  if (!raw) return null
  const isBot = raw.__typename === 'Bot' || raw.type === 'Bot' || raw.login.endsWith('[bot]')
  return { login: raw.login.replace(/\[bot\]$/, ''), kind: isBot ? 'bot' : 'user' }
}

export function mapCommit(raw: RawCommit): Commit {
  const { additions, deletions, changedFilesIfAvailable: changedFiles } = raw
  return {
    sha: raw.oid,
    headline: raw.messageHeadline,
    body: raw.messageBody,
    at: raw.committedDate,
    author: mapActor(raw.author.user),
    authorName: raw.author.name,
    stats: changedFiles === null ? null : { additions, deletions, changedFiles },
  }
}

/** The host lists every kind of reaction, even with nobody using it. */
export function mapReactions(groups: RawReactionGroup[] | null): Reaction[] {
  return (groups ?? [])
    .filter(group => group.reactors.totalCount > 0)
    .map(group => ({ content: group.content, count: group.reactors.totalCount, viewerReacted: group.viewerHasReacted }))
}

export function mapReactors(groups: RawReactorGroup[] | null): ReactorLists {
  return Object.fromEntries(
    (groups ?? []).map(group => [
      group.content,
      (group.reactors.nodes ?? []).flatMap(node => (node?.login ? [node.login] : [])),
    ]),
  )
}

/** A PR's description and a submitted review can't be deleted, so only comments pass `canDelete`. */
function messageFields(kind: MessageRemote['kind'], id: string, raw: RawMessage, canDelete = false) {
  return {
    remote: { kind, id, can: { edit: raw.viewerCanUpdate, delete: canDelete, react: raw.viewerCanReact } },
    reactions: mapReactions(raw.reactionGroups),
    editedAt: raw.lastEditedAt ?? undefined,
  }
}

function mapReviewRequests(raw: RawPull['reviewRequests']): ReviewRequest[] {
  const out: ReviewRequest[] = []
  for (const node of present(raw.nodes)) {
    const r = node.requestedReviewer
    if (r?.login) out.push({ kind: 'user', login: r.login })
    else if (r?.combinedSlug) out.push({ kind: 'team', slug: r.combinedSlug })
  }
  return out
}

/** Oldest first, so someone asked twice ends up with the later time. */
function mapReviewRequestTimes(raw: RawPull): Record<string, string> {
  const times: Record<string, string> = {}
  for (const event of present(raw.reviewRequestEvents?.nodes ?? [])) {
    const who = event.requestedReviewer?.login ?? event.requestedReviewer?.combinedSlug
    if (who) times[who.toLowerCase()] = event.createdAt
  }
  return times
}

/** Oldest first, so someone asked twice ends up with who asked last. */
function mapReviewRequesters(raw: RawPull): Record<string, string> {
  const requesters: Record<string, string> = {}
  for (const event of present(raw.reviewRequestEvents?.nodes ?? [])) {
    const who = event.requestedReviewer?.login ?? event.requestedReviewer?.combinedSlug
    const by = mapActor(event.actor ?? null)?.login
    if (who && by) requesters[who.toLowerCase()] = by
  }
  return requesters
}

function mapBaseChange(event: RawBaseRefEvent): BaseChange {
  if (event.__typename === 'BaseRefChangedEvent') {
    return { kind: 'retarget', at: event.createdAt, from: event.previousRefName, to: event.currentRefName }
  }
  return {
    kind: 'force_push',
    at: event.createdAt,
    before: event.beforeCommit?.oid ?? null,
    after: event.afterCommit?.oid ?? null,
  }
}

const PASSED_CHECKS = new Set(['SUCCESS'])
const FAILED_CHECKS = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'STARTUP_FAILURE', 'ACTION_REQUIRED'])
const CANCELLED_CHECKS = new Set(['CANCELLED'])
const PENDING_CHECKS = new Set(['PENDING', 'QUEUED', 'IN_PROGRESS', 'REQUESTED'])
/** A required status nothing has reported, or a job held for a deployment approval. */
const WAITING_CHECKS = new Set(['EXPECTED', 'WAITING'])

/**
 * Graphite's own gate, which stays in progress while a downstack PR is open. It says
 * nothing about this PR's code, and would keep a green PR "running" for days.
 */
const IGNORED_CHECKS = new Set(['Graphite / mergeability_check'])

const CHECK_FAILURES: Record<string, CheckFailure> = {
  TIMED_OUT: 'timed_out',
  STARTUP_FAILURE: 'startup_failure',
  ACTION_REQUIRED: 'action_required',
  ERROR: 'error',
}

/** What Actions adds to every failed job. It says nothing that the failure doesn't. */
const GENERIC_FAILURE = /^Process completed with exit code \d+\.?$/

interface LatestCheck {
  at: string
  state: string
  id: string | null
  name: string
  url: string | null
}

function checkKind(state: string): CheckKind {
  if (FAILED_CHECKS.has(state)) return 'failed'
  if (CANCELLED_CHECKS.has(state)) return 'cancelled'
  if (PENDING_CHECKS.has(state)) return 'running'
  if (WAITING_CHECKS.has(state)) return 'waiting'
  return PASSED_CHECKS.has(state) ? 'passed' : 'skipped'
}

/**
 * Each job's latest run. The host also lists, and counts in its rollup, runs a re-run
 * replaced, so one re-triggered run could turn a green PR red. Job names repeat across
 * workflows, so a job is the pair of them.
 */
function latestChecks(contexts: RawCheckContext[]): LatestCheck[] {
  const latest = new Map<string, LatestCheck>()
  for (const context of contexts) {
    if (context.__typename === 'StatusContext') {
      latest.set(`status:${context.context}`, {
        at: '',
        state: context.state,
        id: null,
        name: context.context,
        url: context.targetUrl,
      })
      continue
    }

    if (IGNORED_CHECKS.has(context.name)) continue
    const suite = context.checkSuite
    const workflow = suite.workflowRun?.workflow.name
    const key = `${workflow ?? suite.app?.slug ?? ''}:${context.name}`
    // A run that hasn't started yet is the newest one there is.
    const at = context.startedAt ?? '\uffff'

    const prior = latest.get(key)
    if (!prior || at >= prior.at) {
      latest.set(key, {
        at,
        state: context.conclusion ?? context.status,
        id: context.id,
        name: workflow ? `${workflow} / ${context.name}` : context.name,
        url: context.url,
      })
    }
  }

  return [...latest.values()]
}

export function mapChecks(contexts: RawCheckContext[]): CheckSummary | null {
  const items = latestChecks(contexts).map(({ state, id, name, url }): CheckItem => ({
    id,
    name,
    url,
    kind: checkKind(state),
    failure: CHECK_FAILURES[state],
  }))
  if (!items.length) return null
  const count = (kind: CheckKind) => items.filter(item => item.kind === kind).length
  const failed = count('failed')
  const cancelled = count('cancelled')
  const pending = count('running')
  const waiting = count('waiting')
  // Nothing is final while checks run, as more can still fail. A required status shows as
  // expected until its run starts, so the PR only waits on it once nothing runs.
  const state = pending ? 'pending' : failed ? 'failure' : cancelled ? 'cancelled' : waiting ? 'waiting' : 'success'
  return {
    state,
    total: items.length,
    passed: count('passed'),
    failed,
    cancelled,
    pending,
    waiting,
    items,
  }
}

export function mapCheckDetail(raw: RawCheckDetail): CheckDetail {
  const failedStep = present(raw.steps?.nodes ?? []).find(step => step.conclusion && FAILED_CHECKS.has(step.conclusion))
  const annotation = present(raw.annotations?.nodes ?? []).find(
    a => a.annotationLevel === 'FAILURE' && a.message.trim() && !GENERIC_FAILURE.test(a.message.trim()),
  )
  return {
    failedStep: failedStep?.name ?? null,
    message: annotation
      ? {
          location: `${annotation.path.split('/').at(-1)}:${annotation.location.start.line}`,
          text: annotation.message.trim().split('\n')[0]!,
        }
      : null,
  }
}

const REVIEW_DECISIONS: Record<string, ReviewDecision> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  REVIEW_REQUIRED: 'review_required',
}
const MERGEABLE: Record<string, Mergeable> = { MERGEABLE: 'mergeable', CONFLICTING: 'conflicting' }

export function mapSignals(raw: RawSignals, contexts: RawCheckContext[]): PrSignals {
  return {
    reviewDecision: (raw.reviewDecision && REVIEW_DECISIONS[raw.reviewDecision]) || null,
    mergeable: MERGEABLE[raw.mergeable] ?? 'unknown',
    checks: mapChecks(contexts),
  }
}

const DIFF_SIDES: Record<RawThread['diffSide'], DiffSide> = { LEFT: 'old', RIGHT: 'new' }

/** Where a thread's first comment was written, in the new side's lines at its commit. */
function originalRangeFromRaw(t: RawThread): { start: number; end: number } | null {
  if (t.subjectType === 'FILE' || t.diffSide === 'LEFT' || t.originalLine === null) return null
  return { start: t.originalStartLine ?? t.originalLine, end: t.originalLine }
}

/** An outdated thread's lines are in an older commit, so it has no place on the current diff. */
function placeFromRaw(t: RawThread): CommentPlace | null {
  if (t.subjectType === 'FILE') return { subject: 'file' }
  if (t.isOutdated || t.line === null) return null
  const side = DIFF_SIDES[t.diffSide]
  return {
    subject: 'lines',
    side,
    startSide: t.startDiffSide ? DIFF_SIDES[t.startDiffSide] : side,
    start: t.startLine ?? t.line,
    end: t.line,
  }
}

/** Who merged the PR, or else who closed it. Null while it is open. */
function mapClosedBy(raw: RawPull): Actor | null {
  if (raw.state === 'OPEN') return null

  const closer = present(raw.closedEvents?.nodes ?? []).at(-1)?.actor ?? null
  return mapActor(raw.mergedBy ?? null) ?? mapActor(closer)
}

export function mapPull(raw: RawPull): PullSnapshot {
  const repo = raw.repository.nameWithOwner
  const prKey = makePrKey(repo, raw.number)
  const threads: ThreadRecord[] = []
  const events: ConvEvent[] = []

  const mainKey = `${prKey}:main`
  threads.push({
    key: mainKey,
    prKey,
    kind: 'main',
    remoteId: raw.id,
    isResolved: false,
    isOutdated: false,
    path: null,
    lineRange: null,
    diffHunk: null,
    can: { reply: !raw.locked, resolve: false, unresolve: false },
    url: raw.url,
  })

  if (raw.body.trim()) {
    events.push({
      id: `${prKey}:description`,
      kind: 'description',
      prKey,
      threadKey: mainKey,
      at: raw.createdAt,
      actor: mapActor(raw.author),
      body: raw.body,
      bodyHtml: raw.bodyHTML,
      url: raw.url,
      ...messageFields('pull', raw.id, raw),
    })
  }

  for (const c of present(raw.comments.nodes)) {
    events.push({
      id: c.id,
      kind: 'comment',
      prKey,
      threadKey: mainKey,
      at: c.createdAt,
      actor: mapActor(c.author),
      body: c.body,
      bodyHtml: c.bodyHTML,
      url: c.url,
      minimized: c.isMinimized,
      ...messageFields('issue_comment', c.id, c, c.viewerCanDelete),
    })
  }

  // A discarded review's comments linger in their threads for a moment, still pending.
  const hasPendingReview = present(raw.reviews.nodes).some(r => r.state === 'PENDING')

  for (const t of present(raw.reviewThreads.nodes)) {
    const comments = present(t.comments.nodes).filter(c => hasPendingReview || c.state !== 'PENDING')
    const first = comments[0]
    if (!first) continue

    const key = `${prKey}:t:${t.id}`
    // Until the review is submitted, nobody else sees the thread, so there's nothing to answer or resolve.
    const isPosted = comments.some(c => c.state !== 'PENDING')
    threads.push({
      key,
      prKey,
      kind: 'code',
      remoteId: t.id,
      isResolved: t.isResolved,
      isOutdated: t.isOutdated,
      path: t.path,
      lineRange: {
        start: t.startLine ?? t.originalStartLine,
        end: t.line ?? t.originalLine,
      },
      place: placeFromRaw(t),
      originalRange: originalRangeFromRaw(t),
      diffHunk: first.diffHunk,
      can: {
        reply: isPosted && t.viewerCanReply,
        resolve: isPosted && t.viewerCanResolve,
        unresolve: isPosted && t.viewerCanUnresolve,
      },
      url: first.url,
    })

    for (const c of comments) {
      const fields = messageFields('review_comment', c.id, c, c.viewerCanDelete)
      const pending = c.state === 'PENDING'
      events.push({
        id: c.id,
        kind: 'comment',
        prKey,
        threadKey: key,
        at: c.createdAt,
        actor: mapActor(c.author),
        body: c.body,
        bodyHtml: c.bodyHTML,
        url: c.url,
        minimized: c.isMinimized,
        ...(c.originalCommit ? { commit: c.originalCommit.oid } : {}),
        ...(c.pullRequestReview ? { reviewId: c.pullRequestReview.id } : {}),
        ...fields,
        // Nobody can react to what only its author sees.
        ...(pending ? { pending, remote: { ...fields.remote, can: { ...fields.remote.can, react: false } } } : {}),
      })
    }
  }

  let pendingReview: PendingReview | null = null
  for (const r of present(raw.reviews.nodes)) {
    // Only the viewer sees a pending review, so any here is theirs.
    if (r.state === 'PENDING') {
      pendingReview = { id: r.id }
      continue
    }

    // A verdict is worth showing on its own. A comment review without text is
    // only the wrapper around its inline comments, which have their own threads.
    const isShown = !r.isMinimized && (r.body.trim().length > 0 || r.state !== 'COMMENTED')
    const threadKey = isShown ? `${prKey}:r:${r.id}` : undefined
    if (threadKey) {
      threads.push({
        key: threadKey,
        prKey,
        kind: 'review_summary',
        remoteId: r.id,
        isResolved: false,
        isOutdated: false,
        path: null,
        lineRange: null,
        diffHunk: null,
        can: { reply: !raw.locked, resolve: false, unresolve: false },
        url: r.url,
      })
    }

    events.push({
      id: r.id,
      kind: 'review',
      prKey,
      threadKey,
      at: r.submittedAt ?? r.createdAt,
      actor: mapActor(r.author),
      body: r.body,
      bodyHtml: r.bodyHTML,
      url: r.url,
      reviewState: r.state,
      minimized: r.isMinimized,
      inlineCommentCount: r.comments.totalCount,
      ...(r.commit ? { commit: r.commit.oid } : {}),
      ...messageFields('review', r.id, r),
    })
  }

  present(raw.timelineItems.nodes).forEach((item, i) => {
    if (item.__typename === 'HeadRefForcePushedEvent') {
      events.push({
        id: `${prKey}:force:${i}:${item.afterCommit?.oid ?? item.createdAt}`,
        kind: 'force_push',
        prKey,
        at: item.createdAt,
        actor: mapActor(item.actor),
        commit: item.afterCommit?.oid,
        replacedCommit: item.beforeCommit?.oid,
      })
    } else {
      events.push({
        id: `${prKey}:commit:${item.commit.oid}`,
        kind: 'push',
        prKey,
        at: item.commit.committedDate,
        atApprox: true,
        actor: null,
        commit: item.commit.oid,
      })
    }
  })

  return {
    pr: { ...mapPullRequest(raw), closedBy: mapClosedBy(raw) },
    threads,
    events,
    detailUpdatedAt: raw.updatedAt,
    pushActivity: [],
    pushActivityHead: null,
    baseChanges: present(raw.baseRefEvents?.nodes ?? []).map(mapBaseChange),
    reviewRequestedAt: mapReviewRequestTimes(raw),
    reviewRequestedBy: mapReviewRequesters(raw),
    pendingReview,
  }
}

export interface RawRestPull {
  node_id: string
  number: number
  title: string
  html_url: string
  draft?: boolean
  state: string
  created_at: string
  updated_at: string
  user: { login: string; type?: string } | null
  assignees?: { login: string }[] | null
  labels?: { node_id: string; name: string; color: string }[] | null
  requested_reviewers?: { login: string }[] | null
  requested_teams?: { slug: string }[] | null
  head: { ref: string; sha: string; repo: { full_name: string } | null }
  base: { ref: string; sha: string; repo: { full_name: string } }
}

/** The list endpoint's view of a PR: enough to place it, without threads. */
export function mapRestPull(raw: RawRestPull): PullRequest {
  const repo = raw.base.repo.full_name
  const owner = repo.split('/')[0]
  return {
    key: makePrKey(repo, raw.number),
    nodeId: raw.node_id,
    repo,
    number: raw.number,
    title: raw.title,
    url: raw.html_url,
    author: mapActor(raw.user),
    isDraft: raw.draft ?? false,
    isCrossRepository: raw.head.repo?.full_name !== repo,
    baseRef: raw.base.ref,
    baseOid: raw.base.sha,
    headRef: raw.head.ref,
    headOid: raw.head.sha,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    assignees: (raw.assignees ?? []).map(a => a.login),
    labels: mapLabels((raw.labels ?? []).map(l => ({ id: l.node_id, name: l.name, color: l.color }))),
    reviewRequests: [
      ...(raw.requested_reviewers ?? []).map((u): ReviewRequest => ({ kind: 'user', login: u.login })),
      ...(raw.requested_teams ?? []).map((t): ReviewRequest => ({ kind: 'team', slug: `${owner}/${t.slug}` })),
    ],
    status: raw.state === 'open' ? 'open' : 'closed',
    merged: false,
    stats: null,
    signals: null,
  }
}

export interface RawActivity {
  activity_type: string
  timestamp: string
  before: string
  after: string
  actor: { login: string } | null
}

const NULL_SHA = '0'.repeat(40)

/** A branch's first push shows up as its creation, which is a plain push like the rest. */
const PUSH_TYPES = new Set(['push', 'force_push', 'branch_creation'])

export function mapActivity(items: RawActivity[]): PushActivity[] {
  return items
    .filter(a => PUSH_TYPES.has(a.activity_type))
    .map(a => ({
      at: a.timestamp,
      after: a.after,
      before: a.before === NULL_SHA ? null : a.before,
      actor: a.actor?.login ?? null,
      forced: a.activity_type === 'force_push',
    }))
}

export interface RawPullFile {
  filename: string
  previous_filename?: string
  /** added, removed, modified, renamed, copied, changed (mode only) or unchanged. */
  status: string
  additions: number
  deletions: number
  /** The blob after the change. */
  sha: string | null
  /** Left out for binary files and very large diffs. */
  patch?: string
}

const FILE_STATUSES: Record<string, FileStatus> = {
  added: 'added',
  copied: 'added',
  removed: 'removed',
  renamed: 'renamed',
}

export function mapPullFile(raw: RawPullFile): FileChange {
  const status = FILE_STATUSES[raw.status] ?? 'modified'
  return {
    path: raw.filename,
    previousPath: raw.previous_filename ?? null,
    status,
    additions: raw.additions,
    deletions: raw.deletions,
    blobSha: status === 'removed' ? null : raw.sha,
    patch: raw.patch ?? null,
  }
}

const VIEWED_STATES: Record<string, ViewedState> = { VIEWED: 'viewed', DISMISSED: 'dismissed' }

export function mapViewedFiles(
  nodes: ({ path: string; viewerViewedState: string } | null)[],
): Record<string, ViewedState> {
  return Object.fromEntries(
    present(nodes).map(node => [node.path, VIEWED_STATES[node.viewerViewedState] ?? 'unviewed']),
  )
}
