import { alignToSource, sourceBetween, valueIndexAt, type SourceRange } from '@core/documents/sourceText'
import type { Element, ElementContent, Root, RootContent, Text } from 'hast'

/** A comment to show in the text, with the places whose words are still there. */
export interface MarkedComment {
  id: string
  places: SourceRange[]
}

/** One place of a comment. `key` is `<comment id>/<index of the place>`. */
interface Place extends SourceRange {
  commentId: string
  key: string
}

/** A piece of shown text and the source it came from. */
interface Run extends SourceRange {
  text: Text
  parent: Element
  /** The code block around it, which carries the offsets itself. */
  pre: Element | null
  /** The blocks around it, outermost first. */
  blocks: Element[]
  /** The block of the document it's in. */
  topLevel: RootContent
}

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'pre', 'tr'])

const overlaps = (a: SourceRange, b: SourceRange) => a.start < b.end && b.start < a.end
const covers = (outer: SourceRange, inner: SourceRange) => outer.start <= inner.start && outer.end >= inner.end

function rangeOf(node: Text | Element): SourceRange | null {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  return start === undefined || end === undefined ? null : { start, end }
}

/** A code block's content: without its fences, which an indented one doesn't have. */
function codeRange(pre: Element, source: string): SourceRange | null {
  const block = rangeOf(pre)
  if (!block) return null

  const lines = source.slice(block.start, block.end).split(/(?<=\n)/)
  const fence = /^\s*(`{3,}|~{3,})/.exec(lines[0]!)?.[1]
  if (!fence) return block

  const last = lines.at(-1)!
  // In a quote, the closing fence has `>` before it. A block at the end of the file may have none.
  const isClosed = lines.length > 1 && last.replace(/^[\s>]*/, '').startsWith(fence)

  return {
    start: block.start + lines[0]!.length,
    end: block.end - (isClosed ? last.length : 0),
  }
}

/** Every piece of text that came from the source. Text the renderer adds, as between blocks, has no position. */
function collectRuns(tree: Root, source: string): Run[] {
  const runs: Run[] = []

  const visit = (parent: Element, pre: Element | null, outerBlocks: Element[], topLevel: RootContent) => {
    const innerPre = parent.tagName === 'pre' ? parent : pre
    const blocks = BLOCK_TAGS.has(parent.tagName) ? [...outerBlocks, parent] : outerBlocks

    for (const child of parent.children) {
      if (child.type === 'element') visit(child, innerPre, blocks, topLevel)
      if (child.type !== 'text') continue

      // Inline code's text is positioned with its backticks.
      const range = innerPre ? codeRange(innerPre, source) : rangeOf(child)
      if (range) runs.push({ ...range, text: child, parent, pre: innerPre, blocks, topLevel })
    }
  }

  for (const child of tree.children) {
    if (child.type === 'element') visit(child, null, [], child)
  }
  return runs
}

/** From each block's first character to its last, as places are picked: without the whitespace around them. */
function blockExtents(runs: Run[], source: string): Map<Element, SourceRange> {
  const extents = new Map<Element, SourceRange>()

  for (const run of runs) {
    const text = source.slice(run.start, run.end)
    const start = run.start + text.length - text.trimStart().length
    const end = run.start + text.trimEnd().length

    for (const block of run.blocks) {
      extents.set(block, { start: extents.get(block)?.start ?? start, end })
    }
  }
  return extents
}

/**
 * The outermost blocks a place covers, when it covers all it touches. Null when it starts or ends inside a block,
 * and its words are marked instead.
 */
function wholeBlocks(place: Place, runs: Run[], extents: Map<Element, SourceRange>): Set<Element> | null {
  const blocks = new Set<Element>()

  for (const run of runs.filter(run => overlaps(run, place))) {
    const covered = run.blocks.find(block => covers(place, extents.get(block)!))
    if (!covered) return null
    blocks.add(covered)
  }
  return blocks
}

const placeProperties = (places: Place[]) => ({
  dataComments: [...new Set(places.map(place => place.commentId))].join(' '),
  dataPlaces: places.map(place => place.key).join(' '),
})

/** Splits a run's text where a mark starts or ends. Outside code blocks, each piece says which source it came from. */
function splitRun(run: Run, places: Place[], source: string): ElementContent[] {
  const { value } = run.text
  const text = source.slice(run.start, run.end)
  const aligned = alignToSource(value, text)

  const spans = places
    .filter(place => overlaps(run, place))
    .map(place => ({
      place,
      from: valueIndexAt(aligned, place.start - run.start),
      to: valueIndexAt(aligned, place.end - run.start),
    }))
  const inner = spans.flatMap(span => [span.from, span.to]).filter(index => index > 0 && index < value.length)
  const edges = [...new Set([0, ...inner, value.length])].sort((a, b) => a - b)

  return edges.slice(0, -1).map((from, i) => {
    const to = edges[i + 1]!
    const piece: Text = { type: 'text', value: value.slice(from, to) }
    const here = spans.filter(span => span.from < to && from < span.to).map(span => span.place)
    if (run.pre && here.length === 0) return piece

    const picked = sourceBetween(aligned, text, from, to)
    // The run's own ends also hold what its text doesn't show, as the backticks of inline code.
    const offsets = {
      dataS: from === 0 ? run.start : run.start + picked.start,
      dataE: to === value.length ? run.end : run.start + picked.end,
    }

    return {
      type: 'element',
      tagName: here.length > 0 ? 'mark' : 'span',
      properties: { ...(run.pre ? {} : offsets), ...(here.length > 0 ? placeProperties(here) : {}) },
      children: [piece],
    }
  })
}

function replaceText(run: Run, pieces: ElementContent[]) {
  run.parent.children.splice(run.parent.children.indexOf(run.text), 1, ...pieces)
}

/**
 * Where a comment's card goes when there's no room beside the text: after the block its last place ends in, or in a
 * list after the item, as an item itself.
 */
function addInlineSlots(tree: Root, runs: Run[], comments: MarkedComment[]) {
  const slotsAfter = new Map<RootContent | null, Element[]>()

  for (const { id, places } of comments) {
    const last = places.at(-1)
    const run = last && runs.findLast(run => overlaps(run, last))
    const item = run?.blocks.findLast(block => block.tagName === 'li')
    const block = item ?? run?.topLevel ?? null
    const slot: Element = {
      type: 'element',
      tagName: item ? 'li' : 'div',
      properties: { className: ['doc-inline-comments'], dataComments: id },
      children: [],
    }
    slotsAfter.set(block, [...(slotsAfter.get(block) ?? []), slot])
  }

  const addSlots = (parent: Root | Element) => {
    for (const child of parent.children) if (child.type === 'element') addSlots(child)
    const children = parent.children.flatMap(child => [child, ...(slotsAfter.get(child) ?? [])])
    parent.children = children
  }
  addSlots(tree)
  tree.children.unshift(...(slotsAfter.get(null) ?? []))
}

/**
 * Wraps the text in elements that know their source offsets, so a selection maps back to the source, and draws the
 * comments: marks on their words, or a band behind the blocks a place covers whole.
 */
export function annotateDocument(tree: Root, source: string, comments: MarkedComment[]) {
  const runs = collectRuns(tree, source)
  const extents = blockExtents(runs, source)
  const places: Place[] = comments.flatMap(({ id, places }) =>
    places.map((place, index) => ({ start: place.start, end: place.end, commentId: id, key: `${id}/${index}` })),
  )

  const bands = new Map<Element, Place[]>()
  const marked: Place[] = []
  for (const place of places) {
    const blocks = wholeBlocks(place, runs, extents)
    if (!blocks) marked.push(place)
    for (const block of blocks ?? []) bands.set(block, [...(bands.get(block) ?? []), place])
  }

  for (const run of runs) {
    if (run.pre) Object.assign(run.pre.properties, { dataS: run.start, dataE: run.end })
    replaceText(run, splitRun(run, marked, source))
  }
  for (const [block, behind] of bands) {
    const { dataComments, dataPlaces } = placeProperties(behind)
    Object.assign(block.properties, { dataBand: dataComments, dataPlaces })
  }
  addInlineSlots(tree, runs, comments)
}
