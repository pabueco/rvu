import { mount } from '@vue/test-utils'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { DropdownMenuItem } from '@nuxt/ui'
import { defineComponent, h, type PropType } from 'vue'
import type CommentComponent from '~/components/documents/Comment.vue'
import type CommentWordsComponent from '~/components/documents/CommentWords.vue'
import type CommentedTextComponent from '~/components/documents/CommentedText.vue'
import type NewCommentComponent from '~/components/documents/NewComment.vue'
import type ReaderComponent from '~/components/documents/Reader.vue'
import type SelectionMenuComponent from '~/components/documents/SelectionMenu.vue'
import { localImageMarkdown } from '@core/compose/attachments'
import { NEW_COMMENT_ID, type CommentPlace } from '@core/documents/comments'
import type { MarkedComment } from '~/lib/documentAnnotations'
import type { PickedWords } from '~/platform/documentSelection'
import { boot, type App } from './harness/driver'
import { stubLayout } from './harness/dom'
import { tauri } from './harness/fakePlatform'
import { addDocumentToDb, addRepoToDb, createWorld, reviseDocument, savedDocuments } from './harness/world'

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

const TEXT = '# Login plan\n\nSteps for **login**.\n\nCounted in Redis.'

async function worldWithPlanShown(text = TEXT) {
  const world = await worldWithFiles()
  world.documents.files[PLAN] = text
  world.documents.chosen = PLAN
  const app = await boot(world)
  await app.select('documents')
  await app.openDocumentFromPicker()
  return { world, app }
}

