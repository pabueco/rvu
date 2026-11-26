import { messageToOpenAt, type ThreadView } from '@core/domain/threadView'
import { isFolderId } from '@core/views/folders'
import { type History, move, startHistory, visit } from '@core/views/history'
import { defaultThreadForPr } from '@core/views/navigation'
import { matchesRole } from '@core/views/roleFilter'
import { usePreferences } from '../usePreferences'
import { services } from './services'
import { isPage, openedAt, type PrTab, prTab, selectedThreadKey, type Selection, selection, snapshots } from './state'
import { loadPr } from './sync'
import { markRead } from './threadActions'
import { currentStack, findThread, roleOf, threads } from './views'

/** Where the viewer is, for going back there, and for a restart to open there again. */
interface Place {
  selection: Selection
  threadKey: string | null
  /** Missing from places saved before there were tabs. */
  prTab?: PrTab
}
const LAST_VIEW_SETTING = 'lastView'

const { folderFilters, setFolderFilter } = usePreferences()

/** Starts once the last view is back, so restoring it isn't a step to go back through. */
let history: History<Place> | null = null
/** The thread J/K/N opened, which doesn't count as a step of its own. */
let steppedTo: string | null = null
/** The thread that selecting a PR opened, until the viewer picks one themselves. */
let autoOpened: string | null = null
/** When each PR's images were last refreshed. */
const lastRefreshed = new Map<string, number>()
const REFRESH_AFTER_MS = 4 * 60_000

function sameSelection(a: Selection, b: Selection): boolean {
  switch (a.kind) {
    case 'folder':
      return b.kind === 'folder' && a.id === b.id
    case 'pr':
      return b.kind === 'pr' && a.prKey === b.prKey
    case 'overview':
      return b.kind === 'overview'
    case 'worktrees':
      return b.kind === 'worktrees'
  }
}

/** Whether a place can still be shown: its PR or repo is still there. */
export function isAvailable(place: Selection): boolean {
  switch (place.kind) {
    case 'folder':
      return isFolderId(place.id)
    case 'pr':
      return snapshots.value.has(place.prKey)
    case 'overview':
      return true
    case 'worktrees':
      return true
  }
}

// Only a PR in a stack has a Stack tab. Synchronous, so history records the PR and
// the tab it lands on as one step.
watch(
  () => prTab.value === 'stack' && selection.value.kind === 'pr' && !currentStack.value,
  lost => {
    if (lost) prTab.value = 'conversation'
  },
  { flush: 'sync' },
)

export function select(next: Selection) {
  selection.value = next
  selectedThreadKey.value = null
  autoOpened = null
  if (next.kind === 'pr') void openDefaultThreadOnceLoaded(next.prKey)
}

/** Shows a selection again, with `view` open in it if that thread is still there. */
function showPlace(place: Selection, view: ThreadView | null) {
  if (!view || isPage(place) || (place.kind === 'pr' && view.pr.key !== place.prKey)) {
    select(place)
    return
  }
  if (place.kind === 'pr') {
    void openInPrView(view)
    return
  }
  selection.value = place
  void openThread(view)
}

export async function restoreLastView() {
  const { store } = services()
  const last = await store.getSetting<Place>(LAST_VIEW_SETTING)
  const saved = last?.selection
  if (saved && isAvailable(saved)) {
    const view = findThread(last.threadKey)
    // A thread with news since stays unread until the viewer opens it themselves.
    showPlace(saved, view && !view.unread ? view : null)
    prTab.value = last.prTab ?? 'conversation'
  }
  history = startHistory({ selection: selection.value, threadKey: selectedThreadKey.value, prTab: prTab.value })
  watch([selection, selectedThreadKey, prTab], ([next, threadKey, tab]) => {
    const place: Place = { selection: next, threadKey, prTab: tab }
    void store.setSetting(LAST_VIEW_SETTING, place)
    recordVisit(place)
  })
}

