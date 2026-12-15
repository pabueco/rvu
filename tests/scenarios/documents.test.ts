import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import type ReaderComponent from '~/components/documents/Reader.vue'
import { boot } from './harness/driver'
import { addDocumentToDb, addRepoToDb, createWorld } from './harness/world'

const PLAN = '/Users/you/plans/login.md'
const NOTES = '/Users/you/notes.md'

/** A workspace with a repo, so the app opens past setup, and two markdown files on disk. */
async function worldWithFiles() {
  const world = createWorld()
  await addRepoToDb(world, 'o/r')
  world.documents.files = {
    [PLAN]: '# Login plan\n\nSteps.',
    [NOTES]: 'Just notes, no heading.',
  }
  return world
}

describe('opening documents', () => {
  it('opening one file twice through the picker lists it once, on top, and shows it', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')

    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = NOTES
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()

    expect(app.documents().map(doc => doc.path)).toEqual([PLAN, NOTES])
    expect(app.place()).toMatchObject({ kind: 'folder', id: 'documents' })
    expect(app.shownDocument()).toMatchObject({
      path: PLAN,
      content: { state: 'ready', text: '# Login plan\n\nSteps.' },
    })
  })

  it('keeps the list and the titles read from the files across a restart', async () => {
    const world = await worldWithFiles()
    let app = await boot(world)
    await app.select('documents')
    world.documents.chosen = NOTES
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()

    app = await app.restart()

    expect(app.documents()).toEqual([
      { path: PLAN, shownPath: '~/plans/login.md', title: 'Login plan' },
      { path: NOTES, shownPath: '~/notes.md', title: 'notes.md' },
    ])
  })

  it('lists a document under the title its reader shows: the leading heading’s text, else the file name', async () => {
    const world = await worldWithFiles()
    const LATE = '/Users/you/late.md'
    world.documents.files[PLAN] = '# Plan for `login`\n\nSteps.'
    world.documents.files[LATE] = 'Intro first.\n\n# A later heading'
    const app = await boot(world)
    await app.select('documents')

    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = LATE
    await app.openDocumentFromPicker()

    expect(app.documents().map(doc => doc.title)).toEqual(['late.md', 'Plan for login'])
  })

  it('leaves the list alone when the picker is cancelled', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')

    await app.openDocumentFromPicker()

    expect(app.documents()).toEqual([])
    expect(app.shownDocument()).toBeNull()
  })
})

describe('opening documents by path', () => {
  it('opens a pasted path beside the list, quoted and from the home folder', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')

    const problem = await app.openDocumentByPath('  "~/plans/login.md"\n')

    expect(problem).toBeNull()
    expect(app.documents().map(doc => doc.path)).toEqual([PLAN])
    expect(app.place()).toMatchObject({ kind: 'folder', id: 'documents' })
    expect(app.shownDocument()).toMatchObject({ path: PLAN, content: { state: 'ready' } })
  })

  it('says a path that isn’t there can’t be found, and lists nothing', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')

    const problem = await app.openDocumentByPath('/Users/you/plans/logn.md')

    expect(problem).toBe('Can’t find this file.')
    expect(app.documents()).toEqual([])
  })

  it('refuses a file that isn’t markdown', async () => {
    const world = await worldWithFiles()
    world.documents.files['/Users/you/notes.txt'] = 'Plain text.'
    const app = await boot(world)
    await app.select('documents')

    const problem = await app.openDocumentByPath('/Users/you/notes.txt')

    expect(problem).toBe('Only markdown files open here, ending in .md or .markdown.')
    expect(app.documents()).toEqual([])
  })
})

