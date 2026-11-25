// Pierre has no API for styling lines, so marks are CSS on its rendered rows. Each line's
// content cell carries `data-line` (its number on its own side) and `data-line-type`. A
// split diff puts the old side in `[data-deletions]` and the new side in `[data-additions]`.
// A unified one has a single `[data-unified]` column, where a removed row's `data-line` is
// its old number and any other row's is its new one, with an unchanged row's old number in
// `data-alt-line`.
import type { DiffSide } from '@core/domain/types'

export type PierreSide = 'additions' | 'deletions'

export const pierreSide = (side: DiffSide): PierreSide => (side === 'new' ? 'additions' : 'deletions')

export interface LineMark {
  side: DiffSide
  start: number
  end: number
  tone: 'attention' | 'neutral'
}

const TONES: Record<LineMark['tone'], string> = {
  attention: 'var(--ui-warning)',
  neutral: 'var(--ui-text-dimmed)',
}

const REMOVED = '[data-line-type="change-deletion"]'

function lineSelectors(side: DiffSide, line: number): string[] {
  const number = `[data-line="${line}"]`
  return side === 'new'
    ? [`[data-additions] ${number}`, `[data-unified] ${number}:not(${REMOVED})`]
    : [`[data-deletions] ${number}`, `[data-unified] ${number}${REMOVED}`, `[data-unified] [data-alt-line="${line}"]`]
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
