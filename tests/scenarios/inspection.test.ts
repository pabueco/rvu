import type { Agent } from '@core/agents/agent'
import { promptAction } from '@core/testing/builders'
import { describe, expect, it, vi } from 'vitest'
import { CHECKOUT, claude, openCommentedApp } from './harness/commentedPr'
import type { App } from './harness/driver'

/** Where the PR is checked out besides its own folder, `/src/r-1`. */
const TEMP_FOLDER = '/src/r-temp'
const ON_MAIN = { path: CHECKOUT, head: 'base', branch: 'main' }
const ON_BRANCH = { path: '/src/r-1', head: 'h1', branch: 'b1' }
const DETACHED = { path: TEMP_FOLDER, head: 'h1', branch: null }

const codex: Agent = { ...claude, id: 'codex', name: 'Codex' }

const reading = { mode: 'background', takesItems: false } as const
const behavior = promptAction({ ...reading, id: 'behavior', name: 'Behavior' })
const problems = promptAction({ ...reading, id: 'problems', name: 'Problems' })
const check = promptAction({ ...reading, id: 'check', name: 'Check', takesItems: true, agentId: 'codex' })

/**
 * PR 1, checked out in `/src/r-1`, with its history, the agents Claude Code and Codex, and the inspection's actions
 * as they ship, with Check on Codex. Without `checkedOut`, it's checked out nowhere, so the runs read rvu's copy.
 */
async function openApp({ checkedOut = true, unfetched = [] as string[] } = {}) {
  const opened = await openCommentedApp()
  const { app, world } = opened
  world.git.setHistory(CHECKOUT, { repo: 'o/r', parents: { base: [], h1: ['base'] }, diffs: {}, unfetched })
  if (!checkedOut) world.git.setWorktrees(CHECKOUT, [ON_MAIN])
  await app.defineAgents([claude, codex])
  await app.defineActions([behavior, problems, check])
  await app.changeSetting('inspection', { steps: ['behavior', 'problems'], checkActionId: 'check' })
  return opened
}

/** The newest run of the action. */
const runOf = (app: App, name: string) => app.runs().find(run => run.name === name)!

const step = (app: App, name: string) => runOf(app, name).id

const names = (app: App) => app.runs().map(({ name }) => name)

async function report(app: App, runId: string, tool: string, args: unknown) {
  const reply = app.world.agents.call(runId, tool, args)
  await app.settle()
  expect(await reply).toMatchObject({ isError: false })
}

async function end(app: App, runId: string, exitCode = 0) {
  app.world.runs.end(runId, exitCode)
  await app.settle()
}

/** The step's agent reports, with as many items as asked, and ends. */
async function reportAndEnd(app: App, name: string, itemCount: number) {
  const runId = step(app, name)
  await report(app, runId, 'report', { title: name, introduction: `What ${name} found.` })
  const reportKey = app.reports(1).find(({ runId: by }) => by === runId)!.key
  for (let n = 1; n <= itemCount; n++) {
    await report(app, runId, 'report_item', { report: reportKey, title: `${name} ${n}`, text: 'It reads so.' })
  }
  await end(app, runId)
}

const phases = (app: App) => app.inspection(1)?.map(({ name, phase }) => `${name} ${phase}`)

