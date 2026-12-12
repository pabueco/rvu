import { placeOf, sideLines } from '../domain/codeLocation'
import { isGenerated, type FileChange } from '../domain/prFiles'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { Actor, ConvEvent, PullRequest } from '../domain/types'
import type { QuestionSubject } from './conversation'
import { numberedDiff } from './diff'

export interface PrData {
  pr: PullRequest
  description: string | null
  /** The PR numbers of the stack, bottom first. */
  stack: number[] | null
  base: string
  head: string
  files: readonly FileChange[]
  threads: readonly ThreadView[]
  viewer: string
}

const MAX_BOT_BODY = 1500

const json = (value: unknown) => JSON.stringify(value, null, 2)

/** pr.json, diff.txt, files.json and comments.json. */
export function prDataFiles(data: PrData): Record<string, string> {
  const { pr } = data

  return {
    'pr.json': json({
      number: pr.number,
      repo: pr.repo,
      url: pr.url,
      author: pr.author?.login ?? null,
      draft: pr.isDraft,
      baseRef: pr.baseRef,
      headRef: pr.headRef,
      base: data.base,
      head: data.head,
      title: pr.title,
      description: data.description,
      stack: data.stack,
    }),
    'diff.txt': numberedDiff(data.files),
    'files.json': json(data.files.map(fileEntry)),
    'comments.json': json(data.threads.map(thread => commentEntry(thread, data.viewer))),
  }
}

const fileEntry = ({ path, previousPath, status, additions, deletions }: FileChange) => ({
  path,
  previousPath,
  status,
  additions,
  deletions,
  generated: isGenerated(path),
})

function commentEntry({ thread, messages }: ThreadView, viewer: string) {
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
    messages: messages.filter(message => !message.minimized).map(message => messageEntry(message, viewer)),
  }
}

function messageEntry({ actor, body }: ConvEvent, viewer: string) {
  const authorKind = authorKindOf(actor, viewer)
  const text = body ?? ''

  return {
    author: actor?.login ?? 'ghost',
    authorKind,
    body: authorKind === 'bot' ? text.slice(0, MAX_BOT_BODY) : text,
  }
}

function authorKindOf(actor: Actor | null, viewer: string): 'you' | 'bot' | 'person' {
  if (actor && sameLogin(actor.login, viewer)) return 'you'

  return actor?.kind === 'bot' ? 'bot' : 'person'
}

/** question.json. */
export function questionFile(subject: QuestionSubject): Record<string, string> {
  if (subject.kind === 'thread') return { 'question.json': json({ kind: 'thread', id: subject.threadKey }) }

  const { path, place } = subject.anchor
  const lines = sideLines(place)

  return {
    'question.json': json({
      kind: 'lines',
      path,
      at: lines?.side === 'old' ? 'base' : 'head',
      start: lines?.start ?? null,
      end: lines?.end ?? null,
    }),
  }
}