/** A new step to go back to, unless the viewer is still where they were. */
function recordVisit(place: Place) {
  if (!history) return
  const current = history.entries[history.index]!
  const samePlaceSelected = sameSelection(current.selection, place.selection)
  const sameTab = (current.prTab ?? 'conversation') === place.prTab
  // Going back or forward lands exactly on the entry it went to.
  if (samePlaceSelected && sameTab && current.threadKey === place.threadKey) return
  // A PR's default thread is part of selecting it, and J/K skim within one place.
  const passing = place.threadKey !== null && (place.threadKey === autoOpened || place.threadKey === steppedTo)
  history = visit(history, place, samePlaceSelected && sameTab && passing ? 'replace' : 'push')
}

function goBy(delta: 1 | -1) {
  if (!history) return
  const target = move(history, delta, ({ selection: place }) => isAvailable(place))
  if (!target) return
  const { selection: place, threadKey, prTab: tab = 'conversation' } = target.entry
  const view = findThread(threadKey)
  // As it will be shown, so a thread that's gone since doesn't make showing it a new step.
  history = visit(target.history, { selection: place, threadKey: view ? threadKey : null, prTab: tab }, 'replace')
  showPlace(place, view)
  prTab.value = tab
}

export const goBack = () => goBy(-1)
export const goForward = () => goBy(1)

export function stepToThread(view: ThreadView) {
  void showThread(view)
  steppedTo = view.thread.key
}

function openDefaultThread(prKey: string) {
  const view = defaultThreadForPr(threads.value, prKey)
  if (!view || view.thread.key === selectedThreadKey.value) return
  void showThread(view)
  autoOpened = view.thread.key
}

/** Opens what's known at once, then looks again with the PR's fresh threads. */
async function openDefaultThreadOnceLoaded(prKey: string) {
  openDefaultThread(prKey)
  await loadPr(prKey)
  const current = selection.value
  if (current.kind !== 'pr' || current.prKey !== prKey) return
  if (autoOpened === selectedThreadKey.value) openDefaultThread(prKey)
}

/**
 * Shows a thread among the rest of its PR. Not through `select`, which would open the
 * PR's default thread on the way, and with that mark an unrelated thread read.
 */
export async function openInPrView(view: ThreadView) {
  selection.value = { kind: 'pr', prKey: view.pr.key }
  autoOpened = null
  if (selectedThreadKey.value !== view.thread.key) await openThread(view)
  await loadPr(view.pr.key)
}

/** From a notification: the inbox, with that thread open if it still exists. */
export async function openFromOutside(threadKey: string | null) {
  select({ kind: 'folder', id: 'inbox' })
  const view = findThread(threadKey)
  if (!view) return
  // It was asked for, so the list shouldn't hide it.
  if (!matchesRole(folderFilters.value.inbox, roleOf.value(view.pr.key))) await setFolderFilter('inbox', 'all')
  await openThread(view)
}

/**
 * Opens where reading picks up, or at `messageId`, such as the comment a link came from.
 * A thread someone asked for is in the conversation, so that's what PR view shows.
 */
export function openThread(view: ThreadView, messageId?: string) {
  prTab.value = 'conversation'
  return showThread(view, messageId)
}

/** A PR picked to work on opens on its conversation. */
export function openPr(prKey: string) {
  prTab.value = 'conversation'
  select({ kind: 'pr', prKey })
}

/** Opens a thread without leaving the PR's tab, as selecting a PR or J/K does. */
async function showThread(view: ThreadView, messageId?: string) {
  autoOpened = null
  steppedTo = null
  selectedThreadKey.value = view.thread.key
  // Before marking it read, which is what says where reading picks up.
  openedAt.value = { messageId: messageId ?? messageToOpenAt(view) }
  refreshExpiringImages(view)
  if (view.unread) await markRead(view)
}

/**
 * Pasted images on private repos use links that expire after a few minutes, so
 * a thread showing one gets fresh HTML when it's opened.
 */
function refreshExpiringImages(view: ThreadView) {
  const { engine } = services()
  if (!view.messages.some(m => m.bodyHtml?.includes('private-user-images'))) return
  const key = view.pr.key
  if (Date.now() - (lastRefreshed.get(key) ?? 0) < REFRESH_AFTER_MS) return
  lastRefreshed.set(key, Date.now())
  void engine.refresh(key).catch(() => {})
}
