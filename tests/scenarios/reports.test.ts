import type { StartOptions } from '@core/actions/run'
import type { Agent } from '@core/agents/agent'
import type { ToolReply } from '@core/agents/mcp'
import type { CodeVersion } from '@core/agents/references'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { fileChange, me, pr, promptAction, snapshot } from '@core/testing/builders'
import { describe, expect, it, vi } from 'vitest'
import { address, CHECKOUT, claude, count, openCommentedApp } from './harness/commentedPr'
import { boot, type App } from './harness/driver'
import { addRepoToDb, addSettingToDb, createWorld, type World } from './harness/world'

const PR_FOLDER = '/src/r-1'
const RVUS_COPY = '/data/worktrees/o/r/1'

/** Names its own session, which rvu hears with its first call. */
const codex: Agent = {
  ...claude,
  id: 'codex',
  name: 'Codex',
  terminalStartCommand: 'codex -- "$RVU_PROMPT"',
  terminalContinueCommand: 'codex resume "$RVU_SESSION_ID"',
}

const inSession = (id: string) => ({ 'x-codex-turn-metadata': { thread_id: id } })

const aReport = { title: 'Address comments', introduction: 'Two things are left.' }
const anItem = { report: 'r1', title: 'Other tabs stay logged in', text: 'They keep the old token [1].' }
const onLine = (start: number) => ({ references: [{ path: 'a.ts', start }] })

const CHANGE = fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 41\n+const answer = 42' })

const snapshotAt = (head: string): CodeVersion => ({ base: 'base', head, snapshot: true })

/** What git knows in a checkout of the repo: the PR at `h1`, then at `h2` and `h3` once they're pushed, and two snapshots of a folder on it. */
function setHistory(world: World, checkout: string, unfetched: string[] = []) {
  world.git.setHistory(checkout, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'], h2: ['h1'], h3: ['h2'], snap1: ['h1'], snap2: ['h1'] },
    diffs: { 'base..h1': [CHANGE], 'base..h2': [CHANGE], 'base..h3': [CHANGE], 'base..snap1': [CHANGE] },
    unfetched,
  })
}

/** PR 1, checked out in `PR_FOLDER`, with its history, and the agent for its prompts. */
async function openApp(options: { agent?: Agent; unfetched?: string[] } = {}) {
  const opened = await openCommentedApp()
  setHistory(opened.world, CHECKOUT, options.unfetched)
  if (options.agent) await opened.app.defineAgents([options.agent])
  return opened
}

/** Runs the action and gives its run's id. Time passes first, so the newest run is listed first. */
async function start(app: App, actionId = 'address', options: StartOptions = { fresh: true }) {
  await app.passTime(1000)
  await app.runAction(actionId, 1, options)
  return app.runs()[0]!.id
}

/** The run's agent calls one of rvu's tools. */
async function call(app: App, runId: string, tool: string, args: unknown = {}, meta: unknown = null) {
  const reply = app.world.agents.call(runId, tool, args, meta)
  await app.settle()
  return reply
}

/** The same, and it worked. */
async function report(app: App, runId: string, tool: string, args: unknown, meta: unknown = null): Promise<string> {
  const reply = await call(app, runId, tool, args, meta)
  expect(reply).toEqual({ text: expect.any(String) as string, isError: false })
  return reply.text
}

const refusal = (text: string): ToolReply => ({ text, isError: true })

async function end(app: App, runId: string) {
  app.world.runs.end(runId, 0)
  await app.settle()
}

/** Saving anything else still works. */
function failSavingRuns(world: World) {
  const batch = world.db.batch.bind(world.db)
  return vi.spyOn(world.db, 'batch').mockImplementation(async statements => {
    if (statements.some(({ sql }) => sql.includes('INTO action_run'))) throw new Error('disk full')
    await batch(statements)
  })
}

const runOf = (app: App, runId: string) => app.runs().find(run => run.id === runId)!

