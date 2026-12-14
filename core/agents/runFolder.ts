import { placeOf, sideLines } from '../domain/codeLocation'
import type { FileChange } from '../domain/prFiles'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { Actor, ConvEvent } from '../domain/types'
import { numberedDiff } from './diff'
import type { DismissReason, Finding } from './findings'

/** What git can't give the agent: line numbers on the diff, and the threads with rvu's ids. The prompt has the rest. */
export interface PrData {
  files: readonly FileChange[]
  threads: readonly ThreadView[]
  viewer: string
}

const MAX_BOT_BODY = 1500

const json = (value: unknown) => JSON.stringify(value, null, 2)

/** diff.txt and comments.json. */
export function prDataFiles(data: PrData): Record<string, string> {
  return {
    'diff.txt': numberedDiff(data.files),
    'comments.json': json(data.threads.map(thread => commentEntry(thread, data.viewer))),
  }
}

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
