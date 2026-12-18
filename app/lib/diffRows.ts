// How `@pierre/diffs` draws a diff, in its shadow root. Each line's content cell carries
// `data-line` (its number on its own side) and `data-line-type`. A split diff puts the old
// side in `[data-deletions]` and the new side in `[data-additions]`. A unified one has a
// single `[data-unified]` column, where a removed row's `data-line` is its old number and any
// other row's is its new one, with an unchanged row's old number in `data-alt-line`.
//
// Hidden lines sit behind a `[data-separator]`, whose `[data-expand-button]` carries
// `data-expand-up` for lines under the hunk above, `data-expand-down` for lines over the hunk
// below, `data-expand-both` for a small gap at once, or `data-expand-all-button`. Pressing the
// `[data-unmodified-lines]` count shows lines on both sides.
import type { SideLine } from '@core/domain/codeLocation'
import type { DiffSide } from '@core/domain/types'

/** A line as drawn, with its number on its own side. */
interface DrawnLine extends SideLine {
  element: HTMLElement
}

const REMOVED = '[data-line-type="change-deletion"]'

export function lineSelectors(side: DiffSide, line: number): string[] {
  const number = `[data-line="${line}"]`
  return side === 'new'
    ? [`[data-additions] ${number}`, `[data-unified] ${number}:not(${REMOVED})`]
    : [`[data-deletions] ${number}`, `[data-unified] ${number}${REMOVED}`, `[data-unified] [data-alt-line="${line}"]`]
}

function sideOf(element: HTMLElement): DiffSide {
  if (element.closest('[data-deletions]')) return 'old'
  if (element.closest('[data-additions]')) return 'new'
  return element.matches(REMOVED) ? 'old' : 'new'
}

/** Every line drawn under `root`, in the order of the page. */
export function drawnLines(root: ParentNode): DrawnLine[] {
  return [...root.querySelectorAll<HTMLElement>('[data-line]')].map(element => ({
    side: sideOf(element),
    line: Number(element.dataset.line),
    element,
  }))
}

function distanceTo(element: Element, y: number): number {
  const { top, bottom } = element.getBoundingClientRect()
  if (y < top) return top - y
  return y > bottom ? y - bottom : 0
}

/** The line at the height `y` on screen, or the nearest one to it. */
export function closestLine(lines: DrawnLine[], y: number): DrawnLine | null {
  let closest: DrawnLine | null = null
  let closestDistance = Infinity

  for (const line of lines) {
    const distance = distanceTo(line.element, y)
    if (distance < closestDistance) {
      closest = line
      closestDistance = distance
    }
  }

  return closest
}

/** The row of a line, found again after the diff was drawn anew. */
export function findLine(root: ParentNode, at: SideLine): HTMLElement | null {
  return root.querySelector<HTMLElement>(lineSelectors(at.side, at.line).join(', '))
}

const EXPANDER = '[data-expand-button], [data-unmodified-lines]'

/** What shows hidden lines, among the elements a press went through. */
export function expanderIn(path: EventTarget[]): Element | null {
  return path.find((target): target is Element => target instanceof Element && target.matches(EXPANDER)) ?? null
}

/**
 * The first line of the hunk below a separator, for a button that shows lines over that hunk,
 * or the whole gap. None for lines under the hunk above, which grow away from it already, and
 * after the last hunk.
 */
export function lineBelowExpander(button: Element, { wholeGap = false } = {}): DrawnLine | null {
  const separator = button.closest('[data-separator]')
  const root = button.getRootNode()
  if (!separator || !(root instanceof ShadowRoot)) return null
  if (button.hasAttribute('data-expand-up') && !wholeGap) return null

  const separatorBottom = separator.getBoundingClientRect().bottom
  const below = drawnLines(root).filter(({ element }) => element.getBoundingClientRect().top >= separatorBottom)

  return closestLine(below, separatorBottom)
}

/**
 * How far to scroll the pane to put a held line back after it moved from `heldTop` to `rowTop`.
 * The shown lines start where the held line was, so it never scrolls them above the pane's top.
 */
export function holdingScroll({ heldTop, rowTop, paneTop }: { heldTop: number; rowTop: number; paneTop: number }) {
  return Math.min(rowTop - heldTop, Math.max(0, heldTop - paneTop))
}

/**
 * The new file's line at the middle of a pane showing a file's diff, which an editor opened
 * there would center. Comment cards' diffs sit outside the file's diff or inside it, after it in the page.
 */
export function lineInMiddle(pane: Element): number | null {
  const root = pane.querySelector('[data-file-diff] diffs-container')?.shadowRoot
  if (!root) return null

  const middle = pane.getBoundingClientRect().top + pane.clientHeight / 2
  const newLines = drawnLines(root).filter(line => line.side === 'new')
  return closestLine(newLines, middle)?.line ?? null
}