describe('reporting', () => {
  it("an action's agent reports two items, numbered i1 and i2", async () => {
    const { app } = await openApp()
    const runId = await start(app)
    expect(runOf(app, runId).reported).toBe(false)

    expect(await report(app, runId, 'report', aReport)).toContain('r1')
    expect(await report(app, runId, 'report_item', { ...anItem, labels: ['Bug'], needs_you: true })).toContain('i1')
    expect(await report(app, runId, 'report_item', { ...anItem, title: 'Cleared too' })).toContain('i2')

    expect(app.reports(1)).toMatchObject([
      {
        ...aReport,
        key: 'r1',
        runId,
        actionName: 'Address comments',
        agent: { name: 'Claude Code' },
        folder: PR_FOLDER,
      },
    ])
    expect(app.items(1)).toMatchObject([
      { key: 'i1', reportKey: 'r1', title: anItem.title, labels: ['Bug'], needsYou: true, important: false },
      { key: 'i2', reportKey: 'r1', title: 'Cleared too', needsYou: false },
    ])
    expect(runOf(app, runId).reported).toBe(true)
  })

  it('two items reported at once each get their own number', async () => {
    const { app, world } = await openApp()
    const runId = await start(app)
    await report(app, runId, 'report', aReport)
    const callHeld = async (title: string) => {
      const release = world.agents.holdSnapshot()
      const reply = world.agents.call(runId, 'report_item', { ...anItem, title, ...onLine(3) })
      await app.settle()
      return { release, reply }
    }
    const first = await callHeld('First')
    const second = await callHeld('Second')

    first.release()
    second.release()

    expect(await Promise.all([first.reply, second.reply])).toMatchObject([{ isError: false }, { isError: false }])
    expect(app.items(1)).toMatchObject([
      { key: 'i1', title: 'First' },
      { key: 'i2', title: 'Second' },
    ])
  })

  it('a report is kept when the run can’t be saved, so its agent doesn’t send it again', async () => {
    const { app, world } = await openApp()
    const runId = await start(app)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failing = failSavingRuns(world)

    await report(app, runId, 'report', aReport)

    expect(app.reports(1)).toMatchObject([{ key: 'r1' }])
    expect(logged).toHaveBeenCalledOnce()
    failing.mockRestore()
    logged.mockRestore()
  })

  it('calls are answered after a reload, also when an ended run can’t be saved', async () => {
    const { app, world } = await openApp()
    const ended = await start(app, 'count')
    const runId = await start(app)
    app.shutdown()
    world.runs.end(ended, 0)
    const failing = failSavingRuns(world)

    await expect(app.restart()).rejects.toThrow('disk full')
    failing.mockRestore()

    expect(await world.agents.call(runId, 'list_reports', {})).toEqual({ text: '[]', isError: false })
  })

  it('a call that leaves something out says what, and keeps nothing', async () => {
    const { app } = await openApp()
    const runId = await start(app)

    expect(await call(app, runId, 'report', { title: 'Review' })).toEqual(refusal('introduction is missing.'))
    expect(await call(app, runId, 'report_item', anItem)).toEqual(refusal("There's no report r1 on this PR."))
    expect(await call(app, runId, 'report_item', { id: 'i1' })).toEqual(refusal("There's no item i1 on this PR."))

    expect(app.reports(1)).toEqual([])
    expect(app.items(1)).toEqual([])
    expect(runOf(app, runId).reported).toBe(false)
  })

  it("a command's agent can report too", async () => {
    const { app } = await openApp()
    const runId = await start(app, 'count')

    // A command has no agent of rvu's, so the session its agent names is nothing to continue.
    await report(app, runId, 'report', aReport, inSession('thread-1'))
    await report(app, runId, 'report_item', anItem, inSession('thread-1'))
    await report(app, runId, 'mark_done', { item: 'i1', note: 'Fixed' }, inSession('thread-1'))

    expect(app.reports(1)).toMatchObject([{ key: 'r1', actionName: count.name, agent: null }])
    expect(app.items(1)).toMatchObject([{ key: 'i1', answer: { kind: 'done', by: count.name } }])
    expect(runOf(app, runId).agent).toBeNull()
  })

  it('a run that outlives a reload of the page still reports', async () => {
    const { app } = await openApp()
    const runId = await start(app)
    await report(app, runId, 'report', aReport)

    const reloaded = await app.restart()
    await report(reloaded, runId, 'report', { ...aReport, title: 'Second look' })

    expect(reloaded.reports(1)).toMatchObject([
      { key: 'r1', title: 'Address comments' },
      { key: 'r2', title: 'Second look' },
    ])
    expect(runOf(reloaded, runId)).toMatchObject({ status: 'running', reported: true })
  })

  it('after the only report is deleted and the app restarted, the next one is r2', async () => {
    const { app } = await openApp()
    const runId = await start(app)
    await report(app, runId, 'report', aReport)
    await app.deleteReport(1, 'r1')

    const reloaded = await app.restart()
    await report(reloaded, runId, 'report', aReport)

    expect(reloaded.reports(1).map(({ key }) => key)).toEqual(['r2'])
  })
})

