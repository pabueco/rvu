import type { AttachmentFile } from '../compose/attachments'
import type { MentionableUser } from '../compose/editing'
import type { Draft } from '../drafts/drafts'
import type { ViewedState } from '../domain/fileSeen'
import type { FileChange } from '../domain/prFiles'
import type { PrStateChange } from '../domain/prStatus'
import type { StateOverride } from '../domain/threadState'
import type {
  CheckDetail,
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
} from '../domain/types'
import type { LocalState } from '../domain/threadView'

export type HostErrorKind = 'auth' | 'not_found' | 'rate_limited' | 'server' | 'network' | 'query'

export class HostError extends Error {
  constructor(
    public readonly kind: HostErrorKind,
    message: string,
    public readonly retryAfterMs?: number,
  ) {
    super(message)
    this.name = 'HostError'
  }
}

export interface RepoInfo {
  /** Canonical "owner/name", as the host spells it. */
  key: string
  canPush: boolean
}

export interface RepoSuggestion {
  repo: string
  openPrs: number
}

export type PullIndexPage =
  { kind: 'not_modified' } | { kind: 'page'; pulls: PullRequest[]; etag: string | null; hasNext: boolean }

export interface PullThreadStates {
  nodeId: string
  threads: { remoteId: string; isResolved: boolean; isOutdated: boolean }[]
}

export interface RateBudget {
  remaining: number
  limit: number
  resetAt: number
}

/** A PR's own changes at one head: what `base...head` changes, from their merge base. */
export interface CompareResult {
  mergeBase: string
  files: FileChange[]
  /** GitHub lists at most 300 files; past that the rest are missing. */
  truncated: boolean
}