describe('temporary documents', () => {
  it('a file opened from the terminal shows in full view but only in History', async () => {
    const app = await boot(await worldWithFiles())
    await app.openDocumentFromTerminal(PLAN)

    expect(app.place()).toMatchObject({ kind: 'document' })
    expect(app.shownDocument()?.path).toBe(PLAN)
    expect(app.documents()).toEqual([])

    await app.setDocumentsView('history')
    expect(app.documents().map(doc => doc.path)).toEqual([PLAN])
  })

  it('the picker, a typed path and Finder add', async () => {
    const world = await worldWithFiles()
    world.documents.files['/Users/you/finder.md'] = 'From Finder.'
    const app = await boot(world)
    await app.select('documents')

    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    await app.passTime(1000)
    await app.openDocumentByPath(NOTES)
    await app.passTime(1000)
    await app.openWithRvu(['/Users/you/finder.md'])

    expect(app.documents().map(doc => doc.path)).toEqual(['/Users/you/finder.md', NOTES, PLAN])
  })

  it('adding a temporary document puts it in Added', async () => {
    const app = await boot(await worldWithFiles())
    await app.openDocumentFromTerminal(PLAN)
    await app.addShownDocument()

    expect(app.documents().map(doc => doc.path)).toEqual([PLAN])
  })

  it('commenting on a temporary document adds it', async () => {
    const app = await boot(await worldWithFiles())
    await app.openDocumentFromTerminal(PLAN)
    await app.commentOnDocument('Steps', 'Which ones?')

    expect(app.documents().map(doc => doc.path)).toEqual([PLAN])
  })

  it('a linked document opened beside the list shows though it isn’t added', async () => {
    const { app } = await worldWithPlanShown()
    await app.followDocumentLink(NOTES)

    expect(app.shownDocument()?.path).toBe(NOTES)
    expect(app.documents().map(doc => doc.path)).toEqual([PLAN])
  })

  it('stepping follows the view', async () => {
    const { app } = await worldWithPlanShown()
    await app.passTime(1000)
    await app.followDocumentLink(NOTES)

    await app.stepDocument('next')
    expect(app.shownDocument()?.path).toBe(PLAN)

    await app.setDocumentsView('history')
    await app.showDocument(NOTES)
    await app.stepDocument('next')
    expect(app.shownDocument()?.path).toBe(PLAN)
    await app.stepDocument('previous')
    expect(app.shownDocument()?.path).toBe(NOTES)
  })

  it('keeps temporary documents temporary across a restart', async () => {
    let app = await boot(await worldWithFiles())
    await app.openDocumentFromTerminal(PLAN)

    app = await app.restart()
    await app.select('documents')
    expect(app.documents()).toEqual([])
    await app.setDocumentsView('history')
    expect(app.documents().map(doc => doc.path)).toEqual([PLAN])
  })
})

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

  it('opens the picked document in full view with Enter, rather than going into the reader', async () => {
    const world = await worldWithFiles()
    const app = await boot(world)
    await app.select('documents')
    world.documents.chosen = PLAN
    await app.openDocumentFromPicker()
    const reader = document.createElement('div')
    reader.tabIndex = -1
    reader.dataset.arrowScroll = ''
    document.body.append(reader)
    onTestFinished(() => reader.remove())

    await app.shortcut('openHighlighted')

    expect(app.place()).toMatchObject({ kind: 'document' })
    expect(document.activeElement).not.toBe(reader)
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

  it('opens a markdown file dropped on the window', async () => {
    const app = await boot(await worldWithFiles())

    await app.dropFiles([NOTES], document.body)

    expect(app.place()).toMatchObject({ kind: 'document' })
    expect(app.shownDocument()?.path).toBe(NOTES)
    expect(app.documents().map(doc => doc.path)).toEqual([NOTES])
  })

  it('leaves a markdown file dropped on a text field to the field', async () => {
    const app = await boot(await worldWithFiles())
    const field = document.body.appendChild(document.createElement('input'))
    onTestFinished(() => field.remove())

    await app.dropFiles([NOTES], field)

    expect(app.shownDocument()).toBeNull()
  })

  it('ignores other files dropped on the window', async () => {
    const app = await boot(await worldWithFiles())

    await app.dropFiles(['/Users/you/shot.png'], document.body)

    expect(app.shownDocument()).toBeNull()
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

describe('commenting on documents', () => {
  it('saves a comment on the words picked, with the text they were picked in', async () => {
    const { world, app } = await worldWithPlanShown()

    await app.commentOnDocument('Steps', 'Which ones?')

    expect(app.documentComments()).toEqual([{ body: 'Which ones?', words: ['Steps'], status: 'unsent' }])
    const { documents, comments } = await savedDocuments(world)
    expect(documents[0]?.seenText).toBe(TEXT)
    expect(comments).toMatchObject([{ body: 'Which ones?', places: [{ quote: 'Steps' }] }])
  })

  it('keeps the comments across a restart', async () => {
    const { app } = await worldWithPlanShown()
    await app.commentOnDocument('Redis', 'We don’t run it.')
    await app.commentOnDocument('Steps', 'Which ones?')

    const restarted = await app.restart()
    await restarted.select('documents')

    expect(restarted.documentComments().map(comment => comment.body)).toEqual(['Which ones?', 'We don’t run it.'])
  })

  it('adds more words to a comment', async () => {
    const { world, app } = await worldWithPlanShown()
    await app.commentOnDocument('Redis', 'One setting for both.')

    await app.addWordsToDocumentComment('One setting for both.', 'Steps')

    expect(app.documentComments()).toEqual([
      { body: 'One setting for both.', words: ['Steps', 'Redis'], status: 'unsent' },
    ])
    expect((await savedDocuments(world)).comments).toHaveLength(1)
  })

  it('copies the unsent comments as a round, and only new ones in the next', async () => {
    const { world, app } = await worldWithPlanShown()
    await app.commentOnDocument('Steps', 'Which ones?')
    await app.commentOnDocument('Redis', 'We don’t run it.')

    await app.copyDocumentForAgent()

    expect(world.copied[0]).toMatch(/^Feedback on ~\/plans\/login.md, round 1\.\n/)
    expect(world.copied[0]).toContain('2. Line 5, “Redis”\n   > Counted in Redis.\n\n   We don’t run it.\n')
    expect(world.toasts.map(toast => toast.title)).toContain('Copied 2 comments for round 1')
    expect(app.documentComments().map(comment => comment.status)).toEqual(['sent round 1', 'sent round 1'])

    await app.commentOnDocument('login', 'With SSO?')
    await app.copyDocumentForAgent()

    expect(world.copied[1]).toContain('login.md, round 2.')
    expect(world.copied[1]).toContain('With SSO?')
    expect(world.copied[1]).not.toContain('Which ones?')
    expect(world.toasts.map(toast => toast.title)).toContain('Copied 1 comment for round 2')
    const { documents, rounds } = await savedDocuments(world)
    expect(rounds).toMatchObject([
      { round: 1, text: TEXT },
      { round: 2, text: TEXT },
    ])
    expect(documents[0]?.lastRound?.round).toBe(2)
  })

  it('copies the comments of the document shown with C A', async () => {
    const { world, app } = await worldWithPlanShown()
    await app.commentOnDocument('Steps', 'Which ones?')

    await app.shortcut('copyForAgent')

    expect(world.copied).toHaveLength(1)
    expect(app.documentComments()).toMatchObject([{ status: 'sent round 1' }])
  })

  it('hides the comments with H, and shows them again for a new one', async () => {
    const { app } = await worldWithPlanShown()

    await app.shortcut('toggleDocumentMarks')
    expect(app.setting('documentMarksHidden')).toBe(true)

    await app.startDocumentComment('Steps', 'Which ones?')
    expect(app.setting('documentMarksHidden')).toBe(false)
  })

  it('leaves H alone while no document is shown', async () => {
    const { app } = await worldWithPlanShown()
    await app.select('inbox')

    await app.shortcut('toggleDocumentMarks')

    expect(app.setting('documentMarksHidden')).toBe(false)
  })

  it('makes a sent comment unsent when it’s edited', async () => {
    const { app } = await worldWithPlanShown()
    await app.commentOnDocument('Steps', 'Which ones?')
    await app.copyDocumentForAgent()

    await app.editDocumentComment('Which ones?', 'List them.')

    expect(app.documentComments()).toEqual([{ body: 'List them.', words: ['Steps'], status: 'unsent' }])
  })

  it('hides a resolved comment until resolved ones are shown, also after a restart', async () => {
    const { app } = await worldWithPlanShown()
    await app.commentOnDocument('Steps', 'Which ones?')
    await app.copyDocumentForAgent()

    await app.resolveDocumentComment('Which ones?')
    expect(app.documentComments()).toEqual([])

    await app.showResolvedDocumentComments()
    expect(app.documentComments()).toMatchObject([{ body: 'Which ones?', status: 'resolved round 1' }])

    const restarted = await app.restart()
    await restarted.select('documents')
    expect(restarted.documentComments()).toHaveLength(1)
  })

  it('deletes a comment with the images in it, and no others', async () => {
    const { world, app } = await worldWithPlanShown()
    const documentId = (await savedDocuments(world)).documents[0]!.id
    const first = await tauri.saveCommentImage(documentId, 'one.png', new Uint8Array([1]))
    const second = await tauri.saveCommentImage(documentId, 'two.png', new Uint8Array([2]))
    const body = `Like this:\n\n${localImageMarkdown('shot.png', first)}`
    await app.commentOnDocument('Steps', body)
    await app.commentOnDocument('Redis', localImageMarkdown('shot.png', second))

    await app.deleteDocumentComment(body)

    expect(app.documentComments()).toHaveLength(1)
    expect((await savedDocuments(world)).comments).toHaveLength(1)
    expect(world.documents.commentImages).toEqual([second])
  })

  it('removes a document with its comments, rounds and images', async () => {
    const { world, app } = await worldWithPlanShown()
    const documentId = (await savedDocuments(world)).documents[0]!.id
    const image = await tauri.saveCommentImage(documentId, 'one.png', new Uint8Array([1]))
    await app.commentOnDocument('Steps', localImageMarkdown('shot.png', image))
    await app.copyDocumentForAgent()

    await app.removeShownDocument()

    expect(await savedDocuments(world)).toEqual({ documents: [], comments: [], rounds: [] })
    expect(world.documents.commentImages).toEqual([])
  })

  it('starts no round when the clipboard can’t be written', async () => {
    const { world, app } = await worldWithPlanShown()
    await app.commentOnDocument('Steps', 'Which ones?')
    world.copyError = new Error('The clipboard is locked')

    await app.copyDocumentForAgent()

    expect(world.toasts.map(toast => toast.title)).toContain('The clipboard is locked')
    expect(app.documentComments()).toMatchObject([{ status: 'unsent' }])
    const { documents, rounds } = await savedDocuments(world)
    expect(rounds).toEqual([])
    expect(documents[0]?.lastRound).toBeNull()
  })

  it('keeps the app’s shortcuts on while words are picked', async () => {
    const { app } = await worldWithPlanShown()
    const { useDocuments } = await import('~/composables/useDocuments')
    const { shownDocumentId } = useDocuments()
    const { useKeyboardShortcuts } = await import('~/composables/useKeyboardShortcuts')
    const { usePreferences } = await import('~/composables/usePreferences')
    const menu = (await import('~/components/documents/SelectionMenu.vue')) as {
      default: typeof SelectionMenuComponent
    }
    stubLayout()
    const range = document.createRange()
    range.getClientRects = () => [] as unknown as DOMRectList
    range.getBoundingClientRect = () => new DOMRect()
    const Host = defineComponent({
      setup() {
        useKeyboardShortcuts()
        const picked = { source: { start: 0, end: 5 }, range }
        return () => h(menu.default, { documentId: shownDocumentId.value!, picked })
      },
    })

    const page = mount(Host, { attachTo: document.body, global: { stubs: { AppTooltip: passThrough } } })
    onTestFinished(() => page.unmount())
    await app.passTime(10)
    expect(document.body.textContent).toContain('Comment')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true }))
    await app.passTime(1000)

    expect(usePreferences().documentMarksHidden.value).toBe(true)
  })

  it('takes in the words the keyboard adds to the selection, until the text changes', async () => {
    const { app } = await worldWithPlanShown()
    const text = (await import('~/components/documents/CommentedText.vue')) as {
      default: typeof CommentedTextComponent
    }
    stubLayout()
    const Menu = defineComponent({ props: { picked: { type: Object, required: true } }, setup: () => () => null })
    const page = mount(text.default, {
      attachTo: document.body,
      props: {
        documentId: 'd1',
        text: 'Steps for login.',
        html: '<p><span data-s="0" data-e="16">Steps for login.</span></p>',
        title: 'Plan',
        facts: '',
        comments: [],
        changeBands: [],
      },
      global: { stubs: { DocumentsSelectionMenu: Menu } },
    })
    onTestFinished(() => page.unmount())
    const words = page.get('[data-s]').element.firstChild!
    const pickedSource = () => (page.getComponent(Menu).props('picked') as PickedWords).source

    window.getSelection()!.setBaseAndExtent(words, 0, words, 5)
    await page.trigger('mouseup')
    await app.passTime(50)
    expect(pickedSource()).toEqual({ start: 0, end: 5 })

    window.getSelection()!.extend(words, 9)
    document.dispatchEvent(new Event('selectionchange'))
    await app.passTime(50)
    expect(pickedSource()).toEqual({ start: 0, end: 9 })

    // Their offsets mean nothing in another text.
    await page.setProps({ text: 'New. Steps for login.' })
    expect(page.findComponent(Menu).exists()).toBe(false)
  })

  it('keeps the cursor in a card between the blocks when the text around it changes', async () => {
    const { app } = await worldWithPlanShown()
    const text = (await import('~/components/documents/CommentedText.vue')) as {
      default: typeof CommentedTextComponent
    }
    stubLayout()
    const htmlWith = (words: string) =>
      `<p>${words}</p><div class="doc-inline-comments" data-comments="${NEW_COMMENT_ID}"></div>`
    const page = mount(text.default, {
      attachTo: document.body,
      props: {
        documentId: 'd1',
        text: 'Steps.',
        html: htmlWith('Steps.'),
        title: 'Plan',
        facts: '',
        comments: [{ id: NEW_COMMENT_ID, places: [] }],
        changeBands: [],
      },
      global: {
        stubs: {
          DocumentsCommentById: defineComponent(
            () => () => h('div', { contenteditable: 'true', tabindex: 0 }, 'A thought'),
          ),
        },
      },
    })
    onTestFinished(() => page.unmount())
    await app.passTime(10)
    const editor = document.querySelector<HTMLElement>('[contenteditable]')!
    editor.focus()
    window.getSelection()!.collapse(editor.firstChild, 2)

    await page.setProps({ text: 'New steps.', html: htmlWith('New steps.') })
    await app.passTime(10)

    expect(document.activeElement).toBe(editor)
    expect(window.getSelection()).toMatchObject({ focusNode: editor.firstChild, focusOffset: 2 })
  })

  it('keeps what was typed into a comment when its card goes and comes back', async () => {
    const { app } = await worldWithPlanShown()
    await app.commentOnDocument('Steps', 'Which ones?')

    const card = await mountFirstCard()
    await card.get('[data-test="Edit"]').trigger('click')
    await card.get('textarea').setValue('Which ones exactly?')
    card.unmount()

    const again = await mountFirstCard()
    expect(again.get('textarea').element.value).toBe('Which ones exactly?')

    await again.get('[data-test="Edit"]').trigger('click')
    expect(again.get('textarea').element.value).toBe('Which ones exactly?')
    again.unmount()
  })

  it('keeps the editor open with its text when saving fails', async () => {
    const { world, app } = await worldWithPlanShown()
    await app.commentOnDocument('Steps', 'Which ones?')
    const card = await mountFirstCard()
    await card.get('[data-test="Edit"]').trigger('click')
    await card.get('textarea').setValue('Which ones exactly?')

    vi.spyOn(world.db, 'batch').mockRejectedValueOnce(new Error('The disk is full'))
    await card.get('[data-test="submit"]').trigger('click')
    await app.passTime(10)

    expect(card.get('textarea').element.value).toBe('Which ones exactly?')
    expect(app.documentComments()).toMatchObject([{ body: 'Which ones?' }])
    card.unmount()
  })

  it('keeps the comment being written until it’s added, and takes the words picked next while it’s empty', async () => {
    const { app } = await worldWithPlanShown()

    await app.startDocumentComment('Steps', '')
    await app.startDocumentComment('login', 'Which one?')
    expect(app.documentDraft()).toEqual({ body: 'Which one?', words: ['login'] })

    await app.pickDocumentWords('Redis')
    expect(app.documentDraft()).toEqual({ body: 'Which one?', words: ['login'] })
  })

  it('shows the hidden comment being written again instead of starting another', async () => {
    const { app } = await worldWithPlanShown()
    const { usePreferences } = await import('~/composables/usePreferences')
    await app.startDocumentComment('Steps', 'Which ones?')
    await app.shortcut('toggleDocumentMarks')
    expect(usePreferences().documentMarksHidden.value).toBe(true)

    await app.pickDocumentWords('Redis')

    expect(usePreferences().documentMarksHidden.value).toBe(false)
    expect(app.documentDraft()).toEqual({ body: 'Which ones?', words: ['Steps'] })
  })

  it('keeps a comment being written on each document', async () => {
    const { app } = await worldWithPlanShown()
    await app.startDocumentComment('Steps', 'Which ones?')

    await app.openDocumentByPath(NOTES)
    await app.startDocumentComment('notes', 'On what?')
    expect(app.documentDraft()?.body).toBe('On what?')

    await app.showDocument(PLAN)
    expect(app.documentDraft()).toEqual({ body: 'Which ones?', words: ['Steps'] })
  })

  it('drops the comment being written on Escape only while it’s empty', async () => {
    const { app } = await worldWithPlanShown()
    await app.startDocumentComment('Steps', 'Which ones?')
    const card = await mountDraftCard()

    await card.get('textarea').trigger('keydown', { key: 'Escape' })
    expect(app.documentDraft()?.body).toBe('Which ones?')

    await card.get('textarea').setValue(' ')
    await card.get('textarea').trigger('keydown', { key: 'Escape' })
    expect(app.documentDraft()).toBeNull()
    card.unmount()
  })

  it('asks before removing a document with a comment being written', async () => {
    const { world, app } = await worldWithPlanShown()
    await app.startDocumentComment('Steps', 'Which ones?')
    const reader = await mountReaderBesideTheList()
    const remove = async () => {
      await reader
        .findAll('button')
        .find(button => button.text() === 'Remove from Documents')!
        .trigger('click')
    }

    // Without its text, the reader offers the removal right there.
    await app.focus(false)
    delete world.documents.files[PLAN]
    await app.passTime(1000)
    await app.focus(true)
    await remove()
    expect(app.confirmQuestion()).toEqual({
      title: 'Remove this document?',
      description: 'The comment you’re writing is deleted with it.',
      details: [],
    })
    await app.answerConfirm(false)
    expect(app.documents()).toHaveLength(1)

    await remove()
    await app.answerConfirm(true)
    expect(app.documents()).toEqual([])
    reader.unmount()
  })
})

describe('following a document as it is revised', () => {
  const REVISED = TEXT.replace('in Redis', 'in a table')
  /** Redis is still there, so only the document changed. */
  const REVISED_ELSEWHERE = TEXT.replace('Steps for', 'What to do for')

  /** On screen in a focused window, with a comment on “Redis”. */
  async function planWithComment({ sent }: { sent: boolean }) {
    const { world, app } = await worldWithPlanShown()
    await app.focus(true)
    await app.commentOnDocument('Redis', 'We don’t run it.')
    if (sent) await app.copyDocumentForAgent()
    return { world, app }
  }

  const textShown = (app: App) => {
    const content = app.shownDocument()?.content
    return content?.state === 'ready' ? content.text : null
  }

  /** The places of the first comment that the reader marks, as its text has them. */
  const marksIn = (reader: Awaited<ReturnType<typeof mountReaderBesideTheList>>) =>
    (reader.getComponent({ name: 'DocumentsCommentedText' }).props('comments') as MarkedComment[])[0]!.places

  it('shows the new text, with a sent comment saying its words changed', async () => {
    const { world, app } = await planWithComment({ sent: true })

    reviseDocument(world, PLAN, REVISED)
    await app.passTime(5000)

    expect(textShown(app)).toBe(REVISED)
    expect(app.documentWords()).toEqual([{ body: 'We don’t run it.', state: 'changed', now: ['a table'] }])
    const { documents, comments } = await savedDocuments(world)
    const place = comments[0]!.places[0]!
    expect(documents[0]!.seenText).toBe(REVISED)
    expect(REVISED.slice(place.start, place.end)).toBe('a table')
  })

  it('takes an unsent comment’s words as they are now to the agent', async () => {
    const { world, app } = await planWithComment({ sent: false })

    reviseDocument(world, PLAN, REVISED)
    await app.passTime(5000)
    expect(app.documentWords()).toMatchObject([{ state: 'same', now: ['a table'] }])

    await app.copyDocumentForAgent()
    expect(world.copied[0]).toContain('1. Line 5, “a table”\n   > Counted in a table.')
  })

  it('waits until the agent is done writing the file', async () => {
    const { world, app } = await planWithComment({ sent: true })
    const expectNothingNew = () => {
      expect(textShown(app)).toBe(TEXT)
      expect(app.documentWords()).toMatchObject([{ state: 'same', now: ['Redis'] }])
    }

    reviseDocument(world, PLAN, '')
    for (let i = 0; i < 2; i++) {
      await app.passTime(500)
      expectNothingNew()
    }
    reviseDocument(world, PLAN, REVISED)
    for (let i = 0; i < 3; i++) {
      await app.passTime(500)
      expectNothingNew()
    }

    await app.passTime(3000)
    expect(app.documentWords()).toMatchObject([{ state: 'changed', now: ['a table'] }])
  })

  it('shows a document without comments as it is being written', async () => {
    const { world, app } = await worldWithPlanShown()

    await app.passTime(1500)
    reviseDocument(world, PLAN, REVISED)
    await app.passTime(1000)

    expect(textShown(app)).toBe(REVISED)
  })

  it('carries the comments when the file was revised while rvu was closed', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.select('inbox')
    app.shutdown()
    reviseDocument(world, PLAN, REVISED)
    await app.passTime(5000)

    const restarted = await boot(world)
    await restarted.focus(true)
    const { documents, comments } = await savedDocuments(world)
    expect(documents[0]).toMatchObject({ seenText: REVISED, unread: true })
    expect(comments[0]!.places[0]).toMatchObject({ quote: 'Redis', start: REVISED.indexOf('a table') })

    await restarted.select('documents')
    expect(restarted.documentWords()).toMatchObject([{ state: 'changed' }])
    expect((await savedDocuments(world)).documents[0]!.unread).toBe(false)
  })

  it('shows the text the comments are on while a file revised before the start is still being written', async () => {
    const { world, app } = await planWithComment({ sent: true })
    app.shutdown()
    reviseDocument(world, PLAN, 'Half')

    const restarted = await boot(world)
    expect(textShown(restarted)).toBe(TEXT)
    expect(restarted.documentWords()).toMatchObject([{ state: 'same', now: ['Redis'] }])
  })

  it('keeps the comment being written on its words, and marks nothing once they are deleted', async () => {
    const { world, app } = await worldWithPlanShown()
    await app.startDocumentComment('Steps', 'Which ones?')
    const reader = await mountReaderBesideTheList()
    onTestFinished(() => reader.unmount())

    const added = TEXT.replace('Steps', 'A new paragraph.\n\nSteps')
    reviseDocument(world, PLAN, added)
    await app.passTime(5000)
    expect(app.documentDraft()).toEqual({ body: 'Which ones?', words: ['Steps'] })
    expect(marksIn(reader).map(({ start, end }) => added.slice(start, end))).toEqual(['Steps'])

    reviseDocument(world, PLAN, '# Login plan\n\nCounted in Redis.')
    await app.passTime(5000)
    expect(marksIn(reader)).toEqual([])

    await app.addDocumentComment()
    expect(app.documentDraft()).toBeNull()
    expect(app.documentWords()).toEqual([{ body: 'Which ones?', state: 'gone', now: [''] }])
  })

  it('is the user’s turn once the agent revised it, until they look at it', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.openDocumentByPath(NOTES)
    await app.select('inbox')
    await app.focus(false)
    reviseDocument(world, PLAN, REVISED_ELSEWHERE)
    await app.passTime(5000)
    await app.focus(true)

    expect(app.documentsYourTurn()).toEqual([PLAN])
    expect(app.documentsCount()).toBe(1)
    expect(app.documentStatus(PLAN)).toBe('Changed since round 1')

    await app.select('documents')
    await app.showDocument(PLAN)
    expect(app.documentsCount()).toBe(0)
    expect(app.documentsYourTurn()).toEqual([PLAN])

    await app.showDocument(NOTES)
    expect(app.documentsYourTurn()).toEqual([])
  })

  it('stays unseen while rvu shows it behind another window', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.focus(false)
    reviseDocument(world, PLAN, REVISED_ELSEWHERE)
    await app.passTime(5000)
    expect(textShown(app)).toBe(REVISED_ELSEWHERE)
    expect(app.documentsCount()).toBe(1)

    await app.focus(true)
    expect(app.documentsCount()).toBe(0)
    expect(app.documentsYourTurn()).toEqual([PLAN])

    await app.focus(false)
    await app.focus(true)
    expect(app.documentsYourTurn()).toEqual([PLAN])
  })

  describe('in the reader', () => {
    const PLAN_TEXT = '# Login plan\n\n## Goal\n\nOne login.\n\n## Storage\n\nCounted in Redis.\n'
    const PLAN_REVISED = PLAN_TEXT.replace('Counted in Redis.', 'It’s all in a table now.')

    async function sentPlanInReader() {
      const { world, app } = await worldWithPlanShown(PLAN_TEXT)
      await app.focus(true)
      await app.commentOnDocument('One login', 'With SSO?')
      await app.copyDocumentForAgent()

      const reader = await mountReaderBesideTheList()
      onTestFinished(() => reader.unmount())
      await reader.get('button[aria-label="Contents"]').trigger('click')
      return {
        world,
        app,
        reader,
        changes: () => reader.getComponent({ name: 'DocumentsBarActions' }).props('changes') as number | null,
        changedSections: () => [
          ...(reader.getComponent({ name: 'DocumentsToc' }).props('changed') as Set<string | null>),
        ],
        toggle: () =>
          reader
            .findAll('button')
            .find(button => button.text().startsWith('Since round 1'))!
            .trigger('click'),
      }
    }

    it('counts what changed since the round and says in which sections, until the next one', async () => {
      const { world, app, changes, changedSections } = await sentPlanInReader()
      expect(changes()).toBeNull()

      reviseDocument(world, PLAN, PLAN_REVISED)
      await app.passTime(5000)
      expect(changes()).toBe(1)
      expect(changedSections()).toEqual(['doc-storage'])

      await app.commentOnDocument('table', 'Which one?')
      await app.copyDocumentForAgent()
      expect(changes()).toBeNull()
      expect(changedSections()).toEqual([])
    })

    it('has nothing to show for lines wrapped elsewhere', async () => {
      const { world, app, changes } = await sentPlanInReader()

      reviseDocument(world, PLAN, PLAN_TEXT.replace('Counted in', 'Counted\nin'))
      await app.passTime(5000)

      expect(changes()).toBeNull()
    })

    it('hides the changes with the toggle, and shows them with the comments again', async () => {
      const { world, app, changes, changedSections, toggle } = await sentPlanInReader()
      reviseDocument(world, PLAN, PLAN_REVISED)
      await app.passTime(5000)

      await toggle()
      expect(changedSections()).toEqual([])
      expect(changes()).toBe(1)

      await app.shortcut('toggleDocumentMarks')
      await toggle()
      expect(app.setting('documentMarksHidden')).toBe(false)
      expect(changedSections()).toEqual(['doc-storage'])
    })
  })

  it('isn’t the user’s turn when the agent only wrapped its lines again', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.focus(false)
    reviseDocument(world, PLAN, TEXT.replace('Counted in', 'Counted\nin'))
    await app.passTime(5000)

    expect(app.documentsCount()).toBe(0)
    expect(app.documentWords()).toMatchObject([{ state: 'same' }])
  })

  it('goes from one changed document to the next with J', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.passTime(1000)
    await app.openDocumentByPath(NOTES)
    await app.commentOnDocument('notes', 'On what?')
    await app.copyDocumentForAgent()
    await app.select('inbox')
    await app.focus(false)
    reviseDocument(world, PLAN, REVISED_ELSEWHERE)
    reviseDocument(world, NOTES, 'Only notes, no heading.')
    await app.passTime(5000)
    await app.focus(true)

    await app.select('documents')
    expect(app.shownDocument()?.path).toBe(NOTES)
    await app.stepDocument('next')

    expect(app.shownDocument()?.path).toBe(PLAN)
    expect(app.documentsYourTurn()).toEqual([PLAN])
  })

  it('stays the user’s turn after they looked until its changed comments are resolved', async () => {
    const { world, app } = await planWithComment({ sent: true })
    reviseDocument(world, PLAN, REVISED)
    await app.passTime(5000)
    expect(app.documentsCount()).toBe(1)
    expect(app.documentStatus(PLAN)).toBe('Round 1 · 1 comment to check')

    await app.resolveDocumentComment('We don’t run it.')
    expect(app.documentsCount()).toBe(0)
  })

  it('is the agent’s turn again with a new round', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.focus(false)
    reviseDocument(world, PLAN, REVISED_ELSEWHERE)
    await app.passTime(5000)
    expect(app.documentsCount()).toBe(1)

    await app.commentOnDocument('login', 'With SSO?')
    await app.copyDocumentForAgent()

    expect(app.documentsCount()).toBe(0)
    expect((await savedDocuments(world)).documents[0]).toMatchObject({ unread: false, lastRound: { round: 2 } })
  })

  it('leaves an unchanged document where it was in the list when it’s opened', async () => {
    const { app } = await planWithComment({ sent: true })
    await app.openDocumentByPath(NOTES)

    await app.showDocument(PLAN)

    expect(app.documentsYourTurn()).toEqual([])
  })

  it('keeps showing the same document after a restart when another one is revised', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.passTime(1000)
    await app.openDocumentByPath(NOTES)
    const restarted = await app.restart()
    expect(restarted.shownDocument()?.path).toBe(NOTES)

    reviseDocument(world, PLAN, REVISED)
    await restarted.passTime(5000)
    await restarted.focus(true)

    expect(restarted.documentsYourTurn()).toEqual([PLAN])
    expect(restarted.shownDocument()?.path).toBe(NOTES)
  })

  it('keeps what a listed document says when its file can’t be read for a moment', async () => {
    const { world, app } = await planWithComment({ sent: true })
    await app.openDocumentByPath(NOTES)
    await app.focus(false)
    delete world.documents.files[PLAN]
    await app.focus(true)

    expect(app.documentsYourTurn()).toEqual([])
    expect(app.documentStatus(PLAN)).toBe('Round 1 sent')
  })

  it('says so when the new text can’t be saved, and still shows it', async () => {
    const { world, app } = await planWithComment({ sent: true })
    // What else is saved a moment later, such as the view.
    await app.passTime(1000)
    vi.spyOn(world.db, 'batch').mockRejectedValueOnce(new Error('The disk is full'))

    reviseDocument(world, PLAN, REVISED)
    await app.passTime(5000)

    expect(world.toasts.map(toast => toast.title)).toContain('Couldn’t save the document’s new text: The disk is full')
    expect(textShown(app)).toBe(REVISED)
    expect(app.documentWords()).toMatchObject([{ state: 'changed' }])
  })
})