describe('an inspection', () => {
  it('runs the first step alone, then the others side by side, and checks each report with its items', async () => {
    const { app } = await openApp()

    await app.inspect(1)
    expect(names(app)).toEqual(['Behavior'])
    expect(app.inspectionGoing(1)).toBe(true)
    expect(phases(app)).toEqual(['Behavior working', 'Problems waiting'])

    await reportAndEnd(app, 'Behavior', 1)
    expect(names(app).sort()).toEqual(['Behavior', 'Check', 'Problems'])
    expect(runOf(app, 'Check').items).toEqual([{ kind: 'item', key: 'i1' }])
    expect(runOf(app, 'Check').agent?.id).toBe('codex')
    expect(phases(app)).toEqual(['Behavior checking', 'Problems working'])

    await reportAndEnd(app, 'Problems', 2)
    const checks = app.runs().filter(({ name }) => name === 'Check')
    expect(checks.map(({ items }) => items)).toContainEqual([
      { kind: 'item', key: 'i2' },
      { kind: 'item', key: 'i3' },
    ])

    for (const { id } of checks) await end(app, id)
    expect(app.inspectionGoing(1)).toBe(false)
    expect(app.inspection(1)).toEqual([
      { name: 'Behavior', phase: 'done', report: 'r1', problem: null },
      { name: 'Problems', phase: 'done', report: 'r2', problem: null },
    ])
  })

  it('links the later steps to the first one’s report', async () => {
    const { app, world } = await openApp()
    await app.inspect(1)

    await reportAndEnd(app, 'Behavior', 0)

    const problemsRun = world.runs.startedPiped.find(({ runId }) => runId === step(app, 'Problems'))!
    expect(problemsRun.stdin).toContain('Behavior is r1 in list_reports')
  })

  it('asks once where the runs read the PR, and they all read there', async () => {
    const { app, world } = await openApp()
    world.git.setWorktrees(CHECKOUT, [ON_MAIN, ON_BRANCH, DETACHED])

    await app.inspect(1)
    expect(app.choiceQuestion()?.title).toBe('Where should the inspection read the PR?')
    await app.choose('r-temp')
    await reportAndEnd(app, 'Behavior', 1)

    expect(app.choiceQuestion()).toBeNull()
    expect(app.runs().map(({ folder }) => folder)).toEqual([TEMP_FOLDER, TEMP_FOLDER, TEMP_FOLDER])
  })

  it('doesn’t start when the user decides against the place', async () => {
    const { app, world } = await openApp()
    world.git.setWorktrees(CHECKOUT, [ON_MAIN, ON_BRANCH, DETACHED])

    await app.inspect(1)
    await app.choose(null)

    expect(app.runs()).toEqual([])
    expect(app.inspection(1)).toBeNull()
  })

  it('a step that fails ends only its branch, the first one too, and the others aren’t linked to it', async () => {
    const { app, world } = await openApp()
    await app.inspect(1)
    const first = step(app, 'Behavior')
    await report(app, first, 'report', { title: 'Behavior', introduction: 'Two behaviors.' })
    await report(app, first, 'report_item', { report: 'r1', title: 'Retries exports', text: 'It does.' })

    await end(app, first, 1)

    expect(names(app).sort()).toEqual(['Behavior', 'Problems'])
    expect(app.inspection(1)).toEqual([
      { name: 'Behavior', phase: 'failed', report: 'r1', problem: 'failed' },
      { name: 'Problems', phase: 'working', report: null, problem: null },
    ])
    const problemsRun = world.runs.startedPiped.find(({ runId }) => runId === step(app, 'Problems'))!
    expect(problemsRun.stdin).not.toContain('list_reports: the map of the PR')
  })

  it('a step that ends without a report gets no check, and says so', async () => {
    const { app } = await openApp()
    await app.inspect(1)

    await end(app, step(app, 'Behavior'))

    expect(names(app).sort()).toEqual(['Behavior', 'Problems'])
    expect(app.inspection(1)![0]).toEqual({
      name: 'Behavior',
      phase: 'failed',
      report: null,
      problem: 'ended without a report',
    })
  })

  it('a report without items gets no check', async () => {
    const { app } = await openApp()
    await app.inspect(1)

    await reportAndEnd(app, 'Behavior', 0)
    await reportAndEnd(app, 'Problems', 0)

    expect(names(app)).not.toContain('Check')
    expect(phases(app)).toEqual(['Behavior done', 'Problems done'])
    expect(app.inspectionGoing(1)).toBe(false)
  })

  it('refuses without steps, with a toast', async () => {
    const { app } = await openApp()
    await app.changeSetting('inspection', { steps: [], checkActionId: 'check' })

    await app.inspect(1)

    expect(app.toastTitles()).toEqual(['Choose the inspection’s steps in Settings › Inspection first.'])
    expect(app.runs()).toEqual([])
    expect(app.inspection(1)).toBeNull()
  })
})

describe('the inspection on the Agent tab', () => {
  it('shows the newest inspection’s reports as a group, and the previous one’s in the list below', async () => {
    const { app } = await openApp()
    await app.inspect(1)
    await reportAndEnd(app, 'Behavior', 0)
    await reportAndEnd(app, 'Problems', 0)
    await app.passTime(1000)

    await app.inspect(1)
    await reportAndEnd(app, 'Behavior', 0)
    await reportAndEnd(app, 'Problems', 0)
    await app.openPr(1)
    await app.showTab('agent')

    expect(app.agentGroup()).toEqual(['r3', 'r4'])
    expect(app.agentList().slice(0, 2)).toEqual(['r3', 'r4'])
    expect(app.agentList().slice(2).sort()).toEqual(['r1', 'r2'])
  })
})

