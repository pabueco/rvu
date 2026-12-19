import { computed, effectScope, ref, shallowRef, watch } from 'vue'
import { reporterName } from '@core/agents/reports'
import { stepItem } from '@core/views/navigation'
import type { PrTab, StackTab } from '@core/views/selection'
import {
  pickFor,
  pickKey,
  searchPr,
  searchRows,
  type SearchGroup,
  type SearchInput,
  type SearchPick,
  type SearchRow,
} from '@core/views/prSearch'
import { openShadowRoots, selectionToFind } from '~/lib/findText'
import { selectOnAgentTab } from './agentSelection'
import { searchOptionsPreference, type SearchSettings } from './preferences/settings'
import { useFiles } from './useFiles'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'
import { whenReady } from './workspace/services'

/** The page the search belongs to, by its subject's key. Null while there's no search. */
const pageKey = ref<string | null>(null)
const term = ref('')
const group = ref<SearchGroup>('conversation')
const folded = shallowRef<ReadonlySet<string>>(new Set())
const picked = shallowRef<SearchPick | null>(null)
/** Set by starting, until the field has taken the focus. The list may mount after it's set. */
const focusPending = ref(false)
/** A new search opens on a group with matches, once the files are read. */
const fallbackPending = ref(false)
let lastIndex = 0

/** The shown files' new versions, by path, once read. History caches them, so reading again is cheap. */
const texts = shallowRef<Map<string, string | null> | null>(null)
let readRuns = 0

const settings = searchOptionsPreference.ref

async function setSettings(next: Partial<SearchSettings>) {
  await searchOptionsPreference.set({ ...settings.value, ...next })
}

const active = computed(() => pageKey.value !== null && pageKey.value === useWorkspace().currentSubject.value?.key)

const shown = computed(() => active.value && useWorkspace().pageTab.value === 'search')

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

/** The files' list is still loading, or, for whole files, their texts are being read. */
const readingFiles = computed(
  () => active.value && (useFiles().filesLoading.value || (readsTexts.value && texts.value === null)),
)

const results = computed(() => {
  if (!active.value) return null

  const read = texts.value
  return searchPr({
    term: term.value,
    options: settings.value,
    scope: settings.value.scope,
    threads: useWorkspace().subjectThreads.value,
    items: pageItems.value,
    files: useFiles().shownList.value.map(file => ({ file, text: read?.get(file.path) ?? null })),
  })
})

const rows = computed<SearchRow[]>(() => (results.value ? searchRows(results.value, group.value, folded.value) : []))

/**
 * Each group's matches. None below two characters, where there's no search yet. The files' only
 * once they're read, as a count that's still growing would mislead.
 */
const groupCounts = computed<Record<SearchGroup, number | null>>(() => {
  const found = results.value
  return {
    files: found && !readingFiles.value ? found.fileMatches : null,
    conversation: found?.threadMatches ?? null,
    agent: found?.itemMatches ?? null,
  }
})

/** The Search tab, as both page headers list it, with the count once there's a search. */
const tab = computed(() => {
  const counts = groupCounts.value
  const total = results.value ? (counts.files ?? 0) + (counts.conversation ?? 0) + (counts.agent ?? 0) : null
  return { value: 'search', label: 'Search', shortcut: 'goSearch' as const, count: String(total ?? '') }
})

/**
 * Reads the shown files' new versions. Removed files have none. Only the latest run's answer
 * counts, so texts of a page or head left meanwhile never show.
 */
async function readTexts() {
  const run = ++readRuns
  texts.value = null
  const files = useFiles()
  if (!readsTexts.value || files.filesLoading.value) return

  const paths = files.shownList.value.filter(file => file.status !== 'removed').map(file => file.path)
  try {
    const { repo, to } = await files.versionsOnScreen()
    const read = await historyOf(repo).fileTexts(to, paths)
    if (run === readRuns) texts.value = read
  } catch {
    // No checkout, or git can't read the version: whole files falls back to the changed lines.
    if (run === readRuns) texts.value = new Map()
  }
}

function clear() {
  pageKey.value = null
  term.value = ''
  group.value = 'conversation'
  folded.value = new Set()
  picked.value = null
  fallbackPending.value = false
}

type PageTab = PrTab | StackTab | null

/** The group of the tab a search starts from. */
function groupFromTab(tab: PageTab | undefined): SearchGroup {
  if (tab === 'files') return 'files'
  if (tab === 'agent') return 'agent'
  return 'conversation'
}

/** Makes an empty search the page's own, on the group of the tab it starts from. */
function begin(fromTab: PageTab | undefined) {
  const subject = useWorkspace().currentSubject.value
  if (!subject) return

  clear()
  pageKey.value = subject.key
  group.value = groupFromTab(fromTab)
  fallbackPending.value = true
}

/** ⌘⇧F: starts or keeps the page's search, on the selected text when there's some, and shows it. */
function start() {
  const { currentSubject, pageTab, showPageTab } = useWorkspace()
  if (!currentSubject.value) return
  if (!active.value) begin(pageTab.value)

  const selected = selectionToFind(document.getSelection(), openShadowRoots(document.body))
  if (selected) term.value = selected.text

  showPageTab('search')
  focusPending.value = true
}

/** The first group with matches, in the switch's order. */
function fallBack() {
  if (!results.value) return
  fallbackPending.value = false

  const hasMatches = (candidate: SearchGroup) => (groupCounts.value[candidate] ?? 0) > 0
  if (hasMatches(group.value)) return
  group.value = groups.value.find(hasMatches) ?? group.value
}

function toggleFold(path: string) {
  const next = new Set(folded.value)
  if (!next.delete(path)) next.add(path)
  folded.value = next
}

function pick(next: SearchPick) {
  const { selection, selectedThreadKey, subjectThreads, stepToThread } = useWorkspace()
  picked.value = next

  if (next.kind === 'thread') {
    const view = subjectThreads.value.find(candidate => candidate.thread.key === next.threadKey)
    if (view) stepToThread(view, next.messageId)
    return
  }

  if (next.kind === 'file') useFiles().select(next.path)
  else selectOnAgentTab(next.prKey, { kind: 'item', key: next.key })
  // On a stack page the open thread names the PR on screen, which a file or an item isn't on.
  if (selection.value.kind === 'stack') selectedThreadKey.value = null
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
    const { currentSubject, pageTab } = useWorkspace()

    watch(
      () => currentSubject.value?.key,
      key => {
        if (pageKey.value !== null && key !== pageKey.value) clear()
      },
    )

    // The Search tab, clicked or kept while another page opens, shows the page's own search.
    watch(
      [pageTab, () => currentSubject.value?.key],
      ([tab], [previousTab]) => {
        if (tab !== 'search' || active.value) return
        begin(previousTab)
        focusPending.value = true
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
    groupCounts,
    tab,
    picked,
    pick,
    step,
    start,
    clear,
    focusPending,
  }
}
