import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { anna, fileChange, me, pr, snapshot } from '@core/testing/builders'
import type { ConvEvent, PullRequest } from '@core/domain/types'
import type FileListComponent from '~/components/files/FileList.vue'
import { boot } from './harness/driver'
import { addRepoToDb, addSeenHeadsToDb, addSnapshotToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'

/** A review of the viewer's, made on the PR's first head. */
const reviewOf = (pullRequest: PullRequest, reviewState: ConvEvent['reviewState']): ConvEvent => ({
  id: 'R1',
  kind: 'review',
  prKey: pullRequest.key,
  at: '2025-12-31T10:00:00Z',
  actor: me,
  body: 'Some thoughts',
  reviewState,
  commit: 'h-reviewed',
})

async function openWith(pullRequest: PullRequest, events: ConvEvent[]) {
  const world = createWorld()
  world.github.seed(snapshot(pullRequest, { events }))
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.openPr(pullRequest.number)
  // After boot, so it's the booted app's own module.
  const { useStartingPoint } = await import('~/composables/useStartingPoint')
  return { app, startingPoint: useStartingPoint() }
}

const kindsOf = (options: { choice: { kind: string } }[]) => options.map(o => o.choice.kind)

describe('the starting point', () => {
  it('offers Since your review on a PR the viewer reviewed', async () => {
    const theirs = pr(1, { author: anna })
    const { startingPoint } = await openWith(theirs, [reviewOf(theirs, 'APPROVED')])

    expect(kindsOf(startingPoint.options.value)).toEqual(['all', 'review'])
    expect(startingPoint.choice.value).toEqual({ kind: 'review' })
  })

  it('re-reads a PR saved before base changes were read once on opening, so Since your review shows', async () => {
    const theirs = pr(1, { author: anna })
    const review = reviewOf(theirs, 'APPROVED')
    const world = createWorld()
    world.github.seed(snapshot(theirs, { events: [review] }))
    // Saved before reviews kept their commit and base changes were read, and GitHub's `updatedAt` hasn't moved since.
    await addSnapshotToDb(world, snapshot(theirs, { events: [{ ...review, commit: undefined }] }))
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    const readsBefore = world.github.calls('fetchPulls')

    await app.openPr(1)
    const { useStartingPoint } = await import('~/composables/useStartingPoint')

    expect(world.github.calls('fetchPulls')).toBe(readsBefore + 1)
    expect(useStartingPoint().choice.value).toEqual({ kind: 'review' })

    await app.select('inbox')
    await app.openPr(1)

    expect(world.github.calls('fetchPulls')).toBe(readsBefore + 1)
  })

  it("doesn't offer Since your review on the viewer's own PR, where a comment isn't a review", async () => {
    const mine = pr(1, { author: me })
    const { startingPoint } = await openWith(mine, [reviewOf(mine, 'COMMENTED')])

    expect(startingPoint.review.value).toBeNull()
    expect(kindsOf(startingPoint.options.value)).toEqual(['all'])
  })

  it('records a look once on arriving, and offers Since you looked after a new head', async () => {
    const first = pr(1, { author: me, headOid: 'h-first' })
    const { app, startingPoint } = await openWith(first, [])

    startingPoint.recordLook()
    await app.settle()
    expect(app.arrivedAt()).toBeNull()
    expect(kindsOf(startingPoint.options.value)).toEqual(['all'])

    app.world.github.seed(snapshot({ ...first, headOid: 'h-second', updatedAt: '2026-01-01T00:00:00Z' }))
    const restarted = await app.restart()
    await restarted.select('inbox')
    await restarted.openPr(1)
    const { useStartingPoint } = await import('~/composables/useStartingPoint')
    const again = useStartingPoint()
    again.recordLook()

    expect(kindsOf(again.options.value)).toEqual(['all', 'looked'])
    expect(again.point.value).toMatchObject({ kind: 'looked', head: 'h-first' })
  })
})

// Only what the Files tab does when it shows; its looks are the stories' job.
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

/** Arrived at PR 1 on `h1`, before the summary starts. */
async function arrived(world = withPr('h1')) {
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.openPr(1)

  // After boot, so they're the booted app's own modules.
  // Lint types a dynamic `.vue` import as `any`, so it's given the static import's type.
  const fileList = (await import('~/components/files/FileList.vue')) as { default: typeof FileListComponent }
  const { usePrSummary } = await import('~/composables/usePrSummary')
  const { seenHeads } = await import('~/composables/workspace/state')
  async function showSummary() {
    usePrSummary()
    await app.settle()
  }
  async function showFiles() {
    const shown = mount(fileList.default, { global: { stubs: fileListStubs } })
    await app.settle()
    return shown
  }

  return { app, showSummary, showFiles, lastSeen: () => seenHeads.value['o/r#1']?.last.head ?? null }
}

function withPr(head: string) {
  const world = createWorld()
  world.github.seed(snapshot(pr(1, { author: me, headOid: head })))
  return world
}

async function showingSummary(world?: ReturnType<typeof createWorld>) {
  const shown = await arrived(world)
  await shown.showSummary()
  return shown
}

describe('looking', () => {
  it('records a look when it first starts on the PR after arriving', async () => {
    const { app, lastSeen } = await showingSummary()

    expect(lastSeen()).toBe('h1')
    expect(app.arrivedAt()).toBeNull()
  })

  it('records the head the viewer arrived at, when a sync brings a new one before the summary starts', async () => {
    const { app, showSummary, lastSeen } = await arrived()

    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)
    await showSummary()

    expect(lastSeen()).toBe('h1')
    expect(app.arrivedAt()).toBeNull()
  })

  it('doesn’t record a look when a sync brings a new head while the PR is shown', async () => {
    const { app, lastSeen } = await showingSummary()

    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(app.place().prKey).toBe('o/r#1')
    expect(lastSeen()).toBe('h1')
  })

  it('records the new head once the viewer comes to the PR again', async () => {
    const { app, lastSeen } = await showingSummary()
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
    const { app, showSummary, lastSeen } = await arrived(world)
    await app.setCheckout('o/r', CHECKOUT)

    await showSummary()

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
    const { app, showSummary, showFiles, lastSeen } = await arrived()
    await showSummary()
    // A push synced in while the PR is shown stays new.
    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    const files = await showFiles()
    files.unmount()
    await showSummary()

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
    const { app, showSummary, showFiles, lastSeen } = await arrived(world)
    await app.setCheckout('o/r', CHECKOUT)

    // The summary starts on PR 2, then the viewer goes to the Files tab, which then
    // records the look at PR 1 after the summary's own watch was set up.
    await app.openPr(2)
    await showSummary()
    await showFiles()
    await app.openPr(1)

    expect(lastSeen()).toBe('h2')
    expect(world.git.fetches.flat()).not.toContain('h0')
    expect(world.git.calls('diff')).toBe(2)
  })
})
