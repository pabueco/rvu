import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

/** The viewer's PR, where Anna wrote last in a thread, so it waits for the viewer in the inbox. */
async function worldWithThreadInInbox() {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login', author: me })
  const thread = codeThread(pullRequest, 'T1')
  world.github.seed(
    snapshot(pullRequest, {
      threads: [thread],
      events: [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z')],
    }),
  )
  await addRepoToDb(world, 'o/r')
  return { world, pullRequest, thread }
}

const inboxKeys = (app: { inbox(): { threadKey: string }[] }) => app.inbox().map(row => row.threadKey)

describe('resolving', () => {
  it('resolving a thread takes it out of the inbox and tells GitHub', async () => {
    const { world, thread } = await worldWithThreadInInbox()
    const app = await boot(world)
    expect(inboxKeys(app)).toEqual([thread.key])

    expect(await app.resolve(thread.key, true)).toBeNull()

    expect(inboxKeys(app)).toEqual([])
    expect(world.github.writes).toEqual([{ method: 'setThreadResolved', args: [thread.remoteId, true] }])
  })

  it('a failed resolve keeps the thread and says why', async () => {
    const { world, thread } = await worldWithThreadInInbox()
    const app = await boot(world)
    world.github.failNext('setThreadResolved', new Error('GitHub is down'))

    // The workspace throws. The screens turn that into a toast, which scenarios don't render.
    expect(await app.resolve(thread.key, true)).toContain('GitHub is down')

    expect(inboxKeys(app)).toEqual([thread.key])
    expect(world.github.writes).toEqual([])
  })
})

describe('done, read and unread', () => {
  it('marking done hides it until someone writes again', async () => {
    const { world, pullRequest, thread } = await worldWithThreadInInbox()
    const app = await boot(world)

    await app.markDone(thread.key)
    expect(inboxKeys(app)).toEqual([])
    expect(app.waiting()).toEqual([])

    world.github.updatePullRequest(pullRequest.key, { updatedAt: '2026-01-01T00:00:10Z' }, [
      comment(thread.key, pullRequest.key, anna, '2026-01-01T00:00:10Z'),
    ])
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(inboxKeys(app)).toEqual([thread.key])
  })

  it('mark unread brings it back as unread', async () => {
    const { world, thread } = await worldWithThreadInInbox()
    const app = await boot(world)

    await app.markRead(thread.key)
    expect(app.isUnread(thread.key)).toBe(false)

    await app.markUnread(thread.key)
    expect(app.isUnread(thread.key)).toBe(true)
    expect(inboxKeys(app)).toEqual([thread.key])
  })

  it('read state survives a restart', async () => {
    const { world, thread } = await worldWithThreadInInbox()
    const app = await boot(world)
    await app.markRead(thread.key)
    expect(app.isUnread(thread.key)).toBe(false)

    const restarted = await app.restart()
    expect(restarted.isUnread(thread.key)).toBe(false)

    await restarted.markUnread(thread.key)
    expect(restarted.isUnread(thread.key)).toBe(true)

    const again = await restarted.restart()
    expect(again.isUnread(thread.key)).toBe(true)
  })
})

describe('overrides', () => {
  it('clearing an override returns it to its derived folder', async () => {
    const { world, thread } = await worldWithThreadInInbox()
    const app = await boot(world)
    await app.markDone(thread.key)
    expect(inboxKeys(app)).toEqual([])

    await app.clearOverride(thread.key)

    expect(inboxKeys(app)).toEqual([thread.key])
  })

  it('overrides survive a restart', async () => {
    const { world, thread } = await worldWithThreadInInbox()
    const app = await boot(world)
    await app.markDone(thread.key)

    const restarted = await app.restart()

    expect(inboxKeys(restarted)).toEqual([])

    await restarted.clearOverride(thread.key)
    expect(inboxKeys(restarted)).toEqual([thread.key])
  })
})
