import {
  findRanges,
  firstOnScreen,
  followingIndex,
  indexFrom,
  isSkipped,
  markHits,
  openShadowRoots,
  selectionToFind,
} from '~/lib/findText'
import { FIND_OPTIONS, type MatchOptions } from '@core/views/textMatch'
import { scrollingPane } from '~/lib/scrollingPane'

const MATCH_HIGHLIGHT = 'find-match'
const CURRENT_HIGHLIGHT = 'find-current'

const open = ref(false)
/** Kept while the bar is closed, so it opens on the last search, as in a browser. */
const query = ref('')
/** Goes up on every `openFind()`, so the bar focuses and selects its input even when already open. */
const focusRequests = ref(0)
const ranges = shallowRef<Range[]>([])
/** `-1` when there's no match. */
const currentIndex = ref(-1)

const total = computed(() => ranges.value.length)
const currentRange = computed(() => ranges.value[currentIndex.value] ?? null)

/** A term to mark within `root` while the bar is closed, such as the PR search's beside its results. */
export interface TermMarks {
  term: string
  options: MatchOptions
  root: HTMLElement
}

const marks = shallowRef<TermMarks | null>(null)

/**
 * What's searched for and painted: the bar's query over the whole page while it's open, else the
 * marks. Only the bar's own search has a current match and scrolls to it.
 */
const active = computed<(TermMarks & { own: boolean }) | null>(() => {
  if (open.value) {
    const term = query.value.trim()
    return term ? { term, options: FIND_OPTIONS, root: document.body, own: true } : null
  }

  const shown = marks.value
  return shown?.term.trim() ? { ...shown, own: false } : null
})

/** The elements holding a match, marked so WebKit paints each highlight where its match is. */
let hits = new Set<Element>()

let highlights: { match: Highlight; current: Highlight } | null = null

let observer: MutationObserver | null = null
let refreshFrame: number | null = null

/** Where the next search starts when it was opened on selected text, instead of what's on screen. */
let startFrom: Range | null = null

/** Opens on the selected text when there is some, as in a browser. */
function openFind() {
  const selected = selectionToFind(document.getSelection(), openShadowRoots(document.body))
  const previous = active.value

  if (selected) {
    query.value = selected.text
    startFrom = selected.start
  }

  open.value = true
  focusRequests.value++

  // The same search is already showing, so the watcher won't start it from the selection.
  if (selected && active.value === previous) search()
}

function close() {
  open.value = false
}

function step(direction: 1 | -1) {
  if (!total.value) return

  currentIndex.value = (currentIndex.value + direction + total.value) % total.value
  paint()
  void scrollToCurrent()
}

/** A new query starts at the selected text it came from, or else at what the viewer is looking at. */
function search() {
  const current = active.value
  if (!current) return

  const found = findRanges(current.root, current.term, current.options)
  if (!current.own) {
    show(found, -1)
    watchPage()
    return
  }

  const fromSelection = startFrom ? indexFrom(found, startFrom) : -1
  startFrom = null

  show(found, fromSelection === -1 ? firstOnScreen(found, window.innerHeight) : fromSelection)
  watchPage()
  void scrollToCurrent()
}

/**
 * Finds the matches again after the page changed, keeping the current one. It never scrolls,
 * so the page stays put while the viewer reads.
 */
function refresh() {
  const current = active.value
  if (!current) return

  const found = findRanges(current.root, current.term, current.options)
  const previous = currentRange.value ? { range: currentRange.value, index: currentIndex.value } : null

  show(found, current.own ? followingIndex(found, previous) : -1)
  watchPage()
}

function show(found: Range[], index: number) {
  ranges.value = found
  currentIndex.value = index
  paint()
}

function clear() {
  stopWatchingPage()
  show([], -1)
}

// Waits a tick so a collapsed comment holding the match can open before it's scrolled to.
async function scrollToCurrent() {
  await nextTick()

  const range = currentRange.value
  const element = range?.startContainer.parentElement
  if (!range || !element) return

  // A third down keeps the match clear of the bar at the bottom. Not `scrollIntoView` with
  // `block: 'center'`, which can also move the page behind the pane.
  const pane = scrollingPane(element)
  if (pane) {
    const rect = range.getBoundingClientRect()
    const paneRect = pane.getBoundingClientRect()

    if (rect.top < paneRect.top || rect.bottom > paneRect.bottom) {
      pane.scrollTop += rect.top - paneRect.top - pane.clientHeight / 3
    }
  }

  // Only reveals a match scrolled sideways in a code column; the pane already shows its line.
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

// Older WebKit and jsdom don't have the CSS Custom Highlight API. Find still counts and scrolls there.
function supportsHighlights(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS
}

/**
 * One highlight per name, registered once and changed in place range by range, the way
 * `@pierre/diffs` paints its own search. Each paint empties both and fills them again.
 */
function registeredHighlights() {
  if (highlights) return highlights

  const match = new Highlight()
  const current = new Highlight()
  // Equal priorities draw in registration order, so the current match could sit underneath.
  current.priority = 1
  CSS.highlights.set(MATCH_HIGHLIGHT, match)
  CSS.highlights.set(CURRENT_HIGHLIGHT, current)
  highlights = { match, current }

  return highlights
}

function removeAll(highlight: Highlight) {
  for (const range of [...highlight]) highlight.delete(range)
}

function paint() {
  if (!supportsHighlights()) return

  const { match, current } = registeredHighlights()
  removeAll(match)
  removeAll(current)

  hits = markHits(hits, ranges.value)

  // Added one by one, as spreading a huge page's matches would pass too many arguments.
  for (const range of ranges.value) match.add(range)
  if (currentRange.value) current.add(currentRange.value)
}

/**
 * Watches the page and every shadow root in it, since a subtree observer stops at a shadow
 * boundary. Called again on every refresh, so a diff drawn after the search is watched too.
 */
function watchPage() {
  observer ??= new MutationObserver(onPageChange)
  observer.disconnect()

  for (const root of [document.body, ...openShadowRoots(document.body)]) {
    // `open` catches a `<details>` opening or closing.
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['open'],
    })
  }
}

function stopWatchingPage() {
  observer?.disconnect()

  if (refreshFrame === null) return

  cancelAnimationFrame(refreshFrame)
  refreshFrame = null
}

// Changes where find doesn't search can't change the matches. Among them is the bar's own
// count, which would otherwise refresh again forever, and the reply editor while typing.
function onPageChange(records: MutationRecord[]) {
  if (records.every(record => isSkipped(record.target))) return
  if (refreshFrame !== null) return

  refreshFrame = requestAnimationFrame(() => {
    refreshFrame = null
    refresh()
  })
}

watch(active, current => {
  if (current) search()
  else clear()
})

function markTerm(next: TermMarks | null) {
  marks.value = next
}

/** Find on the page, shared by the bar and the shortcut that opens it. */
export function useFind() {
  return {
    open,
    query,
    focusRequests,
    total,
    currentIndex,
    openFind,
    close,
    step,
    markTerm,
  }
}
