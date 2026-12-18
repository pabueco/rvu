// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { Item } from '@core/agents/reports'
import type { FileChange } from '@core/domain/prFiles'
import { deriveThreadViews, emptyLocalState } from '@core/domain/threadView'
import { anna, codeThread, comment, fileChange, item, pr, report, snapshot } from '@core/testing/builders'
import type { StackView } from '@core/views/stacks'
import type { ThreadView } from '@core/domain/threadView'
import type { SearchSettings } from './preferences/settings'
import { useSearch } from './useSearch'

const stored = vi.hoisted(() => ({ items: [] as Item[], head: 'h1' }))
const fileTexts = vi.hoisted(() => vi.fn<(head: string, paths: string[]) => Promise<Map<string, string | null>>>())

const { workspace, files, searchSettings } = await vi.hoisted(async () => {
  const { computed, ref } = await import('vue')
  const selection = ref<{ kind: 'pr' | 'stack'; prKey: string }>({ kind: 'pr', prKey: 'o/r#1' })
  const prTab = ref('conversation')
  const stackTab = ref('prs')
  return {
    searchSettings: ref<SearchSettings>({ scope: 'whole', wholeWord: false, matchCase: false }),
    workspace: {
      selection,
      prTab,
      stackTab,
      pageTab: computed(() => (selection.value.kind === 'stack' ? stackTab.value : prTab.value)),
      showPageTab: (tab: string) => {
        if (selection.value.kind === 'stack') stackTab.value = tab
        else prTab.value = tab
      },
      currentSubject: ref<unknown>(null),
      subjectThreads: ref<ThreadView[]>([]),
      selectedThreadKey: ref<string | null>(null),
      stepToThread: vi.fn(),
    },
    files: {
      shownList: ref<FileChange[]>([]),
      filesLoading: ref(false),
      versionsOnScreen: async () => ({ repo: 'o/r', from: 'base', to: stored.head }),
      select: vi.fn(),
    },
  }
})

vi.mock('./useWorkspace', () => ({ useWorkspace: () => workspace }))
vi.mock('./useFiles', () => ({ useFiles: () => files }))
vi.mock('./useReports', () => ({
  useReports: () => ({
    itemsOf: (prKey: string) => stored.items.filter(entry => entry.prKey === prKey),
    reportOf: () => report(),
  }),
}))

vi.mock('./workspace/history', () => ({ historyOf: () => ({ fileTexts }) }))
vi.mock('./agentSelection', () => ({ selectOnAgentTab: vi.fn() }))
vi.mock('./workspace/services', () => ({ whenReady: (load: () => Promise<void>) => void load() }))
vi.mock('./preferences/settings', () => ({
  searchOptionsPreference: { ref: searchSettings, load: async () => {}, set: async () => {} },
}))

const viewer = { login: 'me', teams: [] }
const PR = pr(1)
const prSubject = (prKey = PR.key) => ({ kind: 'pr', key: prKey, snapshot: snapshot(pr(Number(prKey.split('#')[1]))) })

/** A thread on PR 1 whose comment says `body`. */
function threadSaying(body: string) {
  const thread = codeThread(PR, '1')
  const events = [comment(thread.key, PR.key, anna, '2026-01-01T00:00:00Z', body)]
  return deriveThreadViews({
    snapshots: [snapshot(PR, { threads: [thread], events })],
    viewer,
    local: emptyLocalState(),
  })
}

/** Resolves when `resolve` is called with the texts. */
function heldRead() {
  let resolve!: (texts: Map<string, string | null>) => void
  const promise = new Promise<Map<string, string | null>>(done => (resolve = done))
  return { promise, resolve }
}

async function settle() {
  for (let i = 0; i < 5; i++) await nextTick()
}

/** A PR page with no search, no threads and no files. */
function start() {
  const search = useSearch()
  search.clear()
  workspace.selection.value = { kind: 'pr', prKey: PR.key }
  workspace.prTab.value = 'conversation'
  workspace.stackTab.value = 'prs'
  workspace.subjectThreads.value = []
  workspace.currentSubject.value = prSubject()
  files.shownList.value = []
  return { search }
}

