import { alignToSource, sourceBetween, type SourceRange } from '@core/documents/sourceText'

/** Words picked in a document: where they are in its source, and on the page. */
export interface PickedWords {
  source: SourceRange
  range: Range
}

/** Where in an element's text a range's end sits, or null when it's outside the element. */
function textIndexIn(element: Element, container: Node, offset: number): number | null {
  if (!element.contains(container)) return null

  const before = document.createRange()
  before.setStart(element, 0)
  before.setEnd(container, offset)
  return before.toString().length
}

/**
 * The source of a run's text between two indexes. Its ends take all the source there, so inline code picked whole
 * keeps its backticks, and a selection that only touches it takes none.
 */
function sourceInRun(run: HTMLElement, text: string, from: number, to: number): SourceRange {
  const start = Number(run.dataset.s)
  const end = Number(run.dataset.e)
  const source = text.slice(start, end)
  const { length } = run.textContent
  const inner = sourceBetween(alignToSource(run.textContent, source), source, from, to)

  const sourceAt = (index: number, inside: number) => {
    if (index === 0) return start
    if (index === length) return end
    return start + inside
  }
  return { start: sourceAt(from, inner.start), end: sourceAt(to, inner.end) }
}

/**
 * The source of what's selected in a rendered document, or null when none of its text is. `root` holds the document
 * as `renderDocument` gives it, whose runs know their offsets.
 */
export function selectionToSource(range: Range, root: Element, text: string): SourceRange | null {
  const runs = [...root.querySelectorAll<HTMLElement>('[data-s]')].filter(run => range.intersectsNode(run))
  const firstRun = runs[0]
  const lastRun = runs.at(-1)
  if (!firstRun || !lastRun) return null

  const from = textIndexIn(firstRun, range.startContainer, range.startOffset) ?? 0
  const to = textIndexIn(lastRun, range.endContainer, range.endOffset) ?? lastRun.textContent.length

  return {
    start: sourceInRun(firstRun, text, from, from).start,
    end: sourceInRun(lastRun, text, to, to).end,
  }
}
