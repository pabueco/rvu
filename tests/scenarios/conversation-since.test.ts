import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, fileChange } from '@core/testing/builders'
import type MenuComponent from '~/components/detail/StartingPointMenu.vue'
import { boot } from './harness/driver'
import { checkoutWith, reviewedPr } from './harness/reviewedPr'
import { createWorld } from './harness/world'

/**
 * PR 1, reviewed on `h1` and pushed to `h2`, which rewrote T1's line. anna's T2 on b.ts came before the review,
 * and nothing touched it since. With `quietResolved`, so did her T3 there, which is resolved.
 */
async function reviewedWithQuietThread({ resolved = false, quietResolved = false } = {}) {
  const world = createWorld()
  const { theirs, thread, seeded } = reviewedPr(1, 'h1', 'h2')
  const quiet = codeThread(theirs, 'T2', { path: 'b.ts', originalRange: { start: 1, end: 1 } })
  const asked = { ...comment(quiet.key, theirs.key, anna, '2025-12-31T09:00:00Z'), commit: 'h1' }
  const settled = codeThread(theirs, 'T3', { path: 'b.ts', originalRange: { start: 1, end: 1 }, isResolved: true })
  const noted = { ...comment(settled.key, theirs.key, anna, '2025-12-31T08:00:00Z'), commit: 'h1' }
  world.github.seed({
    ...seeded,
    threads: [{ ...thread, isResolved: resolved }, quiet, ...(quietResolved ? [settled] : [])],
    events: [...seeded.events, asked, ...(quietResolved ? [noted] : [])],
  })
  world.github.setFiles(theirs.key, [fileChange('a.ts'), fileChange('b.ts')])
  await checkoutWith(world, ['h1', 'h2'])

  return { world, changed: thread, quiet, settled }
}

async function sinceYourReview(options?: { resolved?: boolean; quietResolved?: boolean }) {
  const { world, changed, quiet, settled } = await reviewedWithQuietThread(options)
  const app = await boot(world)
  await app.openPr(1)
  await app.pickStartingPoint({ kind: 'review', login: 'me' })

  return { app, changed, quiet, settled }
}

