import { fileChange } from '@core/testing/builders'
import { describe, expect, it } from 'vitest'
import { CHECKOUT, openCommentedApp } from './harness/commentedPr'
import type { World } from './harness/world'

const BRANCH_FOLDER = '/src/r-1'
const TEMP_FOLDER = '/src/r-temp'
/** What the dialog calls them. */
const BRANCH = 'r-1'
const TEMP = 'r-temp'

const ON_MAIN = { path: CHECKOUT, head: 'base', branch: 'main' }
const ON_BRANCH = { path: BRANCH_FOLDER, head: 'h1', branch: 'b1' }
const DETACHED = { path: TEMP_FOLDER, head: 'h1', branch: null }

const SHELL = 'exec "$SHELL" -l'

/** PR 1 on screen, checked out in these folders beside the repo's own. */
async function openApp(folders: (typeof ON_BRANCH | typeof DETACHED)[]) {
  const opened = await openCommentedApp()
  const changed = [fileChange('a.ts')]
  opened.world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'] },
    diffs: { 'base..h1': changed },
  })
  opened.world.git.setWorktrees(CHECKOUT, [ON_MAIN, ...folders])
  return opened
}

const started = (world: World) => world.runs.started.map(({ command, cwd }) => ({ command, cwd }))

describe('a terminal on the PR', () => {
  it('opens a login shell where the PR is checked out, and shows it in the panel', async () => {
    const { app, world } = await openApp([ON_BRANCH])

    await app.command('open terminal', 1)

    expect(started(world)).toEqual([{ command: SHELL, cwd: BRANCH_FOLDER }])
    const [run] = app.runs()
    expect(run).toMatchObject({ name: 'Terminal', status: 'running' })
    expect(app.runPanelShown()).toBe(true)
    expect(app.runPanel().shown).toBe(run!.id)
  })

  it('asks where when the PR is checked out in several folders', async () => {
    const { app, world } = await openApp([ON_BRANCH, DETACHED])

    await app.command('open terminal', 1)
    expect(app.choiceQuestion()).toMatchObject({ title: 'Where should Terminal run?', choices: [BRANCH, TEMP] })

    await app.choose(TEMP)
    expect(started(world)).toEqual([{ command: SHELL, cwd: TEMP_FOLDER }])
  })

  it('asks to check the PR out first when it is checked out nowhere, then opens there', async () => {
    const { app, world } = await openApp([])

    await app.command('open terminal', 1)
    expect(app.choiceQuestion()).toMatchObject({
      title: 'Check out #1 first',
      description: '“Terminal” starts when that’s done.',
    })
    expect(started(world)).toEqual([])

    await app.choose('New worktree')
    world.git.setWorktrees(CHECKOUT, [ON_MAIN, ON_BRANCH])
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    expect(started(world).at(-1)).toEqual({ command: SHELL, cwd: BRANCH_FOLDER })
  })

  it('shows the shell that is going instead of opening another', async () => {
    const { app, world } = await openApp([ON_BRANCH])

    await app.command('open terminal', 1)
    await app.command('open terminal', 1)

    expect(world.runs.started).toHaveLength(1)
  })

  it('opens in the folder the worktree menu was opened on, without asking', async () => {
    const { app, world } = await openApp([ON_BRANCH, DETACHED])

    await app.openTerminalIn(TEMP_FOLDER, 1)

    expect(app.choiceQuestion()).toBeNull()
    expect(started(world)).toEqual([{ command: SHELL, cwd: TEMP_FOLDER }])
  })

  it('opens a new shell when an ended one runs again', async () => {
    const { app, world } = await openApp([ON_BRANCH])
    await app.command('open terminal', 1)
    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()

    await app.runAgain(app.runs()[0]!.id)

    expect(started(world)).toEqual([
      { command: SHELL, cwd: BRANCH_FOLDER },
      { command: SHELL, cwd: BRANCH_FOLDER },
    ])
  })

  it('does nothing without a PR on screen', async () => {
    const { app, world } = await openApp([ON_BRANCH])
    await app.select('overview')

    await app.shortcut('openTerminal')

    expect(world.runs.started).toEqual([])
  })
})
