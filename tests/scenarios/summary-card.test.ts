import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { fileChange, me, pr, snapshot } from '@core/testing/builders'
import type FileListComponent from '~/components/files/FileList.vue'
import type SummaryCardComponent from '~/components/summary/Card.vue'
import { boot } from './harness/driver'
import { addRepoToDb, addSeenHeadsToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'

// Only what the card and the Files tab do when they show; their looks are the stories' job.
const stubs = { UCard: true, SummaryStartingPointMenu: true, AppTooltip: true, UButton: true, UIcon: true }
const fileListStubs = {
  AppTooltip: true,
  DetailMessageAvatar: true,
  FilesFileRow: true,
  FilesFolderRow: true,
  SegmentedControl: true,
  UButton: true,
  UChip: true,
  UDropdownMenu: true,
  UFieldGroup: true,
  UIcon: true,
  UInput: true,
}

/** Arrived at PR 1 on `h1`, before the card shows. */
async function arrived(world = withPr('h1')) {
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.openPr(1)

  // After boot, so they're the booted app's own modules.
  // Lint types a dynamic `.vue` import as `any`, so it's given the static import's type.
  const card = (await import('~/components/summary/Card.vue')) as { default: typeof SummaryCardComponent }
  const fileList = (await import('~/components/files/FileList.vue')) as { default: typeof FileListComponent }
  const { seenHeads } = await import('~/composables/workspace/state')
  async function showCard() {
    const shown = mount(card.default, { global: { stubs } })
    await app.settle()
    return shown
  }
  async function showFiles() {
    const shown = mount(fileList.default, { global: { stubs: fileListStubs } })
    await app.settle()
    return shown
  }

  return { app, showCard, showFiles, lastSeen: () => seenHeads.value['o/r#1']?.last.head ?? null }
}

function withPr(head: string) {
  const world = createWorld()
  world.github.seed(snapshot(pr(1, { author: me, headOid: head })))
  return world
}

async function showingCard(world?: ReturnType<typeof createWorld>) {
  const shown = await arrived(world)
  await shown.showCard()
  return shown
}

describe('the summary card', () => {
  it('records a look when it first shows the PR after arriving', async () => {
    const { app, lastSeen } = await showingCard()

    expect(lastSeen()).toBe('h1')
    expect(app.arrivedAt()).toBeNull()
  })

  it('records the head the viewer arrived at, when a sync brings a new one before the card shows', async () => {
    const { app, showCard, lastSeen } = await arrived()

    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)
    await showCard()

    expect(lastSeen()).toBe('h1')
    expect(app.arrivedAt()).toBeNull()
  })

  it('doesn’t record a look when a sync brings a new head while the PR is shown', async () => {
    const { app, lastSeen } = await showingCard()

    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(app.place().prKey).toBe('o/r#1')
    expect(lastSeen()).toBe('h1')
  })

  it('records the new head once the viewer comes to the PR again', async () => {
    const { app, lastSeen } = await showingCard()
    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.select('inbox')
    await app.openPr(1)

    expect(lastSeen()).toBe('h2')
  })

  it('compares from the pair its look shifted, from the first compare on', async () => {
    // Seen on h0, then h1; now the PR is on h2, so the look makes it "since h1".
    const world = withPr('h2')
    await addSeenHeadsToDb(world, 'o/r#1', {
      last: { head: 'h1', at: '2025-12-31T11:00:00Z' },
      before: { head: 'h0', at: '2025-12-31T10:00:00Z' },
    })
    const unchanged = [fileChange('a.ts')]
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'], h2: ['base'] },
      diffs: { 'base..h1': unchanged, 'base..h2': unchanged },
    })
    const { app, showCard, lastSeen } = await arrived(world)
    await app.setCheckout('o/r', CHECKOUT)

    await showCard()

    expect(lastSeen()).toBe('h2')
    expect(world.git.calls('diff')).toBe(2)
  })

  it('the files tab records the look on arrival', async () => {
    const { app, showFiles, lastSeen } = await arrived()

    await showFiles()

    expect(lastSeen()).toBe('h1')
    expect(app.arrivedAt()).toBeNull()
  })

  it('switching tabs after arriving records nothing more', async () => {
    const { app, showCard, showFiles, lastSeen } = await arrived()
    const card = await showCard()
    // A push synced in while the PR is shown stays new.
    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    card.unmount()
    const files = await showFiles()
    files.unmount()
    await showCard()

    expect(lastSeen()).toBe('h1')
  })

  it('the first compare after arriving starts from the shifted seen heads', async () => {
    // Seen on h0, then h1; PR 1 is now on h2, so arriving makes it "since h1".
    const world = withPr('h2')
    world.github.seed(snapshot(pr(2, { author: me, headOid: 'x1' })))
    await addSeenHeadsToDb(world, 'o/r#1', {
      last: { head: 'h1', at: '2025-12-31T11:00:00Z' },
      before: { head: 'h0', at: '2025-12-31T10:00:00Z' },
    })
    const unchanged = [fileChange('a.ts')]
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h0: ['base'], h1: ['base'], h2: ['base'] },
      diffs: { 'base..h1': unchanged, 'base..h2': unchanged },
      unfetched: ['h0', 'h1', 'h2'],
    })
    const { app, showCard, showFiles, lastSeen } = await arrived(world)
    await app.setCheckout('o/r', CHECKOUT)

    // The card starts the summary on PR 2, then the viewer goes to the Files tab, which then
    // records the look at PR 1 after the summary's own watch was set up.
    await app.openPr(2)
    const card = await showCard()
    card.unmount()
    await showFiles()
    await app.openPr(1)

    expect(lastSeen()).toBe('h2')
    expect(world.git.fetches.flat()).not.toContain('h0')
    expect(world.git.calls('diff')).toBe(2)
  })
})