describe('useSearch', () => {
  beforeEach(() => {
    stored.items = []
    stored.head = 'h1'
    fileTexts.mockReset()
    fileTexts.mockImplementation(async () => new Map())
    files.filesLoading.value = false
    searchSettings.value = { scope: 'whole', wholeWord: false, matchCase: false }
  })

  it('clears the search on another page', async () => {
    const { search } = start()
    search.start()
    search.term.value = 'retry'
    await settle()
    expect(search.active.value).toBe(true)

    workspace.currentSubject.value = prSubject('o/r#2')
    await settle()

    expect(search.active.value).toBe(false)
    expect(search.term.value).toBe('')
  })

  it('starts on the selected text, and asks for the field to take the focus', () => {
    const { search } = start()
    const text = document.createElement('p')
    text.textContent = 'retry the export'
    document.body.append(text)
    document.getSelection()!.selectAllChildren(text)

    search.start()

    expect(search.term.value).toBe('retry the export')
    expect(workspace.prTab.value).toBe('search')
    expect(search.focusPending.value).toBe(true)
    text.remove()
  })

  it("leaves the search tab when there's no search", async () => {
    start()

    workspace.prTab.value = 'search'
    await settle()
    expect(workspace.prTab.value).toBe('conversation')

    workspace.selection.value = { kind: 'stack', prKey: PR.key }
    workspace.stackTab.value = 'search'
    await settle()
    expect(workspace.stackTab.value).toBe('prs')
  })

  it('reads texts once per head and ignores old ones', async () => {
    const { search } = start()
    const first = heldRead()
    fileTexts.mockImplementationOnce(() => first.promise)
    fileTexts.mockImplementationOnce(async () => new Map([['a.ts', 'h2 retry']]))
    files.shownList.value = [fileChange('a.ts', { patch: null })]
    search.start()
    search.term.value = 'retry'
    await settle()

    stored.head = 'h2'
    files.shownList.value = [fileChange('a.ts', { patch: null })]
    await settle()
    first.resolve(new Map([['a.ts', 'h1 retry']]))
    await settle()

    expect(fileTexts.mock.calls.map(([head]) => head)).toEqual(['h1', 'h2'])
    expect(search.results.value!.files[0]!.hits.map(hit => hit.text)).toEqual(['h2 retry'])
  })

  it("gathers every member's items on a stack page", async () => {
    const { search } = start()
    const members = [{ pr: pr(1) }, { pr: pr(2) }]
    workspace.selection.value = { kind: 'stack', prKey: 'o/r#1' }
    workspace.currentSubject.value = {
      kind: 'stack',
      key: 'stack:o/r#1',
      stack: { members } as unknown as StackView,
      snapshot: snapshot(pr(2)),
    }
    stored.items = [item({ prKey: 'o/r#1', title: 'retry one' }), item({ prKey: 'o/r#2', title: 'retry two' })]

    search.start()
    search.term.value = 'retry'
    await settle()

    expect(search.results.value!.items.map(entry => [entry.prNumber, entry.title.text])).toEqual([
      [1, 'retry one'],
      [2, 'retry two'],
    ])
    expect(search.groups.value).toEqual(['files', 'conversation', 'agent'])
  })

  it('waits for the files to load with only changed lines searched', async () => {
    const { search } = start()
    searchSettings.value = { scope: 'changed', wholeWord: false, matchCase: false }
    files.filesLoading.value = true

    search.start()
    search.term.value = 'retry'
    await settle()
    expect(search.readingFiles.value).toBe(true)
    expect(search.group.value).toBe('conversation')

    files.shownList.value = [fileChange('a.ts', { patch: '@@ -1,1 +1,1 @@\n-old\n+retry once' })]
    files.filesLoading.value = false
    await settle()
    expect(search.readingFiles.value).toBe(false)
    expect(search.group.value).toBe('files')
    expect(search.tab.value?.count).toBe('1')
  })

  it('counts only the conversation while the files are read', async () => {
    const { search } = start()
    const read = heldRead()
    fileTexts.mockImplementationOnce(() => read.promise)
    files.shownList.value = [fileChange('a.ts', { patch: '@@ -1,1 +1,1 @@\n-old\n+retry once' })]
    workspace.subjectThreads.value = threadSaying('Please retry.')

    search.start()
    search.term.value = 'retry'
    await settle()
    expect(search.readingFiles.value).toBe(true)
    expect(search.tab.value?.count).toBe('1')

    read.resolve(new Map([['a.ts', 'retry once']]))
    await settle()
    expect(search.tab.value?.count).toBe('2')
  })

  it('falls back once the files are read', async () => {
    const { search } = start()
    const read = heldRead()
    fileTexts.mockImplementationOnce(() => read.promise)
    files.shownList.value = [fileChange('a.ts', { patch: null })]
    workspace.subjectThreads.value = threadSaying('Please retry.')
    workspace.prTab.value = 'files'

    search.start()
    search.term.value = 'retry'
    await settle()
    expect(search.readingFiles.value).toBe(true)
    expect(search.group.value).toBe('files')

    read.resolve(new Map([['a.ts', 'nothing to see']]))
    await settle()
    expect(search.group.value).toBe('conversation')

    search.term.value = 'nothing'
    await settle()
    expect(search.group.value).toBe('conversation')
  })
})
