import { mentionsLogin } from './mentions'
import { previewOf } from './preview'
import type { ThreadView } from './threadView'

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
  /** Such as "evan replied in icons.ts:42". */
  text: string
  /** One line of what was said. Empty when there's nothing to add to the text. */
  preview: string
  /** When it happened, if that's known. */
  at: string | null
}

const REVIEW_VERDICTS: Record<string, { kind: ActivityKind, verb: string }> = {
  APPROVED: { kind: 'approved', verb: 'approved' },
  CHANGES_REQUESTED: { kind: 'changes_requested', verb: 'requested changes' },
}

/** " in icons.ts:42" for a code thread. Other threads aren't anywhere in particular. */
function locationOf({ thread }: Pick<ThreadView, 'thread'>): string {
  if (thread.kind !== 'code') return ''
  const file = thread.path?.split('/').pop() ?? 'a file'
  const line = thread.lineRange?.end
  return line ? ` in ${file}:${line}` : ` in ${file}`
}

/** Why a thread is worth a look. The first thing that applies is what it says. */
export function threadActivity(view: ThreadView, viewerLogin: string): ThreadActivity {
  const { lastMessage, review } = view
  const isViewer = (login: string | undefined) => login?.toLowerCase() === viewerLogin.toLowerCase()
  const nameOf = (login: string | undefined) => {
    if (isViewer(login)) return 'You'
    return login ?? 'Someone'
  }
  // A bot's review isn't a message, but it's still what the card is about.
  const shown = lastMessage ?? review
  const at = shown?.at ?? view.awaitingSince ?? null
  const preview = previewOf(shown?.body)
  const location = locationOf(view)

  if (view.thread.kind === 'review_request') {
    return {
      kind: 'review_requested',
      text: view.requestedBy ? `${view.requestedBy} requested your review` : 'Your review was requested',
      preview: '',
      at,
    }
  }

  if (view.thread.kind === 'review_summary' && review) {
    const verdict = REVIEW_VERDICTS[review.reviewState ?? ''] ?? { kind: 'reviewed' as const, verb: 'reviewed' }
    return { kind: verdict.kind, text: `${nameOf(shown?.actor?.login)} ${verdict.verb}`, preview, at }
  }

  if (view.state === 'addressed') {
    return { kind: 'code_changed', text: `Code changed${location}`, preview, at }
  }

  if (!lastMessage) return { kind: 'none', text: 'No messages yet', preview: '', at }

  const who = nameOf(lastMessage.actor?.login)
  if (lastMessage.kind === 'description') {
    return { kind: 'opened', text: `${who} opened this PR`, preview, at }
  }

  const answersSomeone = view.messages.slice(0, -1).some(m => m.kind !== 'description')
  const verb = answersSomeone ? 'replied' : 'commented'
  if (isViewer(lastMessage.actor?.login)) {
    return { kind: 'own', text: `You ${verb}${location}`, preview, at }
  }
  if (mentionsLogin(lastMessage.body, viewerLogin)) {
    return { kind: 'mention', text: `${who} mentioned you${location}`, preview, at }
  }
  return { kind: answersSomeone ? 'reply' : 'comment', text: `${who} ${verb}${location}`, preview, at }
}
