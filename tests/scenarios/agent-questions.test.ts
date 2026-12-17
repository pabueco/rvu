import { prEnv } from '@core/actions/env'
import type { Agent } from '@core/agents/agent'
import type { Turn } from '@core/agents/conversation'
import type { CodeLines, Reference } from '@core/agents/references'
import type { PullRequest } from '@core/domain/types'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { anna, codeThread, comment, fileChange, me, pr, promptAction, snapshot } from '@core/testing/builders'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, type DefineComponent } from 'vue'
import { describe, expect, it } from 'vitest'
import type ReferencesComponent from '~/components/agent/References.vue'
import type SnippetComponent from '~/components/agent/Snippet.vue'
import type ConversationComponent from '~/components/agent/Conversation.vue'
import type EditDialogComponent from '~/components/agent/EditDialog.vue'
import type ReplyBoxComponent from '~/components/detail/ReplyBox.vue'
import { AGENT_PRESETS } from '~/lib/agentPresets'
import { boot, SAVE_DELAY_MS, type App } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'
const WORKTREE = '/data/worktrees/o/r/1'
const OWN_FOLDER = '/src/r-feature'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const claude: Agent = {
  id: 'claude',
  name: 'Claude Code',
  startCommand: 'claude -p --session-id "$RVU_SESSION_ID"',
  continueCommand: 'claude -p --resume "$RVU_SESSION_ID"',
  forkCommand: null,
  terminalStartCommand: null,
  terminalContinueCommand: null,
}
const oneShot: Agent = {
  id: 'one-shot',
  name: 'One shot',
  startCommand: 'agent run',
  continueCommand: null,
  forkCommand: null,
  terminalStartCommand: null,
  terminalContinueCommand: null,
}

const AT_H1 = 'import { x } from "x"\nconst a = 1\nconst answer = 42\nexport { a }\n'
// The push adds a fifth line.
const AT_H2 = `${AT_H1}const pushed = true\n`
const LONG_FILE = Array.from({ length: 132 }, (_, index) => `line ${index + 1}`).join('\n')

/** The messages and their box in the side panel. */
const chatIn = (panel: VueWrapper) => panel.getComponent<typeof ConversationComponent>({ name: 'AgentConversation' })

const goodAnswer = { text: 'It is fine [1].', references: [{ path: 'a.ts', start: 3 }] }

/**
 * The user's PR 1 with two threads on `a.ts`, the first on line 3, and its checkout's history: `h1`, `h2`
 * once pushed, and `snap`, a snapshot of a folder at `h1`. Anna's PR 2 is at `h2` when asked for. The checkout
 * and the agents are set unless told otherwise.
 */
async function openApp(
  options: { checkout?: boolean; agents?: Agent[]; unfetched?: string[]; gone?: string[]; annasPr?: boolean } = {},
) {
  const world = createWorld()
  // The user's own, so its threads are read and Anna's messages need them.
  const pullRequest = pr(1, { title: 'Fix login', author: me })
  const first = codeThread(pullRequest, 'T1', { path: 'a.ts', lineRange: { start: 3, end: 3 } })
  const second = codeThread(pullRequest, 'T2', { path: 'a.ts', lineRange: { start: 1, end: 1 } })
  world.github.seed(
    snapshot(pullRequest, {
      threads: [first, second],
      events: [
        comment(first.key, pullRequest.key, anna, '2025-12-31T10:00:00Z', 'Is 42 right?'),
        comment(second.key, pullRequest.key, anna, '2025-12-31T10:05:00Z', 'Why this import?'),
      ],
    }),
  )
  if (options.annasPr) world.github.seed(snapshot(pr(2)))
  const changed = fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 41\n+const answer = 42' })
  const renamed = fileChange('new.ts', { previousPath: 'old.ts', status: 'renamed' })
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'], h2: ['h1'], snap: ['h1'] },
    diffs: { 'base..h1': [changed, renamed], 'base..h2': [changed], 'base..snap': [changed] },
    files: { 'h1:a.ts': AT_H1, 'h2:a.ts': AT_H2, 'h1:long.ts': LONG_FILE },
    unfetched: options.unfetched ?? [],
    gone: options.gone ?? [],
  })
  await addRepoToDb(world, 'o/r')

  const app = await boot(world)
  if (options.checkout ?? true) await app.setCheckout('o/r', CHECKOUT)
  await app.defineAgents(options.agents ?? [claude])
  return { app, world, pullRequest, first, second }
}

/** The user has the PR's branch checked out in their own folder, beside the repo's checkout. */
function checkOutInOwnFolder(app: App, pullRequest: PullRequest) {
  app.world.git.setWorktrees(CHECKOUT, [
    { path: CHECKOUT, head: 'base', branch: 'main' },
    { path: OWN_FOLDER, head: pullRequest.headOid, branch: pullRequest.headRef },
  ])
}

/** The agent calls rvu's answer tool in its run, and gets the app's reply. */
async function callAnswer(app: App, runId: string, args: unknown, meta: unknown = null) {
  const reply = app.world.agents.call(runId, 'answer', args, meta)
  await app.settle()
  return reply
}

/** The agent's process ends. */
async function end(app: App, runId: string, exitCode: number) {
  app.world.runs.end(runId, exitCode)
  await app.settle()
}

function turnsOf(app: App, conversationId: string): Turn[] {
  const conversation = app.questions(1).find(c => c.id === conversationId)
  if (!conversation) throw new Error(`No question ${conversationId}`)
  return conversation.turns
}

const runIdOf = (app: App, index: number) => app.world.runs.startedPiped[index]!.runId

