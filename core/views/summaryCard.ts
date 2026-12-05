// What the summary card says: its lines and counts, the Catch up count, and the text Copy for agent copies.
import { lineSpan, pathWithLines } from '../domain/codeLocation'
import type { PrPush } from '../domain/prPushes'
import type { DirectRequest } from '../domain/roles'
import type { StartingPoint, StartingPointChoice } from '../domain/startingPoint'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { PullRequest } from '../domain/types'
import { plural } from '../domain/words'
import type { ChangesSince, ChangesSinceResult } from './changesSince'
import { UNKNOWN_PARENT } from './threadChanges'

/** How many pushes the From a push menu lists. */
export const MENU_PUSHES = 10

export type ChangesState = { kind: 'loading' } | ChangesSinceResult

export interface SummaryCardInput {
  pr: PullRequest
  viewer: string
  own: boolean
  /** The PR's Needs you section, as the thread list groups it. */
  waiting: ThreadView[]
  counted: ThreadView[]
  /** The main thread's review request, when it asks the viewer again. */
  askedAgain: DirectRequest | null
  /** GONE_NOTE when the starting point fell back to All changes, else null. */
  note: string | null
  /** PR files marked seen at their current content (`seenState(...) === 'seen'`). */
  seenPaths: ReadonlySet<string>
  point: StartingPoint
  /** Null on All changes, which compares nothing. */
  changes: ChangesState | null
}

export interface SummaryCard {
  why: { text: string; at: string } | null
  waiting: string | null
  rows: Array<{ kind: 'code' | 'files' | 'size'; text: string }>
  /** In place of rows: comparing, a failed or unreliable compare, or nothing new. */
  status: { kind: 'loading' | 'failed' | 'nothing'; text: string } | null
  /** One quiet line under the rows: why the card shows all changes. */
  note: string | null
  restacked: string | null
  /** Whether Catch up and Copy for agent show: not on Nothing new with nothing waiting (spec §3). */
  actions: boolean
  /** Catch up's unchecked steps: waiting threads, changed threads not among them, and changed files not marked seen at their current content. */
  catchUp: number
  /** Own PR only: open comments whose code didn't change, for Copy for agent. */
  forAgent: ThreadView[]
}

type Row = SummaryCard['rows'][number]

const NOTHING_NEW = 'Nothing new'

export function summaryCard(raw: SummaryCardInput): SummaryCard {
  // A starting head that's gone has already fallen back to All changes, which compares nothing.
  const input = raw.changes?.kind === 'gone' ? { ...raw, changes: null } : raw
  const compared = input.changes
  const ready = compared?.kind === 'ready' ? compared.changes : null

  const rows = compared === null ? sizeRows(input) : ready ? changeRows(input, ready) : []
  const waitingKeys = new Set(input.waiting.map(view => view.thread.key))

  const why = whyLine(input)
  const waiting = waitingLine(input)
  const status = statusOf(compared, rows)
  // Nothing new and nothing waiting: the starting point and "Nothing new" say it all.
  const actions = status?.kind !== 'nothing' || Boolean(why || waiting)

  return {
    why,
    waiting,
    rows,
    status,
    note: input.note,
    restacked: ready && actions ? restackLine(ready, input.pr) : null,
    actions,
    catchUp: input.waiting.length + otherSteps(input, ready, waitingKeys),
    forAgent: input.own ? forAgentThreads(input.counted, compared) : [],
  }
}

function whyLine({ own, askedAgain }: SummaryCardInput): SummaryCard['why'] {
  if (own || !askedAgain?.again) return null

  const text = askedAgain.by ? `${askedAgain.by} asked you to review again` : 'You were asked to review again'
  return { text, at: askedAgain.at }
}

function waitingLine({ waiting, viewer }: SummaryCardInput): string | null {
  const [only, ...rest] = waiting
  if (!only) return null
  if (rest.length === 0) return waitingThread(only, viewer)

  const authors = new Set(waiting.flatMap(view => view.lastFromOthers?.actor?.login ?? []))
  const count = plural(waiting.length, 'new comment')
  return authors.size > 0 ? `${count} · ${[...authors].join(', ')}` : count
}

