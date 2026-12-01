import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld, type World } from './harness/world'

/** The viewer's own PR, where Anna wrote last in a code thread. */
function seedFixLogin(world: World) {
  const pullRequest = pr(1, { title: 'Fix login', author: me })
  const thread = codeThread(pullRequest, 'T1')
  world.github.seed(
    snapshot(pullRequest, {
      threads: [thread],
      events: [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z')],
    }),
  )
  return thread
}

describe('inbox', () => {
  it('shows a thread where someone else wrote last in the inbox', async () => {
    const world = createWorld()
    const thread = seedFixLogin(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    expect(app.phase()).toBe('ready')
    expect(app.inbox()).toEqual([{ threadKey: thread.key, title: 'Fix login' }])
  })

  it('a restart keeps the repos it had', async () => {
    const world = createWorld()
    const thread = seedFixLogin(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    const restarted = await app.restart()
    expect(restarted.phase()).toBe('ready')
    expect(restarted.inbox()).toEqual([{ threadKey: thread.key, title: 'Fix login' }])
  })
})

// Each `it` reads its own world, so the order they run in can't matter.
describe('scenarios do not share state', () => {
  it('one that seeds sees its thread', async () => {
    const world = createWorld()
    const thread = seedFixLogin(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    expect(app.inbox()).toEqual([{ threadKey: thread.key, title: 'Fix login' }])
  })

  it('one that does not sees an empty inbox', async () => {
    const app = await boot()
    expect(app.phase()).toBe('ready')
    expect(app.inbox()).toEqual([])
  })
})
