import type { Agent } from '@core/agents/agent'
import { sectionOf, type Finding } from '@core/agents/findings'
import { commentText, findingForAgent } from '@core/agents/findingText'
import type { ReviewType } from '@core/agents/reviewType'
import { clipPatch } from '@core/domain/diffHunk'
import type { Actor, PullRequest } from '@core/domain/types'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import type { AgentSegment } from '@core/views/selection'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { describe, expect, it } from 'vitest'
import { boot, type App } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'
const OWN_FOLDER = '/src/r-feature'

const coderabbit: Actor = { login: 'coderabbitai[bot]', kind: 'bot' }

const agent: Agent = {
  id: 'a',
  name: 'Agent A',
  startCommand: 'a start --session "$RVU_SESSION_ID"',
  continueCommand: 'a continue --session "$RVU_SESSION_ID"',
  terminalCommand: 'a resume "$RVU_SESSION_ID"',
}

const thorough: ReviewType = {
  id: 't',
  name: 'Thorough',
  agentId: 'a',
  instructions: 'Look hard at every changed line.',
  kinds: [
    { name: 'Regression', meaning: 'something that worked breaks' },
    { name: 'Bug', meaning: 'a new defect' },
  ],
  breakdown: false,
  checkBotComments: true,
}

const A_H1 = 'import { x } from "x"\nconst a = 1\nconst answer = 42\nexport { a }\n'
// The push adds a fifth line.
const A_H2 = `${A_H1}const pushed = true\n`
const B_H1 = 'function check() {\n  return true\n}\n'
// The push adds two lines above the change.
const B_H2 = `// checks\n// more\n${B_H1}`

const aAtH1 = fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 41\n+const answer = 42' })
const aAtH2 = fileChange('a.ts', {
  patch: '@@ -3,2 +3,3 @@\n-const answer = 41\n+const answer = 42\n export { a }\n+const pushed = true',
})
const bAtH1 = fileChange('b.ts', { patch: '@@ -1,2 +1,2 @@\n function check() {\n-  return false\n+  return true' })
const bAtH2 = fileChange('b.ts', {
  patch: '@@ -1,2 +1,4 @@\n+// checks\n+// more\n function check() {\n-  return false\n+  return true',
})
const aSinceH1 = fileChange('a.ts', { patch: '@@ -4 +4,2 @@\n export { a }\n+const pushed = true' })

const answerLine = { path: 'a.ts', at: 'head', start: 3, end: 3, firstLine: 'const answer = 42', role: 'The change' }
const checkLine = { path: 'b.ts', at: 'head', start: 2, end: 2, firstLine: '  return true', role: 'The change' }
const fixLine = { path: 'a.ts', at: 'head', start: 5, end: 5, firstLine: 'const pushed = true', role: 'The fix' }

/** A finding on `a.ts:3`, of kind Regression, unless told otherwise. */
const finding = (extra: Record<string, unknown> = {}) => ({
  title: 'The answer is off by one',
  kind: 'Regression',
  severity: 'high',
  before: 'It returned 41.',
  now: 'It returns 42.',
  regions: [answerLine],
  howToCheck: 'Run the tests.',
  unconfirmed: '',
  ...extra,
})

/** A finding on `b.ts:2`, of kind Bug. */
const checkFinding = (extra: Record<string, unknown> = {}) =>
  finding({ title: 'The check always passes', kind: 'Bug', regions: [checkLine], ...extra })

const finish = { summary: 'It changes the answer.', notCovered: '' }

/**
 * The viewer's PR 1 at `h1`, or with `reviewing` Anna's, which asks the viewer for a review. It has `first`,
 * Anna's thread on `a.ts:1`, and `bot`, an open coderabbit thread on `a.ts` 3–4. The checkout has `h2`, a
 * push on `h1`, and `h3`, the PR rebased onto `base2`. Agent `a` runs review type `t`, Thorough. Herdr is
 * installed unless told otherwise.
 */
async function openApp({ reviewing = false, herdr = true }: { reviewing?: boolean; herdr?: boolean } = {}) {
  const world = createWorld()
  world.agents.herdrInstalled = herdr
  const asked = { author: anna, reviewRequests: [{ kind: 'user' as const, login: me.login }] }
  const pullRequest = pr(1, { title: 'Fix login', ...(reviewing ? asked : { author: me }) })
  const first = codeThread(pullRequest, 'T1', { path: 'a.ts', lineRange: { start: 1, end: 1 } })
  const bot = codeThread(pullRequest, 'T2', { path: 'a.ts', lineRange: { start: 3, end: 4 } })
  world.github.seed(
    snapshot(pullRequest, {
      threads: [first, bot],
      events: [
        comment(first.key, pullRequest.key, anna, '2025-12-31T10:00:00Z', 'Why this import?'),
        comment(bot.key, pullRequest.key, coderabbit, '2025-12-31T10:05:00Z', 'This breaks callers.'),
      ],
    }),
  )
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'], h2: ['h1'], base2: ['base'], h3: ['base2'], snap: ['h1'] },
    diffs: {
      'base..h1': [aAtH1, bAtH1],
      'base..h2': [aAtH2, bAtH2],
      'h1..h2': [aSinceH1],
      'base2..h3': [aAtH1, bAtH1],
      'base..snap': [aAtH1, bAtH1],
    },
    files: {
      'h1:a.ts': A_H1,
      'h1:b.ts': B_H1,
      'h2:a.ts': A_H2,
      'h2:b.ts': B_H2,
      'h3:a.ts': A_H1,
      'h3:b.ts': B_H1,
      'snap:a.ts': A_H1,
      'snap:b.ts': B_H1,
    },
  })
  await addRepoToDb(world, 'o/r')

  const app = await boot(world)
  await app.setCheckout('o/r', CHECKOUT)
  await app.defineAgents([agent])
  await app.defineReviewTypes([thorough])
  return { app, world, pullRequest, first, bot }
}

const runIdOf = (app: App, index: number) => app.world.agents.started[index]!.runId

/** The agent calls one of rvu's review tools in its run, and gets the app's reply. */
async function call(app: App, runId: string, tool: string, args: unknown) {
  const reply = app.world.agents.call(runId, tool, args)
  await app.settle()
  return reply
}

/** The agent's process ends. */
async function end(app: App, runId: string, exitCode: number) {
  app.world.agents.end(runId, exitCode)
  await app.settle()
}

/** A review of PR 1 that reports the findings, finishes and ends. Gives its run's index. */
async function reviewed(app: App, findings: Record<string, unknown>[] = []) {
  await app.runReview(1, 't')
  const index = app.world.agents.started.length - 1
  const runId = runIdOf(app, index)
  for (const reported of findings) await call(app, runId, 'report_finding', reported)
  await call(app, runId, 'finish_review', finish)
  await end(app, runId, 0)
  return index
}

/** The PR's head moves on, and the app syncs it. */
async function pushTo(app: App, pullRequest: PullRequest, head: string) {
  app.world.github.push(pullRequest.key, head)
  await app.passTime(FOCUSED_INTERVAL_MS)
}

function runFile(app: App, index: number, name: string): string | undefined {
  return app.world.agents.runDirs.get(runIdOf(app, index))?.[name]
}

const findingsJson = (app: App, index: number) =>
  JSON.parse(runFile(app, index, 'findings.json') ?? 'null') as { key: string; [field: string]: unknown }[] | null

