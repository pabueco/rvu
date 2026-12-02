import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { HostError } from '@core/sync/interfaces'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

/** Two of the viewer's PRs with open threads Anna wrote in: A and B on PR 1, C on PR 2. */
async function worldWithThreads() {
  const world = createWorld()
  const first = pr(1, { title: 'Fix login', author: me })
  const second = pr(2, { title: 'Fix logout', author: me })
  const a = codeThread(first, 'A')
  const b = codeThread(first, 'B')
  const c = codeThread(second, 'C')
  world.github.seed(
    snapshot(first, {
      threads: [a, b],
      events: [
        comment(a.key, first.key, anna, '2025-12-31T10:00:00Z', 'Why?'),
        comment(b.key, first.key, anna, '2025-12-31T10:01:00Z', 'And this?'),
      ],
    }),
  )
  world.github.seed(
    snapshot(second, { threads: [c], events: [comment(c.key, second.key, anna, '2025-12-31T10:02:00Z', 'Hm?')] }),
  )
  await addRepoToDb(world, 'o/r')
  return { world, first, a, b, c }
}

describe('resolving', () => {
  it('a resolve shows at once, before GitHub answers', async () => {
    const { world, a } = await worldWithThreads()
    const app = await boot(world)
    const release = world.github.holdNext('setThreadResolved')

    await app.resolve(a.key, true)
    expect(app.isResolved(a.key)).toBe(true)

    release()
    await app.settle()
    expect(app.isResolved(a.key)).toBe(true)
  })

  it('a failed resolve puts the thread back and Retry resolves it', async () => {
    const { world, a } = await worldWithThreads()
    const app = await boot(world)
    world.github.failNext('setThreadResolved', new HostError('server', 'boom'))

    await app.resolve(a.key, true)
    await app.settle()

    expect(app.isResolved(a.key)).toBe(false)
    expect(world.toasts).toHaveLength(1)
    expect(world.toasts[0]!.title).toContain('boom')
    expect(world.toasts[0]!.duration).toBe(0)
    expect(world.toasts[0]!.actions?.map(action => action.label)).toContain('Retry')

    await app.chooseOnToast('Retry')
    await app.settle()

    expect(world.github.writes).toEqual([{ method: 'setThreadResolved', args: [a.remoteId, true] }])
    expect(app.isResolved(a.key)).toBe(true)
  })

  it('a failure shows as soon as GitHub turns the call down, before the PR is read again', async () => {
    const { world, a } = await worldWithThreads()
    const app = await boot(world)
    world.github.failNext('setThreadResolved', new HostError('server', 'boom'))
    const releaseRead = world.github.holdNext('fetchPulls')

    await app.resolve(a.key, true)

    expect(app.isResolved(a.key)).toBe(false)
    expect(world.toasts.map(toast => toast.title)).toEqual([expect.stringContaining('boom')])

    releaseRead()
    await app.settle()
    expect(world.toasts).toHaveLength(1)
  })

  it('a sync that lands mid-send doesn’t flip it back', async () => {
    const { world, first, a } = await worldWithThreads()
    const app = await boot(world)
    world.github.holdNext('setThreadResolved')

    await app.resolve(a.key, true)
    // So the sync reads the PR again, with the thread still open on GitHub.
    world.github.updatePullRequest(first.key, { updatedAt: '2026-01-01T00:00:10Z' })
    const readsBefore = world.github.calls('fetchPulls')
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.github.calls('fetchPulls')).toBeGreaterThan(readsBefore)
    expect(app.isResolved(a.key)).toBe(true)
  })
})

describe('the order calls go out in', () => {
  it('calls go out one at a time', async () => {
    const { world, a, c } = await worldWithThreads()
    const app = await boot(world)
    const release = world.github.holdNext('setThreadResolved')

    await app.resolve(a.key, true)
    await app.resolve(c.key, true)
    expect(world.github.calls('setThreadResolved')).toBe(1)

    release()
    await app.settle()
    expect(world.github.calls('setThreadResolved')).toBe(2)
  })

  it('a change on a PR waits for the one before it to be read again', async () => {
    const { world, a, b } = await worldWithThreads()
    const app = await boot(world)
    const releaseRead = world.github.holdNext('fetchPulls')

    await app.resolve(a.key, true)
    expect(world.github.calls('setThreadResolved')).toBe(1)
    await app.resolve(b.key, true)
    expect(world.github.calls('setThreadResolved')).toBe(1)

    releaseRead()
    await app.settle()
    expect(world.github.calls('setThreadResolved')).toBe(2)
  })

  it('a change on another PR doesn’t wait for that re-read', async () => {
    const { world, a, c } = await worldWithThreads()
    const app = await boot(world)
    const releaseRead = world.github.holdNext('fetchPulls')

    await app.resolve(a.key, true)
    await app.resolve(c.key, true)
    expect(world.github.calls('setThreadResolved')).toBe(2)

    releaseRead()
    await app.settle()
  })
})

describe('batches', () => {
  it('a failure inside a batch gets no toast of its own', async () => {
    const { world, first, a, b } = await worldWithThreads()
    const app = await boot(world)
    await app.markDone(a.key)
    await app.markDone(b.key)
    await app.openPr(first.number)
    world.github.failNext('setThreadResolved', new HostError('server', 'boom'))

    await app.resolveAll('done')

    expect(world.toasts.map(toast => toast.title)).toEqual(['Couldn’t resolve 1 thread: boom'])
  })
})
