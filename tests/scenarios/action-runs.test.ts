import { prEnv } from '@core/actions/env'
import type { ItemRef } from '@core/actions/items'
import type { StartOptions } from '@core/actions/run'
import type { Agent } from '@core/agents/agent'
import { REPORTING_TOOLS } from '@core/agents/reportTools'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { describe, expect, it, vi } from 'vitest'
import { anna, commandAction, finishedRun, item, pr, promptAction, report, snapshot } from '@core/testing/builders'
import { address, CHECKOUT, claude, count, openCommentedApp } from './harness/commentedPr'
import { boot, MAX_RUNS, type App } from './harness/driver'
import { addRepoToDb, addRunsToDb, createWorld } from './harness/world'

const test = commandAction()
const watch = commandAction({ id: 'watch', name: 'Watch', command: 'pnpm dev', mode: 'terminal' })

/** PR 1 on GitHub, checked out in the repo's checkout, and the actions defined. Opens the app with a checkout set, unless told not to. */
async function openApp(
  options: { checkout?: boolean; secondPr?: boolean; world?: ReturnType<typeof createWorld> } = {},
) {
  const world = options.world ?? createWorld()
  const pullRequest = pr(1, { title: 'Fix login' })
  world.github.seed(snapshot(pullRequest))
  if (options.secondPr) world.github.seed(snapshot(pr(2, { title: 'Add logout' })))
  world.git.setWorktrees(CHECKOUT, [{ path: CHECKOUT, head: 'h1', branch: 'b1' }])
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  if (options.checkout ?? true) await app.setCheckout('o/r', CHECKOUT)
  await app.defineActions([test, watch])
  return { app, world, pullRequest }
}

