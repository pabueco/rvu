import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { boot, NOTIFY_DEBOUNCE_MS, type App } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

/** The viewer's PR with a thread they wrote last in, so nothing needs them until Anna writes. */
async function worldWithQuietThread() {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login', author: me })
  const thread = codeThread(pullRequest, 'T1')
  world.github.seed(
    snapshot(pullRequest, {
      threads: [thread],
      events: [comment(thread.key, pullRequest.key, me, '2025-12-31T10:00:00Z')],
    }),
  )
  await addRepoToDb(world, 'o/r')
  return { world, pullRequest, thread }
}

/** Anna writes in the thread, and the next sync brings it. */
async function annaWrites(app: App, prKey: string, threadKey: string, at: string) {
  // Once the repo's first sync has been looked at, what it held is old news.
  await app.passTime(NOTIFY_DEBOUNCE_MS)
  app.world.github.updatePullRequest(prKey, { updatedAt: at }, [comment(threadKey, prKey, anna, at, 'Why?')])
  await app.passTime(FOCUSED_INTERVAL_MS)
}

describe('a new message needing you', () => {
  it('notifies once, and not again after a restart', async () => {
    const { world, pullRequest, thread } = await worldWithQuietThread()
    let app = await boot(world)
    expect(world.notifications).toEqual([])

    await annaWrites(app, pullRequest.key, thread.key, '2026-01-01T00:00:10Z')
    expect(world.notifications).toMatchObject([{ title: '#1 · a.ts:1', body: '@anna: Why?' }])

    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(world.notifications).toHaveLength(1)

    app = await app.restart()
    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(app.inbox()).toHaveLength(1)
    expect(world.notifications).toHaveLength(1)
  })

  it("what was already waiting when a repo first synced is old news and doesn't notify", async () => {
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
    const app = await boot(world)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.inbox()).toHaveLength(1)
    expect(world.notifications).toEqual([])
  })

  // Pins today's behavior: the window's focus and the open thread aren't consulted.
  it('notifies even while the window is focused on that thread', async () => {
    const { world, pullRequest, thread } = await worldWithQuietThread()
    const app = await boot(world)
    await app.openThread(thread.key)
    await app.focus(true)

    await annaWrites(app, pullRequest.key, thread.key, '2026-01-01T00:00:10Z')

    expect(world.notifications).toHaveLength(1)
  })
})

describe('clicking a notification', () => {
  it('opens its thread in the inbox', async () => {
    const { world, pullRequest, thread } = await worldWithQuietThread()
    const app = await boot(world)
    await annaWrites(app, pullRequest.key, thread.key, '2026-01-01T00:00:10Z')
    await app.select('waiting')
    expect(app.place()).toEqual({ kind: 'folder', id: 'waiting', threadKey: null })

    await app.clickNotification(0)

    expect(app.place()).toEqual({ kind: 'folder', id: 'inbox', threadKey: thread.key })
  })
})

describe('turning kinds of notification off', () => {
  it("a turned-off kind doesn't notify, and turning it on again doesn't bring the old news back", async () => {
    const { world, pullRequest, thread } = await worldWithQuietThread()
    const app = await boot(world)
    await app.changeNotifications({ threads: false })

    await annaWrites(app, pullRequest.key, thread.key, '2026-01-01T00:00:10Z')
    expect(app.inbox()).toHaveLength(1)
    expect(world.notifications).toEqual([])

    await app.changeNotifications({ threads: true })
    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(world.notifications).toEqual([])
  })

  it('the choice is kept across a restart', async () => {
    const { world, pullRequest, thread } = await worldWithQuietThread()
    let app = await boot(world)
    await app.changeNotifications({ threads: false })
    app = await app.restart()

    await annaWrites(app, pullRequest.key, thread.key, '2026-01-01T00:00:10Z')

    expect(app.inbox()).toHaveLength(1)
    expect(world.notifications).toEqual([])
  })
})
