import type { StartOptions } from '@core/actions/run'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { commandAction, fileChange, promptAction } from '@core/testing/builders'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type ReportComponent from '~/components/agent/Report.vue'
import { address, CHECKOUT, claude, openCommentedApp } from './harness/commentedPr'
import type { App } from './harness/driver'
import type { World } from './harness/world'

const BRANCH_FOLDER = '/src/r-1'
const TEMP_FOLDER = '/src/r-temp'
/** What the dialog calls them. */
const BRANCH = 'r-1'
const TEMP = 'r-temp'
const OWN_COPY = 'rvu’s own copy'
const RVUS_COPY = '/data/worktrees/o/r/1'

const ON_MAIN = { path: CHECKOUT, head: 'base', branch: 'main' }
const ON_BRANCH = { path: BRANCH_FOLDER, head: 'h1', branch: 'b1' }
const DETACHED = { path: TEMP_FOLDER, head: 'h1', branch: null }

const review = promptAction({ id: 'review', name: 'Review', takesItems: false, mode: 'background' })
const test = commandAction()

/** Anna's PR 1, checked out in these folders beside the repo's own, with its history at `h1` and, once pushed, `h2`. */
async function openApp(folders: (typeof ON_BRANCH | typeof DETACHED)[] = [ON_BRANCH]) {
  const opened = await openCommentedApp()
  const { app, world } = opened
  const changed = [fileChange('a.ts')]
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'], h2: ['h1'], snap: ['h1'] },
    diffs: { 'base..h1': changed, 'base..h2': changed, 'base..snap': changed },
    unfetched: ['h2'],
  })
  world.git.setWorktrees(CHECKOUT, [ON_MAIN, ...folders])
  await app.defineAgents([{ ...claude, continueCommand: 'claude -p --resume "$RVU_SESSION_ID"' }])
  await app.defineActions([review, address, test])
  return opened
}

/** A push the viewer hasn't pulled, so a folder on the branch is a commit behind. */
async function push(app: App, world: World) {
  world.github.push('o/r#1', 'h2')
  world.git.setWorktreeState(BRANCH_FOLDER, { changes: 0, lastCommit: '', counts: { behind: 1, ahead: 0 } })
  await app.passTime(FOCUSED_INTERVAL_MS)
}

const start = (app: App, actionId: string, options: StartOptions = { fresh: true }) =>
  app.runAction(actionId, 1, options)

const inBackground = (world: World) => world.runs.startedPiped.map(({ cwd }) => cwd)
const inTerminal = (world: World) => world.runs.started.map(({ cwd }) => cwd)

describe('where a run happens', () => {
  it('is the folder the PR is checked out in, whoever wrote it', async () => {
    const { app, world } = await openApp()

    await start(app, 'review')

    expect(app.choiceQuestion()).toBeNull()
    expect(inBackground(world)).toEqual([BRANCH_FOLDER])
    expect(world.runs.startedPiped[0]!.stdin).toContain("the developer's own checkout")
  })

  it("is rvu's copy for a prompt in the background when the PR is checked out nowhere", async () => {
    const { app, world } = await openApp([])

    await start(app, 'review')

    expect(app.choiceQuestion()).toBeNull()
    expect(inBackground(world)).toEqual([RVUS_COPY])
  })

  it('is asked when the PR is checked out in several folders', async () => {
    const { app, world } = await openApp([DETACHED, ON_BRANCH])

    await start(app, 'review')
    expect(app.choiceQuestion()).toEqual({
      title: 'Where should Review run?',
      description: '#1 is checked out in 2 folders.',
      choices: [BRANCH, TEMP, OWN_COPY],
    })
    expect(inBackground(world)).toEqual([])

    await app.choose(TEMP)
    expect(app.choiceQuestion()).toBeNull()
    expect(inBackground(world)).toEqual([TEMP_FOLDER])
  })

  it("is asked for commands and prompts in a terminal too, without rvu's copy", async () => {
    const { app, world } = await openApp([ON_BRANCH, DETACHED])

    await start(app, 'test')
    expect(app.choiceQuestion()).toMatchObject({ choices: [BRANCH, TEMP] })
    await app.choose(TEMP)
    await start(app, 'address')
    await app.choose(BRANCH)

    expect(inTerminal(world)).toEqual([TEMP_FOLDER, BRANCH_FOLDER])
  })

  it("is asked when the folder misses pushed commits, and rvu's copy has them", async () => {
    const { app, world } = await openApp()
    await push(app, world)

    await start(app, 'review')
    expect(app.choiceQuestion()).toEqual({
      title: 'Where should Review run?',
      description: 'The folder #1 is checked out in misses pushed commits.',
      choices: [BRANCH, OWN_COPY],
    })
    // Asking waits for nothing.
    expect(world.git.fetches).toEqual([])

    await app.choose(OWN_COPY)
    expect(inBackground(world)).toEqual([RVUS_COPY])
    expect(world.runs.startedPiped[0]!.env.RVU_HEAD_SHA).toBe('h2')
  })

  it('is the folder behind what is pushed for what needs a checkout, as there is nowhere else', async () => {
    const { app, world } = await openApp()
    await push(app, world)

    await start(app, 'test')

    expect(app.choiceQuestion()).toBeNull()
    expect(inTerminal(world)).toEqual([BRANCH_FOLDER])
  })

  it('is the folder with commits that are not pushed yet, as it misses nothing', async () => {
    const { app, world } = await openApp([{ ...ON_BRANCH, head: 'snap' }])
    world.git.setWorktreeState(BRANCH_FOLDER, { changes: 0, lastCommit: '', counts: { behind: 0, ahead: 1 } })

    await start(app, 'review')

    expect(app.choiceQuestion()).toBeNull()
    expect(inBackground(world)).toEqual([BRANCH_FOLDER])
  })

  it('starts nothing when the dialog is closed, and asks again the next time', async () => {
    const { app, world } = await openApp([ON_BRANCH, DETACHED])
    await start(app, 'review')

    await app.choose(null)
    expect(inBackground(world)).toEqual([])
    expect(world.toasts).toEqual([])

    await start(app, 'review')
    expect(app.choiceQuestion()).not.toBeNull()
  })
})

