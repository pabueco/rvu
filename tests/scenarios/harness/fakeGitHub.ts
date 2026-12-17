import {
  HostError,
  type HostAdapter,
  type PullIndexPage,
  type RateBudget,
  type RepoSuggestion,
} from '@core/sync/interfaces'
import type { ViewedState } from '@core/domain/fileSeen'
import type { FileChange } from '@core/domain/prFiles'
import type { PrStateChange } from '@core/domain/prStatus'
import { withoutMessage, withoutPendingReview } from '@core/domain/unconfirmed'
import type {
  Commit,
  ConvEvent,
  DiffStats,
  MessageRemote,
  NewCommentAnchor,
  PrSignals,
  PullRequest,
  PullSnapshot,
  ReactionContent,
  RepoLabel,
  ReviewVerdict,
  ThreadRecord,
  Viewer,
} from '@core/domain/types'

const PAGE_SIZE = 100
const NO_SIGNALS: PrSignals = { reviewDecision: null, mergeable: 'unknown', checks: null }

/**
 * The app loads its own copy of `HostError` after every module reset, and `instanceof`
 * tells copies apart. A `HostError` made anywhere else is rebuilt from the app's copy,
 * or the app would take it for an unknown error.
 */
async function asSeenByApp(error: Error) {
  if (error.name !== 'HostError') return error
  const { kind, retryAfterMs } = error as HostError
  const { HostError: appsHostError } = await import('@core/sync/interfaces')
  return new appsHostError(kind, error.message, retryAfterMs)
}

/**
 * GitHub as scenarios see it: what's seeded is what the host has. Answers are copies,
 * so the app can't change the host's state by holding on to one.
 */
export class FakeGitHub implements HostAdapter {
  viewerIs: Viewer = { login: 'me', teams: [] }

  private readonly repos = new Set<string>()
  /** The labels each repo offers, by repo. */
  private readonly labelsByRepo = new Map<string, RepoLabel[]>()
  private readonly snapshotsByKey = new Map<string, PullSnapshot>()
  /** Each PR's files at its head, and the viewer's Viewed checkboxes on them, by PR key. */
  private readonly prFiles = new Map<string, { files: FileChange[]; viewed: Record<string, ViewedState> }>()
  private readonly commitsByRepo = new Map<string, Commit[]>()
  /** The index's etag. Only changes to the index move it, as on GitHub. */
  private indexVersion = 1
  private readonly callCounts = new Map<keyof HostAdapter, number>()
  private readonly queuedFailures = new Map<keyof HostAdapter, Error[]>()
  private readonly holds = new Map<keyof HostAdapter, Promise<void>[]>()
  private readonly unimplemented: (keyof HostAdapter)[] = []
  /** What the app changed on GitHub, in order. */
  readonly writes: { method: keyof HostAdapter; args: unknown[] }[] = []

  seed(...snapshots: PullSnapshot[]) {
    for (const snapshot of snapshots) {
      this.repos.add(snapshot.pr.repo)
      this.snapshotsByKey.set(snapshot.pr.key, structuredClone(snapshot))
    }
    this.indexVersion++
  }

  seedCommit(repo: string, commit: Commit) {
    this.commitsByRepo.set(repo, [...(this.commitsByRepo.get(repo) ?? []), structuredClone(commit)])
  }

  /** The labels the repo offers, which adding one looks its id up in. */
  seedLabels(repo: string, labels: RepoLabel[]) {
    this.labelsByRepo.set(repo, structuredClone(labels))
  }

  /** What GitHub says changed: the PR's fields, and the events that happened since. */
  updatePullRequest(prKey: string, change: Partial<PullRequest>, events: ConvEvent[] = []) {
    const current = this.snapshotsByKey.get(prKey)
    if (!current) throw new Error(`${prKey} is not seeded`)
    this.snapshotsByKey.set(
      prKey,
      structuredClone({ ...current, pr: { ...current.pr, ...change }, events: [...current.events, ...events] }),
    )
    this.indexVersion++
  }

