import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, draft, finishedRun, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addDraftToDb, addRepoToDb, addRunsToDb, createWorld } from './harness/world'

/** Three PRs of the viewer's, each with a thread Anna wrote last in, so all three are in the inbox. */
async function worldWithThreeInThreads() {
  const world = createWorld()
  const threads = [1, 2, 3].map(number => {
    const pullRequest = pr(number, { title: `PR ${number}`, author: me })
    const thread = codeThread(pullRequest, `T${number}`)
    const at = `2025-12-31T1${number}:00:00Z`
    world.github.seed(
      snapshot(pullRequest, { threads: [thread], events: [comment(thread.key, pullRequest.key, anna, at)] }),
    )
    return thread
  })
  await addRepoToDb(world, 'o/r')
  return { world, threads }
}

describe('next and previous thread', () => {
  it('step through the folder in its order and stop at the ends', async () => {
    const { world } = await worldWithThreeInThreads()
    const app = await boot(world)
    await app.select('inbox')
    const [first, second, third] = app.inbox().map(row => row.threadKey)

    await app.stepThread('previous')
    expect(app.place().threadKey).toBe(first)
    await app.stepThread('next')
    expect(app.place().threadKey).toBe(second)
    await app.stepThread('next')
    expect(app.place().threadKey).toBe(third)
    await app.stepThread('next')
    expect(app.place().threadKey).toBe(third)
    await app.stepThread('previous')
    expect(app.place().threadKey).toBe(second)
  })

  it('the next thread needing you comes from the inbox when this folder has none', async () => {
    const { world } = await worldWithThreeInThreads()
    const quiet = pr(4, { title: 'PR 4', author: me })
    const quietThread = codeThread(quiet, 'T4')
    world.github.seed(
      snapshot(quiet, {
        threads: [quietThread],
        events: [comment(quietThread.key, quiet.key, me, '2025-12-31T09:00:00Z')],
      }),
    )
    const app = await boot(world)
    await app.select('waiting')
    await app.openThread(quietThread.key)

    await app.nextNeedingYou()

    expect(app.place()).toEqual({ kind: 'folder', id: 'inbox', threadKey: app.inbox()[0]!.threadKey })
  })
})

describe('settling the open thread', () => {
  it('marking it done goes on to the next thread', async () => {
    const { world } = await worldWithThreeInThreads()
    const app = await boot(world)
    await app.select('inbox')
    const [first, second] = app.inbox().map(row => row.threadKey)
    await app.openThread(first!)

    await app.markDone(first!)

    expect(app.place().threadKey).toBe(second)
  })

  it('resolving it goes on to the next thread', async () => {
    const { world } = await worldWithThreeInThreads()
    const app = await boot(world)
    await app.select('inbox')
    const [first, second] = app.inbox().map(row => row.threadKey)
    await app.openThread(first!)

    await app.resolve(first!, true)

    expect(app.place().threadKey).toBe(second)
  })

  it('a failed resolve still goes on, and the thread comes back', async () => {
    const { world } = await worldWithThreeInThreads()
    const app = await boot(world)
    await app.select('inbox')
    const [first, second] = app.inbox().map(row => row.threadKey)
    await app.openThread(first!)
    world.github.failNext('setThreadResolved', new Error('GitHub is down'))

    await app.resolve(first!, true)

    expect(app.place().threadKey).toBe(second)
    expect(app.isResolved(first!)).toBe(false)
    expect(world.toasts.map(toast => toast.title)).toEqual(['Couldn’t resolve the thread: GitHub is down'])
  })

  it('settling a thread that isn’t open leaves the open one', async () => {
    const { world } = await worldWithThreeInThreads()
    const app = await boot(world)
    await app.select('inbox')
    const [first, second] = app.inbox().map(row => row.threadKey)
    await app.openThread(first!)

    await app.markDone(second!)

    expect(app.place().threadKey).toBe(first)
  })
})

describe('the Drafts folder', () => {
  it('steps through the threads that have drafts', async () => {
    const { world, threads } = await worldWithThreeInThreads()
    await addDraftToDb(world, draft(threads[0]!.key, threads[0]!.prKey, { body: 'One' }))
    await addDraftToDb(world, draft(threads[2]!.key, threads[2]!.prKey, { body: 'Three' }))
    const app = await boot(world)
    await app.select('drafts')
    const [first, second] = app.draftsFolder()

    await app.stepDraft('next')
    expect(app.place().threadKey).toBe(first)
    await app.stepDraft('next')
    expect(app.place().threadKey).toBe(second)
    await app.stepDraft('next')
    expect(app.place().threadKey).toBe(second)
    await app.stepDraft('previous')
    expect(app.place().threadKey).toBe(first)
  })
})

describe('the Actions folder', () => {
  it('steps through runs, and jumps to the next unread one', async () => {
    const { world } = await worldWithThreeInThreads()
    await addRunsToDb(world, [
      finishedRun('r1', '2025-12-31T10:00:00Z'),
      finishedRun('r2', '2025-12-31T11:00:00Z', { readAt: null }),
      finishedRun('r3', '2025-12-31T12:00:00Z'),
    ])
    const app = await boot(world)
    await app.select('actions')
    const [first, second, third] = app.runs().map(run => run.id)

    await app.stepRun('next')
    expect(app.openRun()).toBe(first)
    await app.stepRun('next')
    expect(app.openRun()).toBe(second)
    await app.stepRun('next')
    expect(app.openRun()).toBe(third)
    await app.stepRun('next')
    expect(app.openRun()).toBe(third)
    await app.stepRun('previous')
    expect(app.openRun()).toBe(second)

    await app.stepRun('previous')
    await app.nextUnreadRun()
    expect(app.openRun()).toBe('r2')
  })
})