describe('the conversation since a starting point', () => {
  it('on all changes, every thread is listed', async () => {
    const { world, changed, quiet } = await reviewedWithQuietThread()
    const app = await boot(world)
    await app.openPr(1)

    const shown = app.conversationTab()
    expect(shown.listed).toEqual(expect.arrayContaining([changed.key, quiet.key]))
    expect(shown.quiet).toEqual([])
    expect(shown.line).toBeNull()
  })

  it('since your review lists the thread whose code changed and folds the rest', async () => {
    const { app, changed, quiet } = await sinceYourReview()

    const shown = app.conversationTab()
    expect(shown.listed).toContain(changed.key)
    expect(shown.listed).not.toContain(quiet.key)
    expect(shown.quiet).toEqual([quiet.key])
    expect(shown.line).toBe('1 thread quiet since your review')
    expect(shown.lineOpens).toBe(true)
  })

  it('a resolved thread whose code changed is listed, its section open, folded or unfolded', async () => {
    const { app, changed } = await sinceYourReview({ resolved: true })

    expect(app.conversationTab().listed).toContain(changed.key)
    expect(app.conversationTab().collapsed).not.toContain('resolved')

    await app.toggleQuietLine()

    expect(app.conversationTab().listed).toContain(changed.key)
    expect(app.conversationTab().collapsed).not.toContain('resolved')
  })

  it('j moves only through listed threads', async () => {
    const { app, changed, quiet } = await sinceYourReview()
    await app.openThread(changed.key)

    await app.stepThread('next')

    expect(app.place().threadKey).not.toBe(quiet.key)
  })

  it('unfolding the line shows the quiet threads below it in their sections, a resolved one too', async () => {
    const { app, changed, quiet, settled } = await sinceYourReview({ quietResolved: true })
    expect(app.conversationTab().belowLine).toEqual([])

    await app.toggleQuietLine()

    const shown = app.conversationTab()
    expect(shown.listed).toContain(changed.key)
    expect(shown.listed).not.toContain(quiet.key)
    expect(shown.listed).not.toContain(settled.key)
    expect(shown.line).toBe('2 threads quiet since your review')
    expect(shown.belowLine).toEqual([
      { section: 'quiet', threads: [quiet.key] },
      { section: 'resolved', threads: [settled.key] },
    ])
  })

  it('an unfolded line shows nothing below it while comparing', async () => {
    const { world, quiet } = await reviewedWithQuietThread()
    const app = await boot(world)
    // Held from arriving, which already compares since the review the pill offers.
    const release = world.git.holdFetch()
    await app.openPr(1)
    await app.toggleQuietLine()

    await app.pickStartingPoint({ kind: 'review', login: 'me' })
    expect(app.conversationTab().lineOpens).toBe(false)
    expect(app.conversationTab().belowLine).toEqual([])

    release()
    await app.settle()
    expect(app.conversationTab().belowLine).toEqual([{ section: 'quiet', threads: [quiet.key] }])
  })

  it('j and k walk on from the listed threads into those below the unfolded line, a resolved one too', async () => {
    const { app, changed, quiet, settled } = await sinceYourReview({ quietResolved: true })
    await app.toggleQuietLine()
    await app.openThread(changed.key)

    await app.stepThread('next')
    expect(app.place().threadKey).toBe(quiet.key)
    await app.stepThread('next')
    expect(app.place().threadKey).toBe(settled.key)
    await app.stepThread('previous')
    await app.stepThread('previous')
    expect(app.place().threadKey).toBe(changed.key)
  })

  it('the tab counts follow the filter, and show none while comparing', async () => {
    const { world } = await reviewedWithQuietThread()
    const app = await boot(world)
    // Held from arriving, which already compares since the review the pill offers.
    const release = world.git.holdFetch()
    await app.openPr(1)
    expect(app.tabCounts()).toEqual({ conversation: 2, files: '0/2' })

    await app.pickStartingPoint({ kind: 'review', login: 'me' })
    expect(app.tabCounts()).toEqual({ conversation: undefined, files: undefined })

    release()
    await app.settle()
    expect(app.tabCounts()).toEqual({ conversation: 1, files: '0/1' })

    await app.pickStartingPoint({ kind: 'all' })
    expect(app.tabCounts()).toEqual({ conversation: 2, files: '0/2' })
  })

  it('a failed compare with nothing quiet says so on a line that opens nothing', async () => {
    const world = createWorld()
    const { theirs, thread, seeded } = reviewedPr(1, 'h1', 'h2')
    // anna answered after the review, so by its messages alone, the thread is listed.
    const answered = { ...comment(thread.key, theirs.key, anna, '2025-12-31T11:30:00Z'), commit: 'h2' }
    world.github.seed({ ...seeded, events: [...seeded.events, answered] })
    await checkoutWith(world, ['h1', 'h2'])
    const app = await boot(world)
    // Without a checkout, nothing can be compared.
    await app.setCheckout('o/r', null)
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })

    const shown = app.conversationTab()
    expect(shown.quiet).toEqual([])
    expect(shown.line).toBe('Couldn’t tell whose code changed')
    expect(shown.lineOpens).toBe(false)
  })

  it('x goes back to all changes', async () => {
    const { app, changed, quiet } = await sinceYourReview()

    await app.pickStartingPoint({ kind: 'all' })

    const shown = app.conversationTab()
    expect(shown.listed).toEqual(expect.arrayContaining([changed.key, quiet.key]))
    expect(shown.quiet).toEqual([])
  })
})

