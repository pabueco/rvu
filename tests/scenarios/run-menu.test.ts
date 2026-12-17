import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { commandAction, fileChange, promptAction } from '@core/testing/builders'
import { mount } from '@vue/test-utils'
import { describe, expect, it, onTestFinished } from 'vitest'
import type RunMenuComponent from '~/components/actions/RunMenu.vue'
import { address, CHECKOUT, claude, count, openCommentedApp } from './harness/commentedPr'
import { stubLayout } from './harness/dom'
import type { App } from './harness/driver'
import type { World } from './harness/world'

const test = commandAction()

/** The Run menu of the PR with things to address, open. It sits outside the mounted component, as any popover does. */
async function openMenu(setUp: (app: App) => Promise<void> = async () => {}, informing = false) {
  const opened = await openCommentedApp({}, { agreed: true, informing })
  const { app, pullRequest } = opened
  await app.defineActions([address, count, test])
  await setUp(app)

  stubLayout()
  const component = (await import('~/components/actions/RunMenu.vue')) as { default: typeof RunMenuComponent }
  const wrapper = mount(component.default, { attachTo: document.body, props: { pr: pullRequest } })
  onTestFinished(() => wrapper.unmount())
  const menu = menuOn(app)
  await menu.click('Run')
  return { ...opened, menu }
}

const visible = (element: HTMLElement) => !element.closest('[style*="display: none"]')

/** What the viewer sees and does in the menu, by the names its controls have. */
function menuOn(app: App) {
  const controls = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter(visible)
  const nameOf = (element: HTMLElement) => element.ariaLabel ?? element.textContent.trim()

  function control(name: string | RegExp, selector = 'button') {
    const found = controls(selector).find(element =>
      typeof name === 'string' ? nameOf(element).startsWith(name) : name.test(nameOf(element)),
    )
    if (!found) throw new Error(`No ${selector} called ${name}`)
    return found as HTMLButtonElement
  }

  const note = () => (controls('textarea')[0] as HTMLTextAreaElement | undefined) ?? null
  const countOf = (action: string) => control(new RegExp(`^\\d+ of \\d+ .* for ${action}$`))

  async function click(name: string | RegExp, selector?: string) {
    control(name, selector).click()
    await app.passTime(200)
  }

  return {
    control,
    note,
    click,
    entries: () => controls('[role=option]').map(nameOf),
    async type(text: string) {
      const field = note()!
      field.value = text
      field.dispatchEvent(new Event('input', { bubbles: true }))
      await app.settle()
    },
    count: (action: string) => countOf(action).textContent.trim(),
    async openList(action: string) {
      countOf(action).click()
      await app.passTime(200)
    },
    toggle: (text: string) => click(new RegExp(text), '[role=option]'),
    async press(key: string) {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await app.passTime(200)
    },
    /** The list's entry the keyboard is on. */
    current() {
      const entry = control(/./, '[role=option][data-highlighted]')
      return { text: nameOf(entry), ticked: entry.ariaSelected === 'true' }
    },
  }
}

const given = (app: App) => app.runs().map(({ actionId, note, items }) => ({ actionId, note, items }))

describe('the note in the run menu', () => {
  it('is there for a prompt, and for a command that uses it', async () => {
    const { app, menu } = await openMenu(app => app.defineActions([address, test]))
    expect(menu.note()?.placeholder).toBe('Add a note…')

    await app.defineActions([count, test])
    expect(menu.note()).not.toBeNull()

    await app.defineActions([test])
    expect(menu.note()).toBeNull()
  })

  it('disables the commands that don’t use it while it has text', async () => {
    const { menu } = await openMenu()
    expect(menu.control('Test').disabled).toBe(false)

    await menu.type('Be quick')
    expect(menu.control('Test').disabled).toBe(true)
    expect(menu.control('Address comments').disabled).toBe(false)
    expect(menu.control('Count').disabled).toBe(false)

    await menu.type('  ')
    expect(menu.control('Test').disabled).toBe(false)
  })
})

