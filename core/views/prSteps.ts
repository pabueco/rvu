import { APPROVAL_LABELS } from '../domain/approval'
import type { ProgressTone } from '../domain/prProgress'
import { checksLabel } from '../domain/prStatus'
import { describeReviewers, type ReviewerState } from '../domain/reviewers'
import type { CheckSummary } from '../domain/types'
import type { StackPr } from './stacks'

/** What a part of a bar means. The app turns it into a colour. */
export type StepTone =
  'approved' | 'changes' | 'feedback' | 'passed' | 'failing' | 'running' | 'waiting' | 'conflicts' | 'ready'

export interface StepPart {
  tone: StepTone
  /** Of the whole bar, above 0, at most 1. */
  share: number
}

/** How far a PR, or a stack's PRs, got with one step on the way to merging. */
export interface Step {
  /** Left to right. The track fills what they leave. */
  parts: StepPart[]
  /** Drawn as an outline, not filled: reached, but not usable yet. */
  outlined: boolean
  tooltip: string
}

export interface Steps {
  review: Step
  checks: Step
  merge: Step
}

export type StepPr = Pick<StackPr, 'pr' | 'progress' | 'approval' | 'blockedBelow'>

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

function mergeStep({ pr, approval, blockedBelow }: StepPr): Step {
  if (pr.signals?.mergeable === 'conflicting') {
    return step([{ tone: 'conflicts', share: 1 }], `Conflicts with ${pr.baseRef}`)
  }
  if (approval === 'ready') {
    if (!blockedBelow) return step([{ tone: 'ready', share: 1 }], APPROVAL_LABELS.ready)
    const below = blockedBelow === 1 ? 'the PR below it is' : `the ${blockedBelow} below it are`
    return { ...step([{ tone: 'ready', share: 1 }], `Can merge once ${below} ready`), outlined: true }
  }
  return step([], approval ? APPROVAL_LABELS[approval] : 'Not approved yet')
}

function step(parts: StepPart[], tooltip: string): Step {
  return { parts, outlined: false, tooltip }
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