describe('asking', () => {
  it("asking about a thread runs the question agent in rvu's copy", async () => {
    const { app, world, pullRequest, first } = await openApp()

    await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    expect(world.agents.prepared[0]).toEqual({ repo: 'o/r', number: 1, head: pullRequest.headOid, moveToHead: true })
    const started = world.runs.startedPiped[0]!
    expect(started).toMatchObject({ command: claude.startCommand, cwd: WORKTREE })
    expect(started.stdin).toContain('Why 42?')
    expect(started.stdin).toContain('## Always')

    const { env } = started
    expect(env).toMatchObject(prEnv(pullRequest))
    expect(env.RVU_SESSION_ID).toMatch(UUID)
    expect(env.RVU_MCP_CONFIG).toBe(`${env.RVU_RUN_DIR}/mcp.json`)
    expect(env.RVU_MCP_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f]{64}$/)
    expect(Object.keys(world.runs.dirs.get(started.runId)!).sort()).toEqual(['mcp.json'])
  })

  it('asking about a merged PR gives the agent its threads too', async () => {
    const { app, world, first, second } = await openApp()
    const at = '2026-01-02T00:00:00Z'
    world.github.updatePullRequest('o/r#1', { status: 'closed', merged: true, closedAt: at, updatedAt: at })
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    const { text } = await world.agents.call(runIdOf(app, 0), 'list_comments', {})
    const threads = JSON.parse(text) as { id: string }[]
    expect(threads.map(thread => thread.id)).toEqual(expect.arrayContaining([first.key, second.key]))
  })

  it('asking without a checkout says why', async () => {
    const { app, world } = await openApp({ checkout: false })

    expect(app.askBlocker(1)).toEqual({ message: 'Needs a local checkout of o/r', fix: 'checkout' })

    const id = await app.askAgent(1, { path: 'a.ts', start: 3, end: 3 }, 'Why 42?')

    expect(world.agents.prepared).toEqual([])
    expect(world.runs.startedPiped).toEqual([])
    expect(turnsOf(app, id)[0]).toMatchObject({ status: 'failed', error: 'Needs a local checkout of o/r' })
  })

  it('a head GitHub no longer serves fails with a sentence', async () => {
    const { app, world, pullRequest, first } = await openApp()
    world.github.push(pullRequest.key, 'force-pushed-away')
    await app.passTime(FOCUSED_INTERVAL_MS)

    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    expect(world.agents.prepared).toEqual([])
    expect(turnsOf(app, id)[0]).toMatchObject({
      status: 'failed',
      error: 'Couldn’t fetch the PR’s commits: GitHub doesn’t serve them.',
    })
  })

  it("Ask agent on lines sends the box's text as a question and drops the draft", async () => {
    const { app, pullRequest } = await openApp()
    await app.openFiles(1)
    const lines = { subject: 'lines' as const, side: 'new' as const, startSide: 'new' as const, start: 3, end: 3 }
    const key = await app.startComment('a.ts', lines)
    app.typeComment(key, 'Why 42?')
    await app.passTime(SAVE_DELAY_MS)
    expect(app.draftsFolder()).toEqual([key])

    const id = await app.askAgentInComment(key)

    expect(app.draftsFolder()).toEqual([])
    const question = app.questions(1).find(c => c.id === id)
    expect(question?.subject).toEqual({
      kind: 'lines',
      anchor: { path: 'a.ts', place: lines, commit: pullRequest.headOid },
    })
    expect(question?.turns[0]!.question).toBe('Why 42?')
    expect(app.agentPanel()).toEqual({ prKey: pullRequest.key, conversationId: id })
  })

  it('a question on your own PR runs in your folder, at a snapshot', async () => {
    const { app, world, pullRequest, first } = await openApp()
    checkOutInOwnFolder(app, pullRequest)
    world.agents.nextSnapshot = 'snap'

    await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    expect(world.agents.snapshots).toEqual([OWN_FOLDER])
    expect(world.agents.prepared).toEqual([])
    const started = world.runs.startedPiped[0]!
    expect(started.cwd).toBe(OWN_FOLDER)
    expect(started.env.RVU_HEAD_SHA).toBe('snap')
    expect(started.stdin).toContain("Don't change, commit or stash anything")
    expect(started.stdin).not.toContain("rvu's own worktree")
  })

  it("a question on someone else's PR runs in your folder too, when you have it checked out", async () => {
    const { app, world } = await openApp({ annasPr: true })
    checkOutInOwnFolder(app, pr(2))

    await app.askAgent(2, { path: 'a.ts', start: 3, end: 3 }, 'Why 42?')

    expect(world.runs.startedPiped[0]).toMatchObject({ cwd: OWN_FOLDER })
    expect(world.agents.prepared).toEqual([])
  })

  it('asking without an agent says why', async () => {
    const { app } = await openApp({ agents: [] })

    expect(app.askBlocker(1)).toEqual({ message: 'Add an agent in Settings › Agents to ask questions', fix: 'agents' })
  })
})