describe('what an action takes along from the run menu', () => {
  it('a row starts its action with the note and the ticks', async () => {
    const { app, world, menu, ticked } = await openMenu()
    await menu.type('Be quick')

    await menu.click('Address comments')

    expect(world.runs.started).toHaveLength(1)
    expect(world.runs.started[0]!.env.RVU_PROMPT).toContain('Note: Be quick')
    expect(world.runs.started[0]!.env.RVU_PROMPT).toContain('@anna: It is the answer')
    expect(given(app)).toEqual([{ actionId: 'address', note: 'Be quick', items: ticked }])
  })

  it('without the last tick it starts without items, and its count says 0', async () => {
    const { app, world, menu } = await openMenu()
    expect(menu.count('Address comments')).toBe('2')

    await menu.openList('Address comments')
    await menu.toggle('It is the answer|Why 42')
    await menu.toggle('Drops rows')
    await menu.click('Back')

    expect(menu.count('Address comments')).toBe('0')
    expect(menu.count('Count')).toBe('0')
    await menu.click('Address comments')
    expect(world.runs.started[0]!.env.RVU_PROMPT).not.toContain('Picked in rvu')
    expect(given(app)).toEqual([{ actionId: 'address', note: '', items: [] }])
  })

  it('the list offers what isn’t ticked too, and runs with it and the note', async () => {
    const { app, menu, ticked, waiting } = await openMenu()
    await menu.type('Be quick')
    await menu.openList('Address comments')
    expect(menu.entries()).toHaveLength(3)

    await menu.toggle('Rename this')
    await menu.click('Run', '[data-slot=footer] button')

    const items = [ticked[0], { kind: 'comment', key: waiting.key }, ticked[1]]
    expect(given(app)).toEqual([{ actionId: 'address', note: 'Be quick', items }])
  })

  it('the keyboard goes back to the count the list was opened from', async () => {
    const { menu } = await openMenu()
    await menu.openList('Count')

    await menu.click('Back')

    expect(document.activeElement).toBe(menu.control(/for Count$/))
  })

  it('Escape in the list goes back too, and keeps the note and the ticks', async () => {
    const { menu } = await openMenu()
    await menu.type('Be quick')
    await menu.openList('Count')
    await menu.toggle('Drops rows')

    await menu.press('Escape')

    expect(menu.note()?.value).toBe('Be quick')
    expect(menu.count('Count')).toBe('1')
    expect(document.activeElement).toBe(menu.control(/for Count$/))
  })

  it('the keyboard stays on the entry it ticks', async () => {
    const { menu } = await openMenu()
    await menu.openList('Address comments')
    await menu.press('ArrowDown')
    await menu.press('ArrowDown')
    const last = menu.current()
    expect(last).toEqual({ text: expect.stringContaining('Drops rows') as string, ticked: true })

    await menu.press('Enter')
    expect(menu.current()).toEqual({ ...last, ticked: false })
    await menu.press('Enter')
    expect(menu.current()).toEqual(last)
  })

  it('the keyboard stays on its entry when a sync changes none of them', async () => {
    const { app, world, menu, seeded } = await openMenu()
    await menu.openList('Address comments')
    await menu.press('ArrowDown')
    const second = menu.current()

    world.github.seed({ ...seeded, pr: { ...seeded.pr, title: 'Renamed', updatedAt: '2026-01-01T00:00:01Z' } })
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(menu.current()).toEqual(second)
  })

  it('finds an entry by its author, its place and its text', async () => {
    const { app, menu } = await openMenu()
    await menu.openList('Address comments')
    const search = document.querySelector<HTMLInputElement>('input[placeholder^="Search"]')!

    async function found(text: string) {
      search.value = text
      search.dispatchEvent(new Event('input', { bubbles: true }))
      await app.passTime(200)
      return menu.entries().length
    }

    // Both comments were started by me, and the item has no labels.
    expect(await found('me ·')).toBe(2)
    expect(await found('b.ts')).toBe(1)
    expect(await found('Rename')).toBe(1)
    expect(await found('nothing like it')).toBe(0)
  })

  it('a sync leaves the ticks alone, and one that’s gone doesn’t count', async () => {
    const { app, world, menu, seeded, waiting } = await openMenu()
    await menu.openList('Address comments')
    await menu.toggle('Rename this')
    await menu.click('Back')
    expect(menu.count('Address comments')).toBe('3')

    world.github.seed({
      ...seeded,
      pr: { ...seeded.pr, updatedAt: '2026-01-01T00:00:01Z' },
      threads: [waiting],
      events: seeded.events.filter(event => event.threadKey === waiting.key),
    })
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(menu.count('Address comments')).toBe('2')
  })

  it('closing the menu brings back the first ticks and an empty note', async () => {
    const { menu } = await openMenu()
    await menu.type('Be quick')
    await menu.openList('Address comments')
    await menu.toggle('Drops rows')
    await menu.click('Back')

    await menu.press('Escape')
    expect(menu.note()).toBeNull()
    await menu.click('Run')

    expect(menu.note()?.value).toBe('')
    expect(menu.count('Address comments')).toBe('2')
  })
})

