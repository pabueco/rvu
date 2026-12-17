import { placeOf, sideLines } from '../domain/codeLocation'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { Actor, ConvEvent } from '../domain/types'

const MAX_BOT_BODY = 1500

/** The PR's threads with rvu's ids, which git can't give an agent: what `list_comments` gives. */
export const commentsText = (threads: readonly ThreadView[], viewer: string): string =>
  JSON.stringify(
    threads.map(thread => commentEntry(thread, viewer)),
    null,
    2,
  )

function commentEntry({ thread, state, messages }: ThreadView, viewer: string) {
  const lines = sideLines(thread.place === undefined ? placeOf(thread) : thread.place)

  return {
    id: thread.key,
    kind: thread.kind,
    path: thread.path,
    at: lines?.side === 'old' ? 'base' : 'head',
    start: lines?.start ?? null,
    end: lines?.end ?? null,
    resolved: thread.isResolved,
    outdated: thread.isOutdated,
    pending: state === 'pending',
    messages: messages.filter(message => !message.minimized).map(message => messageEntry(message, viewer)),
  }
}

function shortened(text: string, url: string | undefined): string {
  if (text.length <= MAX_BOT_BODY) return text

  const rest = url ? ` The whole message: ${url}` : ''
  return `${text.slice(0, MAX_BOT_BODY)}\n\n[Cut off by rvu.${rest}]`
}

function messageEntry({ actor, body, url }: ConvEvent, viewer: string) {
  const authorKind = authorKindOf(actor, viewer)
  const text = body ?? ''

  return {
    author: actor?.login ?? 'ghost',
    authorKind,
    body: authorKind === 'bot' ? shortened(text, url) : text,
  }
}

function authorKindOf(actor: Actor | null, viewer: string): 'you' | 'bot' | 'person' {
  if (actor && sameLogin(actor.login, viewer)) return 'you'

  return actor?.kind === 'bot' ? 'bot' : 'person'
}
