import { lineSpan, pathWithLines } from './codeLocation'
import type { ThreadView } from './threadView'

const SHORT_SHA_LENGTH = 7

/**
 * A code thread as text for a coding agent's prompt: where it is, what was said, and the diff
 * hunk. The hunk is there because the agent's checkout may not be at the commit the comment was
 * made on, so the lines it names may have moved.
 */
export function threadForAgent({ thread, pr, messages }: Pick<ThreadView, 'thread' | 'pr' | 'messages'>): string {
  const place = pathWithLines(thread.path ?? '', lineSpan(thread.lineRange))
  const header = `${place} (PR #${pr.number}, head ${pr.headOid.slice(0, SHORT_SHA_LENGTH)})`

  const conversation = messages
    .filter(message => !message.minimized)
    .map(message => `@${message.actor?.login ?? 'ghost'}: ${(message.body ?? '').trim()}`)

  const hunk = thread.diffHunk ? ['```diff\n' + thread.diffHunk + '\n```'] : []

  return [header, ...conversation, ...hunk].join('\n\n')
}