describe('an item the user agreed with, from the run menu', () => {
  it('goes to the next action, with its text, its code and their note', async () => {
    const { world, menu } = await openMenu()
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'] },
      diffs: { 'base..h1': [fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 41\n+const answer = 42' })] },
      unfetched: [],
    })
    expect(menu.count('Address comments')).toBe('2')

    await menu.click('Address comments')

    const prompt = world.runs.started[0]!.env.RVU_PROMPT
    expect(prompt).toContain('i1: Drops rows')
    expect(prompt).toContain('The last page is never sent')
    expect(prompt).toContain('+const answer = 42')
    expect(prompt).toContain("The developer's note: Only the last page")
  })

  it('is left out of the list once it is dismissed', async () => {
    const { app, menu, ticked } = await openMenu()
    await menu.openList('Address comments')
    expect(menu.entries()).toHaveLength(3)

    await app.answerItem(1, ticked[1]!.key, 'dismiss')
    await app.passTime(200)

    expect(menu.entries()).toHaveLength(2)
  })

  it('shows information only while there is text in the search, and does not count it', async () => {
    const { app, menu } = await openMenu(async () => {}, true)
    await menu.openList('Address comments')
    const search = document.querySelector<HTMLInputElement>('input[placeholder^="Search"]')!
    const typeInSearch = async (text: string) => {
      search.value = text
      search.dispatchEvent(new Event('input', { bubbles: true }))
      await app.passTime(200)
    }
    expect(menu.entries()).toHaveLength(3)

    await typeInSearch('replica')
    expect(menu.entries()).toEqual([expect.stringContaining('Reads from the replica')])

    await typeInSearch('')
    expect(menu.entries()).toHaveLength(3)
    await menu.click('Back')
    expect(menu.count('Address comments')).toBe('2')
  })
})

describe('closing the run menu', () => {
  it('gives the focus to Run as it starts something, so a dialog that comes up can give it back', async () => {
    const { app, menu } = await openMenu()

    menu.control('Address comments').click()

    expect(document.activeElement).toBe(menu.control('Run'))
    await app.settle()
  })
})

describe('an action that’s going, from the run menu', () => {
  const startedCommands = (world: World) => world.runs.started.map(spec => spec.command)

  it('its row shows that run, and Run in its list starts another', async () => {
    const { world, menu } = await openMenu(app => app.runAction('address', 1))
    expect(menu.control('Address comments').textContent).toContain('running…')

    await menu.click('Address comments')
    expect(startedCommands(world)).toEqual([claude.terminalStartCommand])

    await menu.click('Run')
    await menu.openList('Address comments')
    await menu.click('Run', '[data-slot=footer] button')
    expect(startedCommands(world)).toEqual([claude.terminalStartCommand, claude.terminalStartCommand])
  })
})

describe('what the run menu shows when something is missing', () => {
  it('says why an action can’t run, and doesn’t offer its list', async () => {
    const { menu } = await openMenu(app => app.defineAgents([{ ...claude, terminalStartCommand: null }]))

    expect(menu.control('Address comments').disabled).toBe(true)
    expect(menu.control('Address comments').textContent).toContain('Claude Code has no terminal command')
    expect(menu.control(/for Address comments$/).disabled).toBe(true)
  })

  it('offers to create an action, or to manage the ones for other repos', async () => {
    const { app, menu } = await openMenu(app => app.defineActions([]))
    expect(menu.control('Create an action…').disabled).toBe(false)

    await app.defineActions([promptAction({ repos: ['o/other'] }), commandAction({ repos: ['o/other'] })])

    expect(document.body.textContent).toContain('No actions for o/r')
    expect(menu.note()).toBeNull()
    await menu.click('Manage actions…')
    const { useAppDialogs } = await import('~/composables/useAppDialogs')
    expect(useAppDialogs().settingsPane.value).toBe('actions')
  })
})