describe('the words a comment is on', () => {
  const NOW = 'Counted in the `rate_limits` table, once a day.'

  const on = (quote: string, words: string): CommentPlace => {
    const start = NOW.indexOf(words)
    return { start, end: start + words.length, quote, context: quote }
  }
  const day = on('once a day', 'once a day')
  const redis = on('Redis', 'the `rate_limits` table')
  const gone = on('in memory', '')

  async function linesFor(...places: CommentPlace[]) {
    const words = (await import('~/components/documents/CommentWords.vue')) as { default: typeof CommentWordsComponent }
    // Each line has its own tooltip.
    const Line = defineComponent(
      (_props, { slots }) =>
        () =>
          h('p', slots.default?.()),
    )
    const footer = mount(words.default, {
      props: { places, text: NOW },
      global: { stubs: { AppTooltip: Line } },
    })
    return footer.findAll('p').map(line => line.text().replace(/\s+/g, ' '))
  }

  it('are quoted while they’re unchanged', async () => {
    expect(await linesFor(day)).toEqual(['“once a day”'])
    expect(await linesFor(day, day)).toEqual(['“once a day” · 1 more place'])
  })

  it('show what they were and what they are now once they changed', async () => {
    expect(await linesFor(redis)).toEqual(['Before: “Redis”', 'Now: “the rate_limits table”'])
  })

  it('show only what they were once they’re gone', async () => {
    expect(await linesFor(gone)).toEqual(['Before: “in memory”'])
  })

  it('are those of the first place that changed', async () => {
    expect(await linesFor(day, redis)).toEqual(['Before: “Redis”', 'Now: “the rate_limits table” · 1 more place'])
  })
})

