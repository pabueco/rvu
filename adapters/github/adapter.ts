import type { AttachmentFile } from '../../core/compose/attachments'
import type { MentionableUser } from '../../core/compose/editing'
import type { ViewedState } from '../../core/domain/fileSeen'
import type { FileChange } from '../../core/domain/prFiles'
import type { PrStateChange } from '../../core/domain/prStatus'
import type {
  CheckDetail,
  CommentPlace,
  DiffSide,
  MessageRemote,
  NewCommentAnchor,
  PrSignals,
  PullRequest,
  PullSnapshot,
  PushActivity,
  Reaction,
  ReactionContent,
  ReactorLists,
  RepoLabel,
  ReviewVerdict,
  Viewer,
} from '../../core/domain/types'
import {
  HostError,
  type CompareResult,
  type HostAdapter,
  type PullIndexPage,
  type PullThreadStates,
  type RateBudget,
  type RepoInfo,
  type RepoSuggestion,
} from '../../core/sync/interfaces'
import {
  decodeFileContent,
  labelColor,
  mapActivity,
  mapCheckDetail,
  mapPull,
  mapPullFile,
  mapPullRequest,
  mapReactions,
  mapReactors,
  mapRestPull,
  mapSignals,
  mapViewedFiles,
  type RawActivity,
  type RawCheckContext,
  type RawCheckDetail,
  type RawConnection,
  type RawFileContent,
  type RawPull,
  type RawPullFile,
  type RawPullSummary,
  type RawReactionGroup,
  type RawReactorGroup,
  type RawRestPull,
  type RawSignals,
  type RawThread,
} from './mapping'
import {
  ADD_LABELS,
  ADD_COMMENT,
  ADD_REACTION,
  ADD_REVIEW_THREAD,
  DELETE_PENDING_REVIEW,
  START_PENDING_REVIEW,
  SUBMIT_PENDING_REVIEW,
  SUBMIT_REVIEW,
  CHECK_DETAILS,
  CLOSE_PULL,
  CONVERT_PULL_TO_DRAFT,
  DELETE_ISSUE_COMMENT,
  DELETE_REVIEW_COMMENT,
  MARK_PULL_READY,
  MENTIONABLE_USERS,
  REMOVE_LABELS,
  REPO_LABELS,
  MORE_COMMENTS,
  MORE_REVIEWS,
  MORE_THREAD_COMMENTS,
  MORE_THREADS,
  PULL_SIGNALS,
  PULLS_BY_ID,
  PULLS_SIGNALS,
  REACTORS,
  REMOVE_REACTION,
  REOPEN_PULL,
  REPLY_TO_THREAD,
  RESOLVE_THREAD,
  SEARCH_PULL_NUMBERS,
  SEARCH_PULL_REPOS,
  THREAD_STATES_BY_ID,
  UNRESOLVE_THREAD,
  UPDATE_ISSUE_COMMENT,
  UPDATE_PULL,
  UPDATE_PULL_TITLE,
  UPDATE_REVIEW,
  UPDATE_REVIEW_COMMENT,
  MARK_FILE_VIEWED,
  UNMARK_FILE_VIEWED,
  VIEWED_FILES,
  pullsByBranchQuery,
} from './queries'
import type { Transport, TransportResponse } from './transport'

const hasNextLink = (res: TransportResponse) => /<[^>]+>;\s*rel="next"/.test(res.headers['link'] ?? '')

const NO_UPLOAD_ACCESS = 'Uploading files takes write access to this repo.'

/** The most GraphQL's `nodes` takes at once. */
const MAX_NODES = 100

/** The most files GitHub's compare lists. */
const COMPARE_FILE_LIMIT = 300

const EDIT_MESSAGE: Record<MessageRemote['kind'], string> = {
  pull: UPDATE_PULL,
  issue_comment: UPDATE_ISSUE_COMMENT,
  review_comment: UPDATE_REVIEW_COMMENT,
  review: UPDATE_REVIEW,
}

const DELETE_MESSAGE: Partial<Record<MessageRemote['kind'], string>> = {
  issue_comment: DELETE_ISSUE_COMMENT,
  review_comment: DELETE_REVIEW_COMMENT,
}

const PR_STATE_CHANGES: Record<PrStateChange, string> = {
  close: CLOSE_PULL,
  reopen: REOPEN_PULL,
  ready: MARK_PULL_READY,
  draft: CONVERT_PULL_TO_DRAFT,
}

