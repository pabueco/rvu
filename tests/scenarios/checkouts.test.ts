import type { ItemRef } from '@core/actions/items'
import { anna, codeThread, commandAction, comment, pr, promptAction, snapshot } from '@core/testing/builders'
import { describe, expect, it } from 'vitest'
import { address, CHECKOUT, claude } from './harness/commentedPr'
import { boot, type App } from './harness/driver'
import { addRepoToDb, createWorld, type World } from './harness/world'

const ON_MAIN = { path: CHECKOUT, head: 'base', branch: 'main' }

const test = commandAction()
/** The viewer's own way to check a PR out: an agent that finds a free worktree. */
const free = promptAction({ id: 'free', name: 'Check out with Claude', prompt: 'Check it out', checksOutPr: true })

/** PR 1 on screen, with a comment that isn't ticked by itself, and PR 2. Neither is checked out. */
async function openApp() {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login' })
  const thread = codeThread(pullRequest, 'T1', { path: 'a.ts' })
  world.github.seed(
    snapshot(pullRequest, {
      threads: [thread],
      events: [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z', 'Why 42?')],
    }),
  )
  world.github.seed(snapshot(pr(2, { title: 'Add logout' })))
  world.git.setWorktrees(CHECKOUT, [ON_MAIN])
  await addRepoToDb(world, 'o/r')

  const app = await boot(world)
  await app.setCheckout('o/r', CHECKOUT)
  await app.defineAgents([claude])
  await app.defineActions([address, test, free])
  await app.openPr(1)
  const items: ItemRef[] = [{ kind: 'comment', key: thread.key }]
  return { app, world, items }
}

/** Has `git` say the PR is checked out in a worktree of its own from now on. */
function checkedOut(world: World, number = 1) {
  world.git.setWorktrees(CHECKOUT, [
    ON_MAIN,
    { path: `${CHECKOUT}-${number}`, head: `h${number}`, branch: `b${number}` },
  ])
}

const started = (world: World) => world.runs.started.map(({ command, cwd }) => ({ command, cwd }))
const errors = (world: World) => world.toasts.filter(toast => toast.color === 'error').map(toast => toast.title)

const NEW_WORKTREE = { command: 'gh pr checkout 1 --worktree /src/r-1', cwd: CHECKOUT }
const MAIN_CHECKOUT = { command: 'gh pr checkout 1', cwd: CHECKOUT }
const NOT_STARTED = 'Address comments didn’t start: #1 isn’t checked out.'

describe('an action on a PR that is not checked out', () => {
  it('asks how to check it out, and starts there with the note and the items', async () => {
    const { app, world, items } = await openApp()
    await app.runAction('address', 1, { note: 'Be quick', items })
    expect(app.checkoutQuestion()).toMatchObject({
      number: 1,
      actionId: 'address',
      choices: ['Main checkout', 'New worktree', 'Check out with Claude'],
    })

    await app.answerCheckout('New worktree')
    expect(app.checkoutQuestion()).toBeNull()
    expect(started(world)).toEqual([NEW_WORKTREE])

    checkedOut(world)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(started(world)).toEqual([NEW_WORKTREE, { command: claude.terminalStartCommand, cwd: '/src/r-1' }])
    expect(world.runs.started[1]!.env.RVU_PROMPT).toContain('Note: Be quick')
    expect(world.runs.started[1]!.env.RVU_PROMPT).toContain('Why 42?')
    expect(app.runs().find(run => run.actionId === 'address')).toMatchObject({ note: 'Be quick', items })
    expect(errors(world)).toEqual([])
  })

  it('says so once when the checkout fails, and starts nothing', async () => {
    const { app, world } = await openApp()
    await app.runAction('address', 1)
    await app.answerCheckout('New worktree')

    world.runs.end(app.runs()[0]!.id, 1)
    await app.settle()
    await app.markRunRead(app.runs()[0]!.id)

    expect(started(world)).toEqual([NEW_WORKTREE])
    expect(errors(world)).toEqual([NOT_STARTED])
  })

  it('says so when the checkout could not even start', async () => {
    const { app, world } = await openApp()
    world.runs.failStart(new Error('The folder is gone'))
    await app.runAction('address', 1)

    await app.answerCheckout('New worktree')

    expect(app.runs()).toMatchObject([{ status: 'failed' }])
    expect(errors(world)).toEqual([NOT_STARTED])
  })

  it('starts once an agent has checked it out, while its session goes on', async () => {
    const { app, world } = await openApp()
    await app.runAction('address', 1)
    await app.answerCheckout('Check out with Claude')
    const session = app.runs()[0]!.id

    world.runs.report(session, 'state=idle')
    await app.settle()
    expect(started(world)).toHaveLength(1)

    world.runs.report(session, 'state=working')
    await app.settle()
    checkedOut(world)
    world.runs.report(session, 'state=done')
    await app.settle()

    expect(started(world).map(run => run.cwd)).toEqual([CHECKOUT, '/src/r-1'])
    expect(app.runs().find(run => run.id === session)).toMatchObject({ status: 'idle' })
    expect(errors(world)).toEqual([])
  })

  it('starts once when its checkout ends and is looked at again before the first look is back', async () => {
    const { app, world } = await openApp()
    // With a note, as an action that has one starts even while it's going.
    await app.runAction('address', 1, { note: 'Be quick' })
    await app.answerCheckout('Check out with Claude')
    const session = app.runs()[0]!.id

    checkedOut(world)
    const release = world.git.holdWorktrees()
    world.runs.report(session, 'state=done')
    await app.settle()
    // Only the look from before stays held, so the one after the end overtakes it.
    world.git.holdWorktrees()()
    world.runs.end(session, 0)
    await app.settle()
    expect(started(world)).toHaveLength(2)

    release()
    await app.settle()
    expect(started(world)).toHaveLength(2)
    expect(errors(world)).toEqual([])
  })

  it('waits for a checkout that is still getting ready when it is picked', async () => {
    const { app, world } = await openApp()
    await app.runAction('address', 1)
    const release = world.git.holdWorktrees()
    await app.checkOut('Check out with Claude', 1)
    await app.answerCheckout('Check out with Claude')
    expect(started(world)).toEqual([])
    release()
    await app.settle()
    expect(started(world)).toHaveLength(1)

    checkedOut(world)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(started(world).map(run => run.cwd)).toEqual([CHECKOUT, '/src/r-1'])
  })

  it('says so once when an agent is quit without having checked it out', async () => {
    const { app, world } = await openApp()
    await app.runAction('address', 1)
    await app.answerCheckout('Check out with Claude')
    const session = app.runs()[0]!.id

    const release = world.git.holdWorktrees()
    world.runs.report(session, 'state=idle')
    await app.settle()
    world.runs.end(session, 0)
    await app.settle()
    await app.markRunRead(session)
    release()
    await app.settle()

    expect(started(world)).toHaveLength(1)
    expect(errors(world)).toEqual([NOT_STARTED])
  })

  it('a second one waits for the same checkout, and both start after it', async () => {
    const { app, world } = await openApp()
    await app.runAction('address', 1)
    await app.answerCheckout('New worktree')
    await app.runAction('test', 1)
    await app.answerCheckout('New worktree')
    expect(started(world)).toEqual([NEW_WORKTREE])

    checkedOut(world)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(started(world).slice(1)).toEqual([
      { command: claude.terminalStartCommand, cwd: '/src/r-1' },
      { command: test.command, cwd: '/src/r-1' },
    ])
  })

  it('waits with the newest note, also when the checkout is still getting ready', async () => {
    const { app, world } = await openApp()
    await app.runAction('address', 1, { note: 'Be quick' })
    const release = world.git.holdWorktrees()
    await app.answerCheckout('Check out with Claude')
    // Only the checkout's own look stays held, so the action can be asked for again.
    world.git.holdWorktrees()()
    await app.runAction('address', 1, { note: 'Be thorough' })
    await app.answerCheckout('Check out with Claude')
    expect(started(world)).toEqual([])
    release()
    await app.settle()

    checkedOut(world)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(started(world)).toHaveLength(2)
    expect(world.runs.started[1]!.env.RVU_PROMPT).toContain('Note: Be thorough')
  })

  it('leaves the terminal on screen alone when you are on another PR by then', async () => {
    const { app, world } = await openApp()
    // One runs in a terminal, the other in the background.
    for (const action of ['address', 'test']) {
      await app.runAction(action, 1)
      await app.answerCheckout('New worktree')
    }
    const checkout = app.runs()[0]!.id
    await app.openPr(2)
    await app.runAction('free', 2)
    const onScreen = app.runs().find(run => run.actionId === 'free')!.id
    // Ended, as a background run never takes the place of a terminal that's going.
    world.runs.end(onScreen, 0)

    checkedOut(world)
    world.runs.end(checkout, 0)
    await app.settle()

    expect(started(world).slice(2)).toHaveLength(2)
    expect(app.runPanel()).toEqual({ runs: [onScreen], shown: onScreen })

    await app.openPr(1)
    expect(app.runPanelShown()).toBe(true)
    expect(app.runPanel().shown).toBe(app.runPanel().runs[0])
  })

  it('goes on waiting when it is asked for again and the branch may not be switched', async () => {
    const { app, world } = await openApp()
    world.git.setWorktrees(CHECKOUT, [{ path: CHECKOUT, head: 'h2', branch: 'b2' }])
    await app.runAction('test', 2)
    await app.runAction('address', 1, { note: 'Be quick' })
    await app.answerCheckout('New worktree')
    const checkout = app.runs().find(run => run.actionId === 'new-worktree')!.id
    await app.runAction('address', 1, { note: 'Be thorough' })
    await app.answerCheckout('Main checkout')
    await app.answerConfirm(false)

    checkedOut(world)
    world.runs.end(checkout, 0)
    await app.settle()

    expect(world.runs.started.at(-1)!.env.RVU_PROMPT).toContain('Note: Be quick')
  })

  it('waits with the newest note, also when the checkout is still starting', async () => {
    const { app, world } = await openApp()
    const release = world.runs.holdStart()
    for (const note of ['Be quick', 'Be thorough']) {
      await app.runAction('address', 1, { note })
      await app.answerCheckout('New worktree')
    }
    release()
    await app.settle()

    checkedOut(world)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(started(world)).toHaveLength(2)
    expect(world.runs.started[1]!.env.RVU_PROMPT).toContain('Note: Be thorough')
  })

  it('started again with another note, waits once, with the newest note', async () => {
    const { app, world } = await openApp()
    for (const note of ['Be quick', 'Be thorough']) {
      await app.runAction('address', 1, { note })
      await app.answerCheckout('New worktree')
    }

    checkedOut(world)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(started(world)).toHaveLength(2)
    expect(world.runs.started[1]!.env.RVU_PROMPT).toContain('Note: Be thorough')
  })
})

describe('a waiting action that is started directly', () => {
  /** Address comments and Test wait for an agent that has checked the PR out, but still works. */
  async function openWhileAgentWorks() {
    const opened = await openApp()
    const { app, world } = opened
    await app.runAction('address', 1, { note: 'Be quick' })
    await app.answerCheckout('Check out with Claude')
    const session = app.runs()[0]!.id
    await app.runAction('test', 1)
    await app.answerCheckout('Check out with Claude')
    checkedOut(world)
    return { ...opened, session }
  }

  const runsOf = (app: App, actionId: string) => app.runs().filter(run => run.actionId === actionId)

  it('does not start again after the checkout, also with a note', async () => {
    const { app, world, session } = await openWhileAgentWorks()

    await app.runAction('address', 1, { note: 'Be thorough' })
    world.runs.report(session, 'state=done')
    await app.settle()

    expect(runsOf(app, 'address')).toMatchObject([{ note: 'Be thorough' }])
    expect(runsOf(app, 'test')).toHaveLength(1)
  })

  it('does not start again once its run has ended by then', async () => {
    const { app, world, session } = await openWhileAgentWorks()

    await app.runAction('test', 1)
    world.runs.end(runsOf(app, 'test')[0]!.id, 0)
    await app.settle()
    world.runs.end(session, 0)
    await app.settle()

    expect(runsOf(app, 'test')).toHaveLength(1)
    expect(runsOf(app, 'address')).toHaveLength(1)
  })
})

describe('switching the branch of the main checkout', () => {
  /** PR 2 is in the main checkout, and Test runs on it there. */
  async function openWithRunInCheckout() {
    const opened = await openApp()
    opened.world.git.setWorktrees(CHECKOUT, [{ path: CHECKOUT, head: 'h2', branch: 'b2' }])
    await opened.app.runAction('test', 2)
    return { ...opened, running: opened.app.runs()[0]!.id }
  }

  it('asks first while a run works there, and a no starts nothing', async () => {
    const { app, world } = await openWithRunInCheckout()
    await app.runAction('address', 1)

    await app.answerCheckout('Main checkout')
    expect(app.confirmQuestion()).toMatchObject({ title: 'Switch the branch in r?', details: ['Test on #2'] })
    await app.answerConfirm(false)

    expect(started(world)).toHaveLength(1)
    expect(errors(world)).toEqual([])
  })

  it('asks also when git prints the folder without its links', async () => {
    const { app, world } = await openApp()
    world.git.setWorktrees(CHECKOUT, [{ path: '/private/src/r', head: 'h2', branch: 'b2' }])
    await app.runAction('test', 2)
    expect(app.runs()[0]).toMatchObject({ folder: '/private/src/r' })

    await app.checkOut('Main checkout', 1)

    expect(app.confirmQuestion()).toMatchObject({ details: ['Test on #2'] })
  })

  it('switches on a yes', async () => {
    const { app, world } = await openWithRunInCheckout()

    await app.checkOut('Main checkout', 1)
    await app.answerConfirm(true)

    expect(started(world)[1]).toEqual(MAIN_CHECKOUT)
  })

  it('does not ask for a session that rests, or for a new worktree', async () => {
    const { app, world, running } = await openWithRunInCheckout()

    await app.checkOut('New worktree', 1)
    expect(app.confirmQuestion()).toBeNull()
    world.runs.end(app.runs().find(run => run.id !== running)!.id, 1)
    world.runs.report(running, 'state=idle')
    await app.settle()
    await app.checkOut('Main checkout', 1)

    expect(app.confirmQuestion()).toBeNull()
    expect(started(world).slice(1)).toEqual([NEW_WORKTREE, MAIN_CHECKOUT])
  })

  it('picked again while it runs, it is shown instead, without asking', async () => {
    const { app, world } = await openApp()

    await app.checkOut('Main checkout', 1)
    await app.checkOut('Main checkout', 1)

    expect(app.confirmQuestion()).toBeNull()
    expect(started(world)).toEqual([MAIN_CHECKOUT])
  })

  it('run again, it asks too, and stays in the main checkout when the PR is elsewhere by now', async () => {
    const { app, world } = await openApp()
    await app.checkOut('Main checkout', 1)
    const checkout = app.runs()[0]!.id
    world.runs.end(checkout, 1)
    await app.settle()
    world.git.setWorktrees(CHECKOUT, [
      { path: CHECKOUT, head: 'h2', branch: 'b2' },
      { path: '/src/r-1', head: 'h1', branch: 'b1' },
    ])
    await app.runAction('test', 2)

    await app.runAgain(checkout)
    expect(app.confirmQuestion()).toMatchObject({ details: ['Test on #2'] })
    await app.answerConfirm(true)

    expect(started(world).at(-1)).toEqual(MAIN_CHECKOUT)
  })
})

describe('Check out in the header', () => {
  it('gives way to the folder once the checkout finished', async () => {
    const { app, world } = await openApp()
    expect(app.prHeader()).toMatchObject({ canCheckOut: true, worktree: null })

    await app.checkOut('New worktree', 1)
    checkedOut(world)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(app.prHeader()).toMatchObject({ canCheckOut: false, worktree: '/src/r-1' })
    expect(started(world)).toEqual([NEW_WORKTREE])
  })

  it('gives way once an agent has checked it out, while its session goes on', async () => {
    const { app, world } = await openApp()
    await app.checkOut('Check out with Claude', 1)

    checkedOut(world)
    world.runs.report(app.runs()[0]!.id, 'state=done')
    await app.settle()

    expect(app.prHeader()).toMatchObject({ canCheckOut: false, worktree: '/src/r-1' })
  })

  it('is offered only for an open PR of a repo with a checkout', async () => {
    const { app, world } = await openApp()
    await app.setCheckout('o/r', null)
    expect(app.prHeader().canCheckOut).toBe(false)

    await app.setCheckout('o/r', CHECKOUT)
    expect(app.prHeader().canCheckOut).toBe(true)

    world.github.seed(
      snapshot(pr(1, { title: 'Fix login', status: 'closed', merged: true, updatedAt: '2026-01-01T00:00:01Z' })),
    )
    await app.command('refresh', 1)
    expect(app.prHeader().canCheckOut).toBe(false)
  })
})
