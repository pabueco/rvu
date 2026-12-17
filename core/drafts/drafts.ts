import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '../compose/attachments'
import { replyTarget, type ReplyHow, type ReplyTarget } from '../compose/reply'
import { pendingComments } from '../domain/pendingReview'
import { sameLogin } from '../domain/threadState'
import {
  canToggleResolved,
  needsDetail,
  type ConvEvent,
  type MessageRemote,
  type NewCommentAnchor,
  type PullRequest,
  type PullSnapshot,
  type ReviewVerdict,
  type ThreadRecord,
  type Viewer,
} from '../domain/types'

export type DraftMode = 'manual' | 'after_push'
export type DraftStatus = 'held' | 'queued' | 'sending' | 'failed'
export type PrStats = NonNullable<PullRequest['stats']>

/** A message already on GitHub that a draft rewrites. */
export interface EditTarget {
  /** The ConvEvent, to find it in a snapshot and to open the thread at it. */
  messageId: string
  remote: MessageRemote
  /** The thread it's shown in, which carries its draft signals and opens for it. */
  threadKey: string
  /** Its text when editing began, to notice a change made on GitHub meanwhile. */
  original: string
}

/**
 * One per thread, keyed by the thread. A new top-level comment is a draft on the main thread.
 * A comment that starts a new code thread has an anchor, and a key of its own, and so does an
 * edit to a message.
 */
export interface Draft {
  threadKey: string
  prKey: string
  body: string
  mode: DraftMode
  resolveOnSend: boolean
  /** Sent as a review of this kind instead of a comment. Only on a main thread. */
  review: ReviewVerdict | null
  status: DraftStatus
  /** Head commit when queued, so the next push is any other commit. */
  queuedAtHead: string | null
  /** Diff size when queued, to tell a restack from new code. */
  queuedAtStats: PrStats | null
  /** When sending began, to find its comment if the app dies partway. */
  sendingAt: string | null
  /** Set the moment the comment is posted, so a retry can't post it twice. */
  postedAt: string | null
  error: string | null
  /** Where a comment that starts a new thread goes. Null for a reply. */
  anchor: NewCommentAnchor | null
  /** The message this rewrites. Null for anything that posts something new. */
  edit: EditTarget | null
  createdAt: string
  updatedAt: string
}

export function newDraft(threadKey: string, prKey: string, now: string): Draft {
  return {
    threadKey,
    prKey,
    anchor: null,
    edit: null,
    body: '',
    mode: 'manual',
    resolveOnSend: false,
    review: null,
    status: 'held',
    queuedAtHead: null,
    queuedAtStats: null,
    sendingAt: null,
    postedAt: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  }
}

export type NewCommentDraft = Draft & { anchor: NewCommentAnchor }

export const isNewComment = (draft: Draft): draft is NewCommentDraft => draft.anchor !== null

export const newCommentKey = (prKey: string, id: string) => `${prKey}:new:${id}`

export function newCommentDraft(prKey: string, id: string, anchor: NewCommentAnchor, now: string): NewCommentDraft {
  return { ...newDraft(newCommentKey(prKey, id), prKey, now), anchor }
}

export type EditDraft = Draft & { edit: EditTarget }

export const isEdit = (draft: Draft): draft is EditDraft => draft.edit !== null

export const editKey = (prKey: string, messageId: string) => `${prKey}:edit:${messageId}`

/** GitHub keeps text as it was written, often with CRLF, and the editor writes LF. */
const withLf = (text: string) => text.replaceAll('\r\n', '\n')

/**
 * Null for a message GitHub didn't say anything about, which can't be changed from here. The
 * description's edit belongs to the main thread, as its replies do.
 */
export function editTargetOf(threadKey: string, event: ConvEvent): EditTarget | null {
  if (!event.remote) return null
  return {
    messageId: event.id,
    remote: event.remote,
    threadKey: event.remote.kind === 'pull' ? `${event.prKey}:main` : threadKey,
    original: withLf(event.body ?? ''),
  }
}

/**
 * Writing a description for a PR that has none. There's no message to start from, so the edit
 * targets the PR itself, under the id its description gets once it exists.
 */
