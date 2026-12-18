// Pierre has no API for styling lines, so marks are CSS on its rendered rows, as `diffRows` describes them.
import type { DiffSide } from '@core/domain/types'
import { lineSelectors } from './diffRows'

type PierreSide = 'additions' | 'deletions'

export const pierreSide = (side: DiffSide): PierreSide => (side === 'new' ? 'additions' : 'deletions')

export interface LineMark {
  side: DiffSide
  start: number
  end: number
  tone: 'attention' | 'neutral'
}

const TONES: Record<LineMark['tone'], string> = {
  attention: 'var(--ui-primary)',
  neutral: 'var(--ui-text-dimmed)',
}

/** A slim bar at the left edge of the code, right of the line numbers, apart from Pierre's change bar left of them. */
export function markCss(marks: LineMark[]): string {
  return marks
    .map(({ side, start, end, tone }) => {
      const selectors = Array.from({ length: end - start + 1 }, (_, i) => lineSelectors(side, start + i)).flat()
      return `${selectors.join(',\n')} { box-shadow: inset 3px 0 0 ${TONES[tone]}; }`
    })
    .join('\n')
}
