import type { Action } from '@core/actions/action'
import { prEnv } from '@core/actions/env'
import { describe, expect, it } from 'vitest'
import { finishedRun, pr, snapshot } from '@core/testing/builders'
import { boot, MAX_RUNS, type App } from './harness/driver'
import { addRepoToDb, addRunsToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'

const test: Action = {
  id: 'test',
  name: 'Test',
  does: 'command',
  command: 'pnpm test',
  mode: 'background',
  checksOutPr: false,
  repos: null,
}
const watch: Action = {
  id: 'watch',
  name: 'Watch',
  does: 'command',
  command: 'pnpm dev',
  mode: 'terminal',
  checksOutPr: false,
  repos: null,
}

/** PR 1 on GitHub, and the actions defined. Opens the app with a checkout set, unless told not to. */
async function openApp(
  options: { checkout?: boolean; secondPr?: boolean; world?: ReturnType<typeof createWorld> } = {},
) {
  const world = options.world ?? createWorld()
  const pullRequest = pr(1, { title: 'Fix login' })
  world.github.seed(snapshot(pullRequest))
  if (options.secondPr) world.github.seed(snapshot(pr(2, { title: 'Add logout' })))
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  if (options.checkout ?? true) await app.setCheckout('o/r', CHECKOUT)
  await app.defineActions([test, watch])
  return { app, world, pullRequest }
}

/** Runs the action and gives the run it started. Time passes first, so runs are told apart by when they started. */
async function start(app: App, actionId: string) {
  await app.passTime(1000)
  await app.runAction(actionId, 1)
  return app.runs()[0]!
}

describe('starting a run', () => {
  it("running an action starts it in the PR's checkout with the PR's environment", async () => {
    const { app, world, pullRequest } = await openApp()

    const run = await start(app, 'test')

    expect(world.runs.started).toHaveLength(1)
    expect(world.runs.started[0]).toMatchObject({ runId: run.id, command: 'pnpm test', cwd: CHECKOUT })
    expect(world.runs.started[0]!.env).toMatchObject(prEnv(pullRequest))
    expect(run.status).toBe('running')
  })

  it('without a checkout the run fails to start and says why', async () => {
    const { app, world } = await openApp({ checkout: false })

    const run = await start(app, 'test')

    expect(world.runs.started).toEqual([])
    expect(run).toMatchObject({ status: 'failed', error: 'Set a checkout for o/r to run actions.' })
  })

  it('a run the host cannot start fails and says why', async () => {
    const { app, world } = await openApp()
    world.runs.failStart(new Error('The folder is gone'))

    const run = await start(app, 'test')

    expect(run).toMatchObject({ status: 'failed', error: 'The folder is gone' })
    expect(world.agents.open.size).toBe(0)
  })

  it("gives every action an address for rvu's tools, for as long as it runs", async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'test')
    const { env } = world.runs.started[0]!
    expect([...world.agents.open.values()]).toEqual([{ runId: run.id, tools: [] }])
    expect(env.RVU_MCP_CONFIG).toContain(run.id)
    expect(env.RVU_SESSION_ID).toBeTruthy()

    world.runs.end(run.id, 0)
    await app.settle()
    expect(world.agents.open.size).toBe(0)
  })

  it('starting an action already running on that PR shows it instead of starting another', async () => {
    const { app, world } = await openApp()
    const first = await start(app, 'test')

    await app.runAction('test', 1)

    expect(app.runs().map(run => run.id)).toEqual([first.id])
    expect(world.runs.started).toHaveLength(1)
  })

  it("run again uses the action's current command", async () => {
    const { app, world } = await openApp()
    const first = await start(app, 'test')
    world.runs.end(first.id, 1)
    await app.settle()
    await app.defineActions([{ ...test, command: 'pnpm test --fixed' }, watch])

    await app.passTime(1000)
    await app.runAgain(first.id)

    expect(world.runs.started.map(spec => spec.command)).toEqual(['pnpm test', 'pnpm test --fixed'])
  })
})

