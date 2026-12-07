import { HostError } from '@core/sync/interfaces'
import { FOCUSED_INTERVAL_MS, nextDelayMs } from '@core/sync/schedule'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import type PanelComponent from '~/components/onboarding/Panel.vue'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

/** A PR of Anna's where she asks the viewer something, so the thread needs them. */
function worldWithThreadNeedingMe() {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login', author: anna })
  const thread = codeThread(pullRequest, 'T1')
  world.github.seed(
    snapshot(pullRequest, {
      threads: [thread],
      events: [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z', '@me can you look?')],
    }),
  )
  return { world, thread }
}

describe('onboarding', () => {
  it('is active when the workspace opens without repos', async () => {
    const app = await boot(createWorld())
    expect(app.onboardingActive()).toBe(true)
  })

  it('stays off for an install that has repos', async () => {
    const world = createWorld()
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    expect(app.onboardingActive()).toBe(false)
  })

  it('suggests repos with PRs involving the viewer, leaving out followed ones', async () => {
    const world = createWorld()
    world.github.seed(snapshot(pr(1, { author: me })), snapshot(pr(2, { author: me, repo: 'o/s', key: 'o/s#2' })))
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    expect(await app.suggestRepos()).toEqual([{ repo: 'o/s', openPrs: 1 }])
  })

  it('suggests nothing when the search fails', async () => {
    const world = createWorld()
    world.github.failNext('listInvolvedRepos', new Error('boom'))
    const app = await boot(world)
    expect(await app.suggestRepos()).toEqual([])
  })

  it('an initial sync ends in done, and finishing opens the newest inbox thread', async () => {
    const { world, thread } = worldWithThreadNeedingMe()
    const app = await boot(world)
    await app.addRepo('o/r', { initial: true })
    expect(app.syncProgress('o/r')?.stage).toBe('done')
    await app.finishOnboarding()
    expect(app.onboardingActive()).toBe(false)
    expect(app.place()).toMatchObject({ kind: 'folder', id: 'inbox', threadKey: thread.key })
  })

  describe('the panel', () => {
    // Only where the panel goes after each step; its looks are the stories' job.
    const stubs = {
      UModal: defineComponent({
        props: { open: Boolean },
        setup:
          (_props, { slots }) =>
          () =>
            h('div', slots.content?.({ close: () => {} })),
      }),
      OnboardingHeading: true,
      OnboardingStepRow: true,
      OnboardingReposStep: true,
      OnboardingSyncStep: true,
      OnboardingDoneStep: true,
      UButton: true,
    }

    /** The panel after the viewer chose o/r on its repos step. */
    async function choosingRepo(mode: 'setup' | 'add', world = worldWithThreadNeedingMe().world) {
      const app = await boot(world)
      const panel = (await import('~/components/onboarding/Panel.vue')) as { default: typeof PanelComponent }
      const wrapper = mount(panel.default, { props: { mode, open: true }, global: { stubs } })

      async function sync(release?: () => void) {
        ;(wrapper.findComponent({ name: 'OnboardingReposStep' }) as VueWrapper).vm.$emit('sync', ['o/r'])
        await app.settle()
        release?.()
        await app.settle()
      }

      return {
        app,
        sync,
        onSyncStep: () => wrapper.findComponent({ name: 'OnboardingSyncStep' }).exists(),
        onDoneStep: () => wrapper.findComponent({ name: 'OnboardingDoneStep' }).exists(),
        closed: () => wrapper.emitted<[boolean]>('update:open')?.at(-1)?.[0] === false,
      }
    }

    it('setup ends in done only once every repo has a checkout', async () => {
      const { app, sync, onSyncStep, onDoneStep } = await choosingRepo('setup')
      await sync()
      expect(onSyncStep()).toBe(true)
      expect(onDoneStep()).toBe(false)

      await app.setCheckout('o/r', '/src/r')
      await app.settle()
      expect(onDoneStep()).toBe(true)
    })

    it("adding a repo closes once it's synced and has a checkout", async () => {
      const { app, sync, closed } = await choosingRepo('add')
      await sync()
      expect(closed()).toBe(false)

      await app.setCheckout('o/r', '/src/r')
      await app.settle()
      expect(closed()).toBe(true)
    })

    it('a checkout chosen before the sync ends counts', async () => {
      const { world } = worldWithThreadNeedingMe()
      const { app, sync, onDoneStep } = await choosingRepo('setup', world)
      await app.setCheckout('o/r', '/src/r')
      await sync(world.github.holdNext('listOpenPulls'))

      expect(onDoneStep()).toBe(true)
    })
  })

  it('a failed repo shows its error, the other finishes, and retrying completes it', async () => {
    const world = createWorld()
    world.github.seed(snapshot(pr(1, { author: me })), snapshot(pr(2, { author: me, repo: 'o/s', key: 'o/s#2' })))
    const app = await boot(world)
    await app.addRepo('o/r', { initial: true })
    world.github.failNext('listOpenPulls', new HostError('network', 'offline'))
    await app.addRepo('o/s', { initial: true })
    expect(app.syncProgress('o/r')?.stage).toBe('done')
    expect(app.syncState('o/s').error).not.toBeNull()
    await app.retrySync('o/s')
    expect(app.syncProgress('o/s')?.stage).toBe('done')
  })

  it('a failed initial sync that the scheduled retry completes still ends in done', async () => {
    const world = createWorld()
    world.github.seed(snapshot(pr(1, { author: me })))
    const app = await boot(world)
    world.github.failNext('listOpenPulls', new HostError('network', 'offline'))
    await app.addRepo('o/r', { initial: true })
    expect(app.syncState('o/r').error).not.toBeNull()

    await app.passTime(nextDelayMs({ focused: true, consecutiveFailures: 1, lastError: null, budget: null, now: 0 }))
    expect(app.syncProgress('o/r')?.stage).toBe('done')
    expect(app.syncState('o/r').error).toBeNull()
  })

  it('a repo counts as loading until its first sync', async () => {
    const world = createWorld()
    world.github.seed(snapshot(pr(1, { author: me })))
    const release = world.github.holdNext('listOpenPulls')
    const app = await boot(world)
    void app.addRepo('o/r', { initial: true })
    await app.settle()
    expect(app.loadingRepos()).toEqual(['o/r'])

    release()
    await app.settle()
    expect(app.loadingRepos()).toEqual([])
  })

  it('progress stays done through later syncs', async () => {
    const world = createWorld()
    world.github.seed(snapshot(pr(1, { author: me })))
    const app = await boot(world)
    await app.addRepo('o/r', { initial: true })
    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(app.syncProgress('o/r')?.stage).toBe('done')
  })

  it('a regular sync leaves progress alone', async () => {
    const world = createWorld()
    world.github.seed(snapshot(pr(1, { author: me })))
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    expect(app.syncProgress('o/r')).toBeNull()
  })
})
