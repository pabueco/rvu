import { describe, expect, it } from 'vitest'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { openCommentedApp } from './harness/commentedPr'
import { boot } from './harness/driver'
import { addRepoToDb, addSettingToDb, createWorld, type World } from './harness/world'

/**
 * Two PRs of the viewer's. Anna wrote last in the first one's thread, so it needs the viewer and
 * opens with its PR. The viewer wrote last in the second one's, so it only opens when asked.
 */
function seedTwoPrs(world: World) {
  const first = pr(1, { title: 'Fix login', author: me })
  const second = pr(2, { title: 'Add logout', author: me })
  const firstThread = codeThread(first, 'T1')
  const secondThread = codeThread(second, 'T2')
  world.github.seed(
    snapshot(first, {
      threads: [firstThread],
      events: [comment(firstThread.key, first.key, anna, '2025-12-31T10:00:00Z')],
    }),
    snapshot(second, {
      threads: [secondThread],
      events: [comment(secondThread.key, second.key, me, '2025-12-31T10:00:00Z')],
    }),
  )
  return { firstThread, secondThread }
}

/** The head PR 1 was last seen at, read from the running app's own state. */
async function lastSeenOfFirst() {
  const { seenHeads } = await import('~/composables/workspace/state')
  return seenHeads.value['o/r#1']?.last.head ?? null
}

describe('adding a repo', () => {
  it.each(['o/r', 'https://github.com/o/r', 'https://github.com/o/r.git', 'o/r/'])(
    'accepts owner/name and github URLs: %s',
    async input => {
      const world = createWorld()
      seedTwoPrs(world)
      const app = await boot(world)
      expect(await app.addRepo(input)).toBeNull()
      expect(app.repos()).toEqual(['o/r'])
    },
  )

  it.each(['', 'just-a-name', 'a/b/c', 'https://example.com/o/r'])('rejects other input: %j', async input => {
    const app = await boot()
    expect(await app.addRepo(input)).toBe('Enter a repo as owner/name.')
    expect(app.repos()).toEqual([])
  })

  it("an unknown repo says it wasn't found", async () => {
    const app = await boot()
    expect(await app.addRepo('o/missing')).toBe("o/missing wasn't found, or your gh account can't see it.")
    expect(app.repos()).toEqual([])
  })

  it('syncs the new repo right away', async () => {
    const world = createWorld()
    const pullRequest = pr(1, { title: 'Fix login', author: me })
    const thread = codeThread(pullRequest, 'T1')
    world.github.seed(
      snapshot(pullRequest, {
        threads: [thread],
        events: [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z')],
      }),
    )
    const app = await boot(world)
    expect(app.inbox()).toEqual([])

    await app.addRepo('o/r')

    expect(app.inbox()).toEqual([{ threadKey: thread.key, title: 'Fix login' }])
  })
})

describe('removing a repo', () => {
  it("goes back to the inbox when you're looking at it, leaving its old thread selected", async () => {
    const world = createWorld()
    seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.openPr(1)
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })

    await app.removeRepo('o/r')

    expect(app.repos()).toEqual([])
    // The thread that was open stays selected, though its PR is gone.
    expect(app.place()).toEqual({ kind: 'folder', id: 'inbox', threadKey: 'o/r#1:t:T1' })
  })

  it('takes the reports on its PRs, and leaves those of other repos', async () => {
    const { app } = await openCommentedApp({}, { agreed: true })
    const elsewhere = pr(1, { key: 'o/s#1', repo: 'o/s' })
    app.world.github.seed(snapshot(elsewhere))
    await app.addRepo('o/s')
    expect(app.reports(1)).toHaveLength(1)
    expect(app.items(1)).toHaveLength(1)

    await app.removeRepo('o/s')
    expect(app.reports(1)).toHaveLength(1)

    await app.removeRepo('o/r')
    await app.addRepo('o/r')
    expect(app.reports(1)).toEqual([])
    expect(app.items(1)).toEqual([])
  })
})

describe('moving around', () => {
  it('opening a PR, then a thread, then back and forward', async () => {
    const world = createWorld()
    const { firstThread, secondThread } = seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    expect(app.place()).toEqual({ kind: 'folder', id: 'inbox', threadKey: null })

    await app.openPr(1)
    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: firstThread.key })
    await app.openPr(2)
    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#2', threadKey: null })
    await app.openThread(secondThread.key)
    const there = app.place()
    expect(there).toEqual({ kind: 'pr', prKey: 'o/r#2', threadKey: secondThread.key })

    await app.back()
    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#2', threadKey: null })
    await app.back()
    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: firstThread.key })
    await app.back()
    expect(app.place()).toEqual({ kind: 'folder', id: 'inbox', threadKey: null })
    await app.forward()
    await app.forward()
    await app.forward()
    expect(app.place()).toEqual(there)
  })

  it('opening the selected thread at a message goes to that message, on the conversation', async () => {
    const world = createWorld()
    const first = pr(1, { title: 'Fix login', author: me })
    const thread = codeThread(first, 'T1')
    const older = comment(thread.key, first.key, anna, '2025-12-31T10:00:00Z')
    const newer = comment(thread.key, first.key, anna, '2025-12-31T11:00:00Z')
    world.github.seed(snapshot(first, { threads: [thread], events: [older, newer] }))
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.openPr(1)
    await app.showTab('files')
    expect(app.place().threadKey).toBe(thread.key)

    await app.openInPrViewAt(thread.key, older.id)

    expect(app.openedMessage()).toBe(older.id)
    expect(app.prTab()).toBe('conversation')
  })

  it.each(['waiting', 'actions', 'drafts'] as const)('opens the %s folder', async folder => {
    const app = await boot()
    await app.select(folder)
    expect(app.place()).toEqual({ kind: 'folder', id: folder, threadKey: null })
  })

  it.each(['overview', 'worktrees'] as const)('opens the %s page', async page => {
    const app = await boot()
    await app.select(page)
    expect(app.place()).toEqual({ kind: page, threadKey: null })
  })
})

