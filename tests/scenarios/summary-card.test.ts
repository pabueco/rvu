import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { me, pr, snapshot } from '@core/testing/builders'
import type SummaryCardComponent from '~/components/summary/Card.vue'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

// Only what the card does when it shows; its looks are the stories' job.
const stubs = { UCard: true, SummaryStartingPointMenu: true, AppTooltip: true, UButton: true, UIcon: true }

async function showingCard() {
  const world = createWorld()
  world.github.seed(snapshot(pr(1, { author: me, headOid: 'h1' })))
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.openPr(1)

  // After boot, so they're the booted app's own modules.
  // Lint types a dynamic `.vue` import as `any`, so it's given the static import's type.
  const card = (await import('~/components/summary/Card.vue')) as { default: typeof SummaryCardComponent }
  const { seenHeads } = await import('~/composables/workspace/state')
  mount(card.default, { global: { stubs } })
  await app.settle()

  return { app, lastSeen: () => seenHeads.value['o/r#1']?.last.head ?? null }
}

describe('the summary card', () => {
  it('records a look when it first shows the PR after arriving', async () => {
    const { app, lastSeen } = await showingCard()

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
})
