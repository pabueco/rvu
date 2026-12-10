import type { ProgressTone } from '../domain/prProgress'
import { checkCounts } from '../domain/prStatus'
import { describeReviewers, type ReviewerState } from '../domain/reviewers'
import type { CheckKind, CheckSummary, PullRequest } from '../domain/types'
import { plural } from '../domain/words'
import type { StackPr } from './stacks'

/** What on the merge side stands in a PR's way. */
export type MergeSnag = 'conflicts' | 'draft'

/** The nearest PR down a PR's chain with a merge snag, and how many PRs down there have one. */
export interface SnagBelow {
  number: number
  snag: MergeSnag
  count: number
}

/** A PR's own merge snag. Conflicts win over being a draft. */
export function mergeSnag(pr: Pick<PullRequest, 'isDraft' | 'signals'>): MergeSnag | null {
  if (pr.signals?.mergeable === 'conflicting') return 'conflicts'
  if (pr.isDraft) return 'draft'
  return null
}

/** What a part of a bar means. The app turns it into a colour. */
export type StepTone =
  | 'approved'
  | 'changes'
  | 'feedback'
  | 'passed'
  | 'failing'
  | 'cancelled'
  | 'running'
  | 'waiting'
  | 'conflicts'
  | 'ready'

export interface StepPart {
  tone: StepTone
  /** Of the whole bar, above 0, at most 1. */
  share: number
  /** Drawn as an outline, not filled: clear itself, but held back by something else. */
  outlined?: boolean
}

/** How far a PR, or a stack's PRs, got with one step on the way to merging. */
export interface Step {
  /** Left to right. The track fills what they leave. */
  parts: StepPart[]
  tooltip: string
}

/** A line of the checks bar's tooltip: a count, the kind of check it counts, and that kind's tone in the bar. */
export interface CheckLine {
  /** Null for PRs without checks. */
  kind: CheckKind | null
  /** Null for what the bar leaves out, such as skipped checks. */
  tone: StepTone | null
  text: string
}

export interface ChecksStep extends Step {
  /** The tooltip, one count per line. Empty when there is nothing to count. */
  lines: CheckLine[]
}

export interface Steps {
  review: Step
  checks: ChecksStep
  merge: Step
}

export type StepPr = Pick<StackPr, 'pr' | 'progress' | 'approval' | 'snagBelow'>

/** The verdicts that fill the review bar, in its order. Requested and dismissed are still to answer. */
const REVIEW_PARTS: [ReviewerState, StepTone][] = [
  ['changes_requested', 'changes'],
  ['commented', 'feedback'],
  ['approved', 'approved'],
]

/** The tone of each kind of check in the checks bar. Skipped ones don't count. */
const CHECK_TONES: Record<CheckKind, StepTone | null> = {
  failed: 'failing',
  cancelled: 'cancelled',
  running: 'running',
  waiting: 'waiting',
  passed: 'passed',
  skipped: null,
}

/** A PR's review, checks and merge, as facts that look the same whoever looks. */
export function prSteps(pr: StepPr): Steps {
  return { review: reviewStep(pr), checks: checksStep(pr), merge: mergeStep(pr) }
}

function reviewStep({ progress }: StepPr): Step {
  const people = progress?.people ?? []
  if (!people.length) return step([], 'No reviewers yet')

  const parts = REVIEW_PARTS.flatMap(([state, tone]) => {
    const count = people.filter(r => r.state === state).length
    return count ? [{ tone, share: count / people.length }] : []
  })
  return step(parts, describeReviewers(people))
}

/**
 * The checks bar's parts, settled first, like the review bar: what failed, what was
 * stopped, what passed, then what is still to come. Skipped checks don't count.
 */
function checksStep({ pr }: StepPr): ChecksStep {
  const checks = pr.signals?.checks
  if (!checks) return NO_CHECKS

  const lines = checkCounts(checks).map(count => ({ ...count, tone: CHECK_TONES[count.kind] }))
  const waiting = checks.waiting ?? 0
  const counted = checks.failed + checks.cancelled + checks.passed + checks.pending + waiting
  // Every check skipped leaves nothing to count, and nothing in the way.
  if (!counted) return checksStepOf([{ tone: 'passed', share: 1 }], lines)

  const parts = shares(counted, [
    ['failing', checks.failed],
    ['cancelled', checks.cancelled],
    ['passed', checks.passed],
    ['running', checks.pending],
    ['waiting', waiting],
  ])
  return checksStepOf(parts, lines)
}

const NO_CHECKS: ChecksStep = { parts: [], tooltip: 'No checks', lines: [] }

/** A checks step whose tooltip says its lines. */
function checksStepOf(parts: StepPart[], lines: CheckLine[]): ChecksStep {
  return { parts, tooltip: lines.map(line => line.text).join('\n'), lines }
}

/** Only the merge side counts, here and below: review and checks have bars of their own. */
function mergeStep({ pr, snagBelow }: StepPr): Step {
  const snag = mergeSnag(pr)
  if (snag === 'conflicts') return step([{ tone: 'conflicts', share: 1 }], `Conflicts with ${pr.baseRef}`)
  if (snag === 'draft') return step([], 'Draft, so it can’t merge yet')
  if (pr.signals?.mergeable !== 'mergeable') return step([], 'Not checked for conflicts yet')
  if (snagBelow) return step([{ tone: 'ready', share: 1, outlined: true }], waitsFor(snagBelow))
  return step([{ tone: 'ready', share: 1 }], 'Nothing in the way of merging')
}

