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

/** The query being searched for: none while the bar is closed. */
const activeQuery = computed(() => (open.value ? query.value.trim() : ''))

/** The elements holding a match, marked so WebKit paints each highlight where its match is. */
let hits = new Set<Element>()

let observer: MutationObserver | null = null
let refreshFrame: number | null = null

/** Where the next search starts when it was opened on selected text, instead of what's on screen. */
let startFrom: Range | null = null

/** Opens on the selected text when there is some, as in a browser. */
function openFind() {
  const selected = selectionToFind(document.getSelection(), openShadowRoots(document.body))
  const searching = activeQuery.value

  if (selected) {
    query.value = selected.text
    startFrom = selected.start
  }

  open.value = true
  focusRequests.value++

  // The same search is already showing, so the query watcher won't start it from the selection.
  if (selected && activeQuery.value === searching) search()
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
  const found = findRanges(document.body, query.value)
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
  const found = findRanges(document.body, query.value)
  const previous = currentRange.value ? { range: currentRange.value, index: currentIndex.value } : null

  show(found, followingIndex(found, previous))
  watchPage()
}

function show(found: Range[], index: number) {
  ranges.value = found
  currentIndex.value = index
  paint()
}

function clear() {
  stopWatchingPage()
  ranges.value = []
  currentIndex.value = -1

  if (!supportsHighlights()) return

  const { match, current } = registeredHighlights()
  removeAll(match)
  removeAll(current)
  hits = markHits(hits, [])
}

// Waits a tick so a collapsed comment holding the match can open before it's scrolled to.
async function scrollToCurrent() {
  await nextTick()

  const range = currentRange.value
  const element = range?.startContainer.parentElement
  if (!range || !element) return

  const pane = scrollingPane(element)
  const rect = range.getBoundingClientRect()
  const paneRect = pane?.getBoundingClientRect()

  // A third down keeps the match clear of the bar at the bottom. Not `scrollIntoView` with
  // `block: 'center'`, which can also move the page behind the pane.
  if (pane && paneRect && (rect.top < paneRect.top || rect.bottom > paneRect.bottom)) {
    pane.scrollTop += rect.top - paneRect.top - pane.clientHeight / 3
  }

  // Only reveals a match scrolled sideways in a code column; the pane already shows its line.
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** The nearest element from `element` up that scrolls vertically, climbing out of shadow roots. */
function scrollingPane(element: Element): Element | null {
  for (let node: Element | null = element; node; node = parentInFlatTree(node)) {
    const { overflowY } = getComputedStyle(node)

    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }

  return null
}

function parentInFlatTree(element: Element): Element | null {
  if (element.parentElement) return element.parentElement

  const root = element.getRootNode()

  return root instanceof ShadowRoot ? root.host : null
}

// Older WebKit and jsdom don't have the CSS Custom Highlight API. Find still counts and scrolls there.
function supportsHighlights(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS
}

let highlights: { match: Highlight; current: Highlight } | null = null

/**
 * One highlight per name, registered once and then changed range by range, the way
 * `@pierre/diffs` paints its own search, so WebKit repaints exactly the ranges that change.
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

watch(activeQuery, active => {
  if (active) search()
  else clear()
})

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
  }
}
