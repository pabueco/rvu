import { lineSpan, pathWithLines } from './codeLocation'
import type { ThreadView } from './threadView'
import type { ThreadRecord } from './types'

const SHORT_SHA_LENGTH = 7

/** Where a thread is: a main thread or a review has no place, so it names itself. */
function placeForAgent(thread: ThreadRecord): string {
  if (thread.kind === 'main') return 'Main thread'
  if (thread.kind === 'review_summary') return 'Review'

  return pathWithLines(thread.path ?? '', lineSpan(thread.lineRange))
}

/**
 * A thread as text for a coding agent's prompt: where it is, what was said, and the diff
 * hunk. The hunk is there because the agent's checkout may not be at the commit the comment was
 * made on, so the lines it names may have moved.
 */
export function threadForAgent({ thread, pr, messages }: Pick<ThreadView, 'thread' | 'pr' | 'messages'>): string {
  const header = `${placeForAgent(thread)} (PR #${pr.number}, head ${pr.headOid.slice(0, SHORT_SHA_LENGTH)})`

  const conversation = messages
    .filter(message => !message.minimized)
    .map(message => `@${message.actor?.login ?? 'ghost'}: ${(message.body ?? '').trim()}`)

  const hunk = thread.diffHunk ? [fenced(thread.diffHunk, 'diff')] : []

  return [header, ...conversation, ...hunk].join('\n\n')
}

/** Several texts for one prompt, separated by a rule. */
export const joinedForAgent = (texts: readonly string[]): string => texts.join('\n\n---\n\n')

/** Several threads for one prompt, each as `threadForAgent` writes it. */
export const threadsForAgent = (views: ThreadView[]): string => joinedForAgent(views.map(threadForAgent))

/** Fenced one backtick longer than any run inside, so a hunk of markdown can't close it early. */
export function fenced(text: string, language: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length))
  const fence = '`'.repeat(Math.max(3, longestRun + 1))

  return `${fence}${language}\n${text}\n${fence}`
}
