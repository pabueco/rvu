// A match may span formatting but not blocks, so only these tags keep their text in the parent's block.
const INLINE_TAGS = new Set(['A', 'ABBR', 'B', 'BDI', 'CODE', 'DEL', 'EM', 'G-EMOJI', 'I', 'INS', 'KBD', 'MARK', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U'])

const SKIPPED_SELECTOR = [
  'input',
  'textarea',
  '[contenteditable]:not([contenteditable="false"])',
  'style',
  'script',
  '.sr-only',
  '[data-find-skip]',
  '[data-gutter]',
  // A split diff draws each unchanged line in both columns. The new file's copy counts, as in a unified diff.
  '[data-deletions] [data-line-type^="context"]',
].join(', ')

const SPLIT_DIFF_SELECTOR = '[data-diff-type="split"]'

type Visible = (element: Element) => boolean

interface TextRun {
  nodes: Text[]
  block: Node
  /** The split diff the run is drawn in, comment cards in it included. */
  splitDiff: Element | null
}

interface RunMatches {
  run: TextRun
  ranges: Range[]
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

function rangesInRun(run: TextRun, needle: string): Range[] {
  const starts: number[] = []
  let joined = ''

  for (const node of run.nodes) {
    starts.push(joined.length)
    joined += node.data
  }

  const haystack = joined.toLowerCase()
  const ranges: Range[] = []

  // The node holding `offset`; an end offset on a node's edge belongs to that node, not the next.
  const locate = (offset: number, isEnd: boolean) => {
    const index = starts.findLastIndex(start => (isEnd ? start < offset : start <= offset))

    return { node: run.nodes[index]!, offset: offset - starts[index]! }
  }

  for (let hit = haystack.indexOf(needle); hit !== -1; hit = haystack.indexOf(needle, hit + needle.length)) {
    const start = locate(hit, false)
    const end = locate(hit + needle.length, true)
    const range = document.createRange()

    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    ranges.push(range)
  }

  return ranges
}

function topLeftOf(block: Node): { top: number, left: number } {
  return block instanceof Element ? block.getBoundingClientRect() : { top: 0, left: 0 }
}

function byPosition(stretch: RunMatches[]): RunMatches[] {
  const positioned = stretch.map(found => ({ found, position: topLeftOf(found.run.block) }))

  positioned.sort((a, b) => a.position.top - b.position.top || a.position.left - b.position.left)

  return positioned.map(({ found }) => found)
}

/**
 * Pierre draws a split diff as a column of old lines followed by a column of new ones, so
 * DOM order would step down one side and then the other. Its rows go by position instead.
 */
function inScreenOrder(found: RunMatches[]): RunMatches[] {
  const stretches: RunMatches[][] = []

  for (const item of found) {
    const last = stretches.at(-1)

    if (item.run.splitDiff && last?.[0]!.run.splitDiff === item.run.splitDiff) last.push(item)
    else stretches.push([item])
  }

  return stretches.flatMap(stretch => (stretch.length > 1 ? byPosition(stretch) : stretch))
}

export function findRanges(root: Node, query: string, visible: Visible = isVisible): Range[] {
  const needle = query.trim().toLowerCase()

  if (!needle) return []

  const found = textRuns(root, visible)
    .map(run => ({ run, ranges: rangesInRun(run, needle) }))
    .filter(({ ranges }) => ranges.length)

  return inScreenOrder(found).flatMap(({ ranges }) => ranges)
}

export function openShadowRoots(root: Node): ShadowRoot[] {
  return [...flatTree(root)].map(([node]) => node).filter(node => node instanceof ShadowRoot)
}

/**
 * Picks the match to keep current after a new search. Ranges can't be compared with
 * `compareBoundaryPoints` because it throws across shadow boundaries.
 */
export function followingIndex(ranges: Range[], previous: { range: Range, index: number } | null): number {
  if (!ranges.length) return -1
  if (!previous) return 0

  const { range, index } = previous
  const sameStart = ranges.findIndex(candidate =>
    candidate.startContainer === range.startContainer && candidate.startOffset === range.startOffset)

  return sameStart === -1 ? Math.min(index, ranges.length - 1) : sameStart
}

export function firstOnScreen(ranges: Range[], viewportHeight: number): number {
  if (!ranges.length) return -1

  const index = ranges.findIndex((range) => {
    const { top, bottom, height } = range.getBoundingClientRect()

    return top >= 0 && bottom <= viewportHeight && height > 0
  })

  return Math.max(index, 0)
}