  /** The files the PR changes at its head, and which of them the viewer ticked Viewed. */
  setFiles(prKey: string, files: FileChange[], viewed: Record<string, ViewedState> = {}) {
    this.prFiles.set(prKey, structuredClone({ files, viewed }))
  }

  /**
   * A push: the PR's head moves on, and its files and diff size change where given.
   * The Viewed checkboxes stay.
   */
  push(prKey: string, headOid: string, files?: FileChange[], stats?: DiffStats) {
    this.updatePullRequest(prKey, { headOid, updatedAt: new Date().toISOString(), ...(stats && { stats }) })
    if (files) this.setFiles(prKey, files, this.prFiles.get(prKey)?.viewed)
  }

  /** The next call to `method` rejects with `error`. Several in a row queue up. */
  failNext(method: keyof HostAdapter, error: Error) {
    this.queuedFailures.set(method, [...(this.queuedFailures.get(method) ?? []), error])
  }

  /** The next call to `method` waits until the returned function is called. */
  holdNext(method: keyof HostAdapter): () => void {
    let release = () => {}
    const held = new Promise<void>(resolve => {
      release = resolve
    })
    this.holds.set(method, [...(this.holds.get(method) ?? []), held])
    return release
  }

  calls(method: keyof HostAdapter) {
    return this.callCounts.get(method) ?? 0
  }

  /** The methods the app called that this fake doesn't implement, so a missing fake can't pass unnoticed. */
  unimplementedCalls() {
    return [...new Set(this.unimplemented)]
  }

  // The real adapter has this beside `HostAdapter`, and the workspace reads it after each sync.
  // fallow-ignore-next-line unused-class-member
  allBudgets(): Record<string, RateBudget> {
    return {}
  }

  budget() {
    return null
  }

  async viewer() {
    await this.enter('viewer')
    return structuredClone(this.viewerIs)
  }

  async repoInfo(repo: string) {
    await this.enter('repoInfo')
    if (!this.repos.has(repo)) throw await asSeenByApp(new HostError('not_found', `${repo} not found`))
    return { key: repo, canPush: true }
  }

  async listOpenPulls(repo: string, page: number, etag: string | null): Promise<PullIndexPage> {
    await this.enter('listOpenPulls')
    const current = `v${this.indexVersion}`
    if (etag === current) return { kind: 'not_modified' }
    const open = this.inRepo(repo)
      .filter(s => s.pr.status === 'open')
      .map(s => s.pr)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    const start = (page - 1) * PAGE_SIZE
    return {
      kind: 'page',
      pulls: structuredClone(open.slice(start, start + PAGE_SIZE)),
      etag: current,
      hasNext: start + PAGE_SIZE < open.length,
    }
  }

  /** GitHub's `involves:` search: author, assignee, commenter or mentioned. */
  async listInvolvedPulls(repo: string, login: string) {
    await this.enter('listInvolvedPulls')
    const involves = (snapshot: PullSnapshot) =>
      snapshot.pr.author?.login === login ||
      snapshot.pr.assignees.includes(login) ||
      snapshot.events.some(e => e.actor?.login === login || e.body?.includes(`@${login}`))
    return new Set(
      this.inRepo(repo)
        .filter(involves)
        .map(s => s.pr.number),
    )
  }

  /** The open PRs this person wrote or is asked to review, across repos, most first. */
  async listInvolvedRepos(login: string): Promise<RepoSuggestion[]> {
    await this.enter('listInvolvedRepos')
    const involves = ({ pr }: PullSnapshot) =>
      pr.author?.login === login || pr.reviewRequests.some(r => r.kind === 'user' && r.login === login)
    const counts = new Map<string, number>()
    for (const snapshot of this.snapshotsByKey.values()) {
      if (snapshot.pr.status !== 'open' || !involves(snapshot)) continue
      counts.set(snapshot.pr.repo, (counts.get(snapshot.pr.repo) ?? 0) + 1)
    }
    return [...counts].map(([repo, openPrs]) => ({ repo, openPrs })).sort((a, b) => b.openPrs - a.openPrs)
  }

