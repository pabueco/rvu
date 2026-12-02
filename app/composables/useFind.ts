import { findRanges, firstOnScreen, followingIndex, openShadowRoots } from '~/lib/findText'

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

let observer: MutationObserver | null = null
let refreshFrame: number | null = null

function openFind() {
  open.value = true
  focusRequests.value++
}

function close() {
  open.value = false
  clear()
}

function step(direction: 1 | -1) {
  if (!total.value) return

  currentIndex.value = (currentIndex.value + direction + total.value) % total.value
  paint()
  void scrollToCurrent()
}

/** A new query starts from what the viewer is looking at, as in a browser. */
function search() {
  const found = findRanges(document.body, query.value)

  show(found, firstOnScreen(found, window.innerHeight))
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

  CSS.highlights.delete(MATCH_HIGHLIGHT)
  CSS.highlights.delete(CURRENT_HIGHLIGHT)
}

// Waits a tick so a collapsed comment holding the match can open before it's scrolled to.
async function scrollToCurrent() {
  await nextTick()

  currentRange.value?.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' })
}

// Older WebKit and jsdom don't have the CSS Custom Highlight API. Find still counts and scrolls there.
function supportsHighlights(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS
}

function paint() {
  if (!supportsHighlights()) return

  CSS.highlights.set(MATCH_HIGHLIGHT, new Highlight(...ranges.value))

  if (!currentRange.value) {
    CSS.highlights.delete(CURRENT_HIGHLIGHT)
    return
  }

  // Equal priorities draw in registration order, which `set` keeps from the first time.
  const current = new Highlight(currentRange.value)
  current.priority = 1
  CSS.highlights.set(CURRENT_HIGHLIGHT, current)
}

/**
 * Watches the page and every shadow root in it, since a subtree observer stops at a shadow
 * boundary. Called again on every refresh, so a diff drawn after the search is watched too.
 */
function watchPage() {
  observer ??= new MutationObserver(onPageChange)
  observer.disconnect()

  for (const root of [document.body, ...openShadowRoots(document.body)]) {
    observer.observe(root, { childList: true, subtree: true, characterData: true })
  }
}

function stopWatchingPage() {
  observer?.disconnect()

  if (refreshFrame === null) return

  cancelAnimationFrame(refreshFrame)
  refreshFrame = null
}

// The bar's own count changes with every refresh, and would otherwise refresh again forever.
function onPageChange(records: MutationRecord[]) {
  if (records.every(record => insideFindSkip(record.target))) return
  if (refreshFrame !== null) return

  refreshFrame = requestAnimationFrame(() => {
    refreshFrame = null
    refresh()
  })
}

function insideFindSkip(node: Node): boolean {
  const element = node instanceof Element ? node : node.parentElement

  return Boolean(element?.closest('[data-find-skip]'))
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
    currentRange,
    openFind,
    close,
    step,
  }
}