describe('who may change a report', () => {
  const foreign = refusal('r1 belongs to another session. Start a report of your own.')

  it('an agent that names its own session in its first call owns the report', async () => {
    const { app } = await openApp({ agent: codex })
    const first = await start(app)
    expect(runOf(app, first).agent!.sessionId).toBeNull()

    await report(app, first, 'report', aReport, inSession('thread-1'))
    await report(app, first, 'report_item', anItem, inSession('thread-1'))
    expect(runOf(app, first).agent!.sessionId).toBe('thread-1')
    expect(app.reports(1)[0]!.agent!.sessionId).toBe('thread-1')

    await end(app, first)
    await app.passTime(1000)
    await app.continueRun(first)
    const continued = app.runs()[0]!.id
    expect(continued).not.toBe(first)
    await report(app, continued, 'report_item', { id: 'i1', title: 'Only one tab' }, inSession('thread-1'))
    await report(app, continued, 'report', { id: 'r1', title: 'Done' }, inSession('thread-1'))
    expect(app.items(1)).toMatchObject([{ key: 'i1', title: 'Only one tab', text: anItem.text, runId: continued }])
    expect(app.reports(1)).toMatchObject([{ key: 'r1', title: 'Done', introduction: aReport.introduction }])

    const other = await start(app)
    const meta = inSession('thread-2')
    expect(await call(app, other, 'report', { id: 'r1', title: 'Mine' }, meta)).toEqual(foreign)
    expect(await call(app, other, 'report_item', anItem, meta)).toEqual(foreign)
    expect(await call(app, other, 'report_item', { id: 'i1', title: 'Mine' }, meta)).toEqual(foreign)
    expect(app.items(1)).toMatchObject([{ key: 'i1', title: 'Only one tab' }])
    expect(runOf(app, other).reported).toBe(false)
  })

  it('two first calls at once both belong to the session they name', async () => {
    const { app, world } = await openApp({ agent: codex })
    const runId = await start(app)

    const replies = [1, 2].map(() => world.agents.call(runId, 'report', aReport, inSession('thread-1')))
    await app.settle()

    expect(await Promise.all(replies)).toMatchObject([{ isError: false }, { isError: false }])
    expect(app.reports(1)).toMatchObject([
      { key: 'r1', agent: { sessionId: 'thread-1' } },
      { key: 'r2', agent: { sessionId: 'thread-1' } },
    ])
  })

  it('a command without a session owns what it started, and nothing else', async () => {
    const { app } = await openApp()
    const first = await start(app, 'count')
    await report(app, first, 'report', aReport)
    await report(app, first, 'report', { id: 'r1', title: 'Counted' })

    const second = await start(app, 'count')
    expect(await call(app, second, 'report', { id: 'r1', title: 'Mine' })).toEqual(foreign)

    expect(app.reports(1)).toMatchObject([{ key: 'r1', title: 'Counted' }])
  })
})