export function newDescriptionTarget(pr: Pick<PullRequest, 'key' | 'nodeId'>): EditTarget {
  return {
    messageId: `${pr.key}:description`,
    remote: { kind: 'pull', id: pr.nodeId, can: { edit: true, delete: false, react: false } },
    threadKey: `${pr.key}:main`,
    original: '',
  }
}

export function newEditDraft(prKey: string, edit: EditTarget, now: string): EditDraft {
  return { ...newDraft(editKey(prKey, edit.messageId), prKey, now), body: edit.original, edit }
}

/** The thread a draft belongs to. A reply's key is its thread's; an edit's is its message's. */
export const draftThreadKey = (draft: Pick<Draft, 'threadKey' | 'edit'>) => draft.edit?.threadKey ?? draft.threadKey

/**
 * Whether a draft still holds anything. An emptied reply goes, but not a review being written,
 * nor a new comment, whose box would go with it. An edit holds something until it says what
 * the message already did.
 */
export function isWorthKeeping(draft: Draft): boolean {
  if (draft.edit) return draft.body !== draft.edit.original
  return Boolean(draft.body.trim() || draft.resolveOnSend || draft.review || draft.anchor || draft.status === 'queued')
}

const URGENCY: DraftStatus[] = ['held', 'queued', 'sending', 'failed']

/** One status per thread, for its signals: the one that most needs looking at. */
export function draftStatusByThread(drafts: Iterable<Draft>): Map<string, DraftStatus> {
  const byThread = new Map<string, DraftStatus>()
  for (const draft of drafts) {
    const key = draftThreadKey(draft)
    const current = byThread.get(key)
    if (!current || URGENCY.indexOf(draft.status) > URGENCY.indexOf(current)) byThread.set(key, draft.status)
  }
  return byThread
}

/** The PR moved on since it was written, so it can only go out on its own, against its commit. */
export function writtenOnOlderHead(draft: Pick<Draft, 'anchor'>, pr: Pick<PullRequest, 'headOid'>): boolean {
  return draft.anchor !== null && draft.anchor.commit !== pr.headOid
}

export function queueForPush(draft: Draft, pr: PullRequest, now: string): Draft {
  return {
    ...draft,
    mode: 'after_push',
    status: 'queued',
    queuedAtHead: pr.headOid,
    queuedAtStats: pr.stats,
    error: null,
    updatedAt: now,
  }
}

export function holdDraft(draft: Draft, now: string): Draft {
  return {
    ...draft,
    mode: 'manual',
    status: 'held',
    queuedAtHead: null,
    queuedAtStats: null,
    error: null,
    updatedAt: now,
  }
}

/** Says where a draft goes, in a few words. A new comment has no thread yet, only its anchor. */
export function draftLocation(
  thread: ThreadRecord | null | undefined,
  draft?: Pick<Draft, 'anchor' | 'edit'> | null,
): string {
  if (draft?.anchor) return `New comment on ${newCommentLocation(draft.anchor)}`
  if (draft?.edit) return draft.edit.remote.kind === 'pull' ? 'Edit to description' : `Edit on ${draftLocation(thread)}`
  if (!thread) return 'thread'
  if (thread.kind === 'main') return 'main thread'
  if (thread.kind === 'review_summary') return 'review'
  return thread.path?.split('/').pop() ?? 'thread'
}

function newCommentLocation({ path, place }: NewCommentAnchor): string {
  const file = path.split('/').pop()
  if (place.subject === 'file') return file ?? path
  return place.start === place.end ? `${file}:${place.end}` : `${file}:${place.start}–${place.end}`
}

/** Fills `{commit}` with a link to the PR's newest commit. */
export function fillPlaceholders(body: string, pr: Pick<PullRequest, 'url' | 'headOid'>): string {
  return body.replaceAll('{commit}', `${pr.url}/commits/${pr.headOid}`)
}

/** An approval goes without saying anything, and so does a review with comments of its own. */
export const canBeEmpty = (draft: Pick<Draft, 'review'>, pendingComments = 0) =>
  draft.review === 'approve' || (draft.review !== null && pendingComments > 0)

type SendTarget = ReplyTarget | { kind: 'edit'; remote: MessageRemote; body: string }

export type SendPlan =
  { ok: true; target: SendTarget | null; resolveThreadId: string | null } | { ok: false; error: string }

/**
 * What sending a draft involves. Skips the post if an earlier attempt got that far.
 * `how` says whether a code-thread reply goes into the viewer's pending review.
 */