describe('running a review', () => {
  it("run review runs the type's agent with the review prompt and tools", async () => {
    const { app, world } = await openApp()

    await app.runReview(1, 't')

    const started = world.agents.started[0]!
    expect(started.command).toBe(agent.startCommand)
    expect(started.stdin).toContain("## The review's instructions")
    expect(started.stdin).toContain(thorough.instructions)
    const tools = [...world.agents.open.values()][0]!.tools.map(tool => tool.name)
    expect(tools).toEqual(['report_finding', 'check_thread', 'finish_review'])
    expect(app.reviewing(1)).toMatchObject({ typeName: 'Thorough' })
    expect(app.reviews(1)[0]!.status).toBe('running')
  })

  it('without a checkout or a review type, Run review says why', async () => {
    const { app } = await openApp()

    expect(app.reviewBlocker(1)).toBeNull()

    await app.defineReviewTypes([])

    expect(app.reviewBlocker(1)).toEqual({
      message: 'Add a review type in Settings › Agents to run reviews',
      fix: 'agents',
    })

    await app.setCheckout('o/r', null)

    expect(app.reviewBlocker(1)).toEqual({ message: 'Needs a local checkout of o/r', fix: 'checkout' })
  })

  it('one review per PR at a time', async () => {
    const { app, world } = await openApp()
    await app.runReview(1, 't')

    await app.runReview(1, 't')

    expect(world.agents.started).toHaveLength(1)
    expect(app.reviews(1)).toHaveLength(1)
  })

  it('a review on your own PR runs in your folder at a snapshot', async () => {
    const { app, world, pullRequest } = await openApp()
    world.git.setWorktrees(CHECKOUT, [
      { path: CHECKOUT, head: 'base', branch: 'main' },
      { path: OWN_FOLDER, head: pullRequest.headOid, branch: pullRequest.headRef },
    ])
    world.agents.nextSnapshot = 'snap'

    await app.runReview(1, 't')

    expect(world.agents.snapshots).toEqual([OWN_FOLDER])
    expect(world.agents.prepared).toEqual([])
    const started = world.agents.started[0]!
    expect(started.cwd).toBe(OWN_FOLDER)
    expect(started.env.RVU_HEAD_SHA).toBe('snap')
    expect(started.stdin).toContain("Don't change, commit or stash anything")
    expect(app.reviews(1)[0]).toMatchObject({ own: true, head: 'snap', worktree: OWN_FOLDER })
  })

  it("a review type whose agent is gone can't run, and says why; its findings stay", async () => {
    const { app, world } = await openApp()
    await reviewed(app, [finding()])
    await app.defineAgents([])

    await expect(app.runReview(1, 't')).rejects.toThrow('Thorough’s agent is gone. Pick one in Settings › Agents.')

    expect(world.agents.started).toHaveLength(1)
    expect(app.findings(1).map(f => f.key)).toEqual(['f1'])
    expect(app.findings(1)[0]!.found.typeName).toBe('Thorough')
  })
})

describe('findings', () => {
  it('a finding is checked and recorded as f1', async () => {
    const { app } = await openApp()
    await app.runReview(1, 't')

    const reply = await call(app, runIdOf(app, 0), 'report_finding', finding())

    expect(reply).toEqual({ text: 'Recorded as f1.', isError: false })
    const [recorded] = app.findings(1)
    expect(recorded).toMatchObject({ key: 'f1', kind: 'Regression', regions: [{ start: 3, commit: 'h1' }] })
    expect(sectionOf(recorded!)).toBe('to-check')
    expect(recorded!.found).toMatchObject({ reviewId: app.reviews(1)[0]!.id, typeName: 'Thorough', head: 'h1' })
  })

  it("a finding whose first region isn't changed is refused, and nothing is stored", async () => {
    const { app } = await openApp()
    await app.runReview(1, 't')
    const unchanged = { path: 'a.ts', at: 'head', start: 1, end: 1, firstLine: 'import { x } from "x"', role: 'Here' }

    const reply = await call(app, runIdOf(app, 0), 'report_finding', finding({ regions: [unchanged] }))

    expect(reply.isError).toBe(true)
    expect(reply.text).toContain("regions[0] isn't changed in this PR")
    expect(app.findings(1)).toEqual([])
  })

  it("a finding on a bot thread's lines links the thread", async () => {
    const { app, bot } = await openApp()
    await app.runReview(1, 't')
    const onBotLines = { ...answerLine, end: 4 }

    await call(app, runIdOf(app, 0), 'report_finding', finding({ regions: [onBotLines] }))

    expect(app.findings(1)[0]!.threadKey).toBe(bot.key)
  })

  it('a push during a review leaves its findings at the head it read', async () => {
    const { app, pullRequest } = await openApp()
    await app.runReview(1, 't')
    await pushTo(app, pullRequest, 'h2')

    await call(app, runIdOf(app, 0), 'report_finding', finding())

    expect(app.findings(1)[0]!.found.head).toBe('h1')
    expect(app.reviews(1)[0]!.head).toBe('h1')
  })

  it('a second finding of the same kind on overlapping lines is its own finding', async () => {
    const { app } = await openApp()
    await app.runReview(1, 't')
    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_finding', finding())

    const reply = await call(app, runId, 'report_finding', finding({ title: 'The answer is cached' }))

    expect(reply).toEqual({ text: 'Recorded as f2.', isError: false })
    expect(app.findings(1).map(f => f.title)).toEqual(['The answer is off by one', 'The answer is cached'])
    expect(app.findings(1)[0]!.history).toEqual([])
  })

  it('a push during a review that changed the lines shows as code changed since the review', async () => {
    const { app, world, pullRequest } = await openApp({ reviewing: true })
    await app.runReview(1, 't')
    const pushedAt = new Date().toISOString()
    world.github.updatePullRequest(pullRequest.key, { headOid: 'h2', updatedAt: pushedAt }, [
      { id: 'P2', kind: 'push', prKey: pullRequest.key, at: pushedAt, actor: anna, commit: 'h2' },
    ])
    await app.passTime(FOCUSED_INTERVAL_MS)

    await call(app, runIdOf(app, 0), 'report_finding', finding())

    expect(await app.findingChange(1, 'f1')).toEqual({ by: 'anna', head: 'h2', at: pushedAt })
  })
})