describe("the user's answers", () => {
  /** A run that reported one item, which needs the user. */
  async function openReported() {
    const opened = await openApp()
    const runId = await start(opened.app)
    await report(opened.app, runId, 'report', aReport)
    await report(opened.app, runId, 'report_item', { ...anItem, needs_you: true })
    return { ...opened, runId }
  }

  it('another agent marks an item done, with a note, and the item says who', async () => {
    const { app } = await openReported()
    await app.defineAgents([codex])
    const other = await start(app)

    await report(app, other, 'mark_done', { item: 'i1', note: 'Every tab logs out now' })

    expect(app.items(1)).toMatchObject([
      { key: 'i1', answer: { kind: 'done', note: 'Every tab logs out now', by: 'Codex' } },
    ])
    expect(runOf(app, other).reported).toBe(true)
  })

  it('an agent can’t mark a dismissed item done', async () => {
    const { app } = await openReported()
    await app.answerItem(1, 'i1', 'dismiss', 'On purpose')
    const other = await start(app)

    expect(await call(app, other, 'mark_done', { item: 'i1', note: 'Fixed' })).toEqual(
      refusal('The developer dismissed i1. Leave it as it is.'),
    )

    expect(app.items(1)).toMatchObject([{ answer: { kind: 'dismiss', note: 'On purpose' } }])
    expect(runOf(app, other).reported).toBe(false)
  })

  it("an agent's change keeps the user's answer and note", async () => {
    const { app, runId } = await openReported()
    await app.answerItem(1, 'i1', 'agree', 'But keep it short')

    await report(app, runId, 'report_item', { id: 'i1', title: 'Two tabs stay logged in' })

    expect(app.items(1)).toMatchObject([
      { title: 'Two tabs stay logged in', answer: { kind: 'agree', note: 'But keep it short' } },
    ])
  })

  it('an answer given while a change of the item is on its way stays', async () => {
    const { app, world, runId } = await openReported()
    const release = world.agents.holdSnapshot()
    const reply = world.agents.call(runId, 'report_item', { id: 'i1', title: 'Two tabs', ...onLine(3) })
    await app.settle()

    await app.answerItem(1, 'i1', 'agree', 'But keep it short')
    release()

    expect((await reply).isError).toBe(false)
    expect(app.items(1)).toMatchObject([
      { title: 'Two tabs', references: [{ start: 3 }], answer: { kind: 'agree', note: 'But keep it short' } },
    ])
  })

  it('a report deleted while its agent changes it stays deleted, with its items', async () => {
    const { app, world, runId } = await openReported()
    const callHeld = async (tool: string, args: unknown) => {
      const release = world.agents.holdSnapshot()
      const reply = world.agents.call(runId, tool, args)
      await app.settle()
      return { release, reply }
    }
    const changes = [
      await callHeld('report', { id: 'r1', ...onLine(3) }),
      await callHeld('report_item', { id: 'i1', ...onLine(3) }),
      await callHeld('report_item', { ...anItem, ...onLine(3) }),
    ]

    await app.deleteReport(1, 'r1')
    for (const { release } of changes) release()

    expect(await Promise.all(changes.map(({ reply }) => reply))).toEqual([
      refusal("There's no report r1 on this PR."),
      refusal("There's no item i1 on this PR."),
      refusal("There's no report r1 on this PR."),
    ])
    const reloaded = await app.restart()
    expect(reloaded.reports(1)).toEqual([])
    expect(reloaded.items(1)).toEqual([])
  })
})