export function planSend(draft: Draft, snapshot: PullSnapshot | undefined, how: ReplyHow = 'comment'): SendPlan {
  if (!snapshot) return { ok: false, error: 'This PR is no longer available.' }
  if (draft.anchor) return planNewThread(draft, draft.anchor, snapshot, how)
  if (isEdit(draft)) return planEdit(draft, snapshot)
  const thread = snapshot.threads.find(t => t.key === draft.threadKey)
  if (!thread) return { ok: false, error: 'This thread is no longer available.' }

  let target: ReplyTarget | null = null
  if (!draft.postedAt) {
    const problem = bodyProblem(draft, pendingComments(snapshot).length)
    if (problem) return { ok: false, error: problem }
    target = replyTarget(thread, snapshot.pr.nodeId, fillPlaceholders(draft.body, snapshot.pr), {
      verdict: draft.review,
      pendingReviewId: snapshot.pendingReview?.id ?? null,
      how,
    })
    if (!target) return { ok: false, error: 'This thread can’t be replied to.' }
  }

  const resolveThreadId =
    draft.resolveOnSend && canToggleResolved(thread) && !thread.isResolved ? thread.remoteId : null
  return { ok: true, target, resolveThreadId }
}

function bodyProblem(draft: Draft, pendingCount?: number): string | null {
  if (!draft.body.trim() && !canBeEmpty(draft, pendingCount)) return 'This draft is empty.'
  return hasUploadPlaceholder(draft.body) ? UPLOAD_PENDING_MESSAGE : null
}

/**
 * GitHub adds new comments to a pending review while there is one. A comment written on an
 * older head goes out on its own against that commit, so it can't land on the wrong lines.
 */
function planNewThread(draft: Draft, anchor: NewCommentAnchor, snapshot: PullSnapshot, how: ReplyHow): SendPlan {
  if (draft.postedAt) return { ok: true, target: null, resolveThreadId: null }
  const problem = bodyProblem(draft)
  if (problem) return { ok: false, error: problem }

  const moved = writtenOnOlderHead(draft, snapshot.pr)
  if (moved && how === 'review') return { ok: false, error: 'The PR changed since you wrote this. Send it on its own.' }
  const pendingReviewId = snapshot.pendingReview?.id ?? null
  const { pr } = snapshot
  return {
    ok: true,
    target: {
      kind: 'new_thread',
      repo: pr.repo,
      number: pr.number,
      anchor,
      body: fillPlaceholders(draft.body, pr),
      review: !moved && (how === 'review' || pendingReviewId) ? { prNodeId: pr.nodeId, pendingReviewId } : null,
    },
    resolveThreadId: null,
  }
}

function messageBody(edit: EditTarget, snapshot: PullSnapshot | undefined): string | null {
  const body = snapshot?.events.find(e => e.id === edit.messageId)?.body
  if (body !== undefined) return withLf(body)
  // A PR always has a description. Without a message for it, it's empty, not deleted.
  return edit.remote.kind === 'pull' && snapshot ? '' : null
}

/**
 * Sending an edit twice does no harm, so there's no record of how far it got. The message
 * itself says: already this text means it went through.
 */
function planEdit(draft: EditDraft, snapshot: PullSnapshot): SendPlan {
  const current = messageBody(draft.edit, snapshot)
  if (current === null) return { ok: false, error: 'This comment is no longer there.' }
  const body = fillPlaceholders(draft.body, snapshot.pr)
  if (current === body) return { ok: true, target: null, resolveThreadId: null }
  const problem = bodyProblem(draft)
  if (problem) return { ok: false, error: problem }
  if (current !== draft.edit.original) return { ok: false, error: 'This changed on GitHub since you started editing.' }
  return { ok: true, target: { kind: 'edit', remote: draft.edit.remote, body }, resolveThreadId: null }
}

/** Someone changed the message on GitHub since this edit began, so saving it would replace their change. */
export function isEditStale(draft: EditDraft, snapshot: PullSnapshot | undefined): boolean {
  const current = messageBody(draft.edit, snapshot)
  if (current === null || !snapshot) return false
  return current !== draft.edit.original && current !== fillPlaceholders(draft.body, snapshot.pr)
}