describe('how a review ends', () => {
  it("finish_review, then the run's end, make it done and notify", async () => {
    const { app, world, pullRequest } = await openApp()
    await app.focus(false)
    await app.runReview(1, 't')
    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_finding', finding())

    const reply = await call(app, runId, 'finish_review', finish)
    await end(app, runId, 0)

    expect(reply).toEqual({ text: 'Review finished. You can stop now.', isError: false })
    expect(app.reviews(1)[0]).toMatchObject({ status: 'done', finished: finish })
    expect(app.reviewing(1)).toBeNull()
    expect(world.notifications).toMatchObject([{ title: 'Review done · 1 finding to check', body: 'Fix login' }])

    await app.clickNotification(0)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: pullRequest.key })
    expect(app.prTab()).toBe('agent')
    expect(app.agentSegment()).toBe('findings')
    expect(app.reviews(1)[0]!.readAt).toBeNull()

    await app.focus(true)

    expect(app.reviews(1)[0]!.readAt).not.toBeNull()
  })

  it('a review that ends without finish_review keeps its findings, and Try again starts from them', async () => {
    const { app, world } = await openApp()
    await app.runReview(1, 't')
    await call(app, runIdOf(app, 0), 'report_finding', finding())

    await end(app, runIdOf(app, 0), 1)

    const [failed] = app.reviews(1)
    expect(failed).toMatchObject({ status: 'failed', exitCode: 1 })
    expect(app.findings(1).map(f => f.key)).toEqual(['f1'])

    await app.tryAgainReview(failed!.id)

    expect(world.agents.started).toHaveLength(2)
    expect(findingsJson(app, 1)?.map(entry => entry.key)).toEqual(['f1'])
    const tools = [...world.agents.open.values()][0]!.tools.map(tool => tool.name)
    expect(tools).toContain('update_finding')
    expect(app.reviews(1).map(review => review.status)).toEqual(['failed', 'running'])
  })

  it('stop ends the review', async () => {
    const { app, world } = await openApp()
    await app.runReview(1, 't')

    await app.stopReview(1)

    expect(world.agents.cancelled).toEqual([runIdOf(app, 0)])
    expect(app.reviews(1)[0]!.status).toBe('stopped')
  })

  it('stop while the review is being prepared starts nothing', async () => {
    const { app, world } = await openApp()
    const release = world.agents.holdPrepare()
    await app.runReview(1, 't')
    expect(app.reviewing(1)).toMatchObject({ typeName: 'Thorough', review: null })

    await app.stopReview(1)

    expect(app.reviewing(1)).toMatchObject({ review: null, stopped: true })

    release()
    await app.settle()

    expect(world.agents.started).toEqual([])
    expect(app.reviews(1)).toEqual([])
    expect(app.reviewing(1)).toBeNull()
  })

  it('a restart interrupts a running review', async () => {
    const { app, world } = await openApp()
    await app.runReview(1, 't')

    const again = await app.restart()

    expect(again.reviews(1)[0]!.status).toBe('interrupted')
    expect(world.agents.cancelled).toEqual([runIdOf(again, 0)])
  })

  it('run folders of reviews survive a restart', async () => {
    const { app, world } = await openApp()
    await reviewed(app)

    await app.restart()

    expect(world.agents.pruned.at(-1)).toContain(runIdOf(app, 0))
  })
})

describe('in the Actions folder', () => {
  it('a running review spins the Actions row; once done it has a dot until its findings are seen', async () => {
    const { app } = await openApp()
    await app.runReview(1, 't')
    const review = app.reviews(1)[0]!

    expect(app.actionsFolder()).toEqual([`review:${review.id}`])
    expect(app.actionsRow()).toEqual({ busy: true, unread: false })

    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_finding', finding())
    await call(app, runId, 'finish_review', finish)
    await end(app, runId, 0)

    expect(app.actionsRow()).toEqual({ busy: false, unread: true })

    await onFindings(app)
    await app.focus(true)

    expect(app.actionsRow()).toEqual({ busy: false, unread: false })
  })

  it('clicking a review in the folder opens its PR’s Agent tab', async () => {
    const { app, pullRequest } = await openApp()
    await reviewed(app, [finding()])
    await app.select('actions')

    await app.openFolderReview(app.reviews(1)[0]!.id)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: pullRequest.key })
    expect(app.prTab()).toBe('agent')
    expect(app.agentSegment()).toBe('findings')
  })

  it('a restart leaves an interrupted review read, as an interrupted run is', async () => {
    const { app } = await openApp()
    await app.runReview(1, 't')

    const again = await app.restart()

    expect(again.actionsRow()).toEqual({ busy: false, unread: false })
  })
})

describe('later reviews', () => {
  it('a later review gets the earlier findings, and update_finding moves one to Addressed', async () => {
    const { app, pullRequest } = await openApp()
    await reviewed(app, [finding(), checkFinding()])
    await app.dismissFinding(1, 'f2', 'wrong', 'n')
    await pushTo(app, pullRequest, 'h2')

    await app.runReview(1, 't')

    expect(findingsJson(app, 1)).toMatchObject([
      { key: 'f1', decision: 'to check', reason: null },
      { key: 'f2', decision: 'dismissed', reason: "it's wrong", note: 'n' },
    ])

    const reply = await call(app, runIdOf(app, 1), 'update_finding', {
      key: 'f1',
      status: 'addressed',
      note: 'The new line fixes it.',
      regions: [fixLine],
    })

    expect(reply).toEqual({ text: 'Updated f1.', isError: false })
    const f1 = app.findings(1)[0]!
    expect(sectionOf(f1)).toBe('addressed')
    expect(f1.history.at(-1)).toMatchObject({
      event: 'addressed',
      reviewId: app.reviews(1)[1]!.id,
      head: 'h2',
      regions: [{ ...fixLine, commit: 'h2' }],
    })
  })

  it('update_finding refuses a finding the same review reported', async () => {
    const { app } = await openApp()
    await reviewed(app, [finding()])
    await app.runReview(1, 't')
    const runId = runIdOf(app, 1)
    await call(app, runId, 'report_finding', checkFinding())

    const reply = await call(app, runId, 'update_finding', {
      key: 'f2',
      status: 'addressed',
      note: 'Fixed by now.',
      regions: [fixLine],
    })

    expect(reply).toEqual({ text: "f2 isn't an earlier finding of this PR.", isError: true })
    expect(sectionOf(app.findings(1)[1]!)).toBe('to-check')
  })

  it('a dismissed finding reported again with sameAs stays dismissed, seen again', async () => {
    const { app } = await openApp()
    await reviewed(app, [finding(), checkFinding()])
    await app.dismissFinding(1, 'f2', 'wrong', 'n')
    await app.runReview(1, 't')

    const reply = await call(app, runIdOf(app, 1), 'report_finding', checkFinding({ sameAs: 'f2' }))

    expect(reply).toEqual({
      text: "That's f2, which the developer dismissed: noted, and it stays dismissed.",
      isError: false,
    })
    expect(app.findings(1).map(f => f.key)).toEqual(['f1', 'f2'])
    const f2 = app.findings(1)[1]!
    expect(sectionOf(f2)).toBe('dismissed')
    expect(f2.history.at(-1)).toMatchObject({ event: 'seen-again', reviewId: app.reviews(1)[1]!.id })
  })

  it('a finding reported again that is still to check is noted as still there', async () => {
    const { app } = await openApp()
    await reviewed(app, [finding()])
    await app.runReview(1, 't')

    const reply = await call(app, runIdOf(app, 1), 'report_finding', finding({ title: 'Off by one, again' }))

    expect(reply.text).toBe(
      "That's f1, reported before: noted as still there. Use update_finding for earlier findings.",
    )
    expect(app.findings(1)).toHaveLength(1)
    expect(app.findings(1)[0]!.history.at(-1)!.event).toBe('still-there')
  })

  it('a dismissed finding raised again in other words, after a push moved it, stays dismissed', async () => {
    const { app, pullRequest } = await openApp()
    await reviewed(app, [finding(), checkFinding()])
    await app.dismissFinding(1, 'f2', 'wrong', 'n')
    await pushTo(app, pullRequest, 'h2')
    await app.runReview(1, 't')

    const f2Now = findingsJson(app, 1)?.find(entry => entry.key === 'f2')?.regionsNow
    expect(f2Now).toEqual([{ path: 'b.ts', at: 'head', start: 4, end: 4 }])

    const movedByTwo = { ...checkLine, start: 4, end: 4 }
    const reply = await call(
      app,
      runIdOf(app, 1),
      'report_finding',
      checkFinding({ title: 'check() never fails', regions: [movedByTwo] }),
    )

    expect(reply.text).toBe("That's f2, which the developer dismissed: noted, and it stays dismissed.")
    expect(app.findings(1).map(f => f.key)).toEqual(['f1', 'f2'])
  })

  it("worse brings a dismissed finding back to To check, with the agent's note", async () => {
    const { app } = await openApp()
    await reviewed(app, [finding(), checkFinding()])
    await app.dismissFinding(1, 'f2', 'wrong', 'n')
    await app.runReview(1, 't')

    const reply = await call(app, runIdOf(app, 1), 'update_finding', {
      key: 'f2',
      status: 'worse',
      note: 'Now no caller checks it either.',
      regions: [],
    })

    expect(reply).toEqual({ text: 'Updated f2.', isError: false })
    const f2 = app.findings(1)[1]!
    expect(sectionOf(f2)).toBe('to-check')
    expect(f2.history.at(-1)).toMatchObject({ event: 'worse', note: 'Now no caller checks it either.' })
  })

  it('since.txt when the head moved on the same base, none after a rebase', async () => {
    const { app, world, pullRequest } = await openApp()
    await reviewed(app, [finding()])
    await pushTo(app, pullRequest, 'h2')

    await reviewed(app)

    expect(runFile(app, 1, 'since.txt')).toContain('+const pushed = true')
    expect(world.agents.started[1]!.stdin).toContain('since.txt is what changed since the last review, at h1.')

    const at = '2026-01-01T01:00:00Z'
    world.github.updatePullRequest(pullRequest.key, { headOid: 'h3', baseOid: 'base2', updatedAt: at })
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.runReview(1, 't')

    expect(runFile(app, 2, 'since.txt')).toBeUndefined()
    expect(world.agents.started[2]!.stdin).toContain('The PR was rebased since the last review')
    // The earlier finding's regions can't be carried past the rebase, so it's given as found.
    expect(findingsJson(app, 2)).toMatchObject([{ key: 'f1', regionsNow: [null] }])
  })
})