describe('the code a report is about', () => {
  it('a report from a terminal has the code as it was at each call', async () => {
    const { app, world } = await openApp()
    const runId = await start(app)
    await report(app, runId, 'report', aReport)

    world.agents.nextSnapshot = 'snap1'
    await report(app, runId, 'report_item', { ...anItem, ...onLine(3) })
    world.agents.nextSnapshot = 'snap2'
    // Nobody checks whether the file has that line.
    await report(app, runId, 'report_item', { ...anItem, ...onLine(9999) })

    expect(app.reports(1)[0]!.code).toEqual(snapshotAt('h1'))
    expect(app.items(1).map(({ code }) => code)).toEqual([snapshotAt('snap1'), snapshotAt('snap2')])
  })

  it('takes no snapshot for an item that points at no lines', async () => {
    const { app, world } = await openApp()
    const runId = await start(app)
    await report(app, runId, 'report', aReport)

    await report(app, runId, 'report_item', { ...anItem, references: [{ path: 'a.ts' }] })

    expect(world.agents.snapshots).toEqual([PR_FOLDER])
    expect(app.items(1)).toMatchObject([{ references: [{ kind: 'file', path: 'a.ts' }], code: null }])
  })

  it('an action that checks the PR out is read where it put it', async () => {
    const { app, world } = await openApp()
    const main = { path: CHECKOUT, head: 'base', branch: 'main' }
    world.git.setWorktrees(CHECKOUT, [main])
    await app.defineActions([{ ...address, checksOutPr: true }])
    const runId = await start(app)
    expect(runOf(app, runId).folder).toBe(CHECKOUT)

    world.git.setWorktrees(CHECKOUT, [main, { path: '/src/r-new', head: 'h1', branch: 'b1' }])
    await report(app, runId, 'report', aReport)

    expect(world.agents.snapshots).toEqual(['/src/r-new'])
    expect(app.reports(1)[0]!.code).toEqual(snapshotAt('h1'))
  })

  it("a session continued in rvu's copy is read there, not in the user's checkout", async () => {
    const { app, world, answered } = await openApp({
      agent: { ...claude, terminalContinueCommand: 'claude --resume "$RVU_SESSION_ID"' },
    })
    const question = await app.askAgent(1, { threadKey: answered.key }, 'Why 42?')
    const asked = world.agents.started[0]!.runId
    await report(app, asked, 'answer', { text: 'It is the answer.' })
    world.agents.end(asked, 0)
    await app.settle()
    await app.runSessionAction(question, 'Continue in terminal')

    world.agents.nextSnapshot = 'snap1'
    await report(app, app.runs()[0]!.id, 'report', aReport)

    expect(world.agents.snapshots).toEqual([RVUS_COPY])
    expect(app.reports(1)).toMatchObject([{ folder: RVUS_COPY, code: snapshotAt('snap1') }])
  })

  it("a report from a folder that isn't a checkout is kept, without a commit", async () => {
    const { app, world } = await openApp()
    setHistory(world, '/src/elsewhere')
    await app.setCheckout('o/r', '/src/elsewhere')
    await app.defineActions([{ ...address, checksOutPr: true }])
    const runId = await start(app)

    await report(app, runId, 'report', aReport)
    await report(app, runId, 'report_item', { ...anItem, ...onLine(3) })

    expect(world.agents.snapshots).toEqual(['/src/elsewhere', '/src/elsewhere'])
    expect(app.reports(1)).toMatchObject([{ key: 'r1', code: null }])
    expect(app.items(1)).toMatchObject([{ key: 'i1', references: [{ path: 'a.ts', start: 3 }], code: null }])
  })

  it("a report has its code when the PR's base wasn't fetched yet", async () => {
    const { app, world } = await openApp({ unfetched: ['base'] })
    const runId = await start(app)
    expect(world.git.fetches).not.toContainEqual(['base'])

    await report(app, runId, 'report', aReport)

    expect(world.git.fetches).toContainEqual(['base'])
    expect(app.reports(1)[0]!.code).toEqual(snapshotAt('h1'))
  })

  it('a report whose code takes too long is kept without it, before the host gives up', async () => {
    const { app, world } = await openApp()
    const runId = await start(app)
    const release = world.agents.holdSnapshot()
    const reply = world.agents.call(runId, 'report', aReport)

    await app.passTime(25_000)
    expect(app.reports(1)).toMatchObject([{ key: 'r1', code: null }])
    expect((await reply).isError).toBe(false)

    release()
    await app.settle()
    expect(app.reports(1)).toMatchObject([{ key: 'r1', code: null }])
  })

  it("a run cancelled while a call's snapshot is taken stays cancelled", async () => {
    const { app, world } = await openApp()
    const runId = await start(app)
    const release = world.agents.holdSnapshot()
    const reply = world.agents.call(runId, 'report', aReport)
    await app.settle()

    await app.cancelRun(runId)
    release()
    await reply
    await app.settle()

    const restarted = await app.restart()
    expect(runOf(restarted, runId)).toMatchObject({ status: 'cancelled', reported: true })
    expect(restarted.reports(1)).toMatchObject([{ key: 'r1', runId }])
  })
})