describe('the run panel', () => {
  it('is closed on a PR until opened, and opens on any PR, also with no runs', async () => {
    const { app } = await openApp({ secondPr: true })

    await app.openPr(1)
    expect(app.runPanelShown()).toBe(false)
    await app.openRunPanel()
    expect(app.runPanelShown()).toBe(true)

    await app.openPr(2)
    expect(app.runPanelShown()).toBe(true)
  })

  it('a terminal run opens it for its PR only, and closing it there keeps it closed', async () => {
    const { app } = await openApp({ secondPr: true })
    await app.openPr(1)

    await start(app, 'watch')
    expect(app.runPanelShown()).toBe(true)
    await app.openPr(2)
    expect(app.runPanelShown()).toBe(false)

    await app.openPr(1)
    await app.closeRunPanel()
    expect(app.runPanelShown()).toBe(false)
    await app.openPr(2)
    expect(app.runPanelShown()).toBe(false)
  })

  it('a background run leaves it closed, and Show opens it for that PR only', async () => {
    const { app } = await openApp({ secondPr: true })
    await app.openPr(1)

    await start(app, 'test')
    expect(app.runPanelShown()).toBe(false)
    await app.chooseOnToast('Show')

    expect(app.runPanelShown()).toBe(true)
    await app.openPr(2)
    expect(app.runPanelShown()).toBe(false)
  })
  it('opened as a setting, closing it on one PR closes it on every PR, even one a run had opened it for', async () => {
    const { app } = await openApp({ secondPr: true })
    await app.openPr(1)
    await start(app, 'watch')
    await app.openRunPanel()
    await app.openPr(2)
    expect(app.runPanelShown()).toBe(true)

    await app.openPr(1)
    await app.closeRunPanel()

    expect(app.runPanelShown()).toBe(false)
    await app.openPr(2)
    expect(app.runPanelShown()).toBe(false)
  })

  it('the shortcut does nothing where no panel can show, and leaves the setting alone', async () => {
    const { app } = await openApp()

    await app.select('actions')
    await app.shortcut('toggleRunPanel')
    await app.select('overview')
    await app.shortcut('toggleRunPanel')

    await app.openPr(1)
    expect(app.runPanelShown()).toBe(false)
  })

  it('a terminal run on a PR that is not on screen opens the panel for its PR only', async () => {
    const { app } = await openApp({ secondPr: true })
    await app.openPr(2)

    await start(app, 'watch')
    expect(app.runPanelShown()).toBe(false)

    await app.openPr(1)
    expect(app.runPanelShown()).toBe(true)
  })
})

describe('a run ending', () => {
  it('a run that ends records its exit code', async () => {
    const { app, world } = await openApp()
    const first = await start(app, 'test')

    world.runs.end(first.id, 0)
    await app.settle()
    expect(app.runs()[0]).toMatchObject({ id: first.id, status: 'succeeded' })

    await app.passTime(1000)
    await app.runAgain(first.id)
    world.runs.end(app.runs()[0]!.id, 2)
    await app.settle()
    expect(app.runs()[0]).toMatchObject({ status: 'failed' })
    expect(world.notifications.map(n => n.title)).toEqual(['✓ Test', '✗ Test failed (exit 2)'])
  })

  it("a run ending while you aren't watching is unread and notifies", async () => {
    const { app, world } = await openApp()
    await app.focus(false)
    const run = await start(app, 'test')

    world.runs.end(run.id, 1)
    await app.settle()

    expect(app.runs()[0]).toMatchObject({ status: 'failed', unread: true })
    expect(world.notifications).toMatchObject([{ title: '✗ Test failed (exit 1)', body: '#1 Fix login' }])

    await app.markRunRead(run.id)
    expect(app.runs()[0]!.unread).toBe(false)
  })

  it('a run ending while you watch it is read and silent', async () => {
    const { app, world } = await openApp()
    await app.openPr(1)
    await app.openRunPanel()
    await app.focus(true)
    const run = await start(app, 'test')

    world.runs.end(run.id, 1)
    await app.settle()

    expect(app.runs()[0]).toMatchObject({ status: 'failed', unread: false })
    expect(world.notifications).toEqual([])
  })

  it('cancel stops it and records it as cancelled', async () => {
    const { app, world } = await openApp()
    await app.focus(false)
    const run = await start(app, 'test')

    await app.cancelRun(run.id)

    expect(world.runs.cancelled).toEqual([run.id])
    // The viewer asked for it, so it's no news.
    expect(app.runs()[0]).toMatchObject({ status: 'cancelled', unread: false })
    expect(world.notifications).toEqual([])
  })
})