const GITHUB_SIDES: Record<DiffSide, 'LEFT' | 'RIGHT'> = { old: 'LEFT', new: 'RIGHT' }

/** One line has no start. */
function restPlace(place: CommentPlace) {
  if (place.subject === 'file') return { subject_type: 'file' }
  const end = { side: GITHUB_SIDES[place.side], line: place.end }
  return place.start === place.end
    ? end
    : { ...end, start_line: place.start, start_side: GITHUB_SIDES[place.startSide] }
}

function graphqlPlace(place: CommentPlace) {
  if (place.subject === 'file') return { subjectType: 'FILE' }
  const end = { subjectType: 'LINE', side: GITHUB_SIDES[place.side], line: place.end }
  return place.start === place.end ? end : { ...end, startLine: place.start, startSide: GITHUB_SIDES[place.startSide] }
}

const REVIEW_EVENTS: Record<ReviewVerdict, string> = {
  comment: 'COMMENT',
  approve: 'APPROVE',
  request_changes: 'REQUEST_CHANGES',
}

function errorFrom(res: TransportResponse): HostError {
  let message = `GitHub returned ${res.status}`
  try {
    const parsed = JSON.parse(res.body) as { message?: string; errors?: unknown }
    if (parsed.message) message = parsed.message
    // "Validation Failed" says nothing. The reasons are in here.
    if (Array.isArray(parsed.errors)) {
      const reasons = parsed.errors.flatMap((e: { message?: unknown } | null) =>
        typeof e?.message === 'string' ? [e.message] : [],
      )
      if (reasons.length) message = reasons.join('; ')
    }
  } catch {
    // Not JSON, such as an HTML error page. The status is all we have.
  }

  const retryAfter = Number(res.headers['retry-after'])
  const reset = Number(res.headers['x-ratelimit-reset'])
  const exhausted = res.headers['x-ratelimit-remaining'] === '0'
  if (res.status === 429 || (res.status === 403 && (exhausted || retryAfter > 0))) {
    const ms = retryAfter > 0 ? retryAfter * 1000 : exhausted && reset ? Math.max(reset * 1000 - Date.now(), 0) : 60_000
    return new HostError('rate_limited', message, ms)
  }
  if (res.status === 401 || res.status === 403) return new HostError('auth', message)
  if (res.status === 404) return new HostError('not_found', message)
  if (res.status >= 500) return new HostError('server', message)
  return new HostError('query', message)
}

/**
 * GitHub answers a label or PR it can't find with a null and a NOT_FOUND error, which
 * `graphql` lets through for reads. For a change, that means nothing happened.
 */
const labelsNotChanged = () => new HostError('query', 'GitHub didn’t change the labels. A label may have been deleted.')

export class GitHubAdapter implements HostAdapter {
  private readonly budgets = new Map<string, RateBudget>()
  /** Numeric ids of repos the viewer can push to. Losing access shows up as a 404 later. */
  private readonly uploadRepoIds = new Map<string, number>()

  constructor(private readonly transport: Transport) {}

  budget(): RateBudget | null {
    let lowest: RateBudget | null = null
    for (const b of this.budgets.values()) {
      if (!lowest || b.remaining / b.limit < lowest.remaining / lowest.limit) lowest = b
    }
    return lowest
  }

  /** Every budget seen, by GitHub's name for its resource, such as `graphql` or `core`. */
  allBudgets(): Record<string, RateBudget> {
    return Object.fromEntries(this.budgets.entries())
  }

  private async send(req: Parameters<Transport['request']>[0]): Promise<TransportResponse> {
    let res: TransportResponse
    try {
      res = await this.transport.request(req)
    } catch {
      // Transport errors are technical. All that matters here is the outcome.
      throw new HostError('network', 'Couldn’t reach GitHub.')
    }
    const limit = Number(res.headers['x-ratelimit-limit'])
    if (limit > 0) {
      this.budgets.set(res.headers['x-ratelimit-resource'] ?? 'core', {
        limit,
        remaining: Number(res.headers['x-ratelimit-remaining']),
        resetAt: Number(res.headers['x-ratelimit-reset']) * 1000,
      })
    }
    return res
  }

  private async get<T>(path: string): Promise<T> {
    const res = await this.send({ method: 'GET', path })
    if (res.status !== 200) throw errorFrom(res)
    return JSON.parse(res.body) as T
  }

