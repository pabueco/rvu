import { FIND_OPTIONS, matchSpans, textMatcher, type MatchOptions } from '@core/views/textMatch'

// A match may span formatting but not blocks, so only these tags keep their text in the parent's block.
const INLINE_TAGS = new Set([
  'A',
  'ABBR',
  'B',
  'BDI',
  'CODE',
  'DEL',
  'EM',
  'G-EMOJI',
  'I',
  'INS',
  'KBD',
  'MARK',
  'S',
  'SAMP',
  'SMALL',
  'SPAN',
  'STRONG',
  'SUB',
  'SUP',
  'TIME',
  'U',
])

const SKIPPED_SELECTOR = [
  'input',
  'textarea',
  '[contenteditable]:not([contenteditable="false"])',
  'style',
  'script',
  '.sr-only',
  '[data-find-skip]',
  // `@pierre/diffs` markup from here on. Line numbers sit in the gutter.
  '[data-gutter]',
  // A split diff draws each unchanged line in both columns. The new file's copy counts, as in a unified diff.
  '[data-deletions] [data-line-type^="context"]',
].join(', ')

/** `@pierre/diffs` markup for a diff drawn in two columns. */
const SPLIT_DIFF_SELECTOR = '[data-diff-type="split"]'

/** Makes a match's text selectable, through the rule next to the highlight colors. */
const HIT_ATTRIBUTE = 'data-find-hit'

type Visible = (element: Element) => boolean

interface TextRun {
  nodes: Text[]
  block: Node
  /** The split diff the run is drawn in, comment cards in it included. */
  splitDiff: Element | null
}

interface Match {
  range: Range
  splitDiff: Element | null
}

// Older engines and jsdom lack checkVisibility; without it everything counts as visible.
const isVisible: Visible = element =>
  !('checkVisibility' in element) || element.checkVisibility({ visibilityProperty: true })

/** Whether `node` sits in a part of the page that find never searches. */
export function isSkipped(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement

  return Boolean(element?.closest(SKIPPED_SELECTOR))
}

function childrenInFlatTree(node: Node): Node[] {
  if (node instanceof HTMLSlotElement) {
    const assigned = node.assignedNodes({ flatten: true })
    return assigned.length ? assigned : [...node.childNodes]
  }

  if (node instanceof Element && node.shadowRoot) return [node.shadowRoot]

  return [...node.childNodes]
}

/**
 * Every node on screen under `node`, in DOM order, entering shadow roots and following slots.
 * Each comes with the split diff it's drawn in, which slotted comment cards inherit.
 */
function* flatTree(node: Node, splitDiff: Element | null = null): Generator<[Node, Element | null]> {
  if (node instanceof Element && node.matches(SKIPPED_SELECTOR)) return

  const enclosingSplitDiff = node instanceof Element && node.matches(SPLIT_DIFF_SELECTOR) ? node : splitDiff

  yield [node, enclosingSplitDiff]

  for (const child of childrenInFlatTree(node)) yield* flatTree(child, enclosingSplitDiff)
}

function blockOf(text: Text): Node {
  let element = text.parentElement

  while (element && INLINE_TAGS.has(element.tagName)) element = element.parentElement

  return element ?? text.getRootNode()
}

function textRuns(root: Node, visible: Visible): TextRun[] {
  const runs: TextRun[] = []

  for (const [node, splitDiff] of flatTree(root)) {
    if (!(node instanceof Text) || !node.data) continue
    if (node.parentElement && !visible(node.parentElement)) continue

    const block = blockOf(node)
    const last = runs.at(-1)

    if (last?.block === block) last.nodes.push(node)
    else runs.push({ nodes: [node], block, splitDiff })
  }

  return runs
}

function rangesInRun(run: TextRun, matcher: RegExp): Range[] {
  const starts: number[] = []
  let joined = ''

  for (const node of run.nodes) {
    starts.push(joined.length)
    joined += node.data
  }

  const ranges: Range[] = []

  // The node holding `offset`; an end offset on a node's edge belongs to that node, not the next.
  const locate = (offset: number, isEnd: boolean) => {
    const index = starts.findLastIndex(start => (isEnd ? start < offset : start <= offset))

    return { node: run.nodes[index]!, offset: offset - starts[index]! }
  }

  for (const span of matchSpans(joined, matcher)) {
    const start = locate(span.start, false)
    const end = locate(span.end, true)
    const range = document.createRange()

    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    ranges.push(range)
  }

  return ranges
}

function byPosition(stretch: Match[]): Match[] {
  const positioned = stretch.map(match => ({ match, rect: match.range.getBoundingClientRect() }))

  positioned.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)

  return positioned.map(({ match }) => match)
}