  async fetchPulls(repo: string, nodeIds: string[]) {
    await this.enter('fetchPulls')
    // As the real adapter stamps it: the detail is as new as the PR was when it was read.
    return structuredClone(
      this.inRepo(repo)
        .filter(snapshot => nodeIds.includes(snapshot.pr.nodeId))
        .map(snapshot => ({ ...snapshot, detailUpdatedAt: snapshot.pr.updatedAt })),
    )
  }

  async fetchPull(repo: string, number: number) {
    await this.enter('fetchPull')
    const snapshot = this.inRepo(repo).find(candidate => candidate.pr.number === number)
    if (!snapshot) return null
    const { pr } = snapshot
    return structuredClone({ ...snapshot, pr: { ...pr, signals: null }, detailUpdatedAt: pr.updatedAt })
  }

  async fetchCommit(repo: string, sha: string) {
    await this.enter('fetchCommit')
    const commit = this.commitsByRepo.get(repo)?.find(candidate => candidate.sha.startsWith(sha))
    return structuredClone(commit ?? null)
  }

  async fetchThreadStates(repo: string, nodeIds: string[]) {
    await this.enter('fetchThreadStates')
    return this.inRepo(repo)
      .filter(snapshot => nodeIds.includes(snapshot.pr.nodeId))
      .map(snapshot => ({
        nodeId: snapshot.pr.nodeId,
        threads: snapshot.threads
          .filter(thread => thread.remoteId !== null)
          .map(thread => ({
            remoteId: thread.remoteId!,
            isResolved: thread.isResolved,
            isOutdated: thread.isOutdated,
          })),
      }))
  }

  async fetchSignals(nodeId: string) {
    await this.enter('fetchSignals')
    const snapshot = this.byNodeId(nodeId)
    return snapshot ? structuredClone(snapshot.pr.signals ?? NO_SIGNALS) : null
  }

  async fetchManySignals(nodeIds: string[]) {
    await this.enter('fetchManySignals')
    return nodeIds.flatMap(nodeId => {
      const snapshot = this.byNodeId(nodeId)
      return snapshot ? [{ nodeId, signals: structuredClone(snapshot.pr.signals ?? NO_SIGNALS) }] : []
    })
  }

  async fetchPushActivity(repo: string, headRef: string) {
    await this.enter('fetchPushActivity')
    const snapshot = this.inRepo(repo).find(candidate => candidate.pr.headRef === headRef)
    return structuredClone(snapshot?.pushActivity ?? [])
  }

  /** GitHub keeps the new state, so the next sync agrees with it. */
  async setThreadResolved(threadId: string, resolved: boolean) {
    await this.enter('setThreadResolved')
    this.writes.push({ method: 'setThreadResolved', args: [threadId, resolved] })
    for (const snapshot of this.snapshotsByKey.values()) {
      for (const thread of snapshot.threads) if (thread.remoteId === threadId) thread.isResolved = resolved
    }
    return resolved
  }

  async replyToThread(threadId: string, body: string, pendingReviewId: string | null = null) {
    await this.enter('replyToThread')
    const found = [...this.snapshotsByKey.values()]
      .flatMap(snapshot => snapshot.threads.map(thread => ({ snapshot, thread })))
      .find(match => match.thread.remoteId === threadId)
    if (!found) throw new Error(`Thread ${threadId} is not seeded`)
    this.writes.push({ method: 'replyToThread', args: [threadId, body, pendingReviewId] })
    const event = this.addViewerEvent(found.snapshot, found.thread.key, body)
    if (!pendingReviewId) {
      // As on GitHub, a lone reply comes wrapped in a bodiless review on the head of the time, in no thread.
      const wrapper: ConvEvent = {
        ...event,
        id: `${event.id}:review`,
        kind: 'review',
        threadKey: undefined,
        body: '',
        reviewState: 'COMMENTED',
        inlineCommentCount: 1,
        commit: found.snapshot.pr.headOid,
      }
      found.snapshot.events.push(wrapper)
      event.reviewId = wrapper.id
      return
    }

    // As on GitHub, a reply into the pending review waits in it until the review is submitted.
    event.pending = true
  }

