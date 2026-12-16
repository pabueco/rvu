import { alignToSource, sourceBetween, valueIndexAt, type SourceRange } from '@core/documents/sourceText'
import type { Element, ElementContent, Root, RootContent, Text } from 'hast'

/** A comment to show in the text, with the places whose words are still there. */
export interface MarkedComment {
  id: string
  places: SourceRange[]
}

/** What to show in the text. An empty change is where words were removed. */
export interface DocumentMarks {
  comments?: MarkedComment[]
  changes?: SourceRange[]
}

/** What the text shows of the changes it was rendered with. */
export interface ShownChanges {
  /** Changed blocks next to each other are one. */
  passages: number
  /** The keys of the bands in `data-places`: `change/0`, `change/1` and so on. */
  bands: string[]
  /** The ids of the h2 and h3 headings they're under, null before the first. */
  sections: (string | null)[]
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
const lengthOf = (range: SourceRange) => range.end - range.start
const overlapOf = (a: SourceRange, b: SourceRange) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))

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

const isPlace = (mark: SourceRange): mark is Place => 'commentId' in mark

/** A comment and a change on the same words share their mark. */
function markProperties(marks: SourceRange[]) {
  const places = marks.filter(isPlace)
  const isChanged = places.length < marks.length
  return { ...(places.length > 0 ? placeProperties(places) : {}), ...(isChanged ? { dataChanged: '' } : {}) }
}

/**
 * Splits a run's text where a mark starts or ends, which are places of comments and changes. Outside code blocks,
 * each piece says which source it came from.
 */
function splitRun(run: Run, marks: SourceRange[], source: string): ElementContent[] {
  const { value } = run.text
  const text = source.slice(run.start, run.end)
  const aligned = alignToSource(value, text)

  const spans = marks
    .filter(mark => overlaps(run, mark))
    .map(mark => ({
      mark,
      from: valueIndexAt(aligned, mark.start - run.start),
      to: valueIndexAt(aligned, mark.end - run.start),
    }))
  const inner = spans.flatMap(span => [span.from, span.to]).filter(index => index > 0 && index < value.length)
  const edges = [...new Set([0, ...inner, value.length])].sort((a, b) => a - b)

  return edges.slice(0, -1).map((from, i) => {
    const to = edges[i + 1]!
    const piece: Text = { type: 'text', value: value.slice(from, to) }
    const here = spans.filter(span => span.from < to && from < span.to).map(span => span.mark)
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
      properties: { ...(run.pre ? {} : offsets), ...markProperties(here) },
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

function blocksIn(parent: Root | Element): Element[] {
  return parent.children.flatMap(child => {
    if (child.type !== 'element') return []
    return BLOCK_TAGS.has(child.tagName) ? [child, ...blocksIn(child)] : blocksIn(child)
  })
}

/** Without the backticks around inline code, as a change to those has no words to mark. */
function shownRange(run: Run, source: string): SourceRange {
  if (run.pre || run.parent.tagName !== 'code') return run
  const fence = /^`*/.exec(source.slice(run.start, run.end))![0].length
  return { start: run.start + fence, end: run.end - fence }
}

/** How a changed block shows it: its changed words marked, or all of it in a band. */
type ShownAs = 'words' | 'band'

/**
 * The blocks that changed, where a block's text is what isn't in a block inside it. One gets a band when at least
 * half its text changed, or when there are no words to mark, as after a removal. One with unchanged blocks inside
 * gets marks, as a band would lie behind those too.
 */
function changedBlocks(blocks: Element[], runs: Run[], changes: SourceRange[], source: string): Map<Element, ShownAs> {
  const changedLength = (run: Run) =>
    changes.reduce((sum, change) => sum + overlapOf(shownRange(run, source), change), 0)

  const wordless = new Set(
    changes
      .filter(change => !runs.some(run => overlapOf(shownRange(run, source), change) > 0))
      // Adding a step numbers the ones after it anew.
      .filter(change => !/^\d+[.)]?$/.test(source.slice(change.start, change.end)))
      .map(change => smallestAround(change, blocks)),
  )

  const shownAs = new Map<Element, ShownAs>()
  // From the inside out, as a block's band depends on the ones inside it.
  for (const block of blocks.toReversed()) {
    const inBlock = runs.filter(run => run.blocks.includes(block))
    const own = inBlock.filter(run => run.blocks.at(-1) === block)
    const changed = own.reduce((sum, run) => sum + changedLength(run), 0)
    const total = own.reduce((sum, run) => sum + lengthOf(shownRange(run, source)), 0)

    if (changed === 0) {
      if (wordless.has(block)) shownAs.set(block, 'band')
      continue
    }
    const isWhole = inBlock.every(run => own.includes(run) || shownAs.get(run.blocks.at(-1)!) === 'band')
    shownAs.set(block, isWhole && changed * 2 >= total ? 'band' : 'words')
  }
  return shownAs
}

function smallestAround(range: SourceRange, blocks: Element[]): Element | undefined {
  // The last one around it, as the blocks inside a block come after it.
  return blocks.findLast(block => {
    const extent = rangeOf(block)
    return extent !== null && covers(extent, range)
  })
}

/** Gives each band its key on its blocks, and counts what there is to see. `blocks` are the ones with text. */
function showPassages(blocks: Element[], shownAs: Map<Element, ShownAs>): ShownChanges {
  const bands: string[] = []
  const sections = new Set<string | null>()
  let passages = 0
  let section: string | null = null
  let previous: ShownAs | undefined

  for (const block of blocks) {
    const { tagName, properties } = block
    if ((tagName === 'h2' || tagName === 'h3') && typeof properties.id === 'string') section = properties.id

    const shown = shownAs.get(block)
    if (shown) sections.add(section)
    if (shown && !previous) passages++
    if (shown === 'band') {
      if (previous !== 'band') bands.push(`change/${bands.length}`)
      properties.dataPlaces = [properties.dataPlaces, bands.at(-1)].filter(Boolean).join(' ')
    }
    previous = shown
  }
  return { passages, bands, sections: [...sections] }
}

/**
 * Wraps the text in elements that know their source offsets, so a selection maps back to the source, and draws the
 * comments and changes: marks on their words, or a band behind the blocks a place covers whole, or that mostly changed.
 */
export function annotateDocument(
  tree: Root,
  source: string,
  { comments = [], changes = [] }: DocumentMarks,
): ShownChanges {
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

  const blocks = blocksIn(tree)
  const shownAs = changedBlocks(blocks, runs, changes, source)
  const withText = new Set(runs.map(run => run.blocks.at(-1)))
  const changedWords = changes.filter(change => lengthOf(change) > 0)

  for (const run of runs) {
    if (run.pre) Object.assign(run.pre.properties, { dataS: run.start, dataE: run.end })
    const showsWords = shownAs.get(run.blocks.at(-1)!) === 'words'
    replaceText(run, splitRun(run, showsWords ? [...marked, ...changedWords] : marked, source))
  }
  for (const [block, behind] of bands) {
    const { dataComments, dataPlaces } = placeProperties(behind)
    Object.assign(block.properties, { dataBand: dataComments, dataPlaces })
  }
  const shown = showPassages(
    blocks.filter(block => withText.has(block) || shownAs.has(block)),
    shownAs,
  )
  addInlineSlots(tree, runs, comments)
  return shown
}