describe("rvu's copy while something still works there", () => {
  it('stays at its commit, which the report says', async () => {
    const { app, world } = await openApp([])
    await start(app, 'review')
    await push(app, world)

    await start(app, 'review')

    expect(world.runs.startedPiped[1]!.env.RVU_HEAD_SHA).toBe('h1')
    void world.agents.call(world.runs.startedPiped[1]!.runId, 'report', { title: 'Review', introduction: 'Fine.' })
    await app.settle()
    expect(app.reports(1)[0]!.code).toMatchObject({ head: 'h1' })
    const module = (await import('~/components/agent/Report.vue')) as { default: typeof ReportComponent }
    const shown = mount(module.default, {
      props: { report: app.reports(1)[0]! },
      shallow: true,
      global: { stubs: { AgentPaneHeader: false } },
    })
    expect(shown.text()).toContain('Read at h1 · the PR has newer commits')
    shown.unmount()
  })
})

describe('where a question is answered', () => {
  const about = { path: 'a.ts', start: 3, end: 3 }
  const folders = (world: World) => world.runs.startedPiped.map(({ cwd }) => cwd)

  async function answer(app: App, index: number) {
    const { runId } = app.world.runs.startedPiped[index]!
    void app.world.agents.call(runId, 'answer', { text: 'It is fine.' }, null)
    await app.settle()
    app.world.runs.end(runId, 0)
    await app.settle()
  }

  it('is asked for the first message only', async () => {
    const { app, world } = await openApp([ON_BRANCH, DETACHED])

    const id = await app.askAgent(1, about, 'Why 42?')
    expect(app.choiceQuestion()).toEqual({
      title: 'Where should the agent read #1?',
      description: '#1 is checked out in 2 folders.',
      choices: [BRANCH, TEMP, OWN_COPY],
    })
    await app.choose(BRANCH)
    await answer(app, 0)

    await push(app, world)
    await app.askAgain(id, 'And why not 43?')

    expect(app.choiceQuestion()).toBeNull()
    expect(folders(world)).toEqual([BRANCH_FOLDER, BRANCH_FOLDER])
  })

  it('is asked anew once the PR left that folder', async () => {
    const { app, world } = await openApp()
    const id = await app.askAgent(1, about, 'Why 42?')
    await answer(app, 0)
    world.git.setWorktrees(CHECKOUT, [ON_MAIN, { ...ON_BRANCH, branch: 'other' }])

    await app.askAgain(id, 'And why not 43?')

    expect(folders(world)).toEqual([BRANCH_FOLDER, RVUS_COPY])
  })

  it('keeps the message as stopped when the dialog is closed, to try again', async () => {
    const { app, world } = await openApp([ON_BRANCH, DETACHED])
    const id = await app.askAgent(1, about, 'Why 42?')

    await app.choose(null)
    const [turn] = app.questions(1).find(question => question.id === id)!.turns
    expect(turn).toMatchObject({ question: 'Why 42?', status: 'stopped' })
    expect(folders(world)).toEqual([])

    await app.tryAgainQuestion(id, turn!.id)
    await app.choose(TEMP)
    expect(folders(world)).toEqual([TEMP_FOLDER])
  })
})