describe('what agents can read', () => {
  const read = async (app: App, runId: string, tool: string) =>
    JSON.parse(await report(app, runId, tool, {})) as unknown

  it("an action's agent lists the PR's comments and reports, with the user's answers", async () => {
    const { app, answered, waiting } = await openApp()
    const runId = await start(app)
    await report(app, runId, 'report', aReport)
    await report(app, runId, 'report_item', anItem)
    await app.answerItem(1, 'i1', 'dismiss', 'On purpose')
    const other = await start(app)

    expect(await read(app, other, 'list_comments')).toMatchObject([
      { id: answered.key, path: 'a.ts', messages: [{ authorKind: 'you' }, { authorKind: 'person' }] },
      { id: waiting.key, path: 'b.ts' },
    ])
    expect(await read(app, other, 'list_reports')).toMatchObject([
      { id: 'r1', items: [{ id: 'i1', answer: { kind: 'dismiss', note: 'On purpose', by: 'the developer' } }] },
    ])
    expect(runOf(app, other).reported).toBe(false)
  })

  it("a question's agent can list, and not report", async () => {
    const { app, world, answered } = await openApp()
    await app.askAgent(1, { threadKey: answered.key }, 'Why 42?')
    const { runId } = world.agents.started[0]!
    expect([...world.agents.open.values()].map(({ tools }) => tools.map(({ name }) => name))).toEqual([
      ['answer', 'list_reports', 'list_comments'],
    ])

    expect(await read(app, runId, 'list_reports')).toEqual([])
    expect(await read(app, runId, 'list_comments')).toMatchObject([{ id: answered.key }, {}])
    expect(await call(app, runId, 'report', aReport)).toEqual(refusal('Unknown tool report.'))
    expect(app.reports(1)).toEqual([])
  })
})

