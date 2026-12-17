import { describe, expect, it } from 'vitest'
import { commandAction, pr, snapshot } from '@core/testing/builders'
import { claude } from './harness/commentedPr'
import { boot, UPDATE_CHECK_EVERY_MS } from './harness/driver'
import { addRepoToDb, createWorld, type World } from './harness/world'

const VERSION = '1.4.0'
const OFFER = `rvu ${VERSION} is available`
const watch = commandAction({ id: 'watch', name: 'Watch', command: 'pnpm dev' })

const shown = (world: World) => world.toasts.map(toast => toast.title)

/** A newer version is out, and the app opens as it does inside Tauri. */
async function openApp(installError: Error | null = null) {
  const world = createWorld()
  world.updater.offer(VERSION, { installError })
  const app = await boot(world, { updates: true })
  return { app, world }
}

describe('an update is out', () => {
  it('an available update is offered', async () => {
    const { world } = await openApp()

    expect(shown(world)).toEqual([OFFER])
    expect(world.toasts[0]!.actions?.map(a => a.label)).toEqual(['Later', 'Install'])
  })

  it('without a newer version nothing is said', async () => {
    const world = createWorld()
    await boot(world, { updates: true })

    expect(world.toasts).toEqual([])
  })

  it('Later closes the offer, and only asking by hand brings it back', async () => {
    const { app, world } = await openApp()

    await app.chooseOnToast('Later')
    expect(world.toasts).toEqual([])
    expect(world.updater.closed).toEqual([VERSION])

    await app.passTime(UPDATE_CHECK_EVERY_MS)
    expect(world.toasts).toEqual([])

    await app.checkForUpdatesFromMenu()
    expect(shown(world)).toEqual([OFFER])
  })

  it('confirming installs, then restarts', async () => {
    const { app, world } = await openApp()

    await app.chooseOnToast('Install')

    expect(world.updater.downloaded).toEqual([VERSION])
    expect(world.updater.restarts).toBe(1)
    expect(shown(world)).toEqual(['Restarting rvu…'])
  })

  it('an install that fails says so and restarts nothing', async () => {
    const { app, world } = await openApp(new Error('Disk full'))

    await app.chooseOnToast('Install')

    expect(world.updater.restarts).toBe(0)
    expect(world.toasts).toEqual([
      expect.objectContaining({ title: 'Couldn’t install the update', description: 'Disk full', color: 'error' }),
    ])
  })
})

describe('with runs going', () => {
  /** PR 1, checked out. */
  async function openAppWithAPr() {
    const world = createWorld()
    world.github.seed(snapshot(pr(1)))
    world.git.setWorktrees('/src/r', [{ path: '/src/r', head: 'h1', branch: 'b1' }])
    await addRepoToDb(world, 'o/r')
    const app = await boot(world, { updates: true })
    await app.setCheckout('o/r', '/src/r')
    return { app, world }
  }

  /** A run of `watch` is going when the update is offered. */
  async function openAppWithARunGoing() {
    const { app, world } = await openAppWithAPr()
    await app.defineActions([watch])
    // With the panel closed, a background run says so in a toast, which these tests don't count.
    await app.openPr(1)
    await app.openRunPanel()
    await app.runAction('watch', 1)
    world.updater.offer(VERSION)
    await app.checkForUpdatesFromMenu()
    return { app, world }
  }

  it('installing asks first', async () => {
    const { app, world } = await openAppWithARunGoing()

    await app.chooseOnToast('Install')

    expect(app.stopRunsQuestion()).toEqual({ running: 1, reason: 'update' })
    expect(world.updater.downloaded).toEqual([])
  })

  it('asks first while a question is being answered', async () => {
    const { app, world } = await openAppWithAPr()
    await app.defineAgents([claude])
    // The question's agent reads the PR's commits.
    world.git.setHistory('/src/r', { repo: 'o/r', parents: { base: [], h1: ['base'] }, diffs: {} })
    await app.askAgent(1, { path: 'a.ts', start: 1, end: 1 }, 'Why 42?')
    world.updater.offer(VERSION)
    await app.checkForUpdatesFromMenu()

    await app.chooseOnToast('Install')

    expect(app.stopRunsQuestion()).toEqual({ running: 1, reason: 'update' })
    expect(world.updater.downloaded).toEqual([])
  })

  it('confirming installs and restarts', async () => {
    const { app, world } = await openAppWithARunGoing()
    await app.chooseOnToast('Install')

    await app.answerStopRuns(true)

    expect(app.stopRunsQuestion()).toBeNull()
    expect(world.updater.downloaded).toEqual([VERSION])
    expect(world.updater.restarts).toBe(1)
  })

  it('cancelling puts the offer back and installs nothing', async () => {
    const { app, world } = await openAppWithARunGoing()
    await app.chooseOnToast('Install')

    await app.answerStopRuns(false)

    expect(app.stopRunsQuestion()).toBeNull()
    expect(shown(world)).toEqual([OFFER])
    expect(world.updater.downloaded).toEqual([])
    expect(world.updater.restarts).toBe(0)
  })
})

describe('a restart', () => {
  it('a menu check after it is one check, through the new app', async () => {
    const world = createWorld()
    const app = await boot(world, { updates: true })

    const restarted = await app.restart()
    const checksBefore = world.updater.checks
    await restarted.checkForUpdatesFromMenu()

    expect(world.updater.checks).toBe(checksBefore + 1)
    expect(shown(world)).toEqual(['rvu is up to date'])
  })

  it('leaves nothing listening to the menu once the app is gone', async () => {
    const world = createWorld()
    const app = await boot(world, { updates: true })

    app.shutdown()

    await expect(app.checkForUpdatesFromMenu()).rejects.toThrow('not listening')
    expect(world.updater.checks).toBe(1)
  })
})

describe('a check that fails', () => {
  it('stays quiet when the app looked on its own', async () => {
    const world = createWorld()
    world.updater.failChecks(new Error('offline'))
    const app = await boot(world, { updates: true })

    expect(world.toasts).toEqual([])
    expect(app.phase()).toBe('ready')
  })

  it('says so when the person asked from the menu', async () => {
    const world = createWorld()
    world.updater.failChecks(new Error('offline'))
    const app = await boot(world, { updates: true })

    await app.checkForUpdatesFromMenu()

    expect(world.toasts).toEqual([
      expect.objectContaining({ title: 'Couldn’t check for updates', description: 'offline', color: 'error' }),
    ])
  })

  it('and a check from the menu with nothing new says the app is up to date', async () => {
    const world = createWorld()
    const app = await boot(world, { updates: true })

    await app.checkForUpdatesFromMenu()

    expect(shown(world)).toEqual(['rvu is up to date'])
  })
})
