import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { fileChange, me, pr, snapshot } from '@core/testing/builders'
import type SummaryCardComponent from '~/components/summary/Card.vue'
import { boot } from './harness/driver'
import { addRepoToDb, addSeenHeadsToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'

// Only what the card does when it shows; its looks are the stories' job.
const stubs = { UCard: true, SummaryStartingPointMenu: true, AppTooltip: true, UButton: true, UIcon: true }

/** Arrived at PR 1 on `h1`, before the card shows. */
async function arrived(world = withPr('h1')) {
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.openPr(1)

  // After boot, so they're the booted app's own modules.
  // Lint types a dynamic `.vue` import as `any`, so it's given the static import's type.
  const card = (await import('~/components/summary/Card.vue')) as { default: typeof SummaryCardComponent }
  const { seenHeads } = await import('~/composables/workspace/state')
  async function showCard() {
    mount(card.default, { global: { stubs } })
    await app.settle()
  }

  return { app, showCard, lastSeen: () => seenHeads.value['o/r#1']?.last.head ?? null }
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
})
