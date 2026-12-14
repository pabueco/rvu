import type { PullRequest } from '@core/domain/types'
import type { NewCommentDraft } from '@core/drafts/drafts'

/**
 * Ask agent in a new comment's box: what's written goes to the agent privately instead, so the draft
 * goes, and the question opens beside the file.
 */
export async function askAboutLines(pr: PullRequest, draft: NewCommentDraft, question: string) {
  const { ask, openPanel } = useAgentQuestions()

  const conversationId = await ask(pr, { kind: 'lines', anchor: draft.anchor }, question)
  await useDrafts().discard(draft.threadKey)
  openPanel({ kind: 'lines', prKey: pr.key, conversationId })
}
