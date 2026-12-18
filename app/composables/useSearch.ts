import { computed, effectScope, nextTick, ref, shallowRef, watch } from 'vue'
import { reporterName } from '@core/agents/reports'
import type { DiffSide } from '@core/domain/types'
import { stepItem } from '@core/views/navigation'
import { searchPr, searchRows, type SearchGroup, type SearchInput, type SearchRow } from '@core/views/prSearch'
import { openShadowRoots, selectionToFind } from '~/lib/findText'
import { selectOnAgentTab } from './agentSelection'
import { searchOptionsPreference, type SearchSettings } from './preferences/settings'
import { useFiles } from './useFiles'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'
import { whenReady } from './workspace/services'

export type SearchPick =
  | { kind: 'file'; path: string; side: DiffSide; line: number }
  | { kind: 'thread'; threadKey: string; messageId: string }
  | { kind: 'item'; prKey: string; key: string }

/** The page the search belongs to, by its subject's key. Null while there's no search. */
const pageKey = ref<string | null>(null)
const term = ref('')
const group = ref<SearchGroup>('conversation')
const folded = shallowRef<ReadonlySet<string>>(new Set())
const picked = shallowRef<SearchPick | null>(null)
/** Goes up when the field should take focus. */
const focusRequests = ref(0)
/** A new search opens on a group with matches, once the files are read. */
const fallbackPending = ref(false)
let lastIndex = 0

/** The texts read for the shown files, by the version they were read at. */
const read = shallowRef<{ version: string; texts: Map<string, string | null> } | null>(null)
/** The version the shown files are at, once known: `repo@head`. Texts read at any other aren't theirs. */
const shownVersionKey = ref<string | null>(null)
let readRuns = 0

const settings = computed<SearchSettings>(() => searchOptionsPreference.ref.value)

async function setSettings(next: Partial<SearchSettings>) {
  await searchOptionsPreference.set({ ...settings.value, ...next })
}

const active = computed(() => pageKey.value !== null && pageKey.value === useWorkspace().currentSubject.value?.key)

/** Which tab is on screen, on a PR or a stack page. Null elsewhere. */
function tabOnScreen(): string | null {
  const { selection, prTab, stackTab } = useWorkspace()
  if (selection.value.kind === 'pr') return prTab.value
  if (selection.value.kind === 'stack') return stackTab.value
  return null
}

const shown = computed(() => active.value && tabOnScreen() === 'search')

/** The page's PRs: one on a PR page, every member on a stack page. */
const pagePrs = computed(() => {
  const subject = useWorkspace().currentSubject.value
  if (!subject) return []
  return subject.kind === 'stack' ? subject.stack.members.map(member => member.pr) : [subject.snapshot.pr]
})

const pageItems = computed<SearchInput['items']>(() => {
  const { itemsOf, reportOf } = useReports()
  return pagePrs.value.flatMap(pr =>
    itemsOf(pr.key).map(item => {
      const report = reportOf(pr.key, item.reportKey)
      return { item, reporter: report ? reporterName(report) : '', prNumber: pr.number }
    }),
  )
})

const groups = computed<SearchGroup[]>(() =>
  pageItems.value.length > 0 ? ['files', 'conversation', 'agent'] : ['files', 'conversation'],
)

const readsTexts = computed(() => active.value && settings.value.scope === 'whole')

const shownTexts = computed(() =>
  read.value && read.value.version === shownVersionKey.value ? read.value.texts : null,
)

const readingFiles = computed(() => readsTexts.value && (useFiles().filesLoading.value || shownTexts.value === null))

const results = computed(() => {
  if (!active.value) return null

  const texts = shownTexts.value
  return searchPr({
    term: term.value,
    options: settings.value,
    scope: settings.value.scope,
    threads: useWorkspace().subjectThreads.value,
    items: pageItems.value,
    files: useFiles().shownList.value.map(file => ({ file, text: texts?.get(file.path) ?? null })),
  })
})

const rows = computed<SearchRow[]>(() => (results.value ? searchRows(results.value, group.value, folded.value) : []))

/** Reads the shown files' new versions, once per version. Removed files have none. */
async function readTexts() {
  const run = ++readRuns
  shownVersionKey.value = null
  const files = useFiles()
  if (!readsTexts.value || files.filesLoading.value) return

  const paths = files.shownList.value.filter(file => file.status !== 'removed').map(file => file.path)
  try {
    const { repo, head } = await files.shownVersion()
    if (run !== readRuns) return
    const version = `${repo}@${head}`
    shownVersionKey.value = version
    if (read.value?.version === version && paths.every(path => read.value!.texts.has(path))) return

    const texts = await historyOf(repo).fileTexts(head, paths)
    if (run === readRuns) read.value = { version, texts }
  } catch {
    // No checkout, or git can't read the version: whole files falls back to the changed lines.
    if (run !== readRuns) return
    shownVersionKey.value = 'unreadable'
    read.value = { version: 'unreadable', texts: new Map() }
  }
}