describe('the starting point picker', () => {
  // Only the rows the picker hands its menu; their looks are the stories' job.
  const SelectMenu = defineComponent({
    props: { items: { type: Array, required: true }, modelValue: { type: String, default: null } },
    emits: ['update:open'],
    setup: () => () => h('div'),
  })
  const stubs = {
    USelectMenu: SelectMenu,
    AppTooltip: defineComponent({
      setup:
        (_props, { slots }) =>
        () =>
          slots.default?.(),
    }),
  }

  interface Row {
    value?: string
    label: string
    description?: string
  }

  /** The picker on the PR on screen, closed, and the rows it hands its menu. */
  async function mountPicker() {
    const menu = (await import('~/components/detail/StartingPointMenu.vue')) as { default: typeof MenuComponent }
    const wrapper = mount(menu.default, { global: { stubs } })
    const select = wrapper.findComponent(SelectMenu)
    const rows = () => (select.props('items') as Row[][]).flat()

    return { wrapper, select, rows }
  }

  /** The picker on the PR on screen, open, and how many files or threads a row counts, by its value. */
  async function openPicker() {
    const { wrapper, select, rows } = await mountPicker()
    select.vm.$emit('update:open', true)

    const countIn = (value: string, noun: 'file' | 'thread') => {
      const description = rows().find(row => row.value === value)?.description ?? ''
      return Number(new RegExp(`(\\d+)\\s${noun}s?`).exec(description)?.[1] ?? 0)
    }
    return { wrapper, countIn }
  }

  it('a row counts the threads the Conversation tab lists once it’s picked', async () => {
    const { world, quiet } = await reviewedWithQuietThread()
    // anna answers on the quiet thread after the review, so it's listed for its message, not its code.
    world.github.updatePullRequest('o/r#1', {}, [
      { ...comment(quiet.key, 'o/r#1', anna, '2025-12-31T11:30:00Z'), commit: 'h2' },
    ])
    const app = await boot(world)
    await app.openPr(1)
    const { wrapper, countIn } = await openPicker()
    await app.settle()

    const sinceYourReview = countIn('review:me', 'thread')
    expect(countIn('all', 'thread')).toBe(app.tabCounts().conversation)

    await app.pickStartingPoint({ kind: 'review', login: 'me' })
    expect(sinceYourReview).toBe(2)
    expect(app.tabCounts().conversation).toBe(sinceYourReview)

    wrapper.unmount()
  })

  it('a row counts the files the Files tab lists once it’s picked', async () => {
    const world = createWorld()
    const { theirs, seeded } = reviewedPr(1, 'h1', 'h2')
    world.github.seed(seeded)
    world.github.setFiles(theirs.key, [fileChange('a.ts')])
    // The reviewed head also changed a file the PR no longer does, which comparing since the review still names.
    await checkoutWith(world, ['h1', 'h2'], { h1: [fileChange('dropped.ts')] })
    const app = await boot(world)
    await app.openPr(1)
    const { wrapper, countIn } = await openPicker()
    await app.settle()

    const sinceYourReview = countIn('review:me', 'file')
    await app.pickStartingPoint({ kind: 'review', login: 'me' })

    expect(sinceYourReview).toBe(1)
    expect(app.tabCounts().files).toBe('0/1')

    wrapper.unmount()
  })

  it('closed, it still names a picked push, though the menu compared none of the pushes', async () => {
    const { world } = await reviewedWithQuietThread()
    // anna's first push made `h1`, so her push to `h2` has a head to start from.
    world.github.updatePullRequest('o/r#1', {}, [
      { id: 'P1', kind: 'push', prKey: 'o/r#1', at: '2025-12-31T09:00:00Z', actor: anna, commit: 'h1' },
    ])
    const app = await boot(world)
    await app.openPr(1)
    await app.pickStartingPoint({ kind: 'push', key: 'push:h2' })

    const { wrapper, select, rows } = await mountPicker()
    await app.settle()

    const picked = rows().find(row => row.value === select.props('modelValue'))
    expect(picked?.label).toBe('From anna’s push')
    expect(rows().map(row => row.label)).not.toContain('Loading pushes…')

    wrapper.unmount()
  })
})