function waitsFor({ number, snag, count }: SnagBelow): string {
  const which = snag === 'conflicts' ? 'has conflicts' : 'is a draft'
  const more = count > 1 ? `, and ${count - 1} more` : ''
  return `Waits for #${number} below, which ${which}${more}`
}

/** A stack's steps: each bar filled by share of all its PRs, so it reads like its PRs added up. */
export function stackSteps(members: StepPr[]): Steps {
  return { review: stackReview(members), checks: stackChecks(members), merge: stackMerge(members) }
}

function stackReview(members: StepPr[]): Step {
  const changes = count(members, m => !!m.progress?.people.some(r => r.state === 'changes_requested'))
  const approved = count(members, m => m.approval !== null)
  const changesNote = changes ? `, changes requested on ${changes}` : ''
  return step(
    shares(members.length, [
      ['changes', changes],
      ['approved', approved],
    ]),
    `${approved} of ${plural(members.length, 'PR')} approved${changesNote}`,
  )
}

/** A stack's PRs by their checks' state, in the order of a PR's own checks bar. */
const STACK_CHECKS: { state: CheckSummary['state']; kind: CheckKind; tone: StepTone; what: string }[] = [
  { state: 'failure', kind: 'failed', tone: 'failing', what: 'failing' },
  { state: 'cancelled', kind: 'cancelled', tone: 'cancelled', what: 'cancelled' },
  { state: 'success', kind: 'passed', tone: 'passed', what: 'passing' },
  { state: 'pending', kind: 'running', tone: 'running', what: 'running' },
  { state: 'waiting', kind: 'waiting', tone: 'waiting', what: 'waiting' },
]

function stackChecks(members: StepPr[]): ChecksStep {
  const states = members.map(m => m.pr.signals?.checks?.state)
  if (states.every(state => !state)) return NO_CHECKS

  const counts = STACK_CHECKS.map(row => ({ ...row, n: states.filter(state => state === row.state).length }))
  const parts = shares(
    members.length,
    counts.map(({ tone, n }): [StepTone, number] => [tone, n]),
  )
  if (states.every(state => state === 'success')) {
    return checksStepOf(parts, [{ kind: 'passed', tone: 'passed', text: 'Checks pass on every PR' }])
  }

  const none = { kind: null, tone: null, what: 'without checks', n: states.filter(state => !state).length }
  // Only the first line says what is counted: "1 PR failing", then "2 running".
  const lines = [...counts, none]
    .filter(({ n }) => n > 0)
    .map(({ kind, tone, what, n }, i) => ({ kind, tone, text: `${i ? n : plural(n, 'PR')} ${what}` }))
  return checksStepOf(parts, lines)
}

function stackMerge(members: StepPr[]): Step {
  const clearHere = (m: StepPr) => !mergeSnag(m.pr) && m.pr.signals?.mergeable === 'mergeable'
  const conflicts = count(members, m => mergeSnag(m.pr) === 'conflicts')
  const waiting = count(members, m => clearHere(m) && !!m.snagBelow)
  const clear = count(members, m => clearHere(m) && !m.snagBelow)
  const parts = shares(members.length, [
    ['conflicts', conflicts],
    ['ready', waiting, true],
    ['ready', clear],
  ])

  if (clear === members.length) return step(parts, 'Nothing in the way on any PR')
  const sentences = [
    conflicts ? `${plural(conflicts, 'PR')} ${conflicts === 1 ? 'has' : 'have'} conflicts` : null,
    waiting ? `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for PRs below` : null,
    clear ? `${clear} clear` : null,
  ].filter(Boolean)
  return step(parts, sentences.join(' · ') || 'No PR is clear to merge yet')
}

function count(members: StepPr[], test: (m: StepPr) => boolean): number {
  return members.filter(test).length
}

/** Each tone's count as a part of the bar, a share of `total`, leaving out a tone with none. */
function shares(total: number, counts: [StepTone, number, outlined?: boolean][]): StepPart[] {
  return counts
    .filter(([, n]) => n > 0)
    .map(([tone, n, outlined]) => ({ tone, share: n / total, ...(outlined && { outlined }) }))
}

/** What the parts leave of a bar. Nothing when they fill it, however the shares round. */
export function trackLeft(parts: StepPart[]): number {
  const left = 1 - parts.reduce((sum, part) => sum + part.share, 0)
  return left > 1e-9 ? left : 0
}

function step(parts: StepPart[], tooltip: string): Step {
  return { parts, tooltip }
}

/**
 * The status sentence and glyph a row shows. The viewer's PR that is ready to merge
 * waits for the PRs below it, as they merge together. Only the row says so: `progress`
 * stays as it is, so turns, groups and chips don't change.
 */
export function rowStatus({
  progress,
  blockedBelow,
}: Pick<StackPr, 'progress' | 'blockedBelow'>): { label: string; tone: ProgressTone } | null {
  if (!progress) return null
  if (progress.tone !== 'ready' || !blockedBelow) return { label: progress.label, tone: progress.tone }

  const below = blockedBelow === 1 ? 'the PR below is' : `the ${blockedBelow} below are`
  return { label: `Ready once ${below}`, tone: 'done' }
}

/** The Threads column's tooltip, leaving out a count that is 0. */
export function threadsLabel(needsYou: number, unresolved: number): string {
  const parts = [needsYou ? `${needsYou} waiting on your reply` : null, unresolved ? `${unresolved} unresolved` : null]
  return parts.filter(Boolean).join(' · ')
}
