import type { ProgressTone } from '@core/domain/prProgress'
import type { StepTone } from '@core/views/prSteps'

/** A status label's classes. Only what the viewer can do something about right now takes a color. */
const PROGRESS_LABEL_CLASSES: Partial<Record<ProgressTone, string>> = {
  action: 'font-medium text-warning',
  ready: 'font-medium text-success',
}

/**
 * A stack's icon, colored like its least-advanced PR's glyph, so a stack says how far
 * along it is even with its PRs out of sight.
 */
const STACK_ICON_CLASSES: Record<ProgressTone, string> = {
  action: 'text-warning',
  ready: 'text-success',
  done: 'text-success',
  blocked: 'text-caution',
  draft: 'text-dimmed',
  waiting: 'text-muted',
}

export const progressLabelClass = (tone: ProgressTone | null | undefined) =>
  (tone && PROGRESS_LABEL_CLASSES[tone]) || 'text-muted'

export const stackIconClass = (tone: ProgressTone | null | undefined) =>
  tone ? STACK_ICON_CLASSES[tone] : 'text-muted'

/**
 * A status bar's part, as a text color the part fills or outlines with `currentColor`.
 * Green is done, red failing or in the way, orange blocked on someone, and grey stopped
 * without a result. Yellow is under way: feedback that is the author's move, or checks
 * still running, as on the PR page.
 */
const STEP_TONE_CLASSES: Record<StepTone, string> = {
  approved: 'text-success',
  passed: 'text-success',
  ready: 'text-success',
  changes: 'text-caution',
  waiting: 'text-caution',
  feedback: 'text-warning',
  failing: 'text-error',
  conflicts: 'text-error',
  running: 'text-warning',
  cancelled: 'text-muted',
}

export const stepToneClass = (tone: StepTone) => STEP_TONE_CLASSES[tone]