describe('stopping an inspection', () => {
  it('Stop cancels what runs, and nothing starts after it', async () => {
    const { app, world } = await openApp()
    await app.inspect(1)

    await app.stopInspection(1)

    expect(world.runs.cancelled).toEqual([step(app, 'Behavior')])
    expect(app.runs().map(({ name, status }) => `${name} ${status}`)).toEqual(['Behavior cancelled'])
    expect(app.inspectionGoing(1)).toBe(false)
    expect(phases(app)).toEqual(['Behavior stopped', 'Problems stopped'])
  })

  it('Stop while a step is still being prepared cancels it once it’s listed', async () => {
    const { app, world } = await openApp({ checkedOut: false, unfetched: ['h1'] })
    const fetched = world.git.holdFetch()
    await app.inspect(1)
    expect(app.runs().map(({ name, status }) => `${name} ${status}`)).toEqual(['Behavior running'])

    await app.stopInspection(1)
    fetched()
    await app.settle()

    expect(app.runs().map(({ name, status }) => `${name} ${status}`)).toEqual(['Behavior cancelled'])
    expect(world.runs.startedPiped).toEqual([])
    expect(phases(app)).toEqual(['Behavior stopped', 'Problems stopped'])
  })

  it('inspecting again starts a new one, stopping the one that’s going', async () => {
    const { app } = await openApp()
    await app.inspect(1)
    const earlier = step(app, 'Behavior')
    await app.passTime(1000)

    await app.inspect(1)

    expect(app.runs().map(({ name, status }) => `${name} ${status}`)).toEqual([
      'Behavior running',
      'Behavior cancelled',
    ])
    expect(step(app, 'Behavior')).not.toBe(earlier)
    expect(app.inspectionGoing(1)).toBe(true)
    expect(phases(app)).toEqual(['Behavior working', 'Problems waiting'])

    await reportAndEnd(app, 'Behavior', 0)
    expect(names(app).sort()).toEqual(['Behavior', 'Behavior', 'Problems'])
  })

  it('of two started at once, only the later goes on, and Stop stops it', async () => {
    const { app, world } = await openApp()

    await Promise.all([app.inspect(1), app.inspect(1)])

    const running = () => app.runs().filter(({ status }) => status === 'running')
    expect(running().map(({ name }) => name)).toEqual(['Behavior'])
    expect(app.inspectionGoing(1)).toBe(true)
    await reportAndEnd(app, 'Behavior', 0)
    expect(names(app).filter(name => name === 'Problems')).toHaveLength(1)

    await app.stopInspection(1)
    await app.passTime(60_000)

    expect(running()).toEqual([])
    expect(names(app).filter(name => name === 'Problems')).toHaveLength(1)
    expect(app.inspectionGoing(1)).toBe(false)
    expect(world.notifications).toEqual([])
  })

  it('a failure ends it with a toast, and it isn’t going any more', async () => {
    const { app, world } = await openApp()
    const batch = world.db.batch.bind(world.db)
    vi.spyOn(world.db, 'batch').mockImplementation(async statements => {
      if (statements.some(({ sql }) => sql.includes('INTO agent_inspection'))) throw new Error('disk full')
      await batch(statements)
    })

    await app.inspect(1)

    expect(app.toastTitles()).toEqual(['Couldn’t finish the inspection of #1: disk full'])
    expect(app.inspectionGoing(1)).toBe(false)
    expect(app.runs()).toEqual([])
  })

  it('after a restart nothing resumes, and steps that never ran are stopped', async () => {
    const { app, world } = await openApp()
    await app.inspect(1)
    const before = app.runs().map(({ id }) => id)

    world.runs.quit()
    const again = await app.restart()

    expect(again.inspectionGoing(1)).toBe(false)
    expect(again.inspection(1)).toEqual([
      { name: 'Behavior', phase: 'failed', report: null, problem: 'failed' },
      { name: 'Problems', phase: 'stopped', report: null, problem: null },
    ])
    await again.passTime(60_000)
    expect(again.runs().map(({ id }) => id)).toEqual(before)
  })
})

describe('the inspection’s notification', () => {
  it('notifies once, when the last run ends, and not for each run', async () => {
    const { app, world } = await openApp()
    await app.inspect(1)
    await reportAndEnd(app, 'Behavior', 1)
    await reportAndEnd(app, 'Problems', 0)
    expect(world.notifications).toEqual([])

    await end(app, step(app, 'Check'))

    expect(world.notifications).toEqual([
      expect.objectContaining({ title: 'Inspection of #1', body: 'Fix login · Behavior 1 · Problems 0' }),
    ])
  })

  it('says nothing once stopped', async () => {
    const { app, world } = await openApp()
    await app.inspect(1)

    await app.stopInspection(1)

    expect(world.notifications).toEqual([])
  })
})
