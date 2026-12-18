import { messageToOpenAt, type ThreadView } from '@core/domain/threadView'
import { isFolderId } from '@core/views/folders'
import { type History, move, startHistory, visit } from '@core/views/history'
import { defaultThreadForPr } from '@core/views/navigation'
import { matchesRole } from '@core/views/roleFilter'
import {
  isPage,
  isPrTab,
  isStackTab,
  type Place,
  sameSelection,
  type Selection,
  visitKind,
} from '@core/views/selection'
import { stackLookKey } from '@core/views/stackReferences'
import { nowIso } from '~/lib/time'
import { usePreferences } from '../usePreferences'
import { services } from './services'
import {
  arrivedAt,
  documents,
  openedAt,
  prTab,
  selectedThreadKey,
  selection,
  snapshots,
  stackTab,
  subjectVisit,
} from './state'
import { loadPr } from './sync'
import { markRead } from './threadActions'
import { findThread, pageThreads, roleOf, stackContaining } from './views'

const LAST_VIEW_SETTING = 'lastView'

const { folderFilters, setFolderFilter } = usePreferences()

/** Starts once the last view is back, so restoring it isn't a step to go back through. */
let history: History<Place> | null = null
/** The thread J/K/N opened, or the document J/K went to in full view, which doesn't count as a step of its own. */
let steppedTo: string | null = null
/** The thread that selecting a PR opened, until the viewer picks one themselves. */
let autoOpened: string | null = null
/** When each PR's images were last refreshed. */
const lastRefreshed = new Map<string, number>()
const REFRESH_AFTER_MS = 4 * 60_000

/** Whether a place can still be shown: its PR, stack, repo or document is still there. */
export function isAvailable(place: Selection): boolean {
  switch (place.kind) {
    case 'folder':
      return isFolderId(place.id)
    case 'pr':
      return snapshots.value.has(place.prKey)
    case 'stack':
      return stackContaining(place.prKey) !== null
    case 'overview':
      return true
    case 'worktrees':
      return true
    case 'activity':
      return !place.follow || snapshots.value.has(place.follow.prKey)
    case 'document':
      return documents.value.some(doc => doc.id === place.id)
  }
}

/**
 * A stack goes by its top PR, which changes as PRs join it, merge or close. This is the stack's page
 * under today's name, or once it's no stack any more, the page of the PR that named it.
 */
function currentPageOf(prKey: string): Selection {
  const stack = stackContaining(prKey) ?? stackUnder(prKey)
  return stack ? { kind: 'stack', prKey: stack.members[0]!.pr.key } : { kind: 'pr', prKey }
}

/** What's left of a stack whose top PR left it: the stack of the open PR it was based on. */
function stackUnder(prKey: string) {
  const top = snapshots.value.get(prKey)?.pr
  const below = [...snapshots.value.values()].find(
    ({ pr }) => pr.status === 'open' && pr.repo === top?.repo && pr.headRef === top.baseRef,
  )
  return below ? stackContaining(below.pr.key) : null
}

// Once the PR that names the page is in no stack, what stands in for it shows.
// A sync isn't the viewer looking.
watch(
  () => {
    const current = selection.value
    return current.kind === 'stack' && snapshots.value.has(current.prKey) && !stackContaining(current.prKey)
      ? current.prKey
      : null
  },
  prKey => {
    if (prKey) select(currentPageOf(prKey), { arriving: false })
  },
  { flush: 'sync' },
)

/** What a page is looked at as: a PR at its head, or a stack at its top's head. Null for other places. */
function lookedAt(page: Selection): { key: string; head: string | null } | null {
  switch (page.kind) {
    case 'pr':
      return { key: page.prKey, head: snapshots.value.get(page.prKey)?.pr.headOid ?? null }
    case 'stack':
      return { key: stackLookKey(page.prKey), head: stackContaining(page.prKey)?.members[0]?.pr.headOid ?? null }
    default:
      return null
  }
}

/** Arriving at a PR's or a stack's page: a look to record, and a pick to start over. */
function arriveAt(page: Selection) {
  const looked = lookedAt(page)
  if (!looked) return

  arrivedAt.value = { ...looked, at: nowIso() }
  subjectVisit.value = { key: looked.key, choice: { kind: 'all' }, newHead: false }
}

/**
 * Not `arriving` when showing a place again, which doesn't count as looking at it. Nor does
 * selecting the page already on screen.
 */
export function select(next: Selection, { arriving = true } = {}) {
  const arrives = arriving && !sameSelection(selection.value, next)
  selection.value = next
  arrivedAt.value = null
  if (arrives) arriveAt(next)
  selectedThreadKey.value = null
  autoOpened = null
  steppedTo = null
  if (next.kind === 'pr') void openDefaultThreadOnceLoaded(next.prKey)
}

/** Shows a selection again, with `view` open in it if that thread is still there. */
function showPlace(place: Selection, view: ThreadView | null) {
  if (!view || isPage(place) || (place.kind === 'pr' && view.pr.key !== place.prKey)) {
    select(place, { arriving: false })
    return
  }
  if (place.kind === 'pr') {
    void openInPrView(view, { arriving: false })
    return
  }
  selection.value = place
  void openThread(view)
}