/** Only its content, for what needs the app's providers around it. */
const passThrough = defineComponent({
  inheritAttrs: false,
  setup:
    (_props, { slots }) =>
    () =>
      slots.default?.(),
})

/** A plain text field for the editor, with a button that submits it. */
const PlainEditor = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: String, required: true } },
  emits: ['update:modelValue', 'submit'],
  setup(props, { emit, expose }) {
    expose({ focus: () => {} })
    return () => [
      h('textarea', {
        value: props.modelValue,
        onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLTextAreaElement).value),
      }),
      h('button', { 'data-test': 'submit', onClick: () => emit('submit') }),
    ]
  },
})

/** The card of the document's first comment, with its menu open. */
async function mountFirstCard() {
  const { useDocuments } = await import('~/composables/useDocuments')
  const { useDocumentComments } = await import('~/composables/useDocumentComments')
  const card = (await import('~/components/documents/Comment.vue')) as { default: typeof CommentComponent }
  const comment = useDocumentComments().commentsOf(useDocuments().shownDocumentId.value!)[0]!

  const Menu = defineComponent({
    inheritAttrs: false,
    props: { items: { type: Array as PropType<DropdownMenuItem[]>, required: true } },
    setup: props => () =>
      props.items.map(item =>
        h('button', { 'data-test': item.label, onClick: (event: Event) => item.onSelect?.(event) }),
      ),
  })
  return mount(card.default, {
    props: { comment, selected: false },
    global: { stubs: { AppTooltip: passThrough, UDropdownMenu: Menu, EditorReplyEditor: PlainEditor } },
  })
}

/** The card of the comment being written on the document shown. */
async function mountDraftCard() {
  const { useDocuments } = await import('~/composables/useDocuments')
  const { useCommentWriting } = await import('~/composables/useCommentWriting')
  const card = (await import('~/components/documents/NewComment.vue')) as { default: typeof NewCommentComponent }
  const { draftOf } = useCommentWriting()
  const documentId = useDocuments().shownDocumentId.value!
  const Host = defineComponent({
    setup: () => () => {
      const draft = draftOf(documentId)
      return draft && h(card.default, { draft })
    },
  })
  return mount(Host, { global: { stubs: { AppTooltip: passThrough, EditorReplyEditor: PlainEditor } } })
}

/** The reader as the detail pane shows it beside the list: one per document. Its text and contents are the stories' job. */
async function mountReaderBesideTheList() {
  const { useDocuments } = await import('~/composables/useDocuments')
  const reader = (await import('~/components/documents/Reader.vue')) as { default: typeof ReaderComponent }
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
        DocumentsCommentedText: true,
        DocumentsToc: defineComponent({
          name: 'DocumentsToc',
          props: { changed: { type: Object, required: true } },
          setup: () => () => h('nav', { 'data-test': 'contents' }),
        }),
      },
    },
  })
}