describe('a prompt in the background', () => {
  const review = promptAction({
    id: 'review',
    name: 'Review',
    prompt: '/self-review',
    takesItems: false,
    mode: 'background',
  })
  const explain = { ...review, id: 'explain', name: 'Explain' }
  const atHead = (head: string): CodeVersion => ({ base: 'base', head, snapshot: false })

  /** PR 1 with the two prompts. It's only checked out if it's the viewer's own. */
  async function openReview({ mine = false, unfetched = [] }: { mine?: boolean; unfetched?: string[] } = {}) {
    const opened = await openCommentedApp(mine ? { author: me } : {})
    setHistory(opened.world, CHECKOUT, unfetched)
    if (!mine) opened.world.git.setWorktrees(CHECKOUT, [{ path: CHECKOUT, head: 'base', branch: 'main' }])
    await opened.app.defineActions([review, explain])
    return opened
  }

  async function push(app: App, head: string) {
    app.world.github.push('o/r#1', head)
    await app.passTime(FOCUSED_INTERVAL_MS)
  }

  const moves = (world: World) => world.agents.prepared.map(({ moveToHead }) => moveToHead)

  it("on someone's PR reads rvu's copy, with the prompt on stdin, and is listed in the panel", async () => {
    const { app, world } = await openReview()
    await app.openPr(1)

    const runId = await start(app, 'review', { note: 'Look at the login' })

    const started = world.runs.startedPiped[0]!
    expect(started).toMatchObject({ runId, command: claude.startCommand, cwd: RVUS_COPY })
    expect(started.env).toMatchObject({ RVU_HEAD_SHA: 'h1', GIT_TERMINAL_PROMPT: '0' })
    expect(started.env).not.toHaveProperty('RVU_PROMPT')
    expect(started.stdin).toMatch(/^\/self-review\n\nPR #1: Fix login/)
    expect(started.stdin).toContain('Note: Look at the login')
    expect(started.stdin).toContain(`in ${started.env.RVU_RUN_DIR}`)
    expect(world.agents.runDirs.get(runId)).toMatchObject({
      'diff.txt': expect.stringContaining('const answer = 42') as string,
    })
    expect(world.runs.started).toEqual([])

    await app.openRunPanel()
    expect(app.runPanel()).toEqual({ runs: [runId], shown: runId })
    expect(runOf(app, runId)).toMatchObject({ status: 'running', folder: RVUS_COPY, code: atHead('h1') })
  })

  it("on the viewer's own PR runs in their folder, at a snapshot", async () => {
    const { app, world } = await openReview({ mine: true })
    world.agents.nextSnapshot = 'snap1'

    const runId = await start(app, 'review')

    expect(world.runs.startedPiped[0]).toMatchObject({ cwd: PR_FOLDER, env: { RVU_HEAD_SHA: 'snap1' } })
    expect(world.runs.startedPiped[0]!.stdin).toContain("the developer's own checkout")
    expect(world.agents.prepared).toEqual([])
    expect(runOf(app, runId)).toMatchObject({ folder: PR_FOLDER, code: snapshotAt('snap1') })

    // What it reports is about what it read, whatever the folder holds by then.
    world.agents.nextSnapshot = 'snap2'
    await report(app, runId, 'report', aReport)
    expect(app.reports(1)[0]!.code).toEqual(snapshotAt('snap1'))
  })

  it('starts without asking to check the PR out', async () => {
    const { app, world } = await openReview()

    await app.runAction('review', 1)

    expect(app.checkoutQuestion()).toBeNull()
    expect(world.runs.startedPiped).toHaveLength(1)
  })

  it("leaves rvu's copy where it is while it runs, for a question asked after a push", async () => {
    const { app, world, answered } = await openReview()
    const runId = await start(app, 'review')
    await push(app, 'h2')

    await app.askAgent(1, { threadKey: answered.key }, 'Why 42?')
    expect(moves(world)).toEqual([true, false])
    expect(world.agents.started[0]!.env.RVU_HEAD_SHA).toBe('h1')

    // Once neither is going, the next one moves it.
    world.agents.end(world.agents.started[0]!.runId, 0)
    await end(app, runId)
    await start(app, 'review')
    expect(moves(world)).toEqual([true, false, true])
    expect(world.runs.startedPiped[1]!.env.RVU_HEAD_SHA).toBe('h2')
  })

  it("leaves rvu's copy where a question that's still going reads it", async () => {
    const { app, world, answered } = await openReview()
    await app.askAgent(1, { threadKey: answered.key }, 'Why 42?')
    await push(app, 'h2')

    const runId = await start(app, 'review')

    expect(moves(world)).toEqual([true, false])
    expect(runOf(app, runId).code).toEqual(atHead('h1'))
  })

  it("leaves rvu's copy to the first of several that get ready at once", async () => {
    const { app, world, answered } = await openReview({ unfetched: ['h2'] })
    await end(app, await start(app, 'review'))
    await push(app, 'h2')
    const fetched = world.git.holdFetch()
    const prepared = world.agents.holdPrepare()
    const first = app.runAction('review', 1)
    await push(app, 'h3')
    // Its commit is there at once, while the first is still fetching its own.
    const second = app.runAction('explain', 1)
    await app.askAgent(1, { threadKey: answered.key }, 'Why 42?')
    expect(moves(world)).toEqual([true])

    fetched()
    await app.settle()
    expect(moves(world)).toEqual([true, true])
    prepared()
    await Promise.all([first, second])
    await app.settle()

    expect(moves(world)).toEqual([true, true, false, false])
    expect(world.runs.startedPiped.map(({ env }) => env.RVU_HEAD_SHA)).toEqual(['h1', 'h2', 'h2'])
    expect(world.agents.started[0]!.env.RVU_HEAD_SHA).toBe('h2')
  })

  it("leaves rvu's copy to the first on the viewer's own PR too, however long finding its folder takes", async () => {
    const { app, world } = await openReview({ mine: true })
    world.git.setWorktrees(CHECKOUT, [{ path: CHECKOUT, head: 'base', branch: 'main' }])
    const found = world.git.holdWorktrees()
    const first = app.runAction('review', 1)
    await app.settle()
    // Only the first lookup is slow.
    world.git.holdWorktrees()()
    await push(app, 'h2')

    const second = app.runAction('explain', 1)
    await app.settle()
    found()
    await Promise.all([first, second])

    expect(moves(world)).toEqual([true, false])
    expect(world.runs.startedPiped.map(({ env }) => env.RVU_HEAD_SHA)).toEqual(['h1', 'h1'])
  })

  it('that can’t be prepared says so, and can be started again', async () => {
    const { app, world } = await openReview({ unfetched: ['h1'] })
    world.git.failFetch('fatal: unable to access github.com')

    await app.runAction('review', 1)

    expect(world.toasts.map(({ title }) => title)).toEqual([
      'Couldn’t start Review: fatal: unable to access github.com',
    ])
    expect(app.runs()).toEqual([])
    expect(app.actionsOn(1)).toMatchObject([{ going: false }, { name: 'Review', going: false }])

    await app.runAction('review', 1)
    expect(app.runs()).toMatchObject([{ name: 'Review', status: 'running' }])
  })

  it('ending without a report is a failure, and its output stays', async () => {
    const { app, world } = await openReview()
    const runId = await start(app, 'review')
    await call(app, runId, 'list_reports')

    await end(app, runId)

    expect(runOf(app, runId)).toMatchObject({ status: 'failed', error: null, unread: true })
    expect(world.notifications.map(({ title }) => title)).toEqual(['✗ Review ended without a report'])

    const restarted = await app.restart()
    expect(runOf(restarted, runId)).toMatchObject({ status: 'failed', dismissed: false })
    expect(world.runs.pruned.at(-1)).toContain(runId)
  })

  it('that reported succeeds, also when it exits while its last call is being answered', async () => {
    const { app, world } = await openReview()
    const runId = await start(app, 'review')

    const reply = world.agents.call(runId, 'report', aReport)
    await end(app, runId)

    expect((await reply).isError).toBe(false)
    expect(runOf(app, runId)).toMatchObject({ status: 'succeeded', reported: true })
    expect(world.agents.open.size).toBe(0)
  })

  it('that ended while the page reloaded is judged by whether it reported', async () => {
    const { app, world } = await openReview()
    const silent = await start(app, 'review')
    const reporting = await start(app, 'explain')
    await report(app, reporting, 'report', aReport)
    app.shutdown()
    world.runs.end(silent, 0)
    world.runs.end(reporting, 0)

    const reloaded = await app.restart()

    expect(runOf(reloaded, silent).status).toBe('failed')
    expect(runOf(reloaded, reporting).status).toBe('succeeded')
  })
})

describe('Review and Explain', () => {
  /** A start of the app that hasn't added them yet, for someone with an action of their own. */
  async function openBefore() {
    const world = createWorld()
    world.defaultActionsAdded = false
    world.github.seed(snapshot(pr(1)))
    await addRepoToDb(world, 'o/r')
    await addSettingToDb(world, 'actions', [count])
    const app = await boot(world)
    await app.defineAgents([claude])
    return app
  }

  const names = (app: App) => app.actionsOn(1).map(({ name }) => name)

  it("the two come once, beside the user's own actions", async () => {
    const app = await openBefore()
    expect(app.actionsOn(1)).toEqual([
      { name: 'Count', going: false, problem: null },
      { name: 'Explain this PR', going: false, problem: null },
      { name: 'Review', going: false, problem: null },
    ])

    expect(names(await app.restart())).toEqual(['Count', 'Explain this PR', 'Review'])
  })

  it('one that was deleted stays gone after a restart', async () => {
    const app = await openBefore()
    const { usePreferences } = await import('~/composables/usePreferences')
    await app.defineActions(usePreferences().actions.value.filter(({ name }) => name !== 'Review'))

    expect(names(await app.restart())).toEqual(['Count', 'Explain this PR'])
  })
})