/**
 * A stack page is what it is today, as the sync would have made it.
 * A followed Activity is the whole page: following isn't remembered across restarts.
 */
function shownAs(place: Selection): Selection {
  if (place.kind === 'activity') return { kind: 'activity' }
  if (place.kind === 'stack') return currentPageOf(place.prKey)
  return place
}

export async function restoreLastView() {
  const { store } = services()
  const last = await store.getSetting<Place>(LAST_VIEW_SETTING)
  const saved = last?.selection && shownAs(last.selection)
  if (saved && isAvailable(saved)) {
    const view = findThread(last.threadKey)
    // A thread with news since stays unread until the viewer opens it themselves.
    showPlace(saved, view && !view.unread ? view : null)
    prTab.value = isPrTab(last.prTab) ? last.prTab : 'conversation'
    stackTab.value = isStackTab(last.stackTab) ? last.stackTab : 'prs'
  }
  history = startHistory({
    selection: selection.value,
    threadKey: selectedThreadKey.value,
    prTab: prTab.value,
    stackTab: stackTab.value,
  })
  watch([selection, selectedThreadKey, prTab, stackTab], ([next, threadKey, tab, stackPageTab]) => {
    const place: Place = { selection: next, threadKey, prTab: tab, stackTab: stackPageTab }
    void store.setSetting(LAST_VIEW_SETTING, place)
    recordVisit(place)
  })
}

/** A new step to go back to, unless the viewer is still where they were. */
function recordVisit(place: Place) {
  if (!history) return
  const kind = visitKind(history.entries[history.index]!, place, { autoOpened, steppedTo })
  if (kind !== 'none') history = visit(history, place, kind)
}

/** The place under its stack's name today. One whose stack is gone keeps its old name, which can't be shown. */
function renamed(place: Place): Place {
  if (place.selection.kind !== 'stack') return place
  const page = currentPageOf(place.selection.prKey)
  return page.kind === 'stack' ? { ...place, selection: page } : place
}

function goBy(delta: 1 | -1) {
  if (!history) return
  const current = renamed(history.entries[history.index]!)
  const target = move(history, delta, entry => {
    const place = renamed(entry)
    // A stack renamed since can come twice in a row, and a step has to go somewhere.
    const isElsewhere = visitKind(current, place, { autoOpened: null, steppedTo: null }) !== 'none'
    return isAvailable(place.selection) && isElsewhere
  })
  if (!target) return
  const {
    selection: place,
    threadKey,
    prTab: tab = 'conversation',
    stackTab: stackPageTab = 'prs',
  } = renamed(target.entry)
  const view = findThread(threadKey)
  // As it will be shown, so a thread that's gone since doesn't make showing it a new step.
  history = visit(
    target.history,
    { selection: place, threadKey: view ? threadKey : null, prTab: tab, stackTab: stackPageTab },
    'replace',
  )
  showPlace(place, view)
  prTab.value = tab
  stackTab.value = stackPageTab
}

export const goBack = () => goBy(-1)
export const goForward = () => goBy(1)

/** Opens the thread at `messageId` when given, else where reading picks up. */
export function stepToThread(view: ThreadView, messageId?: string) {
  void showThread(view, messageId)
  steppedTo = view.thread.key
}

export function stepToDocument(id: string) {
  select({ kind: 'document', id })
  steppedTo = id
}

function openDefaultThread(prKey: string) {
  const view = defaultThreadForPr(pageThreads.value, prKey)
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
export async function openInPrView(
  view: ThreadView,
  { arriving = true, messageId }: { arriving?: boolean; messageId?: string } = {},
) {
  const page: Selection = { kind: 'pr', prKey: view.pr.key }
  const arrives = arriving && !sameSelection(selection.value, page)
  selection.value = page
  arrivedAt.value = null
  if (arrives) arriveAt(page)
  autoOpened = null
  // A message asked for is opened at even in the thread already open.
  if (messageId || selectedThreadKey.value !== view.thread.key) await openThread(view, messageId)
  await loadPr(view.pr.key)
}

/** From a notification: the inbox, with that thread open if it still exists. */
export async function openFromOutside(threadKey: string | null) {
  select({ kind: 'folder', id: 'inbox' })
  const view = findThread(threadKey)
  if (!view) return
  // It was asked for, so the list shouldn't hide it. A closed PR's thread isn't listed whatever the filter.
  const hidden = view.pr.status === 'open' && !matchesRole(folderFilters.value.inbox, roleOf.value(view.pr.key))
  if (hidden) await setFolderFilter('inbox', 'all')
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

/** Opens a thread at one message in PR view, or the PR itself when the thread is gone. */
export function openThreadAt(prKey: string, threadKey: string, messageId: string | undefined) {
  const view = findThread(threadKey)
  if (view) void openInPrView(view, { messageId })
  else openPr(prKey)
}

/** A stack's page, named by its top PR whichever member is given. It starts on PRs. */
export function openStack(prKey: string) {
  const stack = stackContaining(prKey)
  if (!stack) return
  stackTab.value = 'prs'
  select({ kind: 'stack', prKey: stack.members[0]!.pr.key })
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
