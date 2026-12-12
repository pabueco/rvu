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

  const hunk = thread.diffHunk ? [fenced(thread.diffHunk, 'diff')] : []

  return [header, ...conversation, ...hunk].join('\n\n')
}

/** Several threads for one prompt, each as `threadForAgent` writes it, separated by a rule. */
export function threadsForAgent(views: ThreadView[]): string {
  return views.map(threadForAgent).join('\n\n---\n\n')
}

/** Fenced one backtick longer than any run inside, so a hunk of markdown can't close it early. */
export function fenced(text: string, language: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length))
  const fence = '`'.repeat(Math.max(3, longestRun + 1))

  return `${fence}${language}\n${text}\n${fence}`
}
