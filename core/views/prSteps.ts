import type { ProgressTone } from '../domain/prProgress'
import { checksLabel } from '../domain/prStatus'
import { describeReviewers, type ReviewerState } from '../domain/reviewers'
import type { CheckSummary, PullRequest } from '../domain/types'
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
  'approved' | 'changes' | 'feedback' | 'passed' | 'failing' | 'running' | 'waiting' | 'conflicts' | 'ready'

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

export interface Steps {
  review: Step
  checks: Step
  merge: Step
}

export type StepPr = Pick<StackPr, 'pr' | 'progress' | 'approval' | 'snagBelow'>

/** The verdicts that fill the review bar, in its order. Requested and dismissed are still to answer. */
const REVIEW_PARTS: [ReviewerState, StepTone][] = [
  ['changes_requested', 'changes'],
  ['commented', 'feedback'],
  ['approved', 'approved'],
]

const CHECK_PARTS: Record<CheckSummary['state'], StepPart> = {
  success: { tone: 'passed', share: 1 },
  failure: { tone: 'failing', share: 1 },
  cancelled: { tone: 'failing', share: 1 },
  pending: { tone: 'running', share: 0.5 },
  waiting: { tone: 'waiting', share: 1 },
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

function checksStep({ pr }: StepPr): Step {
  const checks = pr.signals?.checks
  if (!checks) return step([], 'No checks')
  return step([CHECK_PARTS[checks.state]], checksLabel(checks))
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
    shares(members, [
      ['changes', changes],
      ['approved', approved],
    ]),
    `${approved} of ${plural(members.length, 'PR')} approved${changesNote}`,
  )
}

function stackChecks(members: StepPr[]): Step {
  const state = (m: StepPr) => m.pr.signals?.checks?.state
  const failing = count(members, m => state(m) === 'failure' || state(m) === 'cancelled')
  const passing = count(members, m => state(m) === 'success')
  const parts = shares(members, [
    ['failing', failing],
    ['passed', passing],
  ])

  if (members.every(m => !state(m))) return step(parts, 'No checks')
  if (failing) return step(parts, `Checks failing on ${failing} of ${plural(members.length, 'PR')}`)
  if (passing === members.length) return step(parts, 'Checks pass on every PR')
  return step(parts, `Checks pass on ${passing} of ${plural(members.length, 'PR')}`)
}

function stackMerge(members: StepPr[]): Step {
  const clearHere = (m: StepPr) => !mergeSnag(m.pr) && m.pr.signals?.mergeable === 'mergeable'
  const conflicts = count(members, m => mergeSnag(m.pr) === 'conflicts')
  const waiting = count(members, m => clearHere(m) && !!m.snagBelow)
  const clear = count(members, m => clearHere(m) && !m.snagBelow)
  const parts = shares(members, [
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

/** Each tone's PRs as a part of the bar, leaving out a tone no PR has. */
function shares(members: StepPr[], counts: [StepTone, number, outlined?: boolean][]): StepPart[] {
  return counts
    .filter(([, n]) => n > 0)
    .map(([tone, n, outlined]) => ({ tone, share: n / members.length, ...(outlined && { outlined }) }))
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