describe('bot threads', () => {
  it("check_thread records a verdict on a bot thread, and refuses a person's", async () => {
    const { app, first, bot } = await openApp()
    await app.runReview(1, 't')
    const verdict = { verdict: 'doesnt_hold', reason: 'Callers pass 42 already.', regions: [answerLine] }

    const accepted = await call(app, runIdOf(app, 0), 'check_thread', { thread: bot.key, ...verdict })
    const refused = await call(app, runIdOf(app, 0), 'check_thread', { thread: first.key, ...verdict })

    expect(accepted).toEqual({ text: 'Verdict recorded.', isError: false })
    expect(app.latestVerdict(1, bot.key)?.verdict).toMatchObject({
      verdict: 'doesnt-hold',
      reason: 'Callers pass 42 already.',
      threadAt: '2025-12-31T10:05:00Z',
    })
    expect(refused.isError).toBe(true)
    expect(app.latestVerdict(1, first.key)).toBeNull()
  })

  it('a later review skips bot threads judged and unchanged since', async () => {
    const { app, world, pullRequest, bot } = await openApp()
    await app.runReview(1, 't')
    const verdict = { verdict: 'doesnt_hold', reason: 'Callers pass 42 already.', regions: [answerLine] }
    await call(app, runIdOf(app, 0), 'check_thread', { thread: bot.key, ...verdict })
    await call(app, runIdOf(app, 0), 'finish_review', finish)
    await end(app, runIdOf(app, 0), 0)

    await reviewed(app)

    expect(JSON.parse(runFile(app, 1, 'verdicts.json') ?? '[]')).toEqual([
      { thread: bot.key, verdict: 'doesnt-hold', reason: 'Callers pass 42 already.' },
    ])

    const at = '2026-01-01T01:00:00Z'
    world.github.updatePullRequest(pullRequest.key, { updatedAt: at }, [
      comment(bot.key, pullRequest.key, coderabbit, at, 'Still breaks callers.'),
    ])
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.runReview(1, 't')

    expect(runFile(app, 2, 'verdicts.json')).toBeUndefined()
  })

  it('use in a reply on a verdict adds the reason and its places to the reply draft', async () => {
    const { app, bot } = await openApp()
    await app.runReview(1, 't')
    const verdict = { verdict: 'doesnt_hold', reason: 'Callers pass 42 already.', regions: [answerLine] }
    await call(app, runIdOf(app, 0), 'check_thread', { thread: bot.key, ...verdict })

    await app.useVerdictInReply(1, bot.key)

    expect(app.draftText(bot.key)).toBe('Callers pass 42 already.\n\nSee `a.ts:3`.')
    expect(app.world.toasts.map(toast => toast.title)).toEqual([
      "Added to your reply in coderabbitai[bot]'s thread · a.ts:3",
    ])
  })
})

const answerOnLine = { text: 'It is fine [1].', regions: [answerLine] }

/** Reviews PR 1 with its one finding, f1, and asks about it. Gives the conversation's id. */
async function askedAboutFinding(app: App, question = 'Is this real?') {
  await reviewed(app, [finding()])
  const id = await app.askAgent(1, { findingKey: 'f1' }, question)
  return { id, runId: runIdOf(app, app.world.agents.started.length - 1) }
}

describe('follow-ups on a finding', () => {
  it('Ask agent on a finding starts its follow-up with the finding in the prompt', async () => {
    const { app, world } = await openApp()

    const { id, runId } = await askedAboutFinding(app)

    const stdin = world.agents.started.at(-1)!.stdin
    expect(stdin).toContain('## The question is about')
    expect(stdin).toContain('Regression: The answer is off by one (PR #1, found at h1)')
    expect(JSON.parse(world.agents.runDirs.get(runId)?.['question.json'] ?? 'null')).toEqual({
      kind: 'finding',
      key: 'f1',
    })

    await call(app, runId, 'answer', answerOnLine)
    await end(app, runId, 0)
    const again = await app.askAgent(1, { findingKey: 'f1' }, 'And if it is 41?')

    expect(again).toBe(id)
    expect(app.questions(1)).toHaveLength(1)
    expect(app.questions(1)[0]!.turns.map(turn => turn.question)).toEqual(['Is this real?', 'And if it is 41?'])
  })

  it("follow-ups aren't listed under Questions, and don't count in the tab", async () => {
    const { app } = await openApp()
    await app.focus(false)
    await app.openPr(1)

    const { id, runId } = await askedAboutFinding(app)
    await call(app, runId, 'answer', answerOnLine)
    await end(app, runId, 0)

    // Only the finding to check counts: a follow-up never does.
    expect(app.agentTabCount()).toBe(1)
    expect(app.questions(1).map(conversation => conversation.id)).toEqual([id])
    expect(app.questionList()).toEqual([])
    expect(app.selectedQuestion()).toBeNull()
  })

  it('a question on a PR with findings gets how the review went and the finding titles', async () => {
    const { app, world, first } = await openApp()
    await reviewed(app, [finding()])

    await app.askAgent(1, { threadKey: first.key }, 'Why this import?')

    const stdin = world.agents.started.at(-1)!.stdin
    expect(stdin).toContain('## What the last review found')
    expect(stdin).toContain('It changes the answer.')
    expect(stdin).toContain('- f1 (Regression, to check):')
  })

  it("a follow-up's answer while away notifies, and opening it shows the finding", async () => {
    const { app, world } = await openApp()
    await app.focus(false)
    await app.openPr(1)

    const { runId } = await askedAboutFinding(app)
    await call(app, runId, 'answer', answerOnLine)
    await end(app, runId, 0)

    // The review's own news came first.
    expect(world.notifications.at(-1)).toMatchObject({ title: 'Agent answered · a.ts:3' })

    await app.clickNotification(world.notifications.length - 1)

    expect(app.agentSegment()).toBe('findings')
    expect(app.selectedFinding()).toBe('f1')
    expect(app.prTab()).toBe('agent')
  })

  it("an answer on the finding being shown is read at once and doesn't notify", async () => {
    const { app, world } = await openApp()
    await app.focus(true)
    await app.openPr(1)
    await reviewed(app, [finding()])
    await app.showTab('agent')
    const id = await app.askAgent(1, { findingKey: 'f1' }, 'Is this real?')
    const runId = runIdOf(app, app.world.agents.started.length - 1)

    await call(app, runId, 'answer', answerOnLine)
    await end(app, runId, 0)

    expect(app.questions(1).find(conversation => conversation.id === id)?.readAt).not.toBeNull()
    expect(world.notifications.map(({ title }) => title)).not.toContainEqual(expect.stringContaining('answered'))
  })
})