/** Runs the action and gives the run it started. Time passes first, so runs are told apart by when they started. */
async function start(app: App, actionId: string, options?: StartOptions) {
  await app.passTime(1000)
  await app.runAction(actionId, 1, options)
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

  it('without a checkout nothing starts, and a toast says why', async () => {
    const { app, world } = await openApp({ checkout: false })

    await app.runAction('test', 1)

    expect(app.runs()).toEqual([])
    expect(app.choiceQuestion()).toBeNull()
    expect(world.toasts.map(toast => toast.title)).toEqual(['Set a checkout for o/r to run actions.'])
  })

  it('a run the host cannot start fails and says why', async () => {
    const { app, world } = await openApp()
    world.runs.failStart(new Error('The folder is gone'))

    const run = await start(app, 'test')

    expect(run).toMatchObject({ status: 'failed', error: 'The folder is gone' })
    expect(world.agents.open.size).toBe(0)
  })

  it("a run that can't be saved isn't listed, and a toast says why", async () => {
    const { app, world } = await openApp()
    vi.spyOn(world.db, 'batch').mockRejectedValueOnce(new Error('disk full'))

    await app.runAction('test', 1)

    expect(app.runs()).toEqual([])
    expect(world.toasts.map(toast => toast.title)).toEqual(['Couldn’t start Test: disk full'])
  })

  it("gives every action an address for rvu's tools, for as long as it runs", async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'test')
    const { env } = world.runs.started[0]!
    expect([...world.agents.open.values()]).toEqual([{ runId: run.id, tools: REPORTING_TOOLS }])
    expect(env.RVU_MCP_CONFIG).toContain(run.id)
    expect(env.RVU_SESSION_ID).toBeTruthy()

    world.runs.end(run.id, 0)
    await app.settle()
    expect(world.agents.open.size).toBe(0)
  })

  it("closes the address also when the run's end can't be saved", async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'test')
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    vi.spyOn(world.db, 'batch').mockRejectedValueOnce(new Error('disk full'))

    world.runs.end(run.id, 0)
    await app.settle()

    expect(world.agents.open.size).toBe(0)
  })

  it('a working run is shown again, unless there is a note or another is asked for', async () => {
    const { app, world } = await openApp()
    const noted = commandAction({ id: 'noted', command: 'say "$RVU_NOTE"' })
    await app.defineActions([noted])
    await start(app, 'noted')

    await start(app, 'noted')
    await start(app, 'noted', { note: '  ' })
    expect(world.runs.started).toHaveLength(1)

    await start(app, 'noted', { note: 'Louder' })
    expect(world.runs.started).toHaveLength(2)

    await start(app, 'noted', { fresh: true })
    expect(world.runs.started).toHaveLength(3)
  })

  it('starting it again while it gets ready does nothing, whatever it comes with', async () => {
    const { app, world } = await openApp()

    const starts = [
      app.runAction('watch', 1),
      app.runAction('watch', 1),
      app.runAction('watch', 1, { note: 'Louder', fresh: true }),
    ]
    await Promise.all(starts)
    expect(app.runs()).toHaveLength(1)

    // Once it's listed, another can be asked for.
    await start(app, 'watch', { fresh: true })
    expect(world.runs.started).toHaveLength(2)
  })

  it('running it again twice at once starts one', async () => {
    const { app, world } = await openApp()
    const first = await start(app, 'test')
    world.runs.end(first.id, 0)
    await app.settle()

    await Promise.all([app.runAgain(first.id), app.runAgain(first.id)])

    expect(app.runs()).toHaveLength(2)
  })

  it('running it again while that run is still prepared shows it', async () => {
    const { app, world } = await openApp()
    await app.defineAgents([claude])
    await app.defineActions([promptAction({ id: 'review', name: 'Review', mode: 'background' })])
    world.git.setWorktrees(CHECKOUT, NOT_CHECKED_OUT)
    world.git.setHistory(CHECKOUT, { repo: 'o/r', parents: { base: [], h1: ['base'] }, diffs: {} })
    const first = await start(app, 'review')
    world.runs.end(first.id, 0)
    await app.settle()

    const prepared = world.agents.holdPrepare()
    await app.runAgain(first.id)
    await app.runAgain(first.id)
    prepared()
    await app.settle()

    expect(app.runs()).toHaveLength(2)
    expect(world.runs.startedPiped).toHaveLength(2)
  })

  it('a session that needs you is shown again, and one that rests leaves room for another', async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'watch')

    world.runs.report(run.id, 'state=blocked')
    await start(app, 'watch')
    expect(app.runs()).toHaveLength(1)

    world.runs.report(run.id, 'state=idle')
    await start(app, 'watch')
    expect(app.runs()).toHaveLength(2)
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

/** What `git` says once nothing has the PR checked out. */
const NOT_CHECKED_OUT = [{ path: CHECKOUT, head: 'base', branch: 'main' }]
const ON_ANOTHER_BRANCH = [...NOT_CHECKED_OUT, { path: '/src/r-1', head: 'base', branch: 'other' }]

