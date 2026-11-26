import type { PendingReviewTarget, ReplyHow } from '../compose/reply'
import type { HostAdapter } from '../sync/interfaces'
import type { PullSnapshot } from '../domain/types'
import { planSend, type Draft } from './drafts'

export interface SendDeps {
  host: Pick<
    HostAdapter,
    | 'replyToThread'
    | 'startPendingReview'
    | 'addComment'
    | 'submitReview'
    | 'setThreadResolved'
    | 'postReviewComment'
    | 'addReviewThread'
    | 'editMessage'
  >
  saveDraft(draft: Draft): Promise<void>
  removeDraft(threadKey: string): Promise<void>
  /** Links a reply to a thread GitHub has no link for. */
  linkReply(threadKey: string, at: string): Promise<void>
  now(): string
}

export type SendResult = { ok: true } | { ok: false; draft: Draft }

/**
 * Sends one draft, saving progress around every step that can't be undone. If
 * the app dies, what's saved says how far it got, so the post never repeats. On
 * failure the draft stays, with the error on it.
 */
export async function sendDraft(
  draft: Draft,
  snapshot: PullSnapshot | undefined,
  deps: SendDeps,
  how: ReplyHow = 'comment',
): Promise<SendResult> {
  let current: Draft = {
    ...draft,
    status: 'sending',
    sendingAt: draft.sendingAt ?? deps.now(),
    error: null,
    updatedAt: deps.now(),
  }

  const fail = async (error: string): Promise<SendResult> => {
    current = { ...current, status: 'failed', error, updatedAt: deps.now() }
    await deps.saveDraft(current)
    return { ok: false, draft: current }
  }

  const plan = planSend(current, snapshot, how)
  if (!plan.ok) return fail(plan.error)

  // Starting the review first can leave it empty if the post fails, which is harmless.
  const reviewIdFor = async (review: PendingReviewTarget | null) =>
    review && (review.pendingReviewId ?? (await deps.host.startPendingReview(review.prNodeId)))

  await deps.saveDraft(current)

  try {
    if (plan.target) {
      const target = plan.target
      if (target.kind === 'thread') {
        await deps.host.replyToThread(target.threadId, target.body, await reviewIdFor(target.review))
      } else if (target.kind === 'new_thread') {
        const reviewId = await reviewIdFor(target.review)
        if (reviewId) await deps.host.addReviewThread(reviewId, target.anchor, target.body)
        else await deps.host.postReviewComment(target.repo, target.number, target.anchor, target.body)
      } else if (target.kind === 'edit') await deps.host.editMessage(target.remote, target.body)
      else if (target.kind === 'review')
        await deps.host.submitReview(target.prNodeId, target.verdict, target.body, target.pendingReviewId)
      else await deps.host.addComment(target.prNodeId, target.body)

      const at = deps.now()
      current = { ...current, postedAt: at, updatedAt: at }
      await deps.saveDraft(current)
      if (plan.target.kind === 'comment' && plan.target.linkTo) await deps.linkReply(plan.target.linkTo, at)
    }
    if (plan.resolveThreadId) await deps.host.setThreadResolved(plan.resolveThreadId, true)
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e))
  }

  await deps.removeDraft(current.threadKey)
  return { ok: true }
}
