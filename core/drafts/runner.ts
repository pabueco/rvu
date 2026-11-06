import type { HostAdapter } from '../sync/interfaces'
import type { PullSnapshot } from '../domain/types'
import { planSend, type Draft } from './drafts'

export interface SendDeps {
  host: Pick<HostAdapter, 'replyToThread' | 'addComment' | 'submitReview' | 'setThreadResolved'>
  saveDraft(draft: Draft): Promise<void>
  removeDraft(threadKey: string): Promise<void>
  /** Links a reply to a thread GitHub has no link for. */
  linkReply(threadKey: string, at: string): Promise<void>
  now(): string
}

export type SendResult = { ok: true } | { ok: false, draft: Draft }

/**
 * Sends one draft, saving progress around every step that can't be undone. If
 * the app dies, what's saved says how far it got, so the post never repeats. On
 * failure the draft stays, with the error on it.
 */
export async function sendDraft(draft: Draft, snapshot: PullSnapshot | undefined, deps: SendDeps): Promise<SendResult> {
  let current: Draft = { ...draft, status: 'sending', sendingAt: draft.sendingAt ?? deps.now(), error: null, updatedAt: deps.now() }

  const fail = async (error: string): Promise<SendResult> => {
    current = { ...current, status: 'failed', error, updatedAt: deps.now() }
    await deps.saveDraft(current)
    return { ok: false, draft: current }
  }

  const plan = planSend(current, snapshot)
  if (!plan.ok) return fail(plan.error)

  await deps.saveDraft(current)

  try {
    if (plan.target) {
      const target = plan.target
      if (target.kind === 'thread') await deps.host.replyToThread(target.threadId, target.body)
      else if (target.kind === 'review') await deps.host.submitReview(target.prNodeId, target.verdict, target.body, target.pendingReviewId)
      else await deps.host.addComment(target.prNodeId, target.body)

      const at = deps.now()
      current = { ...current, postedAt: at, updatedAt: at }
      await deps.saveDraft(current)
      if (plan.target.kind === 'comment' && plan.target.linkTo) await deps.linkReply(plan.target.linkTo, at)
    }
    if (plan.resolveThreadId) await deps.host.setThreadResolved(plan.resolveThreadId, true)
  }
  catch (e) {
    return fail(e instanceof Error ? e.message : String(e))
  }

  await deps.removeDraft(current.threadKey)
  return { ok: true }
}
