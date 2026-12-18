import { mount } from '@vue/test-utils'
import { describe, expect, it, onTestFinished } from 'vitest'
import { defineComponent } from 'vue'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { CONTENT_LINE } from '~/lib/contentPane'
import { boot, type App } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

/** The inbox with two threads, the app's keys on, and a content pane with a text field in it, which records how it's scrolled. */
async function inboxWithPane(): Promise<{
  app: App
  pane: HTMLElement
  field: HTMLTextAreaElement
  scrolled: number[]
}> {
  const world = createWorld()
  for (const number of [1, 2]) {
    const pullRequest = pr(number, { title: `PR ${number}`, author: me })
    const thread = codeThread(pullRequest, `T${number}`)
    world.github.seed(
      snapshot(pullRequest, {
        threads: [thread],
        events: [comment(thread.key, pullRequest.key, anna, `2025-12-31T1${number}:00:00Z`)],
      }),
    )
  }
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.select('inbox')

  const { useKeyboardShortcuts } = await import('~/composables/useKeyboardShortcuts')
  const keys = mount(
    defineComponent({
      setup() {
        useKeyboardShortcuts()
        return () => null
      },
    }),
    { attachTo: document.body },
  )
  const pane = document.createElement('div')
  pane.tabIndex = -1
  pane.dataset.arrowScroll = ''
  // jsdom lays nothing out, so it has no scrolling.
  const scrolled: number[] = []
  pane.scrollBy = ((options: ScrollToOptions) => scrolled.push(options.top ?? 0)) as typeof pane.scrollBy
  const field = document.createElement('textarea')
  pane.append(field)
  document.body.append(pane)
  onTestFinished(() => {
    keys.unmount()
    pane.remove()
  })
  return { app, pane, field, scrolled }
}

/** Presses a key where focus is, and says whether the app took it from the browser. */
function press(key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  return event.defaultPrevented
}

describe('moving between the list and the content', () => {
  it('goes into the content with l or →, and back with h, ← or Esc', async () => {
    const { pane } = await inboxWithPane()

    for (const [into, back] of [
      ['l', 'h'],
      ['ArrowRight', 'ArrowLeft'],
      ['ArrowRight', 'Escape'],
    ] as const) {
      press(into)
      expect(document.activeElement, into).toBe(pane)
      press(back)
      expect(document.activeElement, back).toBe(document.body)
    }
  })

  it('leaves → to the content once in it, and ← to the page outside it', async () => {
    await inboxWithPane()
    expect(press('ArrowLeft')).toBe(false)

    press('l')
    expect(press('ArrowRight')).toBe(false)
  })

  it('moves the list with ↓ outside the content, and not from inside it', async () => {
    const { app } = await inboxWithPane()
    await app.stepThread('previous')
    const first = app.place().threadKey

    expect(press('ArrowDown')).toBe(true)
    await app.passTime(10)
    const second = app.place().threadKey
    expect(second).not.toBe(first)

    press('l')
    press('ArrowDown')
    await app.passTime(10)
    expect(app.place().threadKey).toBe(second)
  })

  it('scrolls the content with ↓ and ↑, which WebKit leaves alone without a text cursor', async () => {
    const { scrolled } = await inboxWithPane()

    press('l')
    expect(press('ArrowDown')).toBe(true)
    expect(press('ArrowUp')).toBe(true)

    expect(scrolled).toEqual([CONTENT_LINE, -CONTENT_LINE])
  })

  it('keeps focus in the content while j moves the list', async () => {
    const { app, pane } = await inboxWithPane()
    await app.stepThread('previous')
    const first = app.place().threadKey

    press('l')
    press('j')
    await app.passTime(10)

    expect(app.place().threadKey).not.toBe(first)
    expect(document.activeElement).toBe(pane)
  })

  it('leaves Esc to a text field in the content', async () => {
    const { field } = await inboxWithPane()
    field.focus()
    press('Escape')
    expect(document.activeElement).toBe(field)
  })

  it('shows the keys’ marks from a move until the pointer is used', async () => {
    await inboxWithPane()
    const { useKeyboardNavigation } = await import('~/composables/useKeyboardNavigation')
    const { active } = useKeyboardNavigation()
    expect(active.value).toBe(false)

    press('v')
    expect(active.value).toBe(false)

    press('j')
    expect(active.value).toBe(true)

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(active.value).toBe(false)

    press('ArrowRight')
    expect(active.value).toBe(true)
  })

  it('passes Esc on to a dialog, which closes on it from the window', async () => {
    await inboxWithPane()
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const button = document.createElement('button')
    dialog.append(button)
    document.body.append(dialog)
    let reachedWindow = false
    const listen = (event: KeyboardEvent) => {
      if (event.key === 'Escape') reachedWindow = true
    }
    window.addEventListener('keydown', listen)
    onTestFinished(() => {
      window.removeEventListener('keydown', listen)
      dialog.remove()
    })

    button.focus()
    press('Escape')
    expect(reachedWindow).toBe(true)
  })

  it('leaves Esc to an open menu', async () => {
    const { pane } = await inboxWithPane()
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    document.body.append(menu)
    onTestFinished(() => menu.remove())

    pane.focus()
    press('Escape')
    expect(document.activeElement).toBe(pane)
  })
})