function clear() {
  pageKey.value = null
  // The texts stay in history's cache, so a new search reads them again from there.
  read.value = null
  term.value = ''
  group.value = 'conversation'
  folded.value = new Set()
  picked.value = null
  fallbackPending.value = false
}

/** The group of the tab a search starts from. */
function groupFromTab(): SearchGroup {
  const tab = tabOnScreen()
  if (tab === 'files') return 'files'
  if (tab === 'agent') return 'agent'
  return 'conversation'
}

/** ⌘⇧F: starts or keeps the page's search, on the selected text when there's some, and shows it. */
function start() {
  const { currentSubject, selection, prTab, stackTab } = useWorkspace()
  const subject = currentSubject.value
  if (!subject) return

  if (pageKey.value !== subject.key) {
    clear()
    pageKey.value = subject.key
    group.value = groupFromTab()
    fallbackPending.value = true
  }

  const selected = selectionToFind(document.getSelection(), openShadowRoots(document.body))
  if (selected) term.value = selected.text

  if (selection.value.kind === 'stack') stackTab.value = 'search'
  else prTab.value = 'search'
  focusRequests.value++
}

/** The first group with matches, in the switch's order. */
function fallBack() {
  const found = results.value
  if (!found) return
  fallbackPending.value = false

  const counts: Record<SearchGroup, number> = {
    files: found.fileMatches,
    conversation: found.threadMatches,
    agent: found.itemMatches,
  }
  if (counts[group.value] > 0) return
  group.value = groups.value.find(candidate => counts[candidate] > 0) ?? group.value
}

function toggleFold(path: string) {
  const next = new Set(folded.value)
  if (!next.delete(path)) next.add(path)
  folded.value = next
}

function pick(next: SearchPick) {
  const { selection, selectedThreadKey, subjectThreads, stepToThread } = useWorkspace()
  picked.value = next
  // On a stack page the open thread names the PR on screen, which a file or an item isn't on.
  const leaveThread = () => {
    if (selection.value.kind === 'stack') selectedThreadKey.value = null
  }

  if (next.kind === 'file') {
    useFiles().select(next.path)
    leaveThread()
    return
  }
  if (next.kind === 'item') {
    selectOnAgentTab(next.prKey, { kind: 'item', key: next.key })
    leaveThread()
    return
  }

  // After the thread view is mounted, so it sees where to open.
  void nextTick(() => {
    const view = subjectThreads.value.find(candidate => candidate.thread.key === next.threadKey)
    if (view) stepToThread(view, next.messageId)
  })
}

/** What picking a row shows. A file's header isn't a result. */
function pickFor(row: SearchRow): SearchPick | null {
  if (row.kind === 'hit') return { kind: 'file', path: row.path, side: row.hit.side, line: row.hit.line }
  if (row.kind === 'thread') return { kind: 'thread', threadKey: row.thread.threadKey, messageId: row.thread.messageId }
  if (row.kind === 'item') return { kind: 'item', prKey: row.item.prKey, key: row.item.key }
  return null
}

/** Tells picks apart, and rows by the pick they make. */
function pickKey(target: SearchPick): string {
  if (target.kind === 'file') return `file:${target.path}:${target.side}:${target.line}`
  if (target.kind === 'thread') return `thread:${target.threadKey}`
  return `item:${target.prKey}:${target.key}`
}

function step(direction: 1 | -1) {
  const picks = rows.value.flatMap(row => pickFor(row) ?? [])
  const currentKey = picked.value ? pickKey(picked.value) : null
  const next = stepItem({ items: picks, keyOf: pickKey, currentKey, lastIndex }, direction)
  if (!next) return

  lastIndex = picks.indexOf(next)
  pick(next)
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  // For the app's life, not the first caller's.
  effectScope(true).run(() => {
    const { currentSubject, selection, prTab, stackTab } = useWorkspace()

    watch(
      () => currentSubject.value?.key,
      key => {
        if (pageKey.value !== null && key !== pageKey.value) clear()
      },
    )

    // A saved place, or going back, can name the Search tab of a page with no search.
    watch(
      [active, () => selection.value.kind, prTab, stackTab],
      ([isActive, kind]) => {
        if (isActive) return
        if (kind === 'pr' && prTab.value === 'search') prTab.value = 'conversation'
        if (kind === 'stack' && stackTab.value === 'search') stackTab.value = 'prs'
      },
      { immediate: true },
    )

    watch([readsTexts, () => useFiles().shownList.value, () => useFiles().filesLoading.value], () => void readTexts(), {
      immediate: true,
    })

    watch([fallbackPending, readingFiles, results], ([pending, reading]) => {
      if (pending && !reading) fallBack()
    })
  })
  whenReady(() => searchOptionsPreference.load())
}

/** The search on the PR or stack page on screen: its term, results and the result picked. */
export function useSearch() {
  init()
  return {
    active,
    shown,
    term,
    group,
    groups,
    settings,
    setSettings,
    results,
    rows,
    toggleFold,
    readingFiles,
    picked,
    pick,
    step,
    start,
    clear,
    focusRequests,
  }
}