/** A finding on `b.ts` 2–3, of which only line 2 is in the diff's hunk. */
const checkToEnd = () => checkFinding({ regions: [{ ...checkLine, end: 3 }] })

/** The viewer's PR checked out in their own folder, which reviews run in. */
function checkedOutHere(app: App, pullRequest: PullRequest) {
  app.world.git.setWorktrees(CHECKOUT, [
    { path: CHECKOUT, head: 'base', branch: 'main' },
    { path: OWN_FOLDER, head: pullRequest.headOid, branch: pullRequest.headRef },
  ])
  app.world.agents.nextSnapshot = 'snap'
}

/** PR 1 on screen, on Agent › Findings, with the first finding to check selected. */
async function onFindings(app: App) {
  await app.openPr(1)
  await app.showTab('agent')
}

const handoffOf = (f: Finding) => (f.decision?.kind === 'agreed' ? f.decision.handoff : null)

describe('deciding on findings', () => {
  it('comment on the PR agrees and starts a draft comment on the first region with the finding’s text', async () => {
    const { app } = await openApp({ reviewing: true })
    await reviewed(app, [checkToEnd()])

    await app.commentOnFinding(1, 'f1')

    const f1 = app.findings(1)[0]!
    expect(app.newComments(1, 'b.ts')).toEqual([
      {
        place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 2 },
        body: commentText(f1),
        commit: 'h1',
      },
    ])
    expect(sectionOf(f1)).toBe('agreed')
    expect(handoffOf(f1)).toMatchObject({ kind: 'comment', path: 'b.ts' })
    expect(app.findingHandoff(1, 'f1')).toBe('draft')
    expect(app.findingRow(1, 'f1')).toEqual({
      detail: 'Draft comment · b.ts:2',
      line: 'Agreed. Later reviews tell you when it’s fixed.',
    })
  })

  it("after a push, the comment is written on the review's head, whose lines it names", async () => {
    const { app, pullRequest } = await openApp({ reviewing: true })
    await reviewed(app, [checkToEnd()])
    await pushTo(app, pullRequest, 'h2')

    await app.commentOnFinding(1, 'f1')

    const comments = app.newComments(1, 'b.ts')
    expect(comments).toHaveLength(1)
    expect(comments[0]).toMatchObject({ place: { start: 2, end: 2 }, commit: 'h1' })
  })

  it('a finding that repeats a bot replies in its thread instead', async () => {
    const { app, bot } = await openApp({ reviewing: true })
    await reviewed(app, [finding({ regions: [{ ...answerLine, end: 4 }] })])

    await app.commentOnFinding(1, 'f1')

    const f1 = app.findings(1)[0]!
    expect(app.draftText(bot.key)?.endsWith(commentText(f1))).toBe(true)
    expect(handoffOf(f1)).toEqual({ kind: 'reply', threadKey: bot.key })
    expect(app.findingRow(1, 'f1').detail).toBe('Draft reply · a.ts:3')
  })

  it('undo after commenting keeps the draft', async () => {
    const { app } = await openApp({ reviewing: true })
    await reviewed(app, [checkToEnd()])
    await app.commentOnFinding(1, 'f1')

    await app.undoFinding(1, 'f1')

    expect(sectionOf(app.findings(1)[0]!)).toBe('to-check')
    expect(app.newComments(1, 'b.ts')).toHaveLength(1)
  })

  it('once the comment is on GitHub, the row says You commented', async () => {
    const { app } = await openApp({ reviewing: true })
    await reviewed(app, [checkToEnd()])
    await app.commentOnFinding(1, 'f1')
    const handoff = handoffOf(app.findings(1)[0]!)
    if (handoff?.kind !== 'comment') throw new Error('No comment was started')

    expect(await app.sendComment(handoff.draftKey)).toBe(true)

    expect(app.newComments(1, 'b.ts')).toEqual([])
    expect(app.findingHandoff(1, 'f1')).toBe('sent')
    expect(app.findingRow(1, 'f1').detail).toMatch(/^You commented/)
    expect(app.findingRow(1, 'f1').line).toBe('Agreed, and you commented. Later reviews tell you when it’s fixed.')
  })

  it('dismiss acts at once; the reason and note go to later reviews', async () => {
    const { app } = await openApp()
    await reviewed(app, [finding()])
    expect(app.findingSectionFolded(1, 'dismissed')).toBe(true)

    await app.dismissFinding(1, 'f1', 'wrong', 'reads the first page first')

    expect(sectionOf(app.findings(1)[0]!)).toBe('dismissed')
    expect(app.findingSectionFolded(1, 'dismissed')).toBe(false)

    await app.runReview(1, 't')

    expect(findingsJson(app, 1)).toMatchObject([
      { key: 'f1', decision: 'dismissed', reason: "it's wrong", note: 'reads the first page first' },
    ])
  })

  it("pressing a decision's key again undoes it; the finding stays selected", async () => {
    const { app } = await openApp({ reviewing: true })
    await reviewed(app, [finding()])
    await onFindings(app)
    expect(app.selectedFinding()).toBe('f1')

    await app.shortcut('agree')

    expect(sectionOf(app.findings(1)[0]!)).toBe('agreed')
    expect(app.selectedFinding()).toBe('f1')

    await app.shortcut('agree')

    expect(sectionOf(app.findings(1)[0]!)).toBe('to-check')

    await app.shortcut('markDone')

    expect(sectionOf(app.findings(1)[0]!)).toBe('dismissed')
    expect(app.selectedFinding()).toBe('f1')

    await app.shortcut('markDone')

    expect(sectionOf(app.findings(1)[0]!)).toBe('to-check')

    await app.shortcut('reply')

    expect(handoffOf(app.findings(1)[0]!)).toMatchObject({ kind: 'reply' })

    await app.shortcut('reply')

    expect(sectionOf(app.findings(1)[0]!)).toBe('to-check')
  })

  it('decision keys leave an addressed finding alone', async () => {
    const { app, pullRequest } = await openApp({ reviewing: true })
    await reviewed(app, [finding()])
    await pushTo(app, pullRequest, 'h2')
    await app.runReview(1, 't')
    const update = { key: 'f1', status: 'addressed', note: 'The new line fixes it.', regions: [fixLine] }
    await call(app, runIdOf(app, 1), 'update_finding', update)
    await onFindings(app)
    expect(app.selectedFinding()).toBe('f1')

    await app.shortcut('agree')
    await app.shortcut('markDone')
    await app.shortcut('reply')

    expect(app.findings(1)[0]!.decision).toBeNull()
    expect(app.newComments(1, 'a.ts')).toEqual([])
  })

  it('on your own PR, R R does nothing', async () => {
    const { app } = await openApp()
    await reviewed(app, [checkToEnd()])
    await onFindings(app)

    await app.shortcut('reply')

    expect(sectionOf(app.findings(1)[0]!)).toBe('to-check')
    expect(app.newComments(1, 'b.ts')).toEqual([])
  })

  it('continue in terminal on your own PR copies the command without Herdr', async () => {
    const { app, world, pullRequest } = await openApp({ herdr: false })
    checkedOutHere(app, pullRequest)
    await reviewed(app, [finding()])
    const { sessionId } = app.reviews(1)[0]!

    await app.continueFindingInTerminal(1, 'f1')

    expect(world.copied).toEqual([`cd '${OWN_FOLDER}' && a resume "${sessionId}"`])
    expect(world.agents.herdrTabs).toEqual([])
    expect(sectionOf(app.findings(1)[0]!)).toBe('agreed')
    expect(app.findingRow(1, 'f1').line).toBe('Agreed. Copied, paste in your terminal to continue the review there.')
  })

  it('continue in terminal on your own PR opens Herdr when it is installed', async () => {
    const { app, world, pullRequest } = await openApp()
    checkedOutHere(app, pullRequest)
    await reviewed(app, [finding()])
    const { sessionId } = app.reviews(1)[0]!

    await app.continueFindingInTerminal(1, 'f1')

    expect(world.agents.herdrTabs).toEqual([
      { name: 'Review · Thorough · #1', folder: OWN_FOLDER, command: `a resume "${sessionId}"` },
    ])
    expect(world.copied).toEqual([])
    expect(app.findingRow(1, 'f1').line).toBe('Agreed. Opened in Herdr.')
  })

  it('copy for agent on your own PR agrees and copies the finding with its code', async () => {
    const { app, world, pullRequest } = await openApp()
    checkedOutHere(app, pullRequest)
    await reviewed(app, [finding()])
    await onFindings(app)

    await app.shortcut('copyForAgent')

    const f1 = app.findings(1)[0]!
    expect(world.copied).toHaveLength(1)
    expect(world.copied[0]).toBe(
      findingForAgent(f1, pullRequest, () => ({ kind: 'diff', text: clipPatch(aAtH1.patch!, 'new', 3, 3)! })),
    )
    expect(world.copied[0]).toContain('```diff\n')
    expect(handoffOf(f1)).toEqual({ kind: 'copy' })
    expect(app.findingRow(1, 'f1').line).toBe('Agreed. Copied for your agent.')
  })

  it('copy agreed findings for agent', async () => {
    const { app, world } = await openApp()
    await reviewed(app, [finding(), checkFinding()])
    await app.agreeFinding(1, 'f1')
    await app.agreeFinding(1, 'f2')

    await app.copyAgreedFindings(1)

    const parts = world.copied[0]!.split('\n\n---\n\n')
    expect(parts).toHaveLength(2)
    expect(parts[0]).toMatch(/^Regression: The answer is off by one/)
    expect(parts[1]).toMatch(/^Bug: The check always passes/)
  })

  it("a copy that fails doesn't decide", async () => {
    const { app, world, pullRequest } = await openApp({ herdr: false })
    checkedOutHere(app, pullRequest)
    await reviewed(app, [finding()])
    world.copyError = new Error('The clipboard is busy')

    await app.continueFindingInTerminal(1, 'f1')
    await app.copyFindingForAgent(1, 'f1')

    expect(sectionOf(app.findings(1)[0]!)).toBe('to-check')
    expect(world.toasts.map(toast => toast.title)).toEqual(['The clipboard is busy', 'The clipboard is busy'])
  })

  it("on someone else's PR, C A copies without deciding", async () => {
    const { app, world } = await openApp({ reviewing: true })
    await reviewed(app, [finding()])
    await onFindings(app)

    await app.shortcut('copyForAgent')

    expect(world.copied).toHaveLength(1)
    expect(world.copied[0]).toMatch(/^Regression: The answer is off by one \(PR #1, found at h1\)/)
    expect(sectionOf(app.findings(1)[0]!)).toBe('to-check')
  })
})

describe('the agent tab', () => {
  it('the agent tab counts findings to check and unread questions, and spins while a review runs', async () => {
    const { app, first } = await openApp()
    await app.focus(false)
    await app.openPr(1)
    await reviewed(app, [finding(), checkFinding()])
    await app.askAgent(1, { threadKey: first.key }, 'Why this import?')
    const runId = runIdOf(app, app.world.agents.started.length - 1)
    await call(app, runId, 'answer', answerOnLine)
    await end(app, runId, 0)

    expect(app.agentTabCount()).toBe(3)
    expect(app.agentTabBusy()).toBe(false)

    await app.runReview(1, 't')

    expect(app.agentTabBusy()).toBe(true)
  })

  it('the tab remembers its segment', async () => {
    const { app, world } = await openApp()
    world.github.seed(snapshot(pr(2, { title: 'Other', author: me })))
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.openPr(1)
    await app.showTab('agent')

    await app.showAgentSegment('questions')
    await app.openPr(2)
    await app.showTab('agent')

    expect(app.agentSegment()).toBe('questions')

    await app.openPr(1)

    expect(app.agentSegment()).toBe('questions')
  })

  it('j and k step through findings in section order, skipping folded sections', async () => {
    const { app } = await openApp({ reviewing: true })
    await reviewed(app, [finding(), checkFinding()])
    await app.dismissFinding(1, 'f1', 'wrong', '')
    await onFindings(app)
    expect(app.selectedFinding()).toBe('f2')
    // Dismissing opened Dismissed, so it stayed in view.
    await app.toggleFindingSection(1, 'dismissed')

    await app.shortcut('nextThread')

    expect(app.selectedFinding()).toBe('f2')

    await app.toggleFindingSection(1, 'dismissed')
    await app.shortcut('nextThread')

    expect(app.selectedFinding()).toBe('f1')

    await app.shortcut('previousThread')

    expect(app.selectedFinding()).toBe('f2')
  })

  it('the clock runs on from when Run review was pressed', async () => {
    const { app, world } = await openApp()
    const release = world.agents.holdPrepare()
    await app.runReview(1, 't')
    const pressed = app.reviewing(1)!.since

    await app.passTime(5_000)
    release()
    await app.settle()

    expect(app.reviews(1)[0]!.startedAt).toBe(pressed)
    expect(app.reviewing(1)!.since).toBe(pressed)
  })
})

describe('breakdown', () => {
  const mapping: ReviewType = { ...thorough, id: 'm', name: 'Mapping', breakdown: true }
  const highLevel: ReviewType = {
    id: 'h',
    name: 'High level',
    agentId: 'a',
    instructions: 'Map it.',
    kinds: [],
    breakdown: true,
    checkBotComments: false,
  }

  /** A claim on `a.ts:3`, as p1, unless told otherwise. */
  const claim = (extra: Record<string, unknown> = {}) => ({
    id: 'p1',
    kind: 'claim',
    order: 1,
    title: 'Changes the answer',
    quote: 'Fix login',
    fit: 'matches',
    changes: [answerLine],
    ...extra,
  })

  /** openApp, with the review types that break down the PR too. */
  async function openWithMaps() {
    const opened = await openApp()
    await opened.app.defineReviewTypes([thorough, mapping, highLevel])
    return opened
  }

  const openTools = (app: App) => [...app.world.agents.open.values()][0]!.tools.map(tool => tool.name)

  it('a review that breaks down the PR is offered the map’s tools first', async () => {
    const { app, world } = await openWithMaps()
    await app.runReview(1, 'm')

    expect(openTools(app)).toEqual(['report_part', 'map_done', 'report_finding', 'check_thread', 'finish_review'])

    await end(app, runIdOf(app, 0), 0)
    await reviewed(app, [finding()])
    await app.runReview(1, 'h')

    expect(openTools(app)).toEqual(['report_part', 'map_done', 'finish_review'])
    expect(runFile(app, 2, 'findings.json')).toBeUndefined()
    expect(world.agents.started[2]!.stdin).not.toContain('findings.json')
  })

  it('findings wait for the map', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'm')
    const runId = runIdOf(app, 0)

    expect(await call(app, runId, 'report_finding', finding())).toEqual({
      text: 'Finish the map first: call map_done, then look for findings.',
      isError: true,
    })
    expect(await call(app, runId, 'finish_review', finish)).toEqual({
      text: 'Finish the map first: call map_done.',
      isError: true,
    })
    expect(await call(app, runId, 'map_done', {})).toEqual({
      text: 'Report the parts first, with report_part.',
      isError: true,
    })
    expect(app.findings(1)).toEqual([])
  })

  it('map_done names the lines no part covers, until a part does', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'm')
    const runId = runIdOf(app, 0)

    expect(await call(app, runId, 'report_part', claim())).toEqual({ text: 'Recorded p1.', isError: false })

    const unfinished = await call(app, runId, 'map_done', {})

    expect(unfinished.isError).toBe(false)
    expect(unfinished.text).toContain('- `b.ts:2`')

    const unmentioned = { id: 'p2', kind: 'unmentioned', title: 'Always passes the check', changes: [checkLine] }

    expect(await call(app, runId, 'report_part', unmentioned)).toEqual({ text: 'Recorded p2.', isError: false })
    expect(app.reviews(1)[0]!.mapped?.uncovered).toEqual([])
    expect(await call(app, runId, 'map_done', {})).toEqual({ text: 'The map is complete.', isError: false })
    expect(await call(app, runId, 'report_finding', finding())).toEqual({ text: 'Recorded as f1.', isError: false })
  })

  it('the same id replaces a part', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'm')
    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_part', claim())

    const reply = await call(app, runId, 'report_part', claim({ title: 'Answers 42' }))

    expect(reply).toEqual({ text: 'Replaced p1.', isError: false })
    expect(app.reviews(1)[0]!.parts.map(part => part.title)).toEqual(['Answers 42'])
  })

  it('a part’s checks reach the agent', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'm')
    const importLine = {
      path: 'a.ts',
      at: 'head',
      start: 1,
      end: 1,
      firstLine: 'import { x } from "x"',
      role: 'Import',
    }

    const reply = await call(app, runIdOf(app, 0), 'report_part', {
      id: 'p1',
      kind: 'unmentioned',
      title: 'Imports x',
      changes: [importLine],
    })

    expect(reply.isError).toBe(true)
    expect(reply.text).toContain('changes[0] has no changed lines')
    expect(app.reviews(1)[0]!.parts).toEqual([])
  })

  it('a review that ends before map_done keeps its parts', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'm')
    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_part', claim())

    await end(app, runId, 1)

    const [review] = app.reviews(1)
    expect(review).toMatchObject({ status: 'failed', mapped: null })
    expect(review!.parts.map(part => part.id)).toEqual(['p1'])
  })

  it('a map-only review’s notification names its parts', async () => {
    const { app, world } = await openWithMaps()
    await app.focus(false)
    await app.runReview(1, 'h')
    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_part', claim())
    await call(app, runId, 'report_part', { id: 'p2', kind: 'unmentioned', title: 'Passes', changes: [checkLine] })
    await call(app, runId, 'map_done', {})

    await call(app, runId, 'finish_review', finish)
    await end(app, runId, 0)

    expect(world.notifications.map(({ title }) => title)).toContain('Review done · 2 parts')
  })

  it('Findings shows no review after a map-only one, though it shows it going', async () => {
    const { app } = await openWithMaps()
    await app.openPr(1)
    await app.showTab('agent')
    await app.runReview(1, 'h')
    const runId = runIdOf(app, 0)

    expect(await app.findingsShowNoReview()).toBe(false)

    await call(app, runId, 'report_part', claim())
    await call(app, runId, 'report_part', { id: 'p2', kind: 'unmentioned', title: 'Passes', changes: [checkLine] })
    await call(app, runId, 'map_done', {})
    await call(app, runId, 'finish_review', { summary: 'It changes the answer.', notCovered: 'the tests' })
    await end(app, runId, 0)

    expect(await app.findingsShowNoReview()).toBe(true)
  })

  it('before map_done, update_finding and check_thread are not held back', async () => {
    const { app, bot } = await openWithMaps()
    await reviewed(app, [finding()])
    await app.runReview(1, 'm')
    const runId = runIdOf(app, 1)

    const updated = await call(app, runId, 'update_finding', {
      key: 'f1',
      status: 'addressed',
      note: 'The new line fixes it.',
      regions: [answerLine],
    })
    const checked = await call(app, runId, 'check_thread', {
      thread: bot.key,
      verdict: 'doesnt_hold',
      reason: 'Callers pass 42 already.',
      regions: [answerLine],
    })

    expect(updated).toEqual({ text: 'Updated f1.', isError: false })
    expect(checked).toEqual({ text: 'Verdict recorded.', isError: false })
    expect(app.reviews(1)[1]!.mapped).toBeNull()
  })

  it('a findings review after a map-only one diffs since the last findings review', async () => {
    const { app, world, pullRequest } = await openWithMaps()
    await reviewed(app, [finding()])
    await pushTo(app, pullRequest, 'h2')
    await app.runReview(1, 'h')
    await end(app, runIdOf(app, 1), 0)

    await reviewed(app)

    expect(runFile(app, 1, 'since.txt')).toBeUndefined()
    expect(runFile(app, 2, 'since.txt')).toContain('+const pushed = true')
    expect(world.agents.started[2]!.stdin).toContain('since.txt is what changed since the last review, at h1.')
  })

  /** A mechanical edit on `b.ts:2`, as p2. */
  const mechanical = { id: 'p2', kind: 'mechanical', mechanical: 'other', title: 'Fixes a typo', changes: [checkLine] }

  async function onBreakdown(app: App) {
    await app.openPr(1)
    await app.showTab('agent')
    await app.showAgentSegment('breakdown')
  }

  it('Breakdown shows the newest map', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'm')
    const mapRun = runIdOf(app, 0)
    await call(app, mapRun, 'report_part', claim())
    await call(app, mapRun, 'report_part', { id: 'p2', kind: 'unmentioned', title: 'Passes', changes: [checkLine] })
    await call(app, mapRun, 'map_done', {})
    await call(app, mapRun, 'finish_review', finish)
    await end(app, mapRun, 0)

    await reviewed(app)

    expect(app.shownParts(1)).toEqual(['p1', 'p2'])

    await app.runReview(1, 'm')
    await call(app, runIdOf(app, 2), 'report_part', claim({ id: 'p3' }))

    expect(app.shownParts(1)).toEqual(['p3'])
  })

  it('Mechanical and Tests start folded, and j and k skip them', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'h')
    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_part', claim())
    await call(app, runId, 'report_part', mechanical)
    await onBreakdown(app)

    expect(app.shownParts(1)).toEqual(['p1'])
    expect(app.partGroupFolded(1, 'mechanical')).toBe(true)
    expect(app.selectedPart()).toBe('p1')

    await app.shortcut('nextThread')

    expect(app.selectedPart()).toBe('p1')

    await app.togglePartGroup(1, 'mechanical')

    expect(app.shownParts(1)).toEqual(['p1', 'p2'])

    await app.shortcut('nextThread')

    expect(app.selectedPart()).toBe('p2')
  })

  it('the selection stays with its map: another map opens on its first part', async () => {
    const { app, world } = await openWithMaps()
    world.github.seed(snapshot(pr(2, { title: 'Other', author: me })))
    await app.passTime(FOCUSED_INTERVAL_MS)
    const unmentioned = { id: 'p2', kind: 'unmentioned', title: 'Passes', changes: [checkLine] }
    await app.runReview(1, 'm')
    await call(app, runIdOf(app, 0), 'report_part', claim())
    await call(app, runIdOf(app, 0), 'report_part', unmentioned)
    await app.runReview(2, 'm')
    await call(app, runIdOf(app, 1), 'report_part', claim())
    await call(app, runIdOf(app, 1), 'report_part', { ...unmentioned, changes: [fixLine] })
    await onBreakdown(app)
    await app.shortcut('nextThread')
    expect(app.selectedPart()).toBe('p2')

    await app.openPr(2)

    expect(app.selectedPart()).toBe('p1')

    await app.shortcut('nextThread')
    expect(app.selectedPart()).toBe('p2')
    await end(app, runIdOf(app, 1), 0)
    await app.runReview(2, 'm')
    await call(app, runIdOf(app, 2), 'report_part', claim())
    await call(app, runIdOf(app, 2), 'report_part', { ...unmentioned, changes: [fixLine] })

    expect(app.selectedPart()).toBe('p1')
  })

  it('a part lists the findings found on its lines', async () => {
    const { app } = await openWithMaps()
    await app.runReview(1, 'm')
    const runId = runIdOf(app, 0)
    await call(app, runId, 'report_part', claim())
    await call(app, runId, 'map_done', {})
    await call(app, runId, 'report_finding', finding())

    await app.openPr(1)

    expect(app.partFindings(1, 'p1')).toEqual(['f1'])
  })

  it('asking about a part puts the part in the prompt', async () => {
    const { app, world } = await openWithMaps()
    await app.runReview(1, 'm')
    const mapRun = runIdOf(app, 0)
    await call(app, mapRun, 'report_part', claim())
    await call(app, mapRun, 'map_done', {})
    await call(app, mapRun, 'finish_review', finish)
    await end(app, mapRun, 0)

    const id = await app.askAgent(1, { partId: 'p1' }, 'Why 42?')
    const askRun = runIdOf(app, 1)

    expect(world.agents.started[1]!.stdin).toContain('Part: Changes the answer (PR #1, mapped at h1)')
    expect(JSON.parse(world.agents.runDirs.get(askRun)?.['question.json'] ?? 'null')).toEqual({
      kind: 'part',
      id: 'p1',
      title: 'Changes the answer',
    })

    await call(app, askRun, 'answer', answerOnLine)
    await end(app, askRun, 0)
    const again = await app.askAgent(1, { partId: 'p1' }, 'And if it is 41?')

    expect(again).toBe(id)
    expect(app.questions(1)).toHaveLength(1)
    expect(app.questions(1)[0]!.turns.map(turn => turn.question)).toEqual(['Why 42?', 'And if it is 41?'])
  })

  /** A Mapping review of PR 1 with p1, done, and Agent › <segment> showing the PR. */
  async function mappedAndShowing(app: App, segment: AgentSegment) {
    await app.focus(true)
    await app.openPr(1)
    await app.runReview(1, 'm')
    const mapRun = runIdOf(app, 0)
    await call(app, mapRun, 'report_part', claim())
    await call(app, mapRun, 'map_done', {})
    await call(app, mapRun, 'finish_review', finish)
    await end(app, mapRun, 0)
    await app.showTab('agent')
    await app.showAgentSegment(segment)
  }

  /** Asks about p1, and the agent answers. Gives the conversation. */
  async function answeredOnPart(app: App) {
    const id = await app.askAgent(1, { partId: 'p1' }, 'Why 42?')
    const runId = runIdOf(app, app.world.agents.started.length - 1)
    await call(app, runId, 'answer', answerOnLine)
    await end(app, runId, 0)
    return app.questions(1).find(conversation => conversation.id === id)!
  }

  it('an answer on the part Breakdown shows is read at once and doesn’t notify', async () => {
    const { app, world } = await openWithMaps()
    await mappedAndShowing(app, 'breakdown')
    expect(app.selectedPart()).toBe('p1')

    const asked = await answeredOnPart(app)

    expect(asked.readAt).not.toBeNull()
    expect(world.notifications.map(({ title }) => title)).not.toContainEqual(expect.stringContaining('answered'))
  })

  it('an answer on a part stays unread while Findings shows', async () => {
    const { app } = await openWithMaps()
    await mappedAndShowing(app, 'findings')

    const asked = await answeredOnPart(app)

    expect(asked.readAt).toBeNull()
  })

  it('a map-only review’s notification opens Breakdown, even with a newer review going', async () => {
    const { app, world } = await openWithMaps()
    await app.focus(false)
    await app.runReview(1, 'h')
    const mapRun = runIdOf(app, 0)
    await call(app, mapRun, 'report_part', claim())
    await call(app, mapRun, 'map_done', {})
    await call(app, mapRun, 'finish_review', finish)
    await end(app, mapRun, 0)
    await app.runReview(1, 't')

    await app.clickNotification(0)

    expect(app.agentSegment()).toBe('breakdown')

    await app.focus(true)

    // Breakdown counts as watching the review, so it's read, and the next one's news needs the viewer elsewhere.
    expect(app.reviews(1)[0]!.readAt).not.toBeNull()
    await app.showTab('conversation')
    const thoroughRun = runIdOf(app, 1)
    await call(app, thoroughRun, 'finish_review', finish)
    await end(app, thoroughRun, 0)
    expect(world.notifications).toHaveLength(2)

    await app.clickNotification(1)

    expect(app.agentSegment()).toBe('findings')
  })
})