/** The line naming a waiting thread: "jonas replied on limit.ts:4", "jonas reviewed". */
export function waitingThread(view: ThreadView, viewer: string): string {
  const author = view.lastFromOthers?.actor?.login ?? 'Someone'
  if (view.thread.kind === 'review_summary') return `${author} reviewed`

  const replied = view.messages.some(message => sameLogin(message.actor?.login, viewer))
  const verb = replied ? 'replied' : 'commented'
  const place = placeOf(view)
  return place ? `${author} ${verb} on ${place}` : `${author} ${verb}`
}

/** The file's last path segment with its lines, which says enough once the thread is open. */
export function placeOf({ thread }: ThreadView): string | null {
  if (!thread.path) return null

  const name = thread.path.split('/').at(-1) ?? thread.path
  return pathWithLines(name, lineSpan(thread.lineRange))
}

function sizeRows({ pr, counted }: SummaryCardInput): Row[] {
  const files = pr.stats?.changedFiles ?? 0
  if (files === 0 && counted.length === 0) return []

  const text = `${plural(files, 'file')} · ${plural(counted.length, 'open comment')}`
  return [{ kind: 'size', text }]
}

function changeRows(input: SummaryCardInput, changes: ChangesSince): Row[] {
  const rows: Row[] = []

  if (changes.threads.length > 0) rows.push({ kind: 'code', text: codeText(changes.threads.length, input.own) })

  const files = otherFiles(input.counted, changes)
  if (files.length > 0) {
    const noun = changes.threads.length > 0 ? 'other file' : 'file'
    rows.push({ kind: 'files', text: `${plural(files.length, noun)} changed` })
  }

  return rows
}

function codeText(changed: number, own: boolean): string {
  return own ? `Code changed under ${plural(changed, 'comment')}` : `Code changed under ${changed} of your comments`
}

/** The changed files the comment steps don't already cover. */
export function otherFiles(counted: ThreadView[], changes: ChangesSince): string[] {
  const changedKeys = new Set(changes.threads)
  const covered = new Set(counted.filter(view => changedKeys.has(view.thread.key)).map(view => view.thread.path))

  return changes.files.filter(path => !covered.has(path))
}

function statusOf(compared: ChangesState | null, rows: Row[]): SummaryCard['status'] {
  if (compared?.kind === 'loading') return { kind: 'loading', text: 'Comparing…' }
  if (compared?.kind === 'failed') return { kind: 'failed', text: `Couldn’t compare: ${compared.reason}` }
  if (compared?.kind === 'unknown_parent') return { kind: 'failed', text: UNKNOWN_PARENT }

  return rows.length === 0 ? { kind: 'nothing', text: NOTHING_NEW } : null
}

function restackLine(changes: ChangesSince, pr: PullRequest): string | null {
  const restacked = changes.pushes.filter(entry => entry.restacked).length
  if (restacked === 0) return null

  return `${plural(restacked, 'push', 'pushes')} only restacked onto ${pr.baseRef}, left out`
}

/** Catch up's steps beyond the waiting threads: comments they don't cover, and files not marked seen. */
function otherSteps(input: SummaryCardInput, ready: ChangesSince | null, waitingKeys: Set<string>): number {
  if (!ready) return allChangesSteps(input, waitingKeys)

  const comments = ready.threads.filter(key => !waitingKeys.has(key)).length
  const files = otherFiles(input.counted, ready).filter(path => !input.seenPaths.has(path)).length
  return comments + files
}

/** The PR's stats count its files without naming them, so the seen ones are subtracted. */
function allChangesSteps({ pr, counted, seenPaths, changes }: SummaryCardInput, waitingKeys: Set<string>): number {
  // Still comparing or failed: only what's waiting on the viewer is known.
  if (changes) return 0

  const comments = counted.filter(view => !waitingKeys.has(view.thread.key)).length
  const files = Math.max(0, (pr.stats?.changedFiles ?? 0) - seenPaths.size)
  return comments + files
}