describe('reading documents', () => {
  it('says a listed file that was moved or deleted can’t be found', async () => {
    const world = await worldWithFiles()
    await addDocumentToDb(world, {
      id: 'gone',
      path: '/Users/you/old.md',
      title: 'Old plan',
      addedAt: '2025-12-30T10:00:00Z',
      openedAt: '2025-12-31T10:00:00Z',
    })
    const app = await boot(world)

    await app.select('documents')

    expect(app.shownDocument()).toEqual({
      path: '/Users/you/old.md',
      content: { state: 'error', message: 'Can’t find this file.' },
    })
  })

  it('shows the newest document after a restart, not the one picked before', async () => {
    const world = await worldWithFiles()
    let app = await boot(world)
    await app.select('documents')
    world.documents.chosen = NOTES
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.showDocument(NOTES)
    expect(app.shownDocument()?.path).toBe(NOTES)

    app = await app.restart()

    expect(app.place()).toMatchObject({ kind: 'folder', id: 'documents' })
    expect(app.shownDocument()?.path).toBe(PLAN)
  })

  it('steps through the documents with J and K', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = NOTES
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()

    await app.stepDocument('next')
    expect(app.shownDocument()?.path).toBe(NOTES)

    await app.stepDocument('next')
    expect(app.shownDocument()?.path).toBe(NOTES)

    await app.stepDocument('previous')
    expect(app.shownDocument()?.path).toBe(PLAN)
  })

  it('goes back from full view to the list, past the documents stepped through there', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = NOTES
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.openDocumentInFullView()

    await app.stepDocument('next')
    expect(app.shownDocument()?.path).toBe(NOTES)
    await app.back()

    expect(app.place()).toMatchObject({ kind: 'folder', id: 'documents' })
  })

  it('opens the picked document in full view with Enter, and goes back to the list', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()

    await app.shortcut('openHighlighted')
    expect(app.place()).toMatchObject({ kind: 'document' })
    expect(app.shownDocument()?.path).toBe(PLAN)

    await app.shortcut('goBack')
    expect(app.place()).toMatchObject({ kind: 'folder', id: 'documents' })
  })

  it('keeps the contents open beside the list while stepping with J and K', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = NOTES
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    const wrapper = await mountReaderBesideTheList()
    await app.settle()

    await wrapper.get('button[aria-label="Contents"]').trigger('click')
    await app.stepDocument('next')

    expect(app.shownDocument()?.path).toBe(NOTES)
    expect(wrapper.find('[data-test="contents"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('shows what changed in the file once the window gets the focus again', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.focus(false)

    world.documents.files[PLAN] = '# Login plan, v2\n\nMore steps.'
    await app.passTime(1000)
    await app.focus(true)

    expect(app.shownDocument()?.content).toMatchObject({ state: 'ready', text: '# Login plan, v2\n\nMore steps.' })
    expect(app.documents()[0]?.title).toBe('Login plan, v2')
  })

  it('opens the document shown in the editor, in its folder', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()

    await app.openShownDocumentInEditor()

    expect(world.opened).toEqual(['/Users/you/plans'])
    expect(JSON.stringify(world.editorLaunches)).toContain('/Users/you/plans/login.md')
  })
})

describe('document text size', () => {
  it('⌘⇧± with a document shown changes the document’s text, starting from the threads’ size', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()

    await app.shortcut('contentTextLarger')
    await app.shortcut('contentTextLarger')
    await app.shortcut('contentTextSmaller')

    expect(app.setting('documentReading')).toMatchObject({ textSize: 17 })
    expect(app.setting('contentTextSize')).toBe(16)
  })

  it('⌘⇧± in a thread folder still changes the threads’ text', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.select('inbox')

    await app.shortcut('contentTextLarger')

    expect(app.setting('contentTextSize')).toBe(17)
    expect(app.setting('documentReading')).toMatchObject({ textSize: null })
  })
})

describe('opening documents from Finder', () => {
  it('opens a file opened with rvu before the window was ready in full view', async () => {
    const world = await worldWithFiles()
    world.documents.opened = [PLAN]

    const app = await boot(world)

    expect(app.place()).toMatchObject({ kind: 'document' })
    expect(app.shownDocument()).toMatchObject({ path: PLAN, content: { state: 'ready' } })
    expect(app.documents().map(doc => doc.path)).toEqual([PLAN])
  })

  it('opens a file opened with rvu while it runs in full view', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)

    await app.openWithRvu([NOTES])

    expect(app.place()).toMatchObject({ kind: 'document' })
    expect(app.shownDocument()?.path).toBe(NOTES)
  })
})

describe('removing documents', () => {
  it('goes back to the Documents folder when the document in full view is removed', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = NOTES
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.openDocumentInFullView()

    await app.removeShownDocument()

    expect(app.place()).toMatchObject({ kind: 'folder', id: 'documents' })
    expect(app.documents().map(doc => doc.path)).toEqual([NOTES])
    expect(app.shownDocument()?.path).toBe(NOTES)
  })

  it('stays removed after a restart', async () => {
    const world = await worldWithFiles()
    let app = await boot(world)
    await app.select('documents')
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.removeShownDocument()

    app = await app.restart()

    expect(app.documents()).toEqual([])
  })
})

/** The reader as the detail pane shows it beside the list: one per document. Its text and contents are the stories' job. */
async function mountReaderBesideTheList() {
  const { useDocuments } = await import('~/composables/useDocuments')
  const reader = (await import('~/components/documents/Reader.vue')) as { default: typeof ReaderComponent }
  const passThrough = defineComponent({
    inheritAttrs: false,
    setup:
      (_props, { slots }) =>
      () =>
        slots.default?.(),
  })
  const Host = defineComponent({
    setup() {
      const { openDocumentId } = useDocuments()
      return () => {
        const id = openDocumentId.value
        return id ? h(reader.default, { key: id, documentId: id, full: false }) : null
      }
    },
  })
  return mount(Host, {
    global: {
      stubs: {
        AppTooltip: passThrough,
        UDropdownMenu: passThrough,
        MarkdownBody: true,
        DocumentsToc: defineComponent({ setup: () => () => h('nav', { 'data-test': 'contents' }) }),
      },
    },
  })
}
