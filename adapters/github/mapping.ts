// Pure translation from GitHub's shapes to the domain model. No I/O.
import type {
  Actor, CheckSummary, ConvEvent, Mergeable, PrSignals, PullRequest, PullSnapshot, PushActivity, ReviewDecision,
  ReviewRequest, ThreadRecord,
} from '../../core/domain/types'
import { makePrKey } from '../../core/domain/types'

export interface RawActor { login: string, __typename?: string }
export interface RawConnection<T> {
  pageInfo?: { hasNextPage: boolean, endCursor: string | null }
  nodes: (T | null)[]
}
export interface RawThreadComment {
  id: string
  author: RawActor | null
  createdAt: string
  body: string
  bodyHTML: string
  diffHunk: string
  url: string
  state: string
  isMinimized: boolean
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
  viewerCanReply: boolean
  viewerCanResolve: boolean
  viewerCanUnresolve: boolean
  comments: RawConnection<RawThreadComment>
}
export interface RawIssueComment {
  id: string
  author: RawActor | null
  createdAt: string
  body: string
  bodyHTML: string
  url: string
  isMinimized: boolean
}
export interface RawReview {
  id: string
  state: string
  author: RawActor | null
  submittedAt: string | null
  createdAt: string
  body: string
  bodyHTML: string
  url: string
  isMinimized: boolean
}
export type RawTimelineItem =
  | { __typename: 'PullRequestCommit', commit: { oid: string, committedDate: string } }
  | { __typename: 'HeadRefForcePushedEvent', createdAt: string, actor: RawActor | null, afterCommit: { oid: string } | null }
export interface RawReviewRequestEvent {
  createdAt: string
  requestedReviewer: { login?: string, combinedSlug?: string } | null
}
export interface RawCheckRollup {
  state: string
  contexts: {
    totalCount: number
    checkRunCountsByState: { state: string, count: number }[] | null
    statusContextCountsByState: { state: string, count: number }[] | null
  }
}
export interface RawSignals {
  reviewDecision: string | null
  mergeable: string
  statusCheckRollup: RawCheckRollup | null
}
export interface RawPull extends RawSignals {
  id: string
  number: number
  title: string
  url: string
  isDraft: boolean
  isCrossRepository: boolean
  state: string
  merged: boolean
  createdAt: string
  updatedAt: string
  body: string
  bodyHTML: string
  additions: number
  deletions: number
  changedFiles: number
  locked: boolean
  baseRefName: string
  headRefName: string
  headRefOid: string
  author: RawActor | null
  repository: { nameWithOwner: string }
  assignees: RawConnection<{ login: string }>
  reviewRequests: RawConnection<{ requestedReviewer: { __typename: string, login?: string, combinedSlug?: string } | null }>
  reviewThreads: RawConnection<RawThread>
  comments: RawConnection<RawIssueComment>
  reviews: RawConnection<RawReview>
  timelineItems: RawConnection<RawTimelineItem>
  reviewRequestEvents?: { nodes: (RawReviewRequestEvent | null)[] }
}

const present = <T>(items: (T | null)[]): T[] => items.filter((x): x is T => x !== null)

/** GraphQL says "cursor" with type Bot, REST says "cursor[bot]". One spelling here. */
export function mapActor(raw: { login: string, __typename?: string, type?: string } | null): Actor | null {
  if (!raw) return null
  const isBot = raw.__typename === 'Bot' || raw.type === 'Bot' || raw.login.endsWith('[bot]')
  return { login: raw.login.replace(/\[bot\]$/, ''), kind: isBot ? 'bot' : 'user' }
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

const FAILED_CHECKS = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'STARTUP_FAILURE', 'ACTION_REQUIRED'])
const PENDING_CHECKS = new Set(['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'])

function mapChecks(rollup: RawCheckRollup | null): CheckSummary | null {
  if (!rollup) return null
  const counts = [
    ...(rollup.contexts.checkRunCountsByState ?? []),
    ...(rollup.contexts.statusContextCountsByState ?? []),
  ]
  const sum = (states: Set<string>) => counts.reduce((n, c) => states.has(c.state) ? n + c.count : n, 0)
  return {
    state: rollup.state === 'SUCCESS' ? 'success' : rollup.state === 'FAILURE' || rollup.state === 'ERROR' ? 'failure' : 'pending',
    total: rollup.contexts.totalCount,
    failed: sum(FAILED_CHECKS),
    pending: sum(PENDING_CHECKS),
  }
}

const REVIEW_DECISIONS: Record<string, ReviewDecision> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  REVIEW_REQUIRED: 'review_required',
}
const MERGEABLE: Record<string, Mergeable> = { MERGEABLE: 'mergeable', CONFLICTING: 'conflicting' }

export function mapSignals(raw: RawSignals): PrSignals {
  return {
    reviewDecision: (raw.reviewDecision && REVIEW_DECISIONS[raw.reviewDecision]) || null,
    mergeable: MERGEABLE[raw.mergeable] ?? 'unknown',
    checks: mapChecks(raw.statusCheckRollup),
  }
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
    })
  }

  for (const t of present(raw.reviewThreads.nodes)) {
    // Comments in a pending review are only visible to their author so far.
    const comments = present(t.comments.nodes).filter(c => c.state !== 'PENDING')
    const first = comments[0]
    if (!first) continue
    const key = `${prKey}:t:${t.id}`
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
      diffHunk: first.diffHunk,
      can: { reply: t.viewerCanReply, resolve: t.viewerCanResolve, unresolve: t.viewerCanUnresolve },
      url: first.url,
    })
    for (const c of comments) {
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
      })
    }
  }

  for (const r of present(raw.reviews.nodes)) {
    if (r.state === 'PENDING') continue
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
      })
    }
    else if (item.__typename === 'PullRequestCommit') {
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

  const pr: PullRequest = {
    key: prKey,
    nodeId: raw.id,
    repo,
    number: raw.number,
    title: raw.title,
    url: raw.url,
    author: mapActor(raw.author),
    isDraft: raw.isDraft,
    isCrossRepository: raw.isCrossRepository,
    baseRef: raw.baseRefName,
    headRef: raw.headRefName,
    headOid: raw.headRefOid,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    assignees: present(raw.assignees.nodes).map(a => a.login),
    reviewRequests: mapReviewRequests(raw.reviewRequests),
    status: raw.state === 'OPEN' ? 'open' : 'closed',
    merged: raw.merged,
    stats: { additions: raw.additions, deletions: raw.deletions, changedFiles: raw.changedFiles },
    signals: mapSignals(raw),
  }

  return {
    pr,
    threads,
    events,
    detailUpdatedAt: raw.updatedAt,
    pushActivity: [],
    pushActivityHead: null,
    reviewRequestedAt: mapReviewRequestTimes(raw),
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
  user: { login: string, type?: string } | null
  assignees?: { login: string }[] | null
  requested_reviewers?: { login: string }[] | null
  requested_teams?: { slug: string }[] | null
  head: { ref: string, sha: string, repo: { full_name: string } | null }
  base: { ref: string, repo: { full_name: string } }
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
    headRef: raw.head.ref,
    headOid: raw.head.sha,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    assignees: (raw.assignees ?? []).map(a => a.login),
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
  after: string
  actor: { login: string } | null
}

export function mapActivity(items: RawActivity[]): PushActivity[] {
  return items
    .filter(a => a.activity_type === 'push' || a.activity_type === 'force_push')
    .map(a => ({
      at: a.timestamp,
      after: a.after,
      actor: a.actor?.login ?? null,
      forced: a.activity_type === 'force_push',
    }))
}