describe('answers', () => {
  it("an answer shows, and the run's end makes it answered", async () => {
    const { app, world, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    const runId = runIdOf(app, 0)

    const reply = await callAnswer(app, runId, goodAnswer)

    expect(reply).toEqual({ text: 'Answer received.', isError: false })
    expect(turnsOf(app, id)[0]).toMatchObject({ status: 'running', answer: { text: 'It is fine [1].' } })

    await end(app, runId, 0)

    expect(turnsOf(app, id)[0]!.status).toBe('answered')
    expect([...world.agents.open.values()]).toEqual([])
  })

  it("an answer that points at lines that aren't there is kept", async () => {
    const { app, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    const reply = await callAnswer(app, runIdOf(app, 0), {
      text: 'See [1] and [2].',
      references: [
        { path: 'a.ts', start: 400, end: 900 },
        { path: 'gone.ts', start: 1, at: 'base' },
      ],
    })

    expect(reply).toEqual({ text: 'Answer received.', isError: false })
    expect(turnsOf(app, id)[0]!.answer).toMatchObject({
      text: 'See [1] and [2].',
      references: [
        { kind: 'lines', path: 'a.ts', at: 'head', start: 400, end: 900 },
        { kind: 'lines', path: 'gone.ts', at: 'base', start: 1, end: 1 },
      ],
    })
  })

  it('a call that names nothing to point at says so and stores nothing', async () => {
    const { app, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    const reply = await callAnswer(app, runIdOf(app, 0), { text: 'It is fine [1].', references: [{}] })

    expect(reply).toEqual({ text: 'references[0] needs a path, a comment or an item.', isError: true })
    expect(turnsOf(app, id)[0]!.answer).toBeNull()
  })

  it('a call to a tool other than answer is refused', async () => {
    const { app, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    const reply = app.world.agents.call(runIdOf(app, 0), 'review', goodAnswer)
    await app.settle()

    expect(await reply).toEqual({ text: 'Unknown tool review.', isError: true })
    expect(turnsOf(app, id)[0]!.answer).toBeNull()
  })

  it('a question asked while another runs on the PR keeps the worktree where it is', async () => {
    const { app, world, pullRequest, first, second } = await openApp()
    await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    world.github.push(pullRequest.key, 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    const id = await app.askAgent(1, { threadKey: second.key }, 'Why this import?')

    expect(world.agents.prepared[1]).toEqual({ repo: 'o/r', number: 1, head: 'h2', moveToHead: false })
    expect(turnsOf(app, id)[0]).toMatchObject({ status: 'running', head: 'h1' })
    expect(world.runs.startedPiped[1]!.env.RVU_HEAD_SHA).toBe('h1')
  })

  it('two questions asked at once on a PR take turns with its worktree, and only the first moves it', async () => {
    const { app, world, first, second } = await openApp({ unfetched: ['h1'] })
    // The first is still fetching the head when the second is asked.
    const fetched = world.git.holdFetch()
    const prepared = world.agents.holdPrepare()

    await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await app.askAgent(1, { threadKey: second.key }, 'Why this import?')
    fetched()
    await app.settle()

    expect(world.agents.prepared).toHaveLength(1)

    prepared()
    await app.settle()

    expect(world.agents.prepared.map(prepared => prepared.moveToHead)).toEqual([true, false])
    expect(world.runs.startedPiped).toHaveLength(2)
  })
})

describe('more messages', () => {
  it('a second message waits, then continues the session', async () => {
    const { app, world, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    await app.askAgain(id, 'And why not 43?')

    expect(turnsOf(app, id)[1]!.status).toBe('queued')
    expect(world.runs.startedPiped).toHaveLength(1)

    await callAnswer(app, runIdOf(app, 0), goodAnswer)
    await end(app, runIdOf(app, 0), 0)

    const [firstRun, secondRun] = world.runs.startedPiped
    expect(secondRun).toMatchObject({ command: claude.continueCommand })
    expect(secondRun!.env.RVU_SESSION_ID).toBe(firstRun!.env.RVU_SESSION_ID)
    expect(secondRun!.stdin.startsWith('The developer asks:')).toBe(true)
    expect(turnsOf(app, id)[1]!.status).toBe('running')
  })

  it('a follow-up goes on where the conversation is, also once the PR is checked out elsewhere', async () => {
    const { app, world, pullRequest, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer)
    await end(app, runIdOf(app, 0), 0)
    checkOutInOwnFolder(app, pullRequest)

    await app.askAgain(id, 'And why not 43?')

    const [firstRun, secondRun] = world.runs.startedPiped
    expect(firstRun!.cwd).toBe(WORKTREE)
    expect(secondRun).toMatchObject({ command: claude.continueCommand, cwd: WORKTREE })
    expect(secondRun!.env.RVU_SESSION_ID).toBe(firstRun!.env.RVU_SESSION_ID)
  })

  it('an agent that names its own session is continued in it', async () => {
    const { app, world, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer, { 'x-codex-turn-metadata': { thread_id: 'codex-thread-1' } })
    await end(app, runIdOf(app, 0), 0)

    await app.askAgain(id, 'And why not 43?')

    expect(world.runs.startedPiped[1]).toMatchObject({ command: claude.continueCommand })
    expect(world.runs.startedPiped[1]!.env.RVU_SESSION_ID).toBe('codex-thread-1')
  })

  it('without a continue command, the next message starts again with the conversation so far', async () => {
    const { app, world, first } = await openApp({ agents: [oneShot] })
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer)
    await end(app, runIdOf(app, 0), 0)

    await app.askAgain(id, 'And why not 43?')

    const [firstRun, secondRun] = world.runs.startedPiped
    expect(secondRun!.command).toBe(oneShot.startCommand)
    expect(secondRun!.env.RVU_SESSION_ID).not.toBe(firstRun!.env.RVU_SESSION_ID)
    const soFar = secondRun!.stdin.slice(secondRun!.stdin.indexOf('## The conversation so far'))
    expect(soFar).toContain('Why 42?')
    expect(soFar).toContain('It is fine [1].')
  })
})

describe('asking about an item', () => {
  /** The report's agent. `claude` is the default one. */
  const reporter: Agent = {
    id: 'reporter',
    name: 'Reporter',
    startCommand: 'reporter --session "$RVU_SESSION_ID"',
    continueCommand: 'reporter --continue "$RVU_SESSION_ID"',
    forkCommand: 'reporter --fork "$RVU_FORKED_SESSION_ID" --session "$RVU_SESSION_ID"',
    terminalStartCommand: 'reporter --session "$RVU_SESSION_ID" -- "$RVU_PROMPT"',
    terminalContinueCommand: null,
  }
  const ANNAS_COPY = '/data/worktrees/o/r/2'
  const onlyMain = [{ path: CHECKOUT, head: 'base', branch: 'main' }]
  const annas = pr(2)
  const about = { itemKey: 'i1' }

  /** An action's session reports item i1 on the PR, and is still working. Gives its run and the report. */
  async function reportItem(app: App, number: number, mode: 'terminal' | 'background') {
    await app.defineActions([promptAction({ agentId: reporter.id, mode })])
    await app.runAction('address', number, { fresh: true })
    const runId = app.runs()[0]!.id

    const report = { title: 'Review', introduction: 'One thing.' }
    const references = [{ path: 'a.ts', start: 3 }]
    const item = { report: 'r1', title: 'The answer is wrong', text: 'It should be 41 [1].', references }
    const replies = [app.world.agents.call(runId, 'report', report), app.world.agents.call(runId, 'report_item', item)]
    await app.settle()
    expect(await Promise.all(replies)).toMatchObject([{ isError: false }, { isError: false }])

    const { agent, folder } = app.reports(number)[0]!
    return { runId, sessionId: agent!.sessionId!, folder }
  }

  /**
   * Anna's PR 2 with item i1. For a prompt in a terminal, it's checked out in the user's own folder, where its session
   * works. For one in the background it's checked out nowhere, so the session works in rvu's copy.
   */
  async function openReported(mode: 'terminal' | 'background' = 'terminal') {
    const opened = await openApp({ annasPr: true, agents: [claude, reporter] })
    if (mode === 'terminal') checkOutInOwnFolder(opened.app, annas)
    return { ...opened, ...(await reportItem(opened.app, 2, mode)) }
  }

  const turns = (app: App, conversationId: string) => app.questions(2).find(({ id }) => id === conversationId)!.turns

  async function push(app: App, head: string) {
    app.world.github.push(annas.key, head)
    await app.passTime(FOCUSED_INTERVAL_MS)
  }

  it('the panel of an item asks in the chat the Agent tab shows', async () => {
    const { app, world } = await openReported()
    const panel = await app.openAgentPanel({ number: 2, itemKey: 'i1' })
    const chat = chatIn(panel)
    expect(chat.props()).toMatchObject({ conversation: null, subject: { kind: 'item', itemKey: 'i1' } })
    expect(panel.text()).toContain('The answer is wrong')

    const id = await app.askAgent(2, about, 'Is that so?')

    expect(chat.props('conversation')).toMatchObject({ id, turns: [{ question: 'Is that so?' }] })
    expect(world.runs.startedPiped[0]!.command).toBe(reporter.forkCommand)
    panel.unmount()
  })

  it('"Open on the Agent tab" opens the item, also before anything was asked', async () => {
    const { app } = await openReported()
    await app.openFiles(2)
    const panel = await app.openAgentPanel({ number: 2, itemKey: 'i1' })

    panel.getComponent<DefineComponent>('[aria-label="Open on the Agent tab"]').vm.$emit('click')
    await app.settle()

    expect(app.prTab()).toBe('agent')
    expect(app.agentSelection()).toBe('i1')
    panel.unmount()
  })

  it("forks the session that reported it, in its folder, with the report's agent", async () => {
    const { app, world, runId, sessionId, folder } = await openReported()
    world.runs.end(runId, 0)
    await app.settle()
    world.agents.nextSnapshot = 'snap'
    expect(folder).toBe(OWN_FOLDER)

    const id = await app.askAgent(2, about, 'Are you sure?')

    const fork = world.runs.startedPiped[0]!
    expect(fork).toMatchObject({ command: reporter.forkCommand, cwd: OWN_FOLDER })
    expect(fork.env).toMatchObject({ RVU_FORKED_SESSION_ID: sessionId, RVU_HEAD_SHA: 'snap' })
    expect(fork.env.RVU_SESSION_ID).toMatch(UUID)
    expect(fork.env.RVU_SESSION_ID).not.toBe(sessionId)
    expect(fork.stdin).toContain('i1: The answer is wrong')
    expect(fork.stdin).toContain('const answer = 42')
    expect(fork.stdin).toContain('Change nothing')
    expect(fork.stdin).toContain("Don't change, commit or stash anything")
    expect(fork.stdin).toContain('Are you sure?')
    expect(world.agents.prepared).toEqual([])

    await callAnswer(app, fork.runId, goodAnswer)
    await end(app, fork.runId, 0)
    expect(await app.askAgent(2, about, 'And 43?')).toBe(id)

    expect(world.runs.startedPiped[1]).toMatchObject({
      command: reporter.continueCommand,
      cwd: OWN_FOLDER,
      env: { RVU_SESSION_ID: fork.env.RVU_SESSION_ID },
    })
    expect(world.runs.startedPiped[1]!.env).not.toHaveProperty('RVU_FORKED_SESSION_ID')
  })

  it('works while its session is still working', async () => {
    const { app, world, runId, sessionId, folder } = await openReported('background')
    expect(folder).toBe(ANNAS_COPY)
    await push(app, 'h1')

    const id = await app.askAgent(2, about, 'Are you sure?')

    expect(app.runs().find(run => run.id === runId)!.status).toBe('running')
    expect(turns(app, id)[0]!.status).toBe('running')
    expect(world.runs.startedPiped[1]).toMatchObject({
      command: reporter.forkCommand,
      cwd: ANNAS_COPY,
      env: { RVU_FORKED_SESSION_ID: sessionId, RVU_HEAD_SHA: 'h2' },
    })
    // The copy stays where the session reads it.
    expect(world.agents.prepared.map(({ moveToHead }) => moveToHead)).toEqual([true, false])
  })

  it("leaves rvu's copy to others while it reads the user's folder", async () => {
    const { app, world } = await openReported()
    await app.askAgent(2, about, 'Are you sure?')
    world.git.setWorktrees(CHECKOUT, onlyMain)

    await app.askAgent(2, { path: 'a.ts', start: 3, end: 3 }, 'Why 42?')
    await end(app, runIdOf(app, 0), 0)
    await app.askAgent(2, { path: 'a.ts', start: 1, end: 1 }, 'Why this import?')

    // The first question holds the copy, also once the chat about the item is over.
    expect(world.agents.prepared.map(({ moveToHead }) => moveToHead)).toEqual([true, false])
  })

  it("goes on in rvu's copy on the user's own PR too, after it was cleaned up", async () => {
    const { app, world, pullRequest } = await openApp({ agents: [claude, reporter] })
    const { runId, folder } = await reportItem(app, 1, 'background')
    expect(folder).toBe(WORKTREE)
    world.runs.end(runId, 0)
    await app.settle()
    world.agents.worktrees.clear()
    checkOutInOwnFolder(app, pullRequest)

    await app.askAgent(1, about, 'Are you sure?')

    expect(world.runs.startedPiped[1]).toMatchObject({ command: reporter.forkCommand, cwd: WORKTREE })
  })

  it.each<{ without: string; lose: (app: App) => void | Promise<void>; startedWith: Agent; cwd: string }>([
    {
      without: 'a fork command',
      lose: app => app.defineAgents([claude, { ...reporter, forkCommand: null }]),
      startedWith: reporter,
      cwd: OWN_FOLDER,
    },
    { without: 'the agent', lose: app => app.defineAgents([claude]), startedWith: claude, cwd: OWN_FOLDER },
    {
      without: 'the folder',
      lose: app => app.world.git.setWorktrees(CHECKOUT, onlyMain),
      startedWith: reporter,
      cwd: ANNAS_COPY,
    },
  ])("without $without, it starts anew with the item's text", async ({ lose, startedWith, cwd }) => {
    const { app, world } = await openReported()
    await lose(app)

    const id = await app.askAgent(2, about, 'Are you sure?')

    const started = world.runs.startedPiped[0]!
    expect(started).toMatchObject({ command: startedWith.startCommand, cwd })
    expect(started.env).not.toHaveProperty('RVU_FORKED_SESSION_ID')
    expect(started.stdin).toContain('i1: The answer is wrong')
    expect(started.stdin).toContain('It should be 41 [1].')
    expect(started.stdin).not.toContain('This session reported')

    await callAnswer(app, started.runId, goodAnswer)
    await end(app, started.runId, 0)
    await app.askAgain(id, 'And 43?')
    expect(world.runs.startedPiped[1]).toMatchObject({
      command: startedWith.continueCommand,
      cwd,
      env: { RVU_SESSION_ID: started.env.RVU_SESSION_ID },
    })
  })

  it('goes on in a new session once the one to fork is gone', async () => {
    const { app, world } = await openReported()
    const id = await app.askAgent(2, about, 'Are you sure?')
    await end(app, runIdOf(app, 0), 1)

    await app.tryAgainQuestion(id, turns(app, id)[0]!.id)
    expect(world.runs.startedPiped[1]).toMatchObject({ command: reporter.forkCommand, cwd: OWN_FOLDER })
    await end(app, runIdOf(app, 1), 1)

    await app.askAgain(id, 'Is it 41?')
    const anew = world.runs.startedPiped[2]!
    expect(anew).toMatchObject({ command: reporter.startCommand, cwd: OWN_FOLDER })
    expect(anew.env).not.toHaveProperty('RVU_FORKED_SESSION_ID')
    expect(anew.stdin).toContain('i1: The answer is wrong')
    await callAnswer(app, anew.runId, goodAnswer)
    await end(app, anew.runId, 0)
    expect(turns(app, id)[1]!.status).toBe('answered')

    await app.askAgain(id, 'And 43?')
    expect(world.runs.startedPiped[3]).toMatchObject({
      command: reporter.continueCommand,
      cwd: OWN_FOLDER,
      env: { RVU_SESSION_ID: anew.env.RVU_SESSION_ID },
    })
  })

  it('an agent that names its own fork is continued in that one', async () => {
    const { app, world } = await openReported()
    const id = await app.askAgent(2, about, 'Are you sure?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer, { 'x-codex-turn-metadata': { thread_id: 'codex-fork-1' } })
    await end(app, runIdOf(app, 0), 0)

    await app.askAgain(id, 'And 43?')

    expect(world.runs.startedPiped[1]).toMatchObject({
      command: reporter.continueCommand,
      env: { RVU_SESSION_ID: 'codex-fork-1' },
    })
  })
})

describe('the conversation box', () => {
  it('the Send button asks, and is off while the box is empty', async () => {
    const { app, first } = await openApp()
    const Editor = defineComponent({
      props: { modelValue: { type: String, default: '' } },
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('textarea', {
            value: props.modelValue,
            onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLTextAreaElement).value),
          }),
    })
    const SendButton = defineComponent({
      props: { label: { type: String, default: '' }, disabled: Boolean },
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h('button', { disabled: props.disabled, onClick: () => emit('click') }, props.label),
    })
    const { useWorkspace } = await import('~/composables/useWorkspace')
    const conversationBox = (await import('~/components/agent/Conversation.vue')) as {
      default: typeof ConversationComponent
    }
    const box = mount(conversationBox.default, {
      props: {
        conversation: null,
        subject: { kind: 'thread', threadKey: first.key },
        pr: useWorkspace().findThread(first.key)!.pr,
      },
      shallow: true,
      global: { stubs: { EditorMarkdownEditor: Editor, UButton: SendButton, AppTooltip: { template: '<slot />' } } },
    })
    const send = () => box.findAll('button').find(button => button.text() === 'Send')!

    expect(send().attributes('disabled')).toBeDefined()

    await box.find('textarea').setValue('Why 42?')
    expect(send().attributes('disabled')).toBeUndefined()

    await send().trigger('click')
    await app.settle()

    expect(app.questions(1)[0]!.turns[0]!.question).toBe('Why 42?')
    expect(box.find('textarea').element.value).toBe('')
    box.unmount()
  })
})

describe('runs that end without an answer', () => {
  it('an agent that exits without answering can be tried again on a new session', async () => {
    const { app, world, first } = await openApp()
    await app.changeNotifications({ runs: 'failures' })
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    const turn = turnsOf(app, id)[0]!

    await end(app, runIdOf(app, 0), 1)

    expect(turnsOf(app, id)[0]).toMatchObject({ status: 'failed', exitCode: 1 })
    expect(world.notifications.map(n => n.title)).toEqual(['The agent stopped without answering · a.ts:3'])

    await app.tryAgainQuestion(id, turn.id)

    expect(world.runs.startedPiped).toHaveLength(2)
    expect(world.runs.startedPiped[1]!.env.RVU_SESSION_ID).not.toBe(world.runs.startedPiped[0]!.env.RVU_SESSION_ID)
    expect(turnsOf(app, id)[0]!.status).toBe('running')
  })

  it("stop ends the run's process and says stopped", async () => {
    const { app, world, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    await app.stopQuestion(id, turnsOf(app, id)[0]!.id)

    expect(world.runs.cancelled).toEqual([runIdOf(app, 0)])
    expect(turnsOf(app, id)[0]!.status).toBe('stopped')
  })

  it('a restart interrupts a running question', async () => {
    const { app, world, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    const again = await app.restart()

    expect(turnsOf(again, id)[0]!.status).toBe('interrupted')
    expect(world.runs.cancelled).toEqual([runIdOf(again, 0)])
  })
})

describe('the side panel', () => {
  it("a thread's first message keeps its box, and so does opening its panel again", async () => {
    const { app, pullRequest, first } = await openApp()
    const panel = await app.openAgentPanel({ threadKey: first.key })
    const box: unknown = chatIn(panel).element

    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await panel.setProps({ panel: { prKey: pullRequest.key, subject: { kind: 'thread', threadKey: first.key } } })

    expect(chatIn(panel).props('conversation')).toMatchObject({ id })
    expect(chatIn(panel).element).toBe(box)
    panel.unmount()
  })

  it('each thread, item and question about lines has a box of its own', async () => {
    const { app, pullRequest, first, second } = await openApp({ annasPr: true })
    const lines = { path: 'a.ts', start: 3, end: 3 }
    const ids = [await app.askAgent(1, lines, 'Why 42?'), await app.askAgent(1, lines, 'Why not 41?')]
    const panel = await app.openAgentPanel({ threadKey: first.key })
    const boxes = [chatIn(panel).element]

    await panel.setProps({ panel: { prKey: pullRequest.key, subject: { kind: 'thread', threadKey: second.key } } })
    boxes.push(chatIn(panel).element)
    for (const conversationId of ids) {
      await panel.setProps({ panel: { prKey: pullRequest.key, conversationId } })
      boxes.push(chatIn(panel).element)
    }
    // Items count up on each PR, so two PRs have an i1.
    for (const prKey of ['o/r#1', 'o/r#2']) {
      await panel.setProps({ panel: { prKey, subject: { kind: 'item', itemKey: 'i1' } } })
      boxes.push(chatIn(panel).element)
    }

    expect(new Set(boxes).size).toBe(6)
    panel.unmount()
  })
})

describe('notifications', () => {
  it('an answer while away notifies', async () => {
    const { app, world, first } = await openApp()
    await app.focus(false)
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer)
    await end(app, runIdOf(app, 0), 0)

    expect(world.notifications).toMatchObject([{ title: 'Agent answered · a.ts:3' }])

    await app.clickNotification(0)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.prTab()).toBe('agent')
    expect(app.agentSelection()).toBe(id)
    const shown = await app.showAgentDetail()
    expect(app.questions(1)[0]!.readAt).toBeNull()

    await app.focus(true)

    expect(app.questions(1)[0]!.readAt).not.toBeNull()
    shown?.unmount()
  })
})

describe('what the user is looking at', () => {
  it('an answer in the panel beside its thread is read at once', async () => {
    const { app, world, first } = await openApp()
    await app.focus(true)
    await app.openPr(1)
    await app.openThread(first.key)
    const panel = await app.openAgentPanel({ threadKey: first.key })

    await answered(app, { threadKey: first.key })

    expect(app.questions(1)[0]!.readAt).not.toBeNull()
    expect(world.notifications).toEqual([])
    panel.unmount()
  })

  it('an answer whose panel stayed with another thread is unread and notifies', async () => {
    const { app, world, first, second } = await openApp()
    await app.focus(true)
    await app.openPr(1)
    await app.openThread(first.key)
    const panel = await app.openAgentPanel({ threadKey: first.key })
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    await app.openThread(second.key)
    panel.unmount()
    await app.settle()
    await callAnswer(app, runIdOf(app, 0), goodAnswer)
    await end(app, runIdOf(app, 0), 0)

    expect(app.questions(1).find(c => c.id === id)?.readAt).toBeNull()
    expect(world.notifications).toMatchObject([{ title: 'Agent answered · a.ts:3' }])
  })

  it("on the agent tab, D leaves the conversation tab's thread as it was", async () => {
    const { app, first } = await openApp()
    await app.openPr(1)
    await app.openThread(first.key)
    const before = app.threadState(first.key)
    await app.showTab('agent')

    await app.shortcut('markDone')

    expect(app.threadState(first.key)).toEqual(before)
  })
})

describe('what questions leave alone', () => {
  it("a merged PR's worktree is removed", async () => {
    const { app, world, first } = await openApp()
    await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer)
    await end(app, runIdOf(app, 0), 0)
    expect(world.agents.removed).toEqual([])

    const at = '2026-01-02T00:00:00Z'
    world.github.updatePullRequest('o/r#1', { status: 'closed', merged: true, closedAt: at, updatedAt: at })
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.agents.removed).toEqual(['o/r#1'])
  })

  it("questions change no thread's state", async () => {
    const { app, first } = await openApp()
    const before = { state: app.threadState(first.key), unread: app.isUnread(first.key), inbox: app.inbox() }

    await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer)
    await end(app, runIdOf(app, 0), 0)

    expect({ state: app.threadState(first.key), unread: app.isUnread(first.key), inbox: app.inbox() }).toEqual(before)
  })
})

/** Asks about the thread or lines and gets `goodAnswer`. Gives the conversation's and its message's ids. */
async function answered(app: App, subject: Parameters<App['askAgent']>[1], index = 0) {
  const id = await app.askAgent(1, subject, 'Why 42?')
  await callAnswer(app, runIdOf(app, index), goodAnswer)
  await end(app, runIdOf(app, index), 0)
  return { id, turnId: turnsOf(app, id)[0]!.id }
}

describe('using an answer', () => {
  it("use in a reply adds the answer after the reply draft's text", async () => {
    const { app, first } = await openApp()
    app.type(first.key, 'Thanks.')
    await app.passTime(SAVE_DELAY_MS)
    const { id, turnId } = await answered(app, { threadKey: first.key })

    await app.useInReply(id, turnId)

    expect(app.draftText(first.key)).toBe('Thanks.\n\nIt is fine [1].\n\n[1] `a.ts:3`')
    expect(app.world.toasts.map(toast => toast.title)).toEqual(["Added to your reply in anna's thread · a.ts:3"])
  })

  it("use in a reply puts the answer into the thread's reply box on screen", async () => {
    const { app, first } = await openApp()
    const { id, turnId } = await answered(app, { threadKey: first.key })
    const appended: string[] = []
    // Only what the box hands its editor counts here: the editor's own appending is its own.
    const ReplyEditor = defineComponent({
      setup(_props, { expose }) {
        expose({ focus: () => {}, appendBlock: (text: string) => appended.push(text) })
        return () => h('div')
      },
    })
    const { useWorkspace } = await import('~/composables/useWorkspace')
    const replyBox = (await import('~/components/detail/ReplyBox.vue')) as { default: typeof ReplyBoxComponent }
    const box = mount(replyBox.default, {
      props: { view: useWorkspace().findThread(first.key)! },
      shallow: true,
      global: { stubs: { EditorReplyEditor: ReplyEditor } },
    })
    await app.settle()

    await app.useInReply(id, turnId)

    expect(appended).toEqual(['It is fine [1].\n\n[1] `a.ts:3`'])
    const { useThreadNavigation } = await import('~/composables/useThreadNavigation')
    expect(useThreadNavigation().appendRequest.value).toBeNull()
    // Not written past the box, which owns its text while it's open.
    expect(app.draftText(first.key)).toBeNull()
    expect(app.world.toasts.map(toast => toast.title)).toEqual(["Added to your reply in anna's thread · a.ts:3"])
    box.unmount()
  })

  it('use in a comment starts a draft comment on the lines with the answer', async () => {
    const { app } = await openApp()
    const { id, turnId } = await answered(app, { path: 'a.ts', start: 3, end: 4 })

    await app.useInComment(id, turnId)

    expect(app.newComments(1, 'a.ts')).toEqual([
      {
        place: { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 4 },
        body: 'It is fine [1].\n\n[1] `a.ts:3`',
        commit: 'h1',
      },
    ])
    expect(app.world.toasts.map(toast => toast.title)).toEqual(['Started a comment on a.ts:3'])
  })
})

describe('continuing a session in a terminal', () => {
  const withTerminal: Agent = { ...claude, terminalContinueCommand: 'claude --resume "$RVU_SESSION_ID"' }

  /** PR 1 on screen with an answered question, whose session can go on in a terminal. */
  async function openAnswered() {
    const opened = await openApp({ agents: [withTerminal] })
    await opened.app.openPr(1)
    const { id } = await answered(opened.app, { threadKey: opened.first.key })
    return { ...opened, id, sessionId: opened.world.runs.startedPiped[0]!.env.RVU_SESSION_ID! }
  }

  it("copy session command fills in the session in rvu's copy", async () => {
    const { app, world, id, sessionId } = await openAnswered()

    await app.copySessionCommand(id)

    expect(world.copied).toEqual([`cd ${WORKTREE} && claude --resume "${sessionId}"`])
  })

  it("without a terminal command there's nothing to continue", async () => {
    const { app, first } = await openApp()
    const { id } = await answered(app, { threadKey: first.key })

    expect(app.sessionActions(id)).toEqual([])
  })

  it("the session command names the session the agent reported, and an address that doesn't answer", async () => {
    const codex = { ...AGENT_PRESETS.find(preset => preset.name === 'Codex')!.agent, id: 'codex' }
    const { app, world, first } = await openApp({ agents: [codex] })
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')
    await callAnswer(app, runIdOf(app, 0), goodAnswer, { 'x-codex-turn-metadata': { thread_id: 'codex-thread-1' } })
    await end(app, runIdOf(app, 0), 0)

    await app.copySessionCommand(id)

    expect(world.copied[0]).toMatch(
      /^cd \S+ && env -u OPENAI_API_KEY codex resume -c mcp_servers\.rvu\.url="http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f]{64}" -c 'mcp_servers\.rvu\.default_tools_approval_mode="approve"' "codex-thread-1"$/,
    )
    expect(world.agents.open.size).toBe(0)
  })

  it('a copied command still works after a restart', async () => {
    const preset = AGENT_PRESETS[0]!.agent
    const { app, world, first } = await openApp({ agents: [{ ...preset, id: 'claude' }] })
    const { id } = await answered(app, { threadKey: first.key })

    // Every copy names the same folder, so they don't pile up.
    await app.copySessionCommand(id)
    await app.copySessionCommand(id)
    for (const command of world.copied) {
      expect(command).toContain('--mcp-config "/data/agent-runs/outside/mcp.json"')
      expect(command).not.toContain('$RVU_')
    }

    await app.restart()
    expect(world.runs.pruned.at(-1)!.sort()).toEqual([runIdOf(app, 0), 'outside'].sort())
  })

  it("continue in terminal goes on with the question's session, in its folder, in the run panel", async () => {
    const { app, world, id, sessionId } = await openAnswered()
    expect(app.sessionActions(id)).toEqual(['Copy session command', 'Continue in terminal'])

    await app.runSessionAction(id, 'Continue in terminal')

    expect(world.runs.started).toHaveLength(1)
    expect(world.runs.started[0]).toMatchObject({
      command: withTerminal.terminalContinueCommand,
      cwd: WORKTREE,
      env: { RVU_SESSION_ID: sessionId },
    })
    const run = app.runs()[0]!
    expect(run).toMatchObject({
      name: 'Question · a.ts:3',
      folder: WORKTREE,
      agent: { id: 'claude', name: 'Claude Code', sessionId },
    })
    expect(app.canRunAgain(run.id)).toBe(false)
    expect(app.runPanelShown()).toBe(true)
  })

  it('a session that is still open is shown instead of started twice', async () => {
    const { app, world, id } = await openAnswered()
    await app.runSessionAction(id, 'Continue in terminal')
    world.runs.report(app.runs()[0]!.id, 'state=idle')
    await app.closeRunPanel()

    await app.runSessionAction(id, 'Continue in terminal')
    expect(app.runs()).toHaveLength(1)
    expect(app.runPanelShown()).toBe(true)

    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()
    await app.runSessionAction(id, 'Continue in terminal')
    expect(app.runs()).toHaveLength(2)
  })

  it('a follow-up waits for its session to end in the terminal, and then goes on with it', async () => {
    const { app, world, id, sessionId } = await openAnswered()
    await app.runSessionAction(id, 'Continue in terminal')

    await app.askAgain(id, 'And why not 43?')
    await app.askAgain(id, 'Or 44?')

    const refused = turnsOf(app, id).slice(1)
    const error = 'This session is open in the terminal. Go on there, or quit it first.'
    expect(refused).toMatchObject([
      { status: 'failed', error },
      { status: 'failed', error },
    ])
    expect(world.runs.startedPiped).toHaveLength(1)
    expect(app.sessionActions(id)).toEqual(['Copy session command', 'Continue in terminal'])

    world.runs.end(app.runs()[0]!.id, 0)
    await app.settle()
    const goesOn = { command: withTerminal.continueCommand, env: { RVU_SESSION_ID: sessionId } }
    await app.askAgain(id, 'Or 45?')
    expect(world.runs.startedPiped[1]).toMatchObject(goesOn)
    await callAnswer(app, runIdOf(app, 1), goodAnswer)
    await end(app, runIdOf(app, 1), 0)

    await app.tryAgainQuestion(id, refused[0]!.id)
    expect(world.runs.startedPiped[2]).toMatchObject(goesOn)
    expect(turnsOf(app, id)[1]!.status).toBe('running')
  })

  it("a session can't go on in a terminal while a follow-up runs in it", async () => {
    const { app, id } = await openAnswered()
    const offered = ['Copy session command', 'Continue in terminal']

    await app.askAgain(id, 'And why not 43?')
    expect(app.sessionActions(id)).toEqual([])

    // Ended without an answer: the session of the one before is still there.
    await end(app, runIdOf(app, 1), 1)
    expect(turnsOf(app, id)[1]!.status).toBe('failed')
    expect(app.sessionActions(id)).toEqual(offered)
  })

  it('Continue on an ended run refuses while a follow-up runs in its session', async () => {
    const { app, world, id } = await openAnswered()
    await app.runSessionAction(id, 'Continue in terminal')
    const ended = app.runs()[0]!
    world.runs.end(ended.id, 0)
    await app.settle()
    await app.askAgain(id, 'And why not 43?')
    expect(turnsOf(app, id)[1]!.status).toBe('running')

    await app.continueRun(ended.id)

    expect(app.runs()).toHaveLength(1)
    expect(world.runs.started).toHaveLength(1)
    expect(world.toasts.map(toast => toast.title)).toEqual([
      'The agent is still working in this session. Continue once it’s done.',
    ])
  })

  it("a question leaves rvu's copy of the PR where it is while a session goes on there", async () => {
    const { app, world, id, second } = await openAnswered()
    const moved = () => world.agents.prepared.at(-1)!.moveToHead
    await app.runSessionAction(id, 'Continue in terminal')

    const { id: another } = await answered(app, { threadKey: second.key }, 1)
    expect(moved()).toBe(false)

    // Reloading the page leaves the program running.
    const reloaded = await app.restart()
    await reloaded.askAgain(another, 'And this?')
    expect(moved()).toBe(false)
    await end(reloaded, runIdOf(reloaded, 2), 0)

    world.runs.end(reloaded.runs()[0]!.id, 0)
    await reloaded.settle()
    await reloaded.askAgain(another, 'Sure?')
    expect(moved()).toBe(true)
  })

  it("a merged PR's copy stays while a session goes on there", async () => {
    const { app, world, id } = await openAnswered()
    await app.runSessionAction(id, 'Continue in terminal')
    const at = '2026-01-02T00:00:00Z'
    world.github.updatePullRequest('o/r#1', { status: 'closed', merged: true, closedAt: at, updatedAt: at })
    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(world.agents.removed).toEqual([])

    const reloaded = await app.restart()
    expect(world.agents.removed).toEqual([])

    world.runs.end(reloaded.runs()[0]!.id, 0)
    await reloaded.settle()
    expect(world.agents.removed).toEqual(['o/r#1'])
  })
})

describe('the agent editor', () => {
  it('a variable goes in where the cursor is in that command', async () => {
    await openApp()
    const Textarea = defineComponent({
      props: { modelValue: { type: String, default: '' } },
      emits: ['update:modelValue'],
      setup(props, { emit, expose }) {
        const textareaRef = ref<HTMLTextAreaElement | null>(null)
        expose({ textareaRef })
        return () =>
          h('textarea', {
            ref: textareaRef,
            value: props.modelValue,
            onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLTextAreaElement).value),
          })
      },
    })
    const Popover = defineComponent({ emits: ['insert'], setup: () => () => h('span') })
    const passSlots = defineComponent({
      setup:
        (_props, { slots }) =>
        () =>
          h('div', [slots.hint?.(), slots.body?.(), slots.default?.()]),
    })
    const { useAppDialogs } = await import('~/composables/useAppDialogs')
    useAppDialogs().agentEdit.value = { agent: null }
    const editor = (await import('~/components/agent/EditDialog.vue')) as { default: typeof EditDialogComponent }
    const dialog = mount(editor.default, {
      attachTo: document.body,
      global: {
        stubs: {
          UModal: passSlots,
          UFormField: passSlots,
          UTextarea: Textarea,
          VariablesPopover: Popover,
          USelectMenu: true,
          UInput: true,
          UButton: true,
        },
      },
    })
    const start = dialog.findAll('textarea')[0]!
    await start.setValue('claude --mcp-config  -p')
    ;(start.element as HTMLTextAreaElement).setSelectionRange(20, 20)

    dialog.findAllComponents(Popover)[0]!.vm.$emit('insert', 'RVU_MCP_CONFIG')
    await nextTick()

    expect((start.element as HTMLTextAreaElement).value).toBe('claude --mcp-config "$RVU_MCP_CONFIG" -p')
    expect((start.element as HTMLTextAreaElement).selectionStart).toBe('claude --mcp-config "$RVU_MCP_CONFIG"'.length)
    dialog.unmount()
  })
})