describe("a session's state", () => {
  /** A terminal action's run, with nobody looking. */
  async function openSession() {
    const { app, world } = await openApp()
    await app.focus(false)
    return { app, world, run: await start(app, 'watch') }
  }

  it('tells you when a session needs you, and stops when it goes on', async () => {
    const { app, world, run } = await openSession()

    world.runs.report(run.id, 'state=working')
    world.runs.report(run.id, 'state=blocked:kind=permission')
    await app.settle()
    expect(app.runs()[0]).toMatchObject({ status: 'needs_you', unread: true })
    expect(app.actionsRow()).toEqual({ busy: false, unread: true })
    expect(world.notifications.map(n => n.title)).toEqual(['Watch needs you'])

    world.runs.report(run.id, 'state=working')
    await app.settle()
    expect(app.runs()[0]).toMatchObject({ status: 'running', unread: false })
    expect(app.actionsRow()).toEqual({ busy: true, unread: false })
  })

  it('a finished turn nobody saw stays news when the session ends, and is told once', async () => {
    const { app, world, run } = await openSession()

    world.runs.report(run.id, 'state=working')
    world.runs.report(run.id, 'state=done')
    await app.settle()
    expect(app.runs()[0]).toMatchObject({ status: 'idle', unread: true })

    world.runs.end(run.id, 0)
    await app.settle()
    expect(app.runs()[0]).toMatchObject({ status: 'succeeded', unread: true })
    expect(world.notifications.map(n => n.title)).toEqual(['✓ Watch'])
  })

  it('quitting a session whose finished turn you saw is no news', async () => {
    const { app, world, run } = await openSession()
    await app.openPr(1)
    world.runs.report(run.id, 'state=done')
    await app.settle()
    expect(app.runs()[0]!.unread).toBe(true)

    // Coming back to it is looking at it.
    await app.focus(true)
    expect(app.runs()[0]!.unread).toBe(false)
    await app.focus(false)

    world.runs.end(run.id, 0)
    await app.settle()
    expect(app.runs()[0]).toMatchObject({ status: 'succeeded', unread: false })
    expect(world.notifications.map(n => n.title)).toEqual(['✓ Watch'])
  })

  it('a session in front of you is no news', async () => {
    const { app, world } = await openApp()
    await app.openPr(1)
    await app.focus(true)
    const run = await start(app, 'watch')

    world.runs.report(run.id, 'state=blocked')
    await app.settle()

    expect(app.runs()[0]).toMatchObject({ status: 'needs_you', unread: false })
    expect(world.notifications).toEqual([])
  })

  it('a session can be marked as read while it goes on', async () => {
    const { app, world, run } = await openSession()
    world.runs.report(run.id, 'state=blocked')
    await app.settle()

    await app.markRunRead(run.id)

    expect(app.runs()[0]).toMatchObject({ status: 'needs_you', unread: false })
  })

  it('an ended run takes no state, as when a background job still prints', async () => {
    const { app, world, run } = await openSession()
    world.runs.end(run.id, 1)
    await app.settle()
    await app.markRunRead(run.id)

    world.runs.report(run.id, 'state=blocked')
    await app.settle()

    expect(app.runs()[0]).toMatchObject({ status: 'failed', unread: false })
    expect(world.notifications.map(n => n.title)).toEqual(['✗ Watch failed (exit 1)'])
  })
})

describe('dismissing runs', () => {
  it('dismiss and clear finished hide only finished runs', async () => {
    const { app, world } = await openApp()
    const first = await start(app, 'test')
    world.runs.end(first.id, 0)
    await app.settle()
    await app.passTime(1000)
    await app.runAgain(first.id)
    const second = app.runs()[0]!
    world.runs.end(second.id, 0)
    await app.settle()
    const running = await start(app, 'watch')
    const dismissed = () =>
      app
        .runs()
        .filter(run => run.dismissed)
        .map(run => run.id)

    await app.dismissRun(running.id)
    expect(dismissed()).toEqual([])

    await app.dismissRun(first.id)
    expect(dismissed()).toEqual([first.id])

    await app.clearFinished(1)
    expect(dismissed().sort()).toEqual([first.id, second.id].sort())
  })
})

describe('after a restart', () => {
  it('a run the host no longer knows is marked cut off', async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'test')
    // The host went down with the app.
    world.runs.live = []

    const restarted = await app.restart()

    expect(restarted.runs()).toEqual([expect.objectContaining({ id: run.id, status: 'interrupted', unread: false })])
  })

  it('a session still going has the state it last said', async () => {
    const { app, world } = await openApp()
    await start(app, 'watch')
    world.runs.live[0]!.state = 'state=blocked'

    const restarted = await app.restart()

    expect(restarted.runs()[0]).toMatchObject({ status: 'needs_you', unread: false })
  })

  it('a run the host saw end gets its real outcome', async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'test')
    app.shutdown()
    world.runs.end(run.id, 2)

    const restarted = await boot(world)

    expect(restarted.runs()).toEqual([expect.objectContaining({ id: run.id, status: 'failed', unread: true })])
  })

  it('a finished run in the history keeps its folder', async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'test')
    world.runs.end(run.id, 0)
    await app.settle()

    await app.restart()

    expect(world.agents.pruned.at(-1)).toContain(run.id)
  })

  it('old runs are pruned and their logs deleted', async () => {
    const world = createWorld()
    const day = (n: number) => new Date(Date.UTC(2025, 0, 1) + n * 86_400_000).toISOString()
    const history = Array.from({ length: MAX_RUNS + 5 }, (_, n) => finishedRun(`run-${n}`, day(n)))
    await addRunsToDb(world, history)
    const { app } = await openApp({ world })

    const newest = history.slice(5).map(run => run.id)
    expect(world.runs.pruned.at(-1)!.sort()).toEqual([...newest].sort())
    expect(app.runs()).toHaveLength(MAX_RUNS)
    // Gone from the store too, not only from the list.
    expect((await app.restart()).runs()).toHaveLength(MAX_RUNS)
  })
})
