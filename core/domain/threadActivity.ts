import { APPROVAL_LABELS } from './approval'
import { mentionsLogin } from './mentions'
import { previewOf } from './preview'
import { sameLogin } from './threadState'
import { approvalNews, latestActivityAt, type ThreadView } from './threadView'
import type { ConvEvent, ThreadRecord } from './types'

export type ActivityKind =
  | 'review_requested'
  | 'approved'
  | 'changes_requested'
  | 'reviewed'
  | 'code_changed'
  | 'own'
  | 'mention'
  | 'reply'
  | 'comment'
  | 'opened'
  | 'none'

/** What happened on a thread, in the words a card shows. */
export interface ThreadActivity {
  kind: ActivityKind
  /** A sentence, such as "evan replied in icons.ts:42", for a list of many PRs. */
  text: string
  /** Where first, such as "icons.ts:42 · evan replied", for threads on the same PR. */
  compactText: string
  /** One line of what was said. Empty when there's nothing to add to the text. */
  preview: string
  /** The preview in a PR's own list, where it differs, such as nothing under the description shown above. */
  compactPreview?: string
  /** When it happened, if that's known. */
  at: string | null
}

const REVIEW_VERDICTS: Record<string, { kind: ActivityKind; verb: string }> = {
  APPROVED: { kind: 'approved', verb: 'approved' },
  CHANGES_REQUESTED: { kind: 'changes_requested', verb: 'requested changes' },
}

/** What a review said, in a word: approved, requested changes, or anything else as reviewed. */
export const reviewVerdict = (review: Pick<ConvEvent, 'reviewState'> | null): { kind: ActivityKind; verb: string } =>
  REVIEW_VERDICTS[review?.reviewState ?? ''] ?? { kind: 'reviewed', verb: 'reviewed' }

/** "icons.ts:42", for a code thread. Shared with the Activity page, which names the same places. */
export function fileOf(thread: Pick<ThreadRecord, 'kind' | 'path' | 'lineRange'>): string | null {
  if (thread.kind !== 'code') return null
  const file = thread.path?.split('/').pop() ?? 'a file'
  const line = thread.lineRange?.end
  return line ? `${file}:${line}` : file
}

/** Why a thread is worth a look. The first thing that applies is what it says. */
export function threadActivity(view: ThreadView, viewerLogin: string): ThreadActivity {
  const { lastMessage, review } = view
  const isViewer = (login: string | undefined) => sameLogin(login, viewerLogin)
  const nameOf = (login: string | undefined) => {
    if (isViewer(login)) return 'You'
    return login ?? 'Someone'
  }
  // A bot's review isn't a message, but it's still what the card is about.
  const shown = lastMessage ?? review
  const at = latestActivityAt(view) ?? review?.at ?? view.awaitingSince ?? null
  const file = fileOf(view.thread)
  const place = file ?? (view.thread.kind === 'main' ? 'Main thread' : null)
  const describe = (kind: ActivityKind, summary: string, preview = previewOf(shown?.body)): ThreadActivity => ({
    kind,
    text: file ? `${summary} in ${file}` : summary,
    compactText: place ? `${place} · ${summary}` : summary,
    preview,
    at,
  })

  const request = view.reviewRequest
  if (request && view.state === 'needs_you') {
    const asked = request.again ? 'asked for your review again' : 'requested your review'
    // The description is shown above, so only something said since is worth a preview.
    const preview = lastMessage?.kind === 'description' ? '' : previewOf(lastMessage?.body)
    return describe('review_requested', request.by ? `${request.by} ${asked}` : 'Your review was requested', preview)
  }

  const approval = approvalNews(view)
  if (approval && view.state === 'needs_you') {
    return describe('approved', APPROVAL_LABELS[approval.stage], '')
  }

  if (view.thread.kind === 'review_summary' && review) {
    const verdict = reviewVerdict(review)
    return describe(verdict.kind, `${nameOf(shown?.actor?.login)} ${verdict.verb}`)
  }

  if (view.state === 'addressed') return describe('code_changed', 'Code changed')

  if (!lastMessage) return describe('none', 'No messages yet', '')

  const who = nameOf(lastMessage.actor?.login)
  if (lastMessage.kind === 'description') {
    const opened = describe('opened', `${who} opened this PR`)
    // A PR's own list shows the description above, so only a mention in it is news here.
    // Reviews, inline comments and bot comments live elsewhere, so the row just names itself.
    if (view.thread.kind !== 'main' || view.state === 'needs_you') return opened
    return { ...opened, compactText: 'Main thread', compactPreview: '' }
  }

  const answersSomeone = view.messages.slice(0, -1).some(m => m.kind !== 'description')
  const verb = answersSomeone ? 'replied' : 'commented'
  if (isViewer(lastMessage.actor?.login)) return describe('own', `You ${verb}`)
  if (mentionsLogin(lastMessage.body, viewerLogin)) return describe('mention', `${who} mentioned you`)
  return describe(answersSomeone ? 'reply' : 'comment', `${who} ${verb}`)
}
