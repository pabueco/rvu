import { placeOf, sideLines } from '../domain/codeLocation'
import { isGenerated, type FileChange } from '../domain/prFiles'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { Actor, ConvEvent, PullRequest } from '../domain/types'
import type { QuestionSubject } from './conversation'
import { numberedDiff } from './diff'
import type { DismissReason, Finding } from './findings'
import type { judgedThreads } from './review'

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
  if (subject.kind === 'finding') return { 'question.json': json({ kind: 'finding', key: subject.findingKey }) }
  if (subject.kind === 'part') {
    return { 'question.json': json({ kind: 'part', id: subject.partId, title: subject.title }) }
  }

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

const REASON_TEXT: Record<DismissReason, string> = {
  wrong: "it's wrong",
  'doesnt-matter': "it doesn't matter",
  'out-of-scope': 'out of scope',
}

function decisionEntry({ decision }: Finding) {
  if (decision?.kind === 'dismissed') {
    return {
      decision: 'dismissed',
      reason: decision.reason && REASON_TEXT[decision.reason],
      note: decision.note || null,
    }
  }

  return { decision: decision ? 'agreed' : 'to check', reason: null, note: null }
}

/** findings.json: each earlier finding with the developer's decision, and its regions as found, at their commit. */
export function findingsFile(findings: readonly Finding[]): Record<string, string> {
  return {
    'findings.json': json(
      findings.map(finding => ({
        key: finding.key,
        kind: finding.kind,
        title: finding.title,
        before: finding.before,
        now: finding.now,
        howToCheck: finding.howToCheck,
        ...decisionEntry(finding),
        foundAt: finding.found.at,
        regions: finding.regions.map(({ path, at, start, end, role, commit }) => ({
          path,
          at,
          start,
          end,
          role,
          commit,
        })),
      })),
    ),
  }
}

/** verdicts.json: the bot threads already checked and unchanged since. */
export const verdictsFile = (judged: ReturnType<typeof judgedThreads>): Record<string, string> => ({
  'verdicts.json': json(judged),
})
