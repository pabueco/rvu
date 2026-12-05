// Catch up's steps: what waits on the viewer, the comments whose code changed, the other changed files, and how it ends.
import type { FileChange } from '../domain/prFiles'
import type { PrPush } from '../domain/prPushes'
import type { StartingPointChoice } from '../domain/startingPoint'
import { sameLogin } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import { plural } from '../domain/words'
import { sinceWhen } from './filesSince'
import { otherFiles, shortPlace, whoSpoke, type ChangesState } from './summaryCard'

export type CatchUpGroup = 'waiting' | 'code' | 'files' | 'then'
export type ThreadOutcome = 'resolved' | 'done' | 'replied'

/** What identifies a step across recomputing: `thread:<threadKey>`, `file:<path>`, `review` or `handoff`. */
export interface StepId {
  key: string
  group: CatchUpGroup
}

export type CatchUpStep =
  | { kind: 'thread'; key: string; group: 'waiting' | 'code'; threadKey: string; outcome: ThreadOutcome | null }
  | { kind: 'file'; key: string; group: 'files'; path: string; seen: boolean }
  | { kind: 'review'; key: 'review'; group: 'then'; reviewed: boolean }
  | { kind: 'handoff'; key: 'handoff'; group: 'then' }

type ThreadStep = Extract<CatchUpStep, { kind: 'thread' }>
type FileStep = Extract<CatchUpStep, { kind: 'file' }>

export interface CatchUpInput {
  viewer: string
  /** Someone else's open PR ends on the review, the viewer's own on handing back, and a closed one on neither. */
  end: 'review' | 'handoff' | null
  /** The viewer's latest review (`latestReview`) is on today's head. */
  reviewedHead: boolean
  /** The PR's Needs you section, in list order. */
  waiting: ThreadView[]
  /** `currentCountedThreads`: open code threads the viewer is part of. */
  counted: ThreadView[]
  /** Every thread of the PR, which steps kept from earlier are looked up in. */
  threads: ThreadView[]
  /** Null on All changes. `gone` counts as All changes, as on the card. */
  changes: ChangesState | null
  /** The PR's changed paths on GitHub, in the Files tab's order. Null while they load. Only All changes lists them all. */
  paths: string[] | null
  seenPaths: ReadonlySet<string>
  /** The steps listed earlier this session, in order. */
  kept: readonly StepId[]
}

const GROUPS: CatchUpGroup[] = ['waiting', 'code', 'files', 'then']
const THREAD = 'thread:'
const FILE = 'file:'

/**
 * The steps, group by group: the ones listed earlier first, so answering a step checks it instead of
 * dropping it, then the ones that qualify now.
 */
export function catchUpSteps(raw: CatchUpInput): CatchUpStep[] {
  // A starting head that's gone has already fallen back to All changes, which compares nothing.
  const input = raw.changes?.kind === 'gone' ? { ...raw, changes: null } : raw
  const qualifying = qualifyingSteps(input)
  const keptKeys = new Set(input.kept.map(id => id.key))

  const listed = GROUPS.flatMap(group => [
    ...input.kept.filter(id => id.group === group),
    ...qualifying.filter(id => id.group === group && !keptKeys.has(id.key)),
  ])

  // A step stays open while its thread qualifies for either thread group: an author answering a code step makes
  // it wait on the viewer, and code is judged before waiting threads leave it. Until the comparison is in, which
  // code changed isn't known, so no step can tell it was answered.
  const compared = input.changes === null || input.changes.kind === 'ready'
  const qualifyingThreads = new Set([...input.waiting, ...codeThreads(input)].map(view => view.thread.key))
  const views = new Map(input.threads.map(view => [view.thread.key, view]))

  return listed.flatMap(id => {
    switch (id.group) {
      case 'waiting':
      case 'code': {
        const threadKey = id.key.slice(THREAD.length)
        const view = views.get(threadKey)
        if (!view) return []

        const outcome = outcomeOf(view, !compared || qualifyingThreads.has(threadKey))
        return [{ kind: 'thread', key: id.key, group: id.group, threadKey, outcome }]
      }
      case 'files': {
        const path = id.key.slice(FILE.length)
        return [{ kind: 'file', key: id.key, group: 'files', path, seen: input.seenPaths.has(path) }]
      }
      case 'then':
        return [endStep(id.key, input.reviewedHead)]
    }
  })
}

function qualifyingSteps(input: CatchUpInput): StepId[] {
  const waitingKeys = new Set(input.waiting.map(view => view.thread.key))
  const code = codeThreads(input).filter(view => !waitingKeys.has(view.thread.key))
  const threadIds = (views: ThreadView[], group: CatchUpGroup) =>
    views.map(view => ({ key: `${THREAD}${view.thread.key}`, group }))

  return [
    ...threadIds(input.waiting, 'waiting'),
    ...threadIds(code, 'code'),
    ...filePaths(input).map(path => ({ key: `${FILE}${path}`, group: 'files' as const })),
    ...(input.end ? [{ key: input.end, group: 'then' as const }] : []),
  ]
}

function codeThreads({ changes, counted, viewer }: CatchUpInput): ThreadView[] {
  // Where the viewer spoke last, the comment waits on someone else, so there's nothing for them to do.
  if (changes === null) return counted.filter(view => !sameLogin(view.lastMessage?.actor?.login, viewer))
  if (changes.kind !== 'ready') return []

  const changedKeys = new Set(changes.changes.threads)
  return counted.filter(view => changedKeys.has(view.thread.key))
}

/**
 * On a comparison, the card's other files, less the files of the comment steps kept from earlier. An answered
 * comment leaves the changed threads (latest-message rule), so the kept step is all that remembers its file.
 * All changes lists every path.
 */