  /** As on GitHub, the comment starts a thread at its anchor. */
  async postReviewComment(repo: string, number: number, anchor: NewCommentAnchor, body: string) {
    await this.enter('postReviewComment')
    const snapshot = this.inRepo(repo).find(candidate => candidate.pr.number === number)
    if (!snapshot) throw new Error(`${repo}#${number} is not seeded`)
    this.writes.push({ method: 'postReviewComment', args: [repo, number, anchor, body] })

    this.addThread(snapshot, anchor, body)
  }

  /** As on GitHub, nobody but the viewer can do anything with the thread until the review is submitted. */
  async addReviewThread(reviewId: string, anchor: NewCommentAnchor, body: string) {
    await this.enter('addReviewThread')
    this.writes.push({ method: 'addReviewThread', args: [reviewId, anchor, body] })
    const snapshot = [...this.snapshotsByKey.values()].find(s => s.pendingReview?.id === reviewId)
    if (!snapshot) throw new Error(`Review ${reviewId} is not seeded`)

    const { thread, event } = this.addThread(snapshot, anchor, body)
    thread.can = { reply: false, resolve: false, unresolve: false }
    event.pending = true
    event.remote = { kind: 'review_comment', id: event.id, can: { edit: true, delete: true, react: false } }
  }

  private addThread(snapshot: PullSnapshot, anchor: NewCommentAnchor, body: string) {
    const id = `posted:${this.writes.length}`
    const { place } = anchor
    const thread: ThreadRecord = {
      key: `${snapshot.pr.key}:t:${id}`,
      prKey: snapshot.pr.key,
      kind: 'code',
      remoteId: id,
      isResolved: false,
      isOutdated: false,
      path: anchor.path,
      lineRange: place.subject === 'lines' ? { start: place.start, end: place.end } : null,
      place,
      diffHunk: null,
      can: { reply: true, resolve: true, unresolve: false },
      url: '',
    }
    snapshot.threads.push(thread)
    return { thread, event: this.addViewerEvent(snapshot, thread.key, body) }
  }

  /** The PR's detail shows the viewer's pending review from now on, as on GitHub. */
  async startPendingReview(prNodeId: string) {
    await this.enter('startPendingReview')
    this.writes.push({ method: 'startPendingReview', args: [prNodeId] })
    const id = `review:${prNodeId}`
    this.requireByNodeId(prNodeId).pendingReview = { id }
    return id
  }

  async editMessage(message: MessageRemote, body: string) {
    await this.enter('editMessage')
    const event = [...this.snapshotsByKey.values()]
      .flatMap(snapshot => snapshot.events)
      .find(e => e.remote?.id === message.id)
    if (event) {
      this.writes.push({ method: 'editMessage', args: [message, body] })
      event.body = body
      return
    }
    // As on GitHub, a PR without a description gets one.
    if (message.kind !== 'pull') throw new Error(`Message ${message.id} is not seeded`)
    const snapshot = this.requireByNodeId(message.id)
    this.writes.push({ method: 'editMessage', args: [message, body] })
    snapshot.events.push({
      id: `${snapshot.pr.key}:description`,
      kind: 'description',
      prKey: snapshot.pr.key,
      threadKey: `${snapshot.pr.key}:main`,
      at: snapshot.pr.createdAt,
      actor: snapshot.pr.author,
      body,
      remote: { ...message, can: { edit: true, delete: false, react: true } },
    })
  }

  async addComment(prNodeId: string, body: string) {
    await this.enter('addComment')
    this.writes.push({ method: 'addComment', args: [prNodeId, body] })
    const snapshot = this.requireByNodeId(prNodeId)
    this.addViewerEvent(snapshot, `${snapshot.pr.key}:main`, body)
  }

  async submitReview(prNodeId: string, verdict: ReviewVerdict, body: string, pendingReviewId: string | null) {
    await this.enter('submitReview')
    this.writes.push({ method: 'submitReview', args: [prNodeId, verdict, body, pendingReviewId] })
    const snapshot = this.requireByNodeId(prNodeId)
    snapshot.pendingReview = null
    for (const event of snapshot.events) event.pending = false
    // GitHub records the head the review was on.
    this.addViewerEvent(snapshot, `${snapshot.pr.key}:main`, body, 'review').commit = snapshot.pr.headOid
  }