describe('the agent tab', () => {
  it('G E opens the agent tab, which reads the answer it shows', async () => {
    const { app, first } = await openApp()
    await app.focus(true)
    await app.openPr(1)
    const { id } = await answered(app, { threadKey: first.key })
    expect(app.questions(1)[0]!.readAt).toBeNull()

    await app.shortcut('goAgent')
    const shown = await app.showAgentDetail()

    expect(app.prTab()).toBe('agent')
    expect(app.agentSelection()).toBe(id)
    expect(app.questions(1)[0]!.readAt).not.toBeNull()
    shown?.unmount()
  })

  it('restoring history keeps the agent tab', async () => {
    const { app } = await openApp()
    await app.openPr(1)
    await app.showTab('agent')
    await app.select('inbox')

    await app.back()

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.prTab()).toBe('agent')

    await app.forward()
    await app.back()

    expect(app.prTab()).toBe('agent')
  })

  it('deleting a question stops its run and forgets it', async () => {
    const { app, world, first } = await openApp()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    await app.deleteQuestion(id)

    expect(world.runs.cancelled).toEqual([runIdOf(app, 0)])
    expect(app.questions(1)).toEqual([])
  })

  it('a question deleted while its process starts is stopped', async () => {
    const { app, world, first } = await openApp()
    const release = world.runs.holdStart()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    await app.deleteQuestion(id)
    expect(world.runs.cancelled).toEqual([])
    release()
    await app.settle()

    expect(world.runs.cancelled).toEqual([runIdOf(app, 0)])
    expect(world.agents.open.size).toBe(0)
  })

  it('a question deleted while its run is prepared starts nothing, and leaves no address open', async () => {
    const { app, world, first } = await openApp()
    const release = world.agents.holdPrepare()
    const id = await app.askAgent(1, { threadKey: first.key }, 'Why 42?')

    await app.deleteQuestion(id)
    release()
    await app.settle()

    expect(world.runs.dirs.size).toBe(0)
    expect(world.runs.startedPiped).toEqual([])
    expect(world.agents.open.size).toBe(0)
  })
})