/** Takes the message as it is now as the starting point, so saving replaces it knowingly. */
export function rebaseEdit(draft: EditDraft, snapshot: PullSnapshot | undefined, now: string): EditDraft {
  const current = messageBody(draft.edit, snapshot)
  if (current === null) return draft
  return { ...draft, edit: { ...draft.edit, original: current }, updatedAt: now }
}

export interface PushPrompt {
  prKey: string
  pr: PullRequest
  /** Oldest first, the order they get posted. */
  drafts: Draft[]
  /** Nothing in the diff changed, so this is probably a restack, not the fix. */
  looksLikeRestack: boolean
}

function sameStats(a: PrStats | null, b: PrStats | null): boolean {
  if (!a || !b) return false
  return a.additions === b.additions && a.deletions === b.deletions && a.changedFiles === b.changedFiles
}

/**
 * Queued drafts whose PR has a new head. Derived from data that's already saved,
 * so a push that happened while the app was closed is still noticed. Waits for
 * the detail fetch, because the diff stats only arrive with it.
 */
export function pendingAfterPush(drafts: Iterable<Draft>, snapshots: Map<string, PullSnapshot>): PushPrompt[] {
  const byPr = new Map<string, Draft[]>()
  for (const draft of drafts) {
    if (draft.status !== 'queued') continue
    const list = byPr.get(draft.prKey)
    if (list) list.push(draft)
    else byPr.set(draft.prKey, [draft])
  }

  const prompts: PushPrompt[] = []
  for (const [prKey, list] of byPr) {
    const snapshot = snapshots.get(prKey)
    if (!snapshot || snapshot.pr.status !== 'open' || needsDetail(snapshot)) continue
    const moved = list.filter(d => d.queuedAtHead !== snapshot.pr.headOid)
    if (!moved.length) continue
    prompts.push({
      prKey,
      pr: snapshot.pr,
      drafts: [...moved].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      looksLikeRestack: moved.every(d => sameStats(d.queuedAtStats, snapshot.pr.stats)),
    })
  }
  return prompts
}

export type Reconciled = { kind: 'posted'; at: string } | { kind: 'not_found' }

/** Where a draft's message would be: the thread it replies in, or for a new comment, any thread on its file. */
function isInPlaceOf(draft: Draft, snapshot: PullSnapshot): (event: ConvEvent) => boolean {
  if (draft.anchor) {
    const { path } = draft.anchor
    const codeThreadKeys = new Set(snapshot.threads.filter(t => t.kind === 'code' && t.path === path).map(t => t.key))
    return event => event.threadKey !== undefined && codeThreadKeys.has(event.threadKey)
  }

  const thread = snapshot.threads.find(t => t.key === draft.threadKey)
  // A review summary's reply lives in the main conversation.
  const where = thread?.kind === 'review_summary' ? `${snapshot.pr.key}:main` : draft.threadKey
  return event => event.threadKey === where
}

/**
 * The draft's message on GitHub, if it got there: the viewer's comment (or review) with this
 * text, since sending began. Stand-ins don't count, as they're only what we expect to find.
 */
export function findPosted(draft: Draft, snapshot: PullSnapshot, viewer: Viewer): ConvEvent | null {
  const body = fillPlaceholders(draft.body, snapshot.pr).trim()
  const isInPlace = isInPlaceOf(draft, snapshot)

  return (
    snapshot.events.find(
      e =>
        !e.unconfirmed &&
        (draft.review ? e.kind === 'review' : e.kind === 'comment' && isInPlace(e)) &&
        sameLogin(e.actor?.login, viewer.login) &&
        (!draft.sendingAt || e.at >= draft.sendingAt.slice(0, 19)) &&
        (e.body ?? '').trim() === body,
    ) ?? null
  )
}

/**
 * For a draft left in `sending`, because the app died partway through. Looks for
 * the viewer's comment with this text since sending began. Never resends: the
 * worst case is the person looks and sends again, not a duplicate comment.
 */
export function reconcileInterrupted(draft: Draft, snapshot: PullSnapshot, viewer: Viewer): Reconciled {
  if (draft.postedAt) return { kind: 'posted', at: draft.postedAt }
  const found = findPosted(draft, snapshot, viewer)
  return found ? { kind: 'posted', at: found.at } : { kind: 'not_found' }
}