/**
 * Pierre draws a split diff as a column of old lines followed by a column of new ones, so
 * DOM order would step down one side and then the other. Its matches go by position instead,
 * each by its own, since a wrapped line beside a short one holds matches further down.
 */
function inScreenOrder(matches: Match[]): Range[] {
  const stretches: Match[][] = []

  for (const match of matches) {
    const last = stretches.at(-1)

    if (match.splitDiff && last?.[0]!.splitDiff === match.splitDiff) last.push(match)
    else stretches.push([match])
  }

  return stretches.flatMap(stretch => (stretch.length > 1 ? byPosition(stretch) : stretch)).map(({ range }) => range)
}

export function findRanges(
  root: Node,
  query: string,
  options: MatchOptions = FIND_OPTIONS,
  visible: Visible = isVisible,
): Range[] {
  const matcher = textMatcher(query, options)

  if (!matcher) return []

  const matches = textRuns(root, visible).flatMap(run =>
    rangesInRun(run, matcher).map(range => ({ range, splitDiff: run.splitDiff })),
  )

  return inScreenOrder(matches)
}

/** The innermost element around all of a match, even one spanning inline formatting. */
function elementHolding(range: Range): Element | null {
  const node = range.commonAncestorContainer

  return node instanceof Element ? node : node.parentElement
}

/**
 * Marks the element each match sits in, unmarking the ones whose matches are gone, and returns
 * the marked ones. WebKit paints a highlight only on text that can be selected: one in
 * `user-select: none` text, as most of the app is, is drawn on the nearest selectable text
 * instead, such as a branch name. The mark makes a match's text selectable while it's found.
 * That does nothing for text right in a `<button>`, so a button's text needs a `<span>` of its own.
 */
export function markHits(marked: Set<Element>, ranges: Range[]): Set<Element> {
  const holding = new Set(ranges.flatMap(range => elementHolding(range) ?? []))

  for (const element of marked) {
    if (!holding.has(element)) element.removeAttribute(HIT_ATTRIBUTE)
  }

  for (const element of holding) element.setAttribute(HIT_ATTRIBUTE, '')

  return holding
}

export function openShadowRoots(root: Node): ShadowRoot[] {
  return [...flatTree(root)].map(([node]) => node).filter(node => node instanceof ShadowRoot)
}

/**
 * Picks the match to keep current after the page changed. Ranges can't be compared with
 * `compareBoundaryPoints` because it throws across shadow boundaries.
 */
export function followingIndex(ranges: Range[], previous: { range: Range; index: number } | null): number {
  if (!ranges.length) return -1
  if (!previous) return 0

  const { range, index } = previous
  const sameStart = ranges.findIndex(
    candidate => candidate.startContainer === range.startContainer && candidate.startOffset === range.startOffset,
  )

  return sameStart === -1 ? Math.min(index, ranges.length - 1) : sameStart
}

/**
 * The selected text to search for, and where it starts. None for a collapsed selection, or for
 * one over several lines, which find never matches since a match doesn't cross blocks.
 */
export function selectionToFind(
  selection: Selection | null,
  shadowRoots: ShadowRoot[],
): { text: string; start: Range } | null {
  // Not `isCollapsed`: WebKit reports a selection in a shadow root as collapsed at its host.
  if (!selection?.rangeCount) return null

  const text = selection.toString().trim()
  if (!text || /[\r\n]/.test(text)) return null

  const start = document.createRange()
  const { startContainer, startOffset } = selectionStart(selection, shadowRoots)
  start.setStart(startContainer, startOffset)

  return { text, start }
}

/**
 * `getRangeAt` moves a selection inside a shadow root, such as in a diff's code, out to its
 * host. `getComposedRanges` keeps where it really is, in the roots it's given.
 */
function selectionStart(selection: Selection, shadowRoots: ShadowRoot[]): AbstractRange {
  // Older engines and jsdom lack it.
  const composed = 'getComposedRanges' in selection ? selection.getComposedRanges({ shadowRoots })[0] : undefined

  return composed ?? selection.getRangeAt(0)
}

/**
 * The first match starting at or after `start`, or `-1`. Only matches in `start`'s own tree
 * are compared, as `compareBoundaryPoints` throws across shadow boundaries.
 */
export function indexFrom(ranges: Range[], start: Range): number {
  const root = start.startContainer.getRootNode()

  return ranges.findIndex(
    range =>
      range.startContainer.getRootNode() === root && range.compareBoundaryPoints(Range.START_TO_START, start) >= 0,
  )
}

export function firstOnScreen(ranges: Range[], viewportHeight: number): number {
  if (!ranges.length) return -1

  const index = ranges.findIndex(range => {
    const { top, bottom, height } = range.getBoundingClientRect()

    return top >= 0 && bottom <= viewportHeight && height > 0
  })

  return Math.max(index, 0)
}