describe('what an action takes along', () => {
  it("a prompt starts its agent where the PR is checked out, with what's ticked", async () => {
    const { app, world, ticked } = await openCommentedApp({}, { agreed: true })

    const run = await start(app, 'address')

    const started = world.runs.started[0]!
    expect(started).toMatchObject({ command: claude.terminalStartCommand, cwd: '/src/r-1' })
    expect(started.env.RVU_PROMPT).toMatch(/^Address the comments\n\nPR #1: Fix login/)
    expect(started.env.RVU_PROMPT).toContain('@anna: It is the answer')
    expect(started.env.RVU_PROMPT).toContain('i1: Drops rows')
    expect(started.env.RVU_PROMPT).toContain('respond done to it with respond_to_item')
    expect(started.env.RVU_PROMPT).not.toContain('Rename this')
    expect(run).toMatchObject({
      folder: '/src/r-1',
      agent: { id: 'claude', name: 'Claude Code', sessionId: started.env.RVU_SESSION_ID },
      note: '',
      items: ticked,
    })
  })

  it("a session rvu doesn't name isn't known", async () => {
    const { app } = await openCommentedApp()
    await app.defineAgents([{ ...claude, terminalStartCommand: 'codex -- "$RVU_PROMPT"' }])

    const run = await start(app, 'address')

    expect(run.agent).toEqual({ id: 'claude', name: 'Claude Code', sessionId: null })
  })

  it('without items it runs anyway', async () => {
    const { app, world } = await openCommentedApp()

    const run = await start(app, 'address', { items: [], note: ' Be quick ' })

    expect(world.runs.started[0]!.env.RVU_PROMPT).toMatch(/\n\nNote: Be quick\n\n/)
    expect(world.runs.started[0]!.env.RVU_PROMPT).not.toContain('Picked in rvu')
    expect(run).toMatchObject({ note: 'Be quick', items: [] })
  })

  it('a command gets the items and the note as variables, and runs as written', async () => {
    const { app, world, waiting } = await openCommentedApp()

    await start(app, 'count', { note: 'Be quick', items: [{ kind: 'comment', key: waiting.key }] })

    const { command, env } = world.runs.started[0]!
    expect(command).toBe(count.command)
    expect(env.RVU_NOTE).toBe('Be quick')
    expect(env.RVU_ITEMS).toContain('@me: Rename this')
    expect(env.RVU_ITEMS).not.toContain('It is the answer')
  })

  it("a command that takes neither isn't said to have got them", async () => {
    const { app } = await openCommentedApp()
    await app.defineActions([test])

    expect(await start(app, 'test', { note: 'Be quick' })).toMatchObject({ note: '', items: [] })
  })

  it("an agent without a terminal command can't start, and its action says why", async () => {
    const { app, world } = await openCommentedApp()
    await start(app, 'count')
    await app.defineAgents([{ ...claude, terminalStartCommand: null }])
    const problem = 'Claude Code has no terminal command'

    expect(app.actionsOn(1)).toEqual([
      { name: 'Address comments', going: false, problem },
      { name: 'Count', going: true, problem: null },
    ])
    world.toasts.length = 0
    await app.runAction('address', 1)

    expect(world.runs.started).toHaveLength(1)
    expect(world.toasts.map(toast => toast.title)).toEqual([problem])
  })
})

describe('where an action runs', () => {
  it('asks to check the PR out first, and keeps the note and the items', async () => {
    const { app, world, ticked } = await openCommentedApp()
    world.git.setWorktrees(CHECKOUT, NOT_CHECKED_OUT)

    await app.runAction('address', 1, { note: 'Be quick' })

    expect(app.runs()).toEqual([])
    await app.choose('New worktree')
    world.git.setWorktrees(CHECKOUT, [{ path: '/src/r-1', head: 'h1', branch: 'b1' }])
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(app.runs().find(run => run.actionId === 'address')).toMatchObject({ note: 'Be quick', items: ticked })
  })

  it('asks again after the question was closed', async () => {
    const { app, world } = await openCommentedApp()
    world.git.setWorktrees(CHECKOUT, NOT_CHECKED_OUT)
    await app.runAction('address', 1)
    await app.choose(null)
    expect(app.actionsOn(1)[0]).toMatchObject({ name: 'Address comments', going: false })

    await app.runAction('address', 1)

    expect(app.choiceQuestion()).toMatchObject({ title: 'Check out #1 first' })
  })

  it('an action that checks the PR out starts in the main checkout, or where the PR already is', async () => {
    const { app, world } = await openCommentedApp()
    await app.defineActions([commandAction({ checksOutPr: true })])

    await start(app, 'test')
    world.git.setWorktrees(CHECKOUT, NOT_CHECKED_OUT)
    await start(app, 'test', { fresh: true })

    expect(app.choiceQuestion()).toBeNull()
    expect(world.runs.started.map(spec => spec.cwd)).toEqual(['/src/r-1', CHECKOUT])
  })
})

describe('running again', () => {
  it('uses the same note and items, as they read now, without those that are gone', async () => {
    const { app, world, seeded, answered, waiting } = await openCommentedApp()
    const picked: ItemRef[] = [answered, waiting].map(thread => ({ kind: 'comment', key: thread.key }))
    const first = await start(app, 'address', { note: 'Be quick', items: picked })

    world.github.seed({
      ...seeded,
      pr: { ...seeded.pr, updatedAt: '2026-01-01T00:00:01Z' },
      threads: [answered],
      events: seeded.events
        .filter(event => event.threadKey === answered.key)
        .map(event => (event.actor === anna ? { ...event, body: 'It was 41' } : event)),
    })
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.runAgain(first.id)

    const prompt = world.runs.started[1]!.env.RVU_PROMPT
    expect(prompt).toContain('Note: Be quick')
    expect(prompt).toContain('@anna: It was 41')
    expect(prompt).not.toContain('Rename this')
    expect(app.runs()[0]).toMatchObject({ note: 'Be quick', items: [{ kind: 'comment', key: answered.key }] })
  })

  it('a deleted command runs as it ran, and a deleted prompt is not offered', async () => {
    const { app, world } = await openCommentedApp()
    const command = await start(app, 'count', { note: 'Be quick' })
    const prompt = await start(app, 'address')
    expect(app.canRunAgain(prompt.id)).toBe(true)
    await app.defineActions([])

    expect(app.canRunAgain(prompt.id)).toBe(false)
    expect(app.canRunAgain(command.id)).toBe(true)
    await app.passTime(1000)
    await app.runAgain(command.id)

    expect(world.runs.started[2]).toMatchObject({ command: count.command, env: { RVU_NOTE: 'Be quick' } })
    expect(app.runs()[0]).toMatchObject({ actionId: 'count', items: command.items })
  })
})

describe('continuing an ended session', () => {
  const continuable: Agent = {
    ...claude,
    terminalContinueCommand: 'claude --resume "$RVU_SESSION_ID" "$RVU_MCP_CONFIG"',
  }

  /** A run of the prompt that got a note and an item, with an agent that can continue it. */
  async function openSession(action = address) {
    const opened = await openCommentedApp()
    await opened.app.defineAgents([continuable])
    await opened.app.defineActions([action])
    return { ...opened, first: await start(opened.app, action.id, { note: 'Be quick' }) }
  }

  /** The same, ended. */
  async function openEnded(action = address) {
    const opened = await openSession(action)
    opened.world.runs.end(opened.first.id, 0)
    await opened.app.settle()
    await opened.app.passTime(1000)
    return opened
  }

  it('goes on where it ran, as the same action with its note and items', async () => {
    const { app, world, first, ticked } = await openEnded()

    await app.continueRun(first.id)

    expect(app.confirmQuestion()).toBeNull()
    expect(world.runs.started[1]).toMatchObject({
      command: continuable.terminalContinueCommand,
      cwd: '/src/r-1',
      env: { RVU_SESSION_ID: first.agent!.sessionId },
    })
    expect(app.runs()).toHaveLength(2)
    expect(app.runs()[0]).toMatchObject({
      actionId: 'address',
      name: 'Address comments',
      status: 'running',
      folder: '/src/r-1',
      agent: first.agent,
      note: 'Be quick',
      items: ticked,
    })
  })

  it("asks first when the PR isn't checked out there any more", async () => {
    const { app, world, first } = await openEnded()
    world.git.setWorktrees(CHECKOUT, ON_ANOTHER_BRANCH)

    await app.continueRun(first.id)
    expect(app.confirmQuestion()).toEqual({
      title: 'r-1 is on another branch now',
      description: 'Continue there anyway?',
      details: [],
    })
    await app.answerConfirm(false)
    expect(app.runs()).toHaveLength(1)

    await app.continueRun(first.id)
    await app.answerConfirm(true)
    expect(world.runs.started[1]).toMatchObject({ cwd: '/src/r-1' })
  })

  it("doesn't ask for an action that checks the PR out itself", async () => {
    const { app, world, first } = await openEnded({ ...address, checksOutPr: true })
    world.git.setWorktrees(CHECKOUT, ON_ANOTHER_BRANCH)

    await app.continueRun(first.id)

    expect(app.confirmQuestion()).toBeNull()
    expect(app.runs()).toHaveLength(2)
  })

  it('offers nothing once its folder is gone', async () => {
    const { app, world, first } = await openEnded()
    expect(app.runSession(first.id)).toBe('Continue in terminal')

    world.git.setWorktrees(CHECKOUT, NOT_CHECKED_OUT)
    await app.refreshWorktrees()

    expect(app.runSession(first.id)).toBeNull()
  })

  it('an ended run shows its session while that goes on in a later one', async () => {
    const { app, first } = await openEnded()
    await app.openPr(1)
    await app.continueRun(first.id)
    const [later] = app.runs()
    expect(app.runSession(later!.id)).toBeNull()
    expect(app.runSession(first.id)).toBe('Show session')

    await app.continueRun(first.id)

    expect(app.runs()).toHaveLength(2)
    expect(app.runPanel().shown).toBe(later!.id)
  })

  it('continuing twice at once starts it once', async () => {
    const { app, first } = await openEnded()

    await Promise.all([app.continueRun(first.id), app.continueRun(first.id)])

    expect(app.runs()).toHaveLength(2)
  })

  it('goes on after quitting rvu, from its panel, which lists it until the next start', async () => {
    const { app, world, first } = await openSession()
    world.runs.report(first.id, 'state=idle')
    await app.settle()

    world.runs.quit()
    await app.settle()
    const again = await app.restart()
    await again.openPr(1)

    expect(again.runs()).toMatchObject([{ status: 'interrupted', unread: false }])
    expect(again.runPanel().runs).toEqual([first.id])
    expect(world.notifications).toEqual([])

    await again.passTime(1000)
    await again.continueRun(first.id)
    expect(world.runs.started[1]).toMatchObject({
      command: continuable.terminalContinueCommand,
      env: { RVU_SESSION_ID: first.agent!.sessionId },
    })

    const continued = again.runs()[0]!
    world.runs.quit()
    await again.settle()
    const last = await again.restart()
    await last.openPr(1)
    expect(last.runPanel().runs).toEqual([continued.id])
  })

  it('copy session command has every variable filled in', async () => {
    const { app, world, first } = await openEnded()

    await app.copyRunSessionCommand(first.id)

    expect(world.copied).toHaveLength(1)
    expect(world.copied[0]).toContain(`cd /src/r-1 && claude --resume "${first.agent!.sessionId}" "/data/agent-runs/`)
    expect(world.copied[0]).not.toContain('$RVU_')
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

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.runPanelShown()).toBe(true)
    await app.openPr(2)
    expect(app.runPanelShown()).toBe(false)
  })

  it('Show on a run of another PR opens it in the Actions folder', async () => {
    const { app } = await openApp({ secondPr: true })
    await app.openPr(1)
    const run = await start(app, 'test')
    await app.openPr(2)

    await app.chooseOnToast('Show')

    expect(app.place()).toMatchObject({ kind: 'folder', id: 'actions' })
    expect(app.openRun()).toBe(run.id)
  })

  it('opened as a setting, closing it where a run had opened it too closes it there and on another PR', async () => {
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
    // The user asked for it, so it's no news.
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
  it('a run that quitting stopped is marked cut off, which is no news', async () => {
    const { app, world } = await openApp()
    const run = await start(app, 'test')
    world.runs.quit()
    await app.settle()

    const restarted = await app.restart()

    expect(restarted.runs()).toEqual([expect.objectContaining({ id: run.id, status: 'interrupted', unread: false })])
    expect(world.notifications).toEqual([])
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

    expect(world.runs.pruned.at(-1)).toContain(run.id)
  })

  it('old runs are pruned and their logs deleted', async () => {
    const world = createWorld()
    const day = (n: number) => new Date(Date.UTC(2025, 0, 1) + n * 86_400_000).toISOString()
    const history = Array.from({ length: MAX_RUNS + 5 }, (_, n) => finishedRun(`run-${n}`, day(n)))
    await addRunsToDb(world, history)
    const { app } = await openApp({ world })

    const newest = history.slice(5).map(run => run.id)
    expect(world.runs.pruned.at(-1)!.sort()).toEqual([...newest, 'outside'].sort())
    expect(app.runs()).toHaveLength(MAX_RUNS)
    // Gone from the store too, not only from the list.
    expect((await app.restart()).runs()).toHaveLength(MAX_RUNS)
  })
})

describe('an inspection’s runs', () => {
  const RVUS_COPY = '/data/worktrees/o/r/1'
  const check = promptAction({ id: 'check', name: 'Check', takesItems: false, mode: 'background' })
  const reported = [{ report: report(), items: [item({ key: 'i1' }), item({ key: 'i2' })] }]

  async function openChecking() {
    const opened = await openCommentedApp({}, { reported })
    opened.world.git.setHistory(CHECKOUT, { repo: 'o/r', parents: { base: [], h1: ['base'] }, diffs: {} })
    await opened.app.defineActions([check])
    return opened
  }

  it('start side by side, also of one action, and read where they were told', async () => {
    const { app, world } = await openChecking()
    const inspection = { kind: 'check' } as const

    const checking = (key: string) =>
      app.runAction('check', 1, { inspection, readsIn: null, items: [{ kind: 'item', key }] })

    await Promise.all([checking('i1'), checking('i2')])

    const started = app.runs().map(({ name, items, folder, status }) => ({ name, items, folder, status }))
    expect(started).toHaveLength(2)
    expect(started).toEqual(
      expect.arrayContaining([
        { name: 'Check', items: [{ kind: 'item', key: 'i1' }], folder: RVUS_COPY, status: 'running' },
        { name: 'Check', items: [{ kind: 'item', key: 'i2' }], folder: RVUS_COPY, status: 'running' },
      ]),
    )
    expect(world.runs.startedPiped).toHaveLength(2)
    expect(world.runs.startedPiped[0]!.stdin).toContain('Respond to each item below with respond_to_item, once each.')
    expect(app.choiceQuestion()).toBeNull()
  })

  it('are quiet: no toast, and nothing when they end', async () => {
    const { app, world } = await openChecking()
    await app.runAction('check', 1, {
      inspection: { kind: 'check' },
      readsIn: null,
      items: [{ kind: 'item', key: 'i1' }],
    })

    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(app.toastTitles()).toEqual([])
    expect(world.notifications).toEqual([])
  })

  it('give the check its items even when its action takes none', async () => {
    const { app, world } = await openChecking()

    await app.runAction('check', 1, {
      inspection: { kind: 'check' },
      readsIn: null,
      items: [{ kind: 'item', key: 'i1' }],
    })

    expect(world.runs.startedPiped[0]!.stdin).toContain('i1: Drops rows')
  })

  it('tell when one has ended, at once for one that already has', async () => {
    const { app, world } = await openChecking()
    await app.runAction('check', 1, {
      inspection: { kind: 'check' },
      readsIn: null,
      items: [{ kind: 'item', key: 'i1' }],
    })
    const runId = app.runs()[0]!.id

    const ended = app.whenRunEnded(runId)
    await app.settle()
    expect(await Promise.race([ended, Promise.resolve('going')])).toBe('going')

    world.runs.end(runId, 0)
    await app.settle()
    expect(await ended).toBe('succeeded')
    expect(await app.whenRunEnded(runId)).toBe('succeeded')
  })
})
