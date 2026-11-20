import type { ProgressTone } from '@core/domain/prProgress'

/** A status label's classes. Only what the viewer can do something about right now takes a color. */
export const PROGRESS_LABEL_CLASSES: Partial<Record<ProgressTone, string>> = {
  action: 'font-medium text-warning',
  ready: 'font-medium text-success',
}
