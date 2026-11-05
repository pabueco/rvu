// Pure translation from GitHub's shapes to the domain model. No I/O.
import type {
  Actor, CheckSummary, ConvEvent, Mergeable, MessageRemote, PrSignals, PullRequest, PullSnapshot, PushActivity, Reaction,
  ReactionContent, ReactorLists, ReviewDecision, ReviewRequest, ThreadRecord,
} from '../../core/domain/types'
import { makePrKey } from '../../core/domain/types'

export interface RawActor { login: string, __typename?: string }
export interface RawConnection<T> {
  pageInfo?: { hasNextPage: boolean, endCursor: string | null }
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
}
export type RawTimelineItem =
  | { __typename: 'PullRequestCommit', commit: { oid: string, committedDate: string } }
  | { __typename: 'HeadRefForcePushedEvent', createdAt: string, actor: RawActor | null, afterCommit: { oid: string } | null }
export interface RawReviewRequestEvent {
  createdAt: string
  actor?: RawActor | null
  requestedReviewer: { login?: string, combinedSlug?: string } | null
}
export type RawCheckContext =
  | {
    __typename: 'CheckRun'
    name: string
    status: string
    conclusion: string | null
    startedAt: string | null
    checkSuite: { app: { slug: string } | null, workflowRun: { workflow: { name: string } } | null }
  }
  | { __typename: 'StatusContext', context: string, state: string }
export interface RawSignals {
  reviewDecision: string | null
  mergeable: string
}
export interface RawPull extends RawMessage {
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

/** The host lists every kind of reaction, even with nobody using it. */
export function mapReactions(groups: RawReactionGroup[] | null): Reaction[] {
  return (groups ?? [])
    .filter(group => group.reactors.totalCount > 0)
    .map(group => ({ content: group.content, count: group.reactors.totalCount, viewerReacted: group.viewerHasReacted }))
}

export function mapReactors(groups: RawReactorGroup[] | null): ReactorLists {
  return Object.fromEntries((groups ?? []).map(group => [
    group.content,
    (group.reactors.nodes ?? []).flatMap(node => node?.login ? [node.login] : []),
  ]))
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

const PASSED_CHECKS = new Set(['SUCCESS'])
const FAILED_CHECKS = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'STARTUP_FAILURE', 'ACTION_REQUIRED'])
const CANCELLED_CHECKS = new Set(['CANCELLED'])
const PENDING_CHECKS = new Set(['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'])

/**
 * Graphite's own gate, which stays in progress while a downstack PR is open. It says
 * nothing about this PR's code, and would keep a green PR "running" for days.
 */
const IGNORED_CHECKS = new Set(['Graphite / mergeability_check'])

/**
 * The host lists every run on the head commit, including ones a re-run replaced, and
 * its rollup state and counts include them too. One cancelled run re-triggered a minute
 * later turned 1 cancelled check into 40 and a green PR into a failure. So the summary
 * reads the checks themselves, keeping each job's latest run. Job names repeat across
 * workflows, so a job is the pair of them.
 */
function latestChecks(contexts: RawCheckContext[]): string[] {
  const latest = new Map<string, { at: string, state: string }>()
  for (const context of contexts) {
    if (context.__typename === 'StatusContext') {
      latest.set(`status:${context.context}`, { at: '', state: context.state })
      continue
    }
    if (IGNORED_CHECKS.has(context.name)) continue
    const suite = context.checkSuite
    const key = `${suite.workflowRun?.workflow.name ?? suite.app?.slug ?? ''}:${context.name}`
    // A run that hasn't started yet is the newest one there is.
    const at = context.startedAt ?? '\uffff'
    const prior = latest.get(key)
    if (!prior || at >= prior.at) latest.set(key, { at, state: context.conclusion ?? context.status })
  }
  return [...latest.values()].map(check => check.state)
}

export function mapChecks(contexts: RawCheckContext[]): CheckSummary | null {
  const states = latestChecks(contexts)
  if (!states.length) return null
  const count = (group: Set<string>) => states.filter(state => group.has(state)).length
  const failed = count(FAILED_CHECKS)
  const cancelled = count(CANCELLED_CHECKS)
  const pending = count(PENDING_CHECKS)
  return {
    state: failed ? 'failure' : cancelled ? 'cancelled' : pending ? 'pending' : 'success',
    total: states.length,
    passed: count(PASSED_CHECKS),
    failed,
    cancelled,
    pending,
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
        ...messageFields('review_comment', c.id, c, c.viewerCanDelete),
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
      inlineCommentCount: r.comments.totalCount,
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
    signals: null,
  }

  return {
    pr,
    threads,
    events,
    detailUpdatedAt: raw.updatedAt,
    pushActivity: [],
    pushActivityHead: null,
    reviewRequestedAt: mapReviewRequestTimes(raw),
    reviewRequestedBy: mapReviewRequesters(raw),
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