describe('snippets', () => {
  const atHead = (start: number, end = start): CodeLines => ({ path: 'a.ts', at: 'head', start, end })

  /** A snippet of the lines at `h1`, whose line 3 the PR changed. Its code is left to a stub. */
  async function mountSnippet(app: App, lines: CodeLines, props: { codeOnly?: boolean } = {}) {
    const module = (await import('~/components/agent/Snippet.vue')) as { default: typeof SnippetComponent }
    const snippet = mount(module.default, {
      props: { lines, repo: 'o/r', base: 'base', head: 'h1', ...props },
      shallow: true,
    })
    await app.settle()
    return snippet
  }

  it('shows the diff at lines the PR changed, and the file around the others', async () => {
    const { app } = await openApp()
    const changed = await mountSnippet(app, atHead(3))
    const unchanged = await mountSnippet(app, atHead(1))

    expect(changed.text()).toContain('Changed in this PR')
    expect(changed.getComponent({ name: 'DetailDiffHunk' }).props()).toMatchObject({
      hunk: expect.stringContaining('+const answer = 42') as string,
      range: null,
    })
    expect(unchanged.text()).toContain('Not changed')
    expect(unchanged.getComponent({ name: 'DetailDiffHunk' }).props()).toMatchObject({
      hunk: '@@ -1,3 +1,3 @@\n import { x } from "x"\n const a = 1\n const answer = 42',
      range: { start: 1, end: 1 },
    })
  })

  it("the lines a question asks about are the file's, also where the PR changed them", async () => {
    const { app } = await openApp()
    const snippet = await mountSnippet(app, atHead(3), { codeOnly: true })

    expect(snippet.getComponent({ name: 'DetailDiffHunk' }).props('hunk')).toContain('\n const answer = 42\n')
  })

  it("says so when the lines aren't there", async () => {
    const { app, world } = await openApp()
    world.git.failNextShowFile()
    const missingFile = await mountSnippet(app, { ...atHead(1), path: 'gone.ts' })
    const pastTheEnd = await mountSnippet(app, atHead(400))
    const backwards = await mountSnippet(app, atHead(3, 2))

    for (const snippet of [missingFile, pastTheEnd, backwards]) {
      expect(snippet.text()).toContain('Code not available')
      expect(snippet.findComponent({ name: 'DetailDiffHunk' }).exists()).toBe(false)
    }
  })

  it("fetches the commits the checkout doesn't have", async () => {
    const { app } = await openApp({ unfetched: ['base', 'h1'] })

    expect((await mountSnippet(app, atHead(3))).text()).toContain('Changed in this PR')
    expect((await mountSnippet(app, atHead(1))).text()).toContain('Not changed')
  })

  it("isn't available when GitHub doesn't serve its commits any more", async () => {
    const { app } = await openApp({ gone: ['h1'] })

    expect((await mountSnippet(app, atHead(3))).text()).toContain('Code not available')
  })

  it('finds lines before the PR by the path a renamed file had then', async () => {
    const { app } = await openApp()
    const snippet = await mountSnippet(app, { path: 'old.ts', at: 'base', start: 1, end: 1 })

    expect(snippet.text()).toContain('Changed in this PR')
    expect(snippet.getComponent({ name: 'DetailDiffHunk' }).props('hunk')).toContain('-old')
  })

  it('cuts off more than 40 lines, with a button below them that shows the rest', async () => {
    const { app } = await openApp()
    const CodeDiff = defineComponent({
      props: { patch: { type: String, default: '' } },
      setup:
        (props, { slots }) =>
        () =>
          h('figure', [slots.default?.(), h('pre', props.patch), slots.footer?.()]),
    })
    const module = (await import('~/components/agent/Snippet.vue')) as { default: typeof SnippetComponent }
    const snippet = mount(module.default, {
      props: { lines: { path: 'long.ts', at: 'head', start: 1, end: 132 }, repo: 'o/r', base: 'base', head: 'h1' },
      global: { stubs: { CodeDiff, CodePath: true, PrStats: true, UIcon: true } },
    })
    await app.settle()
    const code = () => snippet.get('pre').text()
    const button = () => snippet.get('pre + button')

    expect(code()).toContain('line 40')
    expect(code()).not.toContain('line 41')
    expect(button().text()).toBe('Show all 132 lines')

    await button().trigger('click')

    expect(code()).toContain('line 132')
  })

  it('the same lines again keep their code on screen', async () => {
    const { app } = await openApp()
    const snippet = await mountSnippet(app, atHead(1))

    await snippet.setProps({ lines: atHead(1) })

    expect(snippet.findComponent({ name: 'DetailDiffHunk' }).exists()).toBe(true)
  })
})