/** Everything sync needs from a code host. GitHub specifics stay behind this. */
export interface HostAdapter {
  viewer(): Promise<Viewer>
  repoInfo(repo: string): Promise<RepoInfo>
  /** Open PRs, most recently updated first. */
  listOpenPulls(repo: string, page: number, etag: string | null): Promise<PullIndexPage>
  /**
   * Numbers of the open PRs the host says involve this person: they wrote it, were
   * mentioned, commented, reviewed or are assigned. Answers cheaply what would
   * otherwise take reading every PR's comments. The host's search can lag behind a
   * change by a little.
   */
  listInvolvedPulls(repo: string, login: string): Promise<Set<number>>
  /** Repos with open PRs involving this person, most PRs first. One page of each search. */
  listInvolvedRepos(login: string): Promise<RepoSuggestion[]>
  /** Full threads and events. Missing or deleted PRs are left out of the result. */
  fetchPulls(repo: string, nodeIds: string[]): Promise<PullSnapshot[]>
  /**
   * The newest closed or merged PR of each branch, from this repo rather than a fork,
   * without its conversation. Branches without one are left out. Open PRs come with
   * the sync, so these are the ones it doesn't have.
   */
  findPullsByBranch(repo: string, branches: string[]): Promise<PullRequest[]>
  /**
   * Just the resolved and outdated flags. Resolving doesn't bump `updatedAt` or
   * show up in any feed, so this is the only way to notice it cheaply.
   */
  fetchThreadStates(repo: string, nodeIds: string[]): Promise<PullThreadStates[]>
  /**
   * Review decision, conflicts and checks of one PR, or null if it's gone. Summing up
   * checks takes reading every one of them, so this is for the PR on screen.
   */
  fetchSignals(nodeId: string): Promise<PrSignals | null>
  /** The same for a batch of PRs. Any that are gone are left out of the result. */
  fetchManySignals(nodeIds: string[]): Promise<{ nodeId: string; signals: PrSignals }[]>
  /** What went wrong in these check runs, by id, which syncing doesn't fetch. */
  fetchCheckDetails(runIds: string[]): Promise<Record<string, CheckDetail>>
  fetchPushActivity(repo: string, headRef: string): Promise<PushActivity[]>
  /** The files a PR changes at its head, with their patches. */
  fetchPrFiles(repo: string, number: number): Promise<FileChange[]>
  /** Where a branch and a head part, which is what a PR's patches compare against. */
  fetchMergeBase(repo: string, base: string, head: string): Promise<string>
  /** The changes from where `base` and `head` part to `head`, with patches. `base` is a ref or a commit. */
  fetchCompare(repo: string, base: string, head: string): Promise<CompareResult>
  /** A text file's content at a commit, or null when it isn't there. */
  fetchFileText(repo: string, commit: string, path: string): Promise<string | null>
  /** The viewer's Viewed checkbox per path. Paths left out are unviewed. */
  fetchViewedFiles(prNodeId: string): Promise<Record<string, ViewedState>>
  setFileViewed(prNodeId: string, path: string, viewed: boolean): Promise<void>
  /** Replies in a code thread. With a pending review's id, the reply joins that review instead. */
  replyToThread(threadId: string, body: string, pendingReviewId?: string | null): Promise<void>
  /** Starts a new thread on its own, against the anchor's commit. */
  postReviewComment(repo: string, number: number, anchor: NewCommentAnchor, body: string): Promise<void>
  /** Starts a new thread in the viewer's pending review. */
  addReviewThread(reviewId: string, anchor: NewCommentAnchor, body: string): Promise<void>
  /** Starts a review that stays pending, visible only to the viewer, and returns its id. */
  startPendingReview(prNodeId: string): Promise<string>
  /** Throws away the viewer's pending review and every comment in it. */
  deletePendingReview(reviewId: string): Promise<void>
  /** Comments in a PR's main conversation. */
  addComment(prNodeId: string, body: string): Promise<void>
  /**
   * Submits a review of the whole PR. An approval's body may be empty. With the id
   * of the viewer's pending review, that one is submitted, with its comments.
   */
  submitReview(prNodeId: string, verdict: ReviewVerdict, body: string, pendingReviewId: string | null): Promise<void>
  /** Returns the new resolved state. */
  setThreadResolved(threadId: string, resolved: boolean): Promise<boolean>
  /** Adds or takes back the viewer's reaction, and returns the message's reactions after it. */
  setReaction(subjectId: string, content: ReactionContent, on: boolean): Promise<Reaction[]>
  /** Who's behind a message's reactions, which syncing doesn't fetch. */
  reactors(subjectId: string): Promise<ReactorLists>
  editMessage(message: MessageRemote, body: string): Promise<void>
  deleteMessage(message: MessageRemote): Promise<void>
  changePrState(prNodeId: string, change: PrStateChange): Promise<void>
  setPrTitle(prNodeId: string, title: string): Promise<void>
  /** Asks these people to review, or to review again if they already did. */
  requestReviewers(repo: string, number: number, logins: string[]): Promise<void>
  /** Takes back review requests that are still open. */
  removeReviewRequests(repo: string, number: number, logins: string[]): Promise<void>
  /** The host's own rendering, so a preview matches what gets posted. */
  renderMarkdown(repo: string, text: string): Promise<string>
  /** Returns the URL to reference. Throws `not_found` if the viewer can't upload to this repo. */
  uploadAttachment(repo: string, file: AttachmentFile): Promise<string>
  mentionableUsers(repo: string): Promise<MentionableUser[]>
  /** The labels the repo offers, by name. */
  repoLabels(repo: string): Promise<RepoLabel[]>
  /** Adds labels to a PR, by their node ids. */
  addLabels(prNodeId: string, labelIds: string[]): Promise<void>
  /** Takes labels off a PR, by their node ids. */
  removeLabels(prNodeId: string, labelIds: string[]): Promise<void>
  /** The lowest budget seen in recent responses, if any. */
  budget(): RateBudget | null
}

export interface SyncMeta {
  etag: string | null
  /** Epoch ms of the last full page walk. */
  lastFullAt: number
}

export interface Store {
  listRepos(): Promise<string[]>
  addRepo(repo: string): Promise<void>
  removeRepo(repo: string): Promise<void>
  loadSnapshots(): Promise<PullSnapshot[]>
  /** Atomic: either all of these are saved or none are. */
  putSnapshots(snapshots: PullSnapshot[]): Promise<void>
  getSyncMeta(repo: string): Promise<SyncMeta>
  setSyncMeta(repo: string, meta: SyncMeta): Promise<void>
  loadLocalState(): Promise<LocalState>
  markRead(threadKey: string, readThrough: string): Promise<void>
  setOverride(threadKey: string, override: StateOverride | null): Promise<void>
  addSentLink(threadKey: string, at: string): Promise<void>
  listDrafts(): Promise<Draft[]>
  saveDraft(draft: Draft): Promise<void>
  deleteDraft(threadKey: string): Promise<void>
}