/** Own PR: the open comments whose code didn't change, for Copy for agent. Empty while comparing or after a failure. */
export function forAgentThreads(counted: ThreadView[], changes: ChangesState | null): ThreadView[] {
  // A gone starting head has fallen back to All changes, where no comment's code changed.
  if (changes === null || changes.kind === 'gone') return counted
  if (changes.kind !== 'ready') return []

  const changedKeys = new Set(changes.changes.threads)
  return counted.filter(view => !changedKeys.has(view.thread.key))
}

/** Who pushed, for a push the PR's pushes still list. */
export const pushActorOf = (key: string, pushes: PrPush[]) => pushes.find(push => push.key === key)?.actor

export function pointLabel(choice: StartingPointChoice, pushes: PrPush[]): string {
  switch (choice.kind) {
    case 'all':
      return 'All changes'
    case 'review':
      return 'Since your review'
    case 'looked':
      return 'Since you looked'
    case 'push': {
      const actor = pushActorOf(choice.key, pushes)
      return actor ? `From ${actor}’s push` : 'From a push'
    }
  }
}

/** What a push did, for the From a push menu. Undefined while it loads. */
export function pushDescription(
  result: ChangesSinceResult | undefined,
  pr: PullRequest,
  own: boolean,
  counted: ThreadView[],
): string | undefined {
  if (!result) return undefined
  if (result.kind === 'unknown_parent') return 'Can’t tell: GitHub is missing the parent’s push'
  if (result.kind !== 'ready') return 'Couldn’t compare'

  const { changes } = result
  if (changes.pushes.length > 0 && changes.pushes.every(entry => entry.restacked)) {
    return `Restacked onto ${pr.baseRef} · no changes of its own`
  }

  const threads = changes.threads.length
  const parts: string[] = []
  if (threads > 0) parts.push(`changed code under ${own ? plural(threads, 'comment') : `${threads} of your comments`}`)
  const files = otherFiles(counted, changes).length
  if (files > 0) parts.push(plural(files, threads > 0 ? 'other file' : 'file'))

  return parts.length > 0 ? parts.join(' · ') : NOTHING_NEW
}

type PushMenuEntry = { kind: 'push'; push: PrPush; label: string } | { kind: 'restacks'; count: number; text: string }

/**
 * The From a push entries, newest first, numbered past restacks; runs of restacks fold into one line.
 * `changes` is keyed by the push each result starts at, and `base` is the branch the PR targets.
 */
export function pushMenuEntries(
  pushes: PrPush[],
  changes: ReadonlyMap<string, ChangesSinceResult>,
  base: string,
): PushMenuEntry[] {
  const listed = pushes
    .filter(push => push.before !== null)
    .reverse()
    .slice(0, MENU_PUSHES)
  const entries: PushMenuEntry[] = []
  let steps = 0

  for (const push of listed) {
    if (!onlyRestacked(push, changes.get(push.key))) {
      steps += 1
      entries.push({ kind: 'push', push, label: stepLabel(steps) })
      continue
    }

    const previous = entries.at(-1)
    if (previous?.kind === 'restacks') {
      entries[entries.length - 1] = restacksEntry(previous.count + 1, base)
    } else {
      entries.push(restacksEntry(1, base))
    }
  }

  return entries
}

const stepLabel = (steps: number) => (steps === 1 ? 'Last push' : `Last ${steps} pushes`)

function onlyRestacked(push: PrPush, result: ChangesSinceResult | undefined): boolean {
  if (result?.kind !== 'ready') return false

  return result.changes.pushes.find(entry => entry.push.key === push.key)?.restacked ?? false
}

function restacksEntry(count: number, base: string): PushMenuEntry {
  const text =
    count === 1
      ? `Restacked onto ${base} · no changes of its own`
      : `Restacked ${count} times onto ${base} · no changes of their own`
  return { kind: 'restacks', count, text }
}