describe('references', () => {
  const atH1 = { base: 'base', head: 'h1' }

  async function mountReferences(app: App, references: Reference[], code: { base: string; head: string } | null) {
    const module = (await import('~/components/agent/References.vue')) as { default: typeof ReferencesComponent }
    const LinkButton = defineComponent({
      props: { label: { type: String, default: '' } },
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h('button', { onClick: () => emit('click') }, props.label),
    })
    const list = mount(module.default, {
      props: { references, prKey: 'o/r#1', code },
      shallow: true,
      global: { stubs: { UButton: LinkButton } },
    })
    await app.settle()
    return list
  }

  it('a comment opens in its thread and a file in Files, each under its number', async () => {
    const { app, second } = await openApp()
    await app.openPr(1)
    await app.showTab('agent')
    const list = await mountReferences(
      app,
      [
        { kind: 'comment', threadKey: second.key },
        { kind: 'file', path: 'a.ts' },
      ],
      atH1,
    )
    expect(list.findAll('li').map(item => item.text())).toEqual(["[1]anna's thread · a.ts:1", '[2]a.ts'])
    const [comment, file] = list.findAll('button')

    await comment!.trigger('click')
    await app.settle()
    expect(app.prTab()).toBe('conversation')
    expect(app.place()).toMatchObject({ threadKey: second.key })

    await file!.trigger('click')
    expect(app.prTab()).toBe('files')
  })

  it('a comment and an item that are gone are only text', async () => {
    const { app } = await openApp()
    const list = await mountReferences(
      app,
      [
        { kind: 'comment', threadKey: 'o/r#1:t:gone' },
        { kind: 'item', itemKey: 'i2' },
      ],
      atH1,
    )

    expect(list.findAll('li').map(item => item.text())).toEqual([
      '[1]A comment that isn’t there any more',
      '[2]An item that isn’t there any more',
    ])
    expect(list.findAll('button')).toEqual([])
  })

  it("a file Files doesn't list is only its path", async () => {
    const { app } = await openApp()
    const list = await mountReferences(app, [{ kind: 'file', path: 'other.ts' }], atH1)

    expect(list.text()).toBe('[1]other.ts')
    expect(list.find('button').exists()).toBe(false)
  })

  it('so is any file while what the PR changes can’t be read', async () => {
    const { app, world } = await openApp()
    world.git.setHistory(CHECKOUT, { repo: 'o/r', parents: { base: [] }, diffs: {} })
    const list = await mountReferences(app, [{ kind: 'file', path: 'a.ts' }], atH1)

    expect(list.text()).toBe('[1]a.ts')
    expect(list.find('button').exists()).toBe(false)
  })
})
