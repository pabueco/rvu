import type { ProgressTone } from '@core/domain/prProgress'

/** A status label's classes. Only what the viewer can do something about right now takes a color. */
export const PROGRESS_LABEL_CLASSES: Partial<Record<ProgressTone, string>> = {
  action: 'font-medium text-warning',
  ready: 'font-medium text-success',
}

/**
 * A stack's icon, colored like its least-advanced PR's glyph, so a stack says how far
 * along it is even with its PRs out of sight.
 */
export const STACK_ICON_CLASSES: Record<ProgressTone, string> = {
  action: 'text-warning',
  ready: 'text-success',
  done: 'text-success',
  blocked: 'text-caution',
  draft: 'text-dimmed',
  waiting: 'text-muted',
}