  async deletePendingReview(reviewId: string) {
    await this.enter('deletePendingReview')
    this.writes.push({ method: 'deletePendingReview', args: [reviewId] })
    for (const snapshot of this.snapshotsByKey.values())
      if (snapshot.pendingReview?.id === reviewId) Object.assign(snapshot, withoutPendingReview(snapshot))
  }

  /** The PR's detail shows the change at once. The index lags behind, as on GitHub. */
  async changePrState(prNodeId: string, change: PrStateChange) {
    await this.enter('changePrState')
    this.writes.push({ method: 'changePrState', args: [prNodeId, change] })
    const { pr } = this.requireByNodeId(prNodeId)
    if (change === 'close') pr.status = 'closed'
    if (change === 'reopen') pr.status = 'open'
    if (change === 'ready') pr.isDraft = false
    if (change === 'draft') pr.isDraft = true
  }

  async setPrTitle(prNodeId: string, title: string) {
    await this.enter('setPrTitle')
    this.writes.push({ method: 'setPrTitle', args: [prNodeId, title] })
    this.requireByNodeId(prNodeId).pr.title = title
  }

  async requestReviewers(repo: string, number: number, logins: string[]) {
    await this.enter('requestReviewers')
    this.writes.push({ method: 'requestReviewers', args: [repo, number, logins] })
    const { pr } = this.requireByKey(`${repo}#${number}`)
    for (const login of logins) pr.reviewRequests.push({ kind: 'user', login })
  }

  async removeReviewRequests(repo: string, number: number, logins: string[]) {
    await this.enter('removeReviewRequests')
    this.writes.push({ method: 'removeReviewRequests', args: [repo, number, logins] })
    const { pr } = this.requireByKey(`${repo}#${number}`)
    pr.reviewRequests = pr.reviewRequests.filter(r => r.kind !== 'user' || !logins.includes(r.login))
  }

  async repoLabels(repo: string) {
    await this.enter('repoLabels')
    return structuredClone(this.labelsByRepo.get(repo) ?? [])
  }

  /** The viewer's reaction on the message, which GitHub keeps, so the next read agrees. */
  async setReaction(subjectId: string, content: ReactionContent, on: boolean) {
    await this.enter('setReaction')
    this.writes.push({ method: 'setReaction', args: [subjectId, content, on] })
    const event = this.requireMessage(subjectId)
    const others = (event.reactions ?? []).filter(r => r.content !== content)
    const current = (event.reactions ?? []).find(r => r.content === content)
    const count = (current?.count ?? 0) - (current?.viewerReacted ? 1 : 0) + (on ? 1 : 0)
    event.reactions = count > 0 ? [...others, { content, count, viewerReacted: on }] : others
    return structuredClone(event.reactions)
  }

  async deleteMessage(message: MessageRemote) {
    await this.enter('deleteMessage')
    this.writes.push({ method: 'deleteMessage', args: [message] })
    const snapshot = [...this.snapshotsByKey.values()].find(s => s.events.some(e => e.remote?.id === message.id))
    const event = snapshot?.events.find(e => e.remote?.id === message.id)
    if (!snapshot || !event) throw new Error(`Message ${message.id} is not seeded`)
    // As on GitHub, a thread goes with its last comment.
    Object.assign(snapshot, withoutMessage(snapshot, event.id))
  }

  /** The PR's detail shows the change at once, as with a state change. */
  async addLabels(prNodeId: string, labelIds: string[]) {
    await this.enter('addLabels')
    this.writes.push({ method: 'addLabels', args: [prNodeId, labelIds] })
    const { pr } = this.requireByNodeId(prNodeId)
    const offered = this.labelsByRepo.get(pr.repo) ?? []
    for (const id of labelIds) {
      const label = offered.find(l => l.id === id)
      if (!label) throw new Error(`label ${id} is not seeded in ${pr.repo}`)
      if (!pr.labels.some(l => l.id === id)) pr.labels.push({ id, name: label.name, color: label.color })
    }
    pr.labels.sort((a, b) => a.name.localeCompare(b.name))
  }