function filePaths(input: CatchUpInput): string[] {
  const { changes, counted, paths } = input
  if (changes === null) return paths ?? []
  if (changes.kind !== 'ready') return []

  const covered = keptThreadPaths(input)
  return otherFiles(counted, changes.changes).filter(path => !covered.has(path))
}

function keptThreadPaths({ threads, kept }: CatchUpInput): Set<string> {
  const paths = new Map(threads.map(view => [`${THREAD}${view.thread.key}`, view.thread.path]))
  const keptThreads = kept.filter(id => id.group === 'waiting' || id.group === 'code')

  return new Set(keptThreads.flatMap(id => paths.get(id.key) ?? []))
}

/** A step that no longer qualifies stays listed, which is how a reply shows: it took the thread out of both groups. */
function outcomeOf(view: ThreadView, qualifies: boolean): ThreadOutcome | null {
  if (view.state === 'resolved' || view.state === 'done') return view.state
  if (view.inReview || !qualifies) return 'replied'

  return null
}

function endStep(key: string, reviewedHead: boolean): CatchUpStep {
  if (key === 'handoff') return { kind: 'handoff', key: 'handoff', group: 'then' }

  return { kind: 'review', key: 'review', group: 'then', reviewed: reviewedHead }
}

export function isChecked(step: CatchUpStep): boolean {
  switch (step.kind) {
    case 'thread':
      return step.outcome !== null
    case 'file':
      return step.seen
    case 'review':
      return step.reviewed
    case 'handoff':
      // Copying for an agent leaves nothing behind to tell it was done.
      return false
  }
}

/** Catch up · N: unchecked steps, the last one ("then") left out. */
export function uncheckedCount(steps: CatchUpStep[]): number {
  return steps.filter(step => step.group !== 'then' && !isChecked(step)).length
}

export type StepStatus = 'checked' | 'read' | 'todo'

export function stepStatus(step: CatchUpStep, visited: ReadonlySet<string>): StepStatus {
  if (isChecked(step)) return 'checked'

  return visited.has(step.key) ? 'read' : 'todo'
}

export function groupLabel(
  group: CatchUpGroup,
  choice: StartingPointChoice,
  pushes: PrPush[],
  hasCode: boolean,
): string {
  const allChanges = choice.kind === 'all'

  switch (group) {
    case 'waiting':
      return 'Waiting on you'
    case 'code':
      return allChanges ? 'Open comments' : `Code changed ${sinceWhen(choice, pushes)}`
    case 'files': {
      if (allChanges) return 'Files'

      const files = hasCode ? 'Other files' : 'Files'
      return `${files} changed ${sinceWhen(choice, pushes)}`
    }
    case 'then':
      return 'Then'
  }
}

export interface StepRow {
  title: string
  mono: boolean
  note: string
}

interface StepContext {
  view: ThreadView | null
  file: FileChange | null
  viewer: string
  status: StepStatus
  /**
   * On All changes, which a gone comparison falls back to, the code group is open comments, not changed code,
   * and a file's diff is the whole PR's.
   */
  allChanges: boolean
}

export function stepRow(step: CatchUpStep, context: StepContext): StepRow {
  switch (step.kind) {
    case 'thread':
      return { ...threadTitle(context.view), note: threadNote(step, context) }
    case 'file':
      return { title: step.path, mono: true, note: fileNote(step, context) }
    case 'review': {
      const note = step.reviewed ? 'Reviewed' : 'Approve, comment or request changes'
      return { title: 'Your review', mono: false, note }
    }
    case 'handoff':
      return { title: 'Hand back to the agent', mono: false, note: 'Copy what’s still open for an agent' }
  }
}

function threadTitle(view: ThreadView | null): Omit<StepRow, 'note'> {
  const place = view && shortPlace(view)
  if (place) return { title: place, mono: true }

  if (view?.thread.kind === 'review_summary') {
    const author = view.review?.actor?.login ?? 'Someone'
    return { title: `${author}’s review`, mono: false }
  }

  return { title: 'Conversation', mono: false }
}

const OUTCOME_NOTES: Record<ThreadOutcome, string> = { resolved: 'Resolved', done: 'Done', replied: 'Replied' }

function threadNote(step: ThreadStep, { view, viewer, status, allChanges }: StepContext): string {
  if (step.outcome) return OUTCOME_NOTES[step.outcome]
  if (status === 'read') return 'Read · still open'
  if (step.group === 'code' && !allChanges) return 'Code changed'

  // The title is already the place, so the note says only who spoke.
  return view ? whoSpoke(view, viewer) : ''
}

function fileNote(step: FileStep, { file, status, allChanges }: StepContext): string {
  if (step.seen) return 'Seen'
  if (status === 'read') return 'Read · not marked seen'

  // The counts are the whole PR's, which only All changes' diff shows: since a starting point, it's less.
  return file && allChanges ? `+${file.additions} −${file.deletions}` : ''
}

/** The review step's line about the round, which isn't posted. */
export function roundSummary(steps: CatchUpStep[]): string {
  const threads = steps.filter(step => step.kind === 'thread')
  const files = steps.filter(step => step.kind === 'file')
  if (threads.length === 0 && files.length === 0) return 'Nothing to go through'

  const count = (outcome: ThreadOutcome | null) => threads.filter(step => step.outcome === outcome).length
  const tallies: Array<[number, string]> = [
    [count('resolved'), 'resolved'],
    [count('done'), 'done'],
    [count('replied'), 'replied'],
    [count(null), 'still open'],
  ]
  const parts = tallies.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`)

  if (files.length > 0) {
    const seen = files.filter(step => step.seen).length
    parts.push(`${seen} of ${plural(files.length, 'file')} seen`)
  }

  return parts.join(' · ')
}
