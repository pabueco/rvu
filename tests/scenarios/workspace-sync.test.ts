import { FOCUSED_INTERVAL_MS, nextDelayMs, UNFOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { HostError } from '@core/sync/interfaces'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { boot, CLOSED_RETENTION_MS, REFOCUS_SYNC_AFTER_MS } from './harness/driver'
import { addRepoToDb, addSnapshotToDb, createWorld } from './harness/world'

/** The viewer's own PR with a thread they wrote last in, so it isn't in the inbox yet. */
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

const delayAfter = (consecutiveFailures: number) =>
  nextDelayMs({ focused: true, consecutiveFailures, lastError: null, budget: null, now: Date.now() })

describe('startup', () => {
  it('an auth error ends in auth_failed', async () => {
    const world = createWorld()
    world.github.failNext('viewer', new HostError('auth', 'bad'))
    const app = await boot(world)
    expect(app.phase()).toBe('auth_failed')
    expect(app.failure()).toBe('bad')
  })

  it('any other error ends in failed and shows why', async () => {
    const world = createWorld()
    world.github.failNext('viewer', new Error('boom'))
    const app = await boot(world)
    expect(app.phase()).toBe('failed')
    expect(app.failure()).toContain('boom')
  })

  it('closed PRs older than the retention are pruned at startup', async () => {
    const world = createWorld()
    const closed = (number: number, agoMs: number) =>
      snapshot(pr(number, { status: 'closed', updatedAt: new Date(Date.now() - agoMs).toISOString() }))
    await addSnapshotToDb(world, closed(1, CLOSED_RETENTION_MS + 60_000))
    await addSnapshotToDb(world, closed(2, CLOSED_RETENTION_MS - 60_000))
    await boot(world)
    const stored = await world.db.select('SELECT pr_key FROM pr_snapshot')
    expect(stored.map(row => row.pr_key)).toEqual(['o/r#2'])
  })
})

describe('the sync loop', () => {
  it('a new comment shows after the next sync tick', async () => {
    const { world, pullRequest, thread } = await worldWithQuietThread()
    const app = await boot(world)
    expect(app.inbox()).toEqual([])

    world.github.updatePullRequest(pullRequest.key, { updatedAt: '2026-01-01T00:00:10Z' }, [
      comment(thread.key, pullRequest.key, anna, '2026-01-01T00:00:10Z'),
    ])
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.inbox()).toEqual([{ threadKey: thread.key, title: 'Fix login' }])
  })

  it('an unchanged index fetches no detail', async () => {
    const { world } = await worldWithQuietThread()
    const app = await boot(world)
    const fetchedAtStart = world.github.calls('fetchPulls')
    const listedAtStart = world.github.calls('listOpenPulls')

    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.github.calls('listOpenPulls')).toBeGreaterThan(listedAtStart)
    expect(world.github.calls('fetchPulls')).toBe(fetchedAtStart)
  })

  it('a failing sync backs off', async () => {
    const { world } = await worldWithQuietThread()
    world.github.failNext('listOpenPulls', new HostError('network', 'offline'))
    world.github.failNext('listOpenPulls', new HostError('network', 'offline'))
    const app = await boot(world)
    const syncs = () => world.github.calls('listOpenPulls')
    expect(syncs()).toBe(1)
    expect(app.syncState('o/r').error).toContain('offline')

    const firstRetry = delayAfter(1)
    await app.passTime(firstRetry - 1)
    expect(syncs()).toBe(1)
    await app.passTime(1)
    expect(syncs()).toBe(2)

    const secondRetry = delayAfter(2)
    expect(secondRetry).toBeGreaterThan(firstRetry)
    await app.passTime(secondRetry - 1)
    expect(syncs()).toBe(2)
    await app.passTime(1)
    expect(syncs()).toBe(3)
    expect(app.syncState('o/r').error).toBeNull()
  })

  it('blurred, it syncs at the unfocused interval; refocusing after a while syncs at once', async () => {
    const { world } = await worldWithQuietThread()
    const app = await boot(world)
    const syncs = () => world.github.calls('listOpenPulls')

    await app.focus(false)
    // The tick that was already waiting still comes at the focused interval.
    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(syncs()).toBe(2)
    await app.passTime(UNFOCUSED_INTERVAL_MS - 1)
    expect(syncs()).toBe(2)
    await app.passTime(1)
    expect(syncs()).toBe(3)

    await app.passTime(REFOCUS_SYNC_AFTER_MS - 1)
    await app.focus(true)
    expect(syncs()).toBe(3)
    // Syncs only once it's more than that long.
    await app.passTime(2)
    await app.focus(false)
    await app.focus(true)
    expect(syncs()).toBe(4)
  })
})