  async removeLabels(prNodeId: string, labelIds: string[]) {
    await this.enter('removeLabels')
    this.writes.push({ method: 'removeLabels', args: [prNodeId, labelIds] })
    const { pr } = this.requireByNodeId(prNodeId)
    pr.labels = pr.labels.filter(l => !labelIds.includes(l.id))
  }

  async fetchPrFiles(repo: string, number: number) {
    await this.enter('fetchPrFiles')
    return structuredClone(this.prFiles.get(`${repo}#${number}`)?.files ?? [])
  }

  async fetchViewedFiles(prNodeId: string) {
    await this.enter('fetchViewedFiles')
    const prKey = this.byNodeId(prNodeId)?.pr.key ?? ''
    return structuredClone(this.prFiles.get(prKey)?.viewed ?? {})
  }

  async setFileViewed(prNodeId: string, path: string, viewed: boolean) {
    await this.enter('setFileViewed')
    this.writes.push({ method: 'setFileViewed', args: [prNodeId, path, viewed] })
    const entry = this.prFiles.get(this.byNodeId(prNodeId)?.pr.key ?? '')
    if (entry) entry.viewed[path] = viewed ? 'viewed' : 'unviewed'
  }

  /** In any status, as the host finds closed and merged PRs too. A read, so it writes nothing. */
  async findPullsByBranch(repo: string, branches: string[]) {
    await this.enter('findPullsByBranch')
    return structuredClone(
      this.inRepo(repo)
        .map(s => s.pr)
        .filter(p => branches.includes(p.headRef)),
    )
  }

  fetchCheckDetails = () => this.notImplemented('fetchCheckDetails')
  reactors = () => this.notImplemented('reactors')
  renderMarkdown = () => this.notImplemented('renderMarkdown')
  uploadAttachment = () => this.notImplemented('uploadAttachment')
  mentionableUsers = () => this.notImplemented('mentionableUsers')

  /** Counts the call, waits while it's held, and fails it if a failure is queued. */
  private async enter(method: keyof HostAdapter) {
    this.callCounts.set(method, this.calls(method) + 1)
    await this.holds.get(method)?.shift()
    const error = this.queuedFailures.get(method)?.shift()
    if (error) throw await asSeenByApp(error)
  }

  private notImplemented(method: keyof HostAdapter): Promise<never> {
    this.unimplemented.push(method)
    return Promise.reject(new Error(`FakeGitHub.${method} not implemented`))
  }

  private inRepo(repo: string) {
    return [...this.snapshotsByKey.values()].filter(s => s.pr.repo === repo)
  }

  private requireMessage(remoteId: string) {
    const found = [...this.snapshotsByKey.values()].flatMap(s => s.events).find(e => e.remote?.id === remoteId)
    if (!found) throw new Error(`Message ${remoteId} is not seeded`)
    return found
  }

  private requireByKey(prKey: string) {
    const found = this.snapshotsByKey.get(prKey)
    if (!found) throw new Error(`${prKey} is not seeded`)
    return found
  }

  private requireByNodeId(nodeId: string) {
    const found = this.byNodeId(nodeId)
    if (!found) throw new Error(`${nodeId} is not seeded`)
    return found
  }

  /**
   * What the viewer wrote shows in the PR's detail at once. The index stays as it was
   * (no new etag, no new `updatedAt`), as on GitHub, where it lags behind.
   */
  private addViewerEvent(snapshot: PullSnapshot, threadKey: string, body: string, kind: ConvEvent['kind'] = 'comment') {
    const event: ConvEvent = {
      id: `viewer:${this.writes.length}`,
      kind,
      prKey: snapshot.pr.key,
      threadKey,
      at: new Date().toISOString(),
      actor: { login: this.viewerIs.login, kind: 'user' },
      body,
    }
    snapshot.events.push(event)
    return event
  }

  private byNodeId(nodeId: string) {
    return [...this.snapshotsByKey.values()].find(s => s.pr.nodeId === nodeId)
  }
}