describe('a closed PR', () => {
  it('lists its threads on its page, quiet, and opens on its main thread', async () => {
    const world = createWorld()
    const first = pr(1, { title: 'Fix login', author: me })
    const thread = codeThread(first, 'T1')
    const main = codeThread(first, 'main', { key: `${first.key}:main`, kind: 'main', path: null })
    world.github.seed(
      snapshot(first, {
        threads: [thread, main],
        events: [comment(thread.key, first.key, anna, '2025-12-31T10:00:00Z')],
      }),
    )
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.setPrState(1, 'closed')

    await app.openPr(1)

    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: main.key })
    expect(app.conversationTab().listed).toContain(thread.key)
    expect(app.threadState(thread.key)).toBe('quiet')
  })

  it('opens at a message from elsewhere, as Activity does', async () => {
    const world = createWorld()
    const first = pr(1, { title: 'Fix login', author: me })
    const thread = codeThread(first, 'T1')
    const said = comment(thread.key, first.key, anna, '2025-12-31T10:00:00Z')
    world.github.seed(snapshot(first, { threads: [thread], events: [said] }))
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.setPrState(1, 'closed')
    await app.select('inbox')

    await app.openInPrViewAt(thread.key, said.id)

    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: thread.key })
    expect(app.openedMessage()).toBe(said.id)
  })

  it('stays out of the inbox, with its page open too', async () => {
    const world = createWorld()
    const { firstThread } = seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    expect(app.inbox().map(item => item.threadKey)).toContain(firstThread.key)

    await app.setPrState(1, 'closed')
    await app.openPr(1)

    expect(app.inbox().map(item => item.threadKey)).not.toContain(firstThread.key)
  })
})

describe('the last view', () => {
  it('comes back after a restart', async () => {
    const world = createWorld()
    const { secondThread } = seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.openPr(2)
    await app.openThread(secondThread.key)
    const before = app.place()

    const restarted = await app.restart()

    expect(restarted.place()).toEqual(before)
    expect(restarted.prTab()).toBe('conversation')
  })

  it('a place saved on catch up opens on conversation', async () => {
    const world = createWorld()
    seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    // Opened once, so its snapshot is stored for the restart to find.
    const first = await boot(world)
    await first.openPr(1)
    first.shutdown()
    await addSettingToDb(world, 'lastView', {
      selection: { kind: 'pr', prKey: 'o/r#1' },
      threadKey: null,
      prTab: 'catch_up',
    })

    const app = await boot(world)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.prTab()).toBe('conversation')
  })

  it('a place saved on the stack tab opens on conversation', async () => {
    const world = createWorld()
    seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    // Opened once, so its snapshot is stored for the restart to find.
    const first = await boot(world)
    await first.openPr(1)
    first.shutdown()
    await addSettingToDb(world, 'lastView', {
      selection: { kind: 'pr', prKey: 'o/r#1' },
      threadKey: null,
      prTab: 'stack',
    })

    const app = await boot(world)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.prTab()).toBe('conversation')
  })

  it('a view whose PR is gone is not restored', async () => {
    const world = createWorld()
    seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.openPr(2)

    // The PR view was saved, and comes back while its PR is there.
    const withPr = await app.restart()
    expect(withPr.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#2' })

    withPr.shutdown()
    await world.db.batch([{ sql: "DELETE FROM pr_snapshot WHERE pr_key = 'o/r#2'" }])
    const withoutPr = await boot(world)

    expect(withoutPr.place()).toEqual({ kind: 'folder', id: 'inbox', threadKey: null })
  })
})

describe('arriving at a PR', () => {
  it('opening a PR is arriving at it', async () => {
    const world = createWorld()
    seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)

    // The PR page looks on arriving, which takes the arrival.
    await app.openPr(1)
    const { seenHeads } = await import('~/composables/workspace/state')
    expect(seenHeads.value['o/r#1']?.last.head).toBe('h1')
    expect(app.arrivedAt()).toBeNull()

    await app.select('inbox')
    expect(app.arrivedAt()).toBeNull()
  })

  it("restoring a place or going back isn't arriving", async () => {
    const world = createWorld()
    seedTwoPrs(world)
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.openPr(1)
    await app.openPr(2)
    // A new head on PR 1, which arriving there would record as looked at.
    app.world.github.push('o/r#1', 'h1-new')
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.back()
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(await lastSeenOfFirst()).toBe('h1')

    const restarted = await app.restart()
    expect(restarted.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(await lastSeenOfFirst()).toBe('h1')
  })
})