  async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const res = await this.send({
      method: 'POST',
      path: '/graphql',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    })
    if (res.status !== 200) throw errorFrom(res)
    const parsed = JSON.parse(res.body) as { data?: T | null; errors?: { type?: string; message: string }[] }
    const errors = parsed.errors ?? []
    if (errors.some(e => e.type === 'RATE_LIMITED')) throw new HostError('rate_limited', errors[0]!.message, 60_000)
    // A deleted node comes back as a null plus an error. The data is still good.
    const fatal = errors.filter(e => e.type !== 'NOT_FOUND')
    if (!parsed.data || fatal.length)
      throw new HostError('query', (fatal[0] ?? errors[0])?.message ?? 'Empty GraphQL response')
    return parsed.data
  }

  async viewer(): Promise<Viewer> {
    const user = await this.get<{ login: string }>('/user')
    let teams: string[] = []
    try {
      const raw = await this.get<{ slug: string; organization: { login: string } }[]>('/user/teams?per_page=100')
      teams = raw.map(t => `${t.organization.login}/${t.slug}`)
    } catch (e) {
      // Team lookups need read:org. Without it, team requests just don't match.
      if (!(e instanceof HostError) || e.kind === 'network') throw e
    }
    return { login: user.login, teams }
  }

  async repoInfo(repo: string): Promise<RepoInfo> {
    const raw = await this.get<{ full_name: string; permissions?: { push?: boolean } }>(`/repos/${repo}`)
    return { key: raw.full_name, canPush: raw.permissions?.push ?? false }
  }

  async listOpenPulls(repo: string, page: number, etag: string | null): Promise<PullIndexPage> {
    const res = await this.send({
      method: 'GET',
      path: `/repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=100&page=${page}`,
      headers: etag ? { 'If-None-Match': etag } : undefined,
    })
    if (res.status === 304) return { kind: 'not_modified' }
    if (res.status !== 200) throw errorFrom(res)
    return {
      kind: 'page',
      pulls: (JSON.parse(res.body) as RawRestPull[]).map(mapRestPull),
      etag: res.headers['etag'] ?? null,
      hasNext: hasNextLink(res),
    }
  }

  async listInvolvedPulls(repo: string, login: string): Promise<Set<number>> {
    type Page = {
      search: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null }
        nodes: ({ number?: number } | null)[]
      }
    }

    const numbers = new Set<number>()
    const base = `repo:${repo} is:pr is:open`
    // `involves` covers author, assignee, mentions and commenter. A review without
    // text isn't a comment, so that takes a second search.
    for (const q of [`${base} involves:${login}`, `${base} reviewed-by:${login}`]) {
      let after: string | null = null
      do {
        const { search }: Page = await this.graphql<Page>(SEARCH_PULL_NUMBERS, { q, after })
        for (const node of search.nodes) {
          if (node?.number !== undefined) numbers.add(node.number)
        }
        after = search.pageInfo.hasNextPage ? search.pageInfo.endCursor : null
      } while (after)
    }

    return numbers
  }

  async listInvolvedRepos(login: string): Promise<RepoSuggestion[]> {
    type Page = { search: { nodes: ({ number?: number; repository?: { nameWithOwner: string } } | null)[] } }

    // A PR can turn up in both searches, so each repo collects numbers rather than a count.
    const numbersByRepo = new Map<string, Set<number>>()
    // `involves` leaves out review requests, which are the PRs most likely to need the viewer.
    for (const q of [`is:pr is:open involves:${login}`, `is:pr is:open review-requested:${login}`]) {
      const { search } = await this.graphql<Page>(SEARCH_PULL_REPOS, { q })
      for (const node of search.nodes) {
        if (node?.number === undefined || !node.repository) continue
        const repo = node.repository.nameWithOwner
        const numbers = numbersByRepo.get(repo) ?? new Set<number>()
        numbers.add(node.number)
        numbersByRepo.set(repo, numbers)
      }
    }

    // The sort is stable, so ties keep the order they were first seen in.
    return [...numbersByRepo]
      .map(([repo, numbers]) => ({ repo, openPrs: numbers.size }))
      .sort((a, b) => b.openPrs - a.openPrs)
  }

  async fetchPulls(_repo: string, nodeIds: string[]): Promise<PullSnapshot[]> {
    const { nodes } = await this.graphql<{ nodes: (RawPull | null)[] }>(PULLS_BY_ID, { ids: nodeIds })
    const snapshots: PullSnapshot[] = []
    for (const raw of nodes) {
      // `nodes` returns an empty object for an id of another type.
      if (!raw?.id) continue
      await this.completePull(raw)
      snapshots.push(mapPull(raw))
    }
    return snapshots
  }

  async findPullsByBranch(repo: string, branches: string[]): Promise<PullRequest[]> {
    if (!branches.length) return []
    const [owner, name] = repo.split('/')
    const variables = Object.fromEntries(branches.map((branch, i) => [`b${i}`, branch]))
    const { repository } = await this.graphql<{ repository: Record<string, { nodes: RawPullSummary[] }> | null }>(
      pullsByBranchQuery(branches.length),
      { owner, name, ...variables },
    )
    // A fork's branch of the same name is someone else's.
    return branches.flatMap((_, i) => {
      const own = repository?.[`b${i}`]?.nodes.find(pr => !pr.isCrossRepository)
      return own ? [mapPullRequest(own)] : []
    })
  }

  async fetchThreadStates(_repo: string, nodeIds: string[]): Promise<PullThreadStates[]> {
    type Raw = {
      id?: string
      reviewThreads?: { nodes: ({ id: string; isResolved: boolean; isOutdated: boolean } | null)[] }
    } | null
    const { nodes } = await this.graphql<{ nodes: Raw[] }>(THREAD_STATES_BY_ID, { ids: nodeIds })
    const states: PullThreadStates[] = []
    for (const raw of nodes) {
      if (!raw?.id || !raw.reviewThreads) continue
      states.push({
        nodeId: raw.id,
        threads: raw.reviewThreads.nodes
          .filter(t => t !== null)
          .map(t => ({ remoteId: t.id, isResolved: t.isResolved, isOutdated: t.isOutdated })),
      })
    }
    return states
  }

  async fetchSignals(nodeId: string): Promise<PrSignals | null> {
    type Raw = RawSignals & { statusCheckRollup: { contexts: RawConnection<RawCheckContext> } | null }
    const contexts: RawCheckContext[] = []
    let first: Raw | null = null
    let after: string | null = null
    do {
      const { node }: { node: Raw | null } = await this.graphql<{ node: Raw | null }>(PULL_SIGNALS, {
        id: nodeId,
        after,
      })
      // `node` returns an empty object for an id of another type.
      if (!node?.mergeable) return null
      first ??= node
      const page: RawConnection<RawCheckContext> | undefined = node.statusCheckRollup?.contexts
      contexts.push(...(page?.nodes ?? []).filter(c => c !== null))
      after = page?.pageInfo?.hasNextPage ? page.pageInfo.endCursor : null
    } while (after)
    return mapSignals(first, contexts)
  }

  async fetchManySignals(nodeIds: string[]): Promise<{ nodeId: string; signals: PrSignals }[]> {
    type Raw =
      (RawSignals & { id?: string; statusCheckRollup: { contexts: RawConnection<RawCheckContext> } | null }) | null
    const { nodes } = await this.graphql<{ nodes: Raw[] }>(PULLS_SIGNALS, { ids: nodeIds })
    const results: { nodeId: string; signals: PrSignals }[] = []
    for (const raw of nodes) {
      // `nodes` returns an empty object for an id of another type.
      if (!raw?.id) continue
      const page = raw.statusCheckRollup?.contexts
      const signals = page?.pageInfo?.hasNextPage
        ? await this.fetchSignals(raw.id)
        : mapSignals(
            raw,
            (page?.nodes ?? []).filter(c => c !== null),
          )
      if (signals) results.push({ nodeId: raw.id, signals })
    }
    return results
  }

  async fetchCheckDetails(runIds: string[]): Promise<Record<string, CheckDetail>> {
    const { nodes } = await this.graphql<{ nodes: (RawCheckDetail | null)[] }>(CHECK_DETAILS, {
      ids: runIds.slice(0, MAX_NODES),
    })
    const details: Record<string, CheckDetail> = {}
    for (const raw of nodes) {
      if (raw?.id) details[raw.id] = mapCheckDetail(raw)
    }
    return details
  }

  async fetchPushActivity(repo: string, headRef: string): Promise<PushActivity[]> {
    const raw = await this.get<RawActivity[]>(`/repos/${repo}/activity?ref=${encodeURIComponent(headRef)}&per_page=100`)
    return mapActivity(raw)
  }

  async fetchPrFiles(repo: string, number: number): Promise<FileChange[]> {
    const files: FileChange[] = []
    let hasNext = true
    for (let page = 1; hasNext; page++) {
      const res = await this.send({
        method: 'GET',
        path: `/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`,
      })
      if (res.status !== 200) throw errorFrom(res)
      files.push(...(JSON.parse(res.body) as RawPullFile[]).map(mapPullFile))
      hasNext = hasNextLink(res)
    }
    return files
  }

  async fetchMergeBase(repo: string, base: string, head: string): Promise<string> {
    // One commit is enough: only the merge base is read, and the commits come paged.
    const compare = await this.get<{ merge_base_commit: { sha: string } }>(
      `/repos/${repo}/compare/${encodeURIComponent(base)}...${head}?per_page=1`,
    )
    return compare.merge_base_commit.sha
  }

  async fetchCompare(repo: string, base: string, head: string): Promise<CompareResult> {
    // The commits come paged and aren't read; the files come whole on every page.
    const compare = await this.get<{ merge_base_commit: { sha: string }; files?: RawPullFile[] }>(
      `/repos/${repo}/compare/${encodeURIComponent(base)}...${head}?per_page=1`,
    )
    const files = (compare.files ?? []).map(mapPullFile)
    return { mergeBase: compare.merge_base_commit.sha, files, truncated: files.length === COMPARE_FILE_LIMIT }
  }

  async fetchFileText(repo: string, commit: string, path: string): Promise<string | null> {
    const encodedPath = path.split('/').map(encodeURIComponent).join('/')
    const res = await this.send({ method: 'GET', path: `/repos/${repo}/contents/${encodedPath}?ref=${commit}` })
    if (res.status === 404) return null
    if (res.status !== 200) throw errorFrom(res)
    const text = decodeFileContent(JSON.parse(res.body) as RawFileContent)
    if (text === null) throw new HostError('query', `${path} is too large to load from GitHub.`)
    return text
  }

  async fetchViewedFiles(prNodeId: string): Promise<Record<string, ViewedState>> {
    type Page = { node: { files: RawConnection<{ path: string; viewerViewedState: string }> | null } | null }
    const viewed: Record<string, ViewedState> = {}
    let after: string | null = null
    do {
      const { node }: Page = await this.graphql<Page>(VIEWED_FILES, { id: prNodeId, after })
      if (!node?.files) break
      Object.assign(viewed, mapViewedFiles(node.files.nodes))
      after = node.files.pageInfo?.hasNextPage ? node.files.pageInfo.endCursor : null
    } while (after)
    return viewed
  }

  async setFileViewed(prNodeId: string, path: string, viewed: boolean) {
    await this.graphql(viewed ? MARK_FILE_VIEWED : UNMARK_FILE_VIEWED, { id: prNodeId, path })
  }

  async replyToThread(threadId: string, body: string, pendingReviewId: string | null = null) {
    await this.graphql(REPLY_TO_THREAD, { id: threadId, body, reviewId: pendingReviewId })
  }

  /** REST, as only it takes the commit, so a comment written on an older head lands on that one's lines. */
  async postReviewComment(repo: string, number: number, anchor: NewCommentAnchor, body: string) {
    const res = await this.send({
      method: 'POST',
      path: `/repos/${repo}/pulls/${number}/comments`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body, commit_id: anchor.commit, path: anchor.path, ...restPlace(anchor.place) }),
    })
    if (res.status !== 201) throw errorFrom(res)
  }

  /**
   * The thread goes on the commit the pending review was started on. A review discarded on
   * the host comes back as no thread and a not-found error, which `graphql` lets through.
   */
  async addReviewThread(reviewId: string, anchor: NewCommentAnchor, body: string) {
    const input = { pullRequestReviewId: reviewId, body, path: anchor.path, ...graphqlPlace(anchor.place) }
    const data = await this.graphql<{ addPullRequestReviewThread: { thread: { id: string } | null } | null }>(
      ADD_REVIEW_THREAD,
      { input },
    )
    if (!data.addPullRequestReviewThread?.thread)
      throw new HostError('query', 'GitHub didn’t add the comment to your review. Your review may have been discarded.')
  }

  async startPendingReview(prNodeId: string): Promise<string> {
    const data = await this.graphql<{ addPullRequestReview: { pullRequestReview: { id: string } } }>(
      START_PENDING_REVIEW,
      { id: prNodeId },
    )
    return data.addPullRequestReview.pullRequestReview.id
  }

  async deletePendingReview(reviewId: string) {
    await this.graphql(DELETE_PENDING_REVIEW, { id: reviewId })
  }

  async addComment(prNodeId: string, body: string) {
    await this.graphql(ADD_COMMENT, { id: prNodeId, body })
  }

  async submitReview(prNodeId: string, verdict: ReviewVerdict, body: string, pendingReviewId: string | null) {
    const event = REVIEW_EVENTS[verdict]
    // Without text, a pending review keeps any it was given on GitHub.
    if (pendingReviewId) await this.graphql(SUBMIT_PENDING_REVIEW, { id: pendingReviewId, event, body: body || null })
    else await this.graphql(SUBMIT_REVIEW, { id: prNodeId, event, body: body || null })
  }

  async setThreadResolved(threadId: string, resolved: boolean): Promise<boolean> {
    if (resolved) {
      const data = await this.graphql<{ resolveReviewThread: { thread: { isResolved: boolean } } }>(RESOLVE_THREAD, {
        id: threadId,
      })
      return data.resolveReviewThread.thread.isResolved
    }
    const data = await this.graphql<{ unresolveReviewThread: { thread: { isResolved: boolean } } }>(UNRESOLVE_THREAD, {
      id: threadId,
    })
    return data.unresolveReviewThread.thread.isResolved
  }

  async setReaction(subjectId: string, content: ReactionContent, on: boolean): Promise<Reaction[]> {
    type Payload = { reactionGroups: RawReactionGroup[] | null }
    const variables = { id: subjectId, content }
    if (on) {
      const data = await this.graphql<{ addReaction: Payload }>(ADD_REACTION, variables)
      return mapReactions(data.addReaction.reactionGroups)
    }
    const data = await this.graphql<{ removeReaction: Payload }>(REMOVE_REACTION, variables)
    return mapReactions(data.removeReaction.reactionGroups)
  }

  async reactors(subjectId: string): Promise<ReactorLists> {
    const data = await this.graphql<{ node: { reactionGroups: RawReactorGroup[] | null } | null }>(REACTORS, {
      id: subjectId,
    })
    return mapReactors(data.node?.reactionGroups ?? null)
  }

  async editMessage(message: MessageRemote, body: string) {
    await this.graphql(EDIT_MESSAGE[message.kind], { id: message.id, body })
  }

  async deleteMessage(message: MessageRemote) {
    const mutation = DELETE_MESSAGE[message.kind]
    if (!mutation) throw new Error('This can’t be deleted.')
    await this.graphql(mutation, { id: message.id })
  }

  async setPrTitle(prNodeId: string, title: string) {
    await this.graphql(UPDATE_PULL_TITLE, { id: prNodeId, title })
  }

  async changePrState(prNodeId: string, change: PrStateChange) {
    await this.graphql(PR_STATE_CHANGES[change], { id: prNodeId })
  }

  // REST, because it takes logins, and GraphQL's `requestReviews` wants node ids.
  async requestReviewers(repo: string, number: number, logins: string[]) {
    await this.sendReviewRequests('POST', repo, number, logins)
  }

  async removeReviewRequests(repo: string, number: number, logins: string[]) {
    await this.sendReviewRequests('DELETE', repo, number, logins)
  }

  private async sendReviewRequests(method: 'POST' | 'DELETE', repo: string, number: number, logins: string[]) {
    const res = await this.send({
      method,
      path: `/repos/${repo}/pulls/${number}/requested_reviewers`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewers: logins }),
    })
    if (res.status !== 200 && res.status !== 201) throw errorFrom(res)
  }

  async renderMarkdown(repo: string, text: string): Promise<string> {
    const res = await this.send({
      method: 'POST',
      path: '/markdown',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, mode: 'gfm', context: repo }),
    })
    if (res.status !== 200) throw errorFrom(res)
    return res.body
  }

  private async uploadRepoId(repo: string): Promise<number> {
    const cached = this.uploadRepoIds.get(repo)
    if (cached) return cached
    const raw = await this.get<{ id: number; permissions?: { push?: boolean } }>(`/repos/${repo}`)
    if (!raw.permissions?.push) throw new HostError('not_found', NO_UPLOAD_ACCESS)
    this.uploadRepoIds.set(repo, raw.id)
    return raw.id
  }

  /** The endpoint `gh --attach` uses. It isn't in the REST docs. */
  async uploadAttachment(repo: string, file: AttachmentFile): Promise<string> {
    const id = await this.uploadRepoId(repo)
    const query = new URLSearchParams({ name: file.name, content_type: file.contentType, repository_id: String(id) })

    let res: TransportResponse
    try {
      res = await this.transport.upload(query.toString(), file.bytes)
    } catch {
      throw new HostError('network', 'Couldn’t reach GitHub.')
    }
    // It answers 404 rather than 403 when the viewer can't write.
    if (res.status === 404) throw new HostError('not_found', NO_UPLOAD_ACCESS)
    if (res.status !== 200 && res.status !== 201) throw errorFrom(res)

    let url: string | undefined
    try {
      url = (JSON.parse(res.body) as { url?: string }).url
    } catch {
      // Handled below, along with a response that has no URL.
    }
    if (!url?.startsWith('https://')) throw new HostError('server', 'GitHub didn’t return a link for the upload.')
    return url
  }

  async mentionableUsers(repo: string): Promise<MentionableUser[]> {
    const [owner, name] = repo.split('/')
    const users: MentionableUser[] = []
    let after: string | null = null

    do {
      type Page = {
        repository: {
          mentionableUsers: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null }
            nodes: ({ login: string; name: string | null } | null)[]
          }
        } | null
      }
      const data: Page = await this.graphql<Page>(MENTIONABLE_USERS, { owner, name, after })
      const page = data.repository?.mentionableUsers
      if (!page) break
      for (const node of page.nodes) {
        if (node) users.push({ login: node.login, name: node.name || null })
      }
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
    } while (after)

    return users
  }

  async repoLabels(repo: string): Promise<RepoLabel[]> {
    const [owner, name] = repo.split('/')
    const labels: RepoLabel[] = []
    let after: string | null = null

    do {
      type Page = {
        repository: {
          labels: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null }
            nodes: ({ id: string; name: string; color: string; description: string | null } | null)[]
          }
        } | null
      }
      const data: Page = await this.graphql<Page>(REPO_LABELS, { owner, name, after })
      const page = data.repository?.labels
      if (!page) break
      for (const node of page.nodes) {
        if (node)
          labels.push({
            id: node.id,
            name: node.name,
            color: labelColor(node.color),
            description: node.description || null,
          })
      }
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
    } while (after)

    return labels
  }

  // GraphQL, unlike review requests: taking a label off over REST is a DELETE, and Rust
  // allows that method on one path only, so script in the webview can't delete anything else.
  async addLabels(prNodeId: string, labelIds: string[]) {
    const data = await this.graphql<{ addLabelsToLabelable: object | null }>(ADD_LABELS, { id: prNodeId, labelIds })
    if (!data.addLabelsToLabelable) throw labelsNotChanged()
  }

  async removeLabels(prNodeId: string, labelIds: string[]) {
    const data = await this.graphql<{ removeLabelsFromLabelable: object | null }>(REMOVE_LABELS, {
      id: prNodeId,
      labelIds,
    })
    if (!data.removeLabelsFromLabelable) throw labelsNotChanged()
  }

  /** Reads any connection that didn't fit in the batch query, in place. */
  private async completePull(raw: RawPull) {
    await this.drain(raw.reviewThreads, MORE_THREADS, raw.id, 'reviewThreads')
    await this.drain(raw.comments, MORE_COMMENTS, raw.id, 'comments')
    await this.drain(raw.reviews, MORE_REVIEWS, raw.id, 'reviews')
    for (const thread of raw.reviewThreads.nodes) {
      if (thread) await this.drainThread(thread)
    }
  }

  private async drainThread(thread: RawThread) {
    await this.drain(thread.comments, MORE_THREAD_COMMENTS, thread.id, 'comments')
  }

  private async drain<T>(conn: RawConnection<T>, query: string, id: string, field: string) {
    let info = conn.pageInfo
    while (info?.hasNextPage) {
      const data = await this.graphql<{ node: Record<string, RawConnection<T>> | null }>(query, {
        id,
        after: info.endCursor,
      })
      const next = data.node?.[field]
      if (!next) return
      conn.nodes.push(...next.nodes)
      info = next.pageInfo
    }
    conn.pageInfo = info
  }
}
