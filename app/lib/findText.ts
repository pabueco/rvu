// A match may span formatting but not blocks, so only these tags keep their text in the parent's block.
const INLINE_TAGS = new Set(['A', 'ABBR', 'B', 'BDI', 'CODE', 'DEL', 'EM', 'G-EMOJI', 'I', 'INS', 'KBD', 'MARK', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U'])

const SKIPPED_SELECTOR = 'input, textarea, [contenteditable]:not([contenteditable="false"]), [data-find-skip], [data-gutter]'

type Visible = (element: Element) => boolean

interface TextRun {
  nodes: Text[]
  block: Node
}

// Older engines and jsdom lack checkVisibility; without it everything counts as visible.
const isVisible: Visible = element => !('checkVisibility' in element) || element.checkVisibility()

function childrenInFlatTree(node: Node): Node[] {
  if (node instanceof HTMLSlotElement) {
    const assigned = node.assignedNodes({ flatten: true })
    return assigned.length ? assigned : [...node.childNodes]
  }

  if (node instanceof Element && node.shadowRoot) return [node.shadowRoot]

  return [...node.childNodes]
}

/** Every node on screen under `node`, in screen order, entering shadow roots and following slots. */
function* flatTree(node: Node): Generator<Node> {
  if (node instanceof Element && node.matches(SKIPPED_SELECTOR)) return

  yield node

  for (const child of childrenInFlatTree(node)) yield* flatTree(child)
}

function blockOf(text: Text): Node {
  let element = text.parentElement

  while (element && INLINE_TAGS.has(element.tagName)) element = element.parentElement

  return element ?? text.getRootNode()
}

function textRuns(root: Node, visible: Visible): TextRun[] {
  const runs: TextRun[] = []

  for (const node of flatTree(root)) {
    if (!(node instanceof Text) || !node.data) continue
    if (node.parentElement && !visible(node.parentElement)) continue

    const block = blockOf(node)
    const last = runs.at(-1)

    if (last?.block === block) last.nodes.push(node)
    else runs.push({ nodes: [node], block })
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

export function findRanges(root: Node, query: string, visible: Visible = isVisible): Range[] {
  const needle = query.trim().toLowerCase()

  if (!needle) return []

  return textRuns(root, visible).flatMap(run => rangesInRun(run, needle))
}

export function openShadowRoots(root: Node): ShadowRoot[] {
  return [...flatTree(root)].filter(node => node instanceof ShadowRoot)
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
