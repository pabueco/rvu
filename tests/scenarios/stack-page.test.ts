import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld, type World } from './harness/world'

/** PRs 1, 2 and 3, each based on the branch of the one before. */
const chain = (authors: (typeof me)[]) =>
  authors.map((author, i) => {
    const number = i + 1
    return pr(number, {
      title: `Step ${number}`,
      author,
      baseRef: number === 1 ? 'main' : `b${number - 1}`,
      headRef: `b${number}`,
    })
  })

async function worldWithStack(authors = [me, me, me]) {
  const world = createWorld()
  world.github.seed(
    ...chain(authors).map(pullRequest => {
      if (pullRequest.number !== 2) return snapshot(pullRequest)
      const thread = codeThread(pullRequest, 'T1')
      const events = [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z')]
      return snapshot(pullRequest, { threads: [thread], events })
    }),
  )
  await addRepoToDb(world, 'o/r')
  return world
}

/** Merges PR 1 on GitHub. The app finds out at its next sync. */
function mergeFirst(world: World) {
  const at = '2026-01-02T00:00:00Z'
  world.github.updatePullRequest('o/r#1', { status: 'closed', merged: true, closedAt: at, updatedAt: at })
}

describe('stack pages', () => {
  it('opening a stack page from any of its PRs names it by the top one', async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)

    expect(app.place()).toEqual({ kind: 'stack', prKey: 'o/r#3', threadKey: null })
    expect(app.stackTab()).toBe('prs')
    expect(app.stackPage()).toEqual({ title: 'Stack #1', prs: [3, 2, 1] })
  })

  it("back, forward and a restart return to the stack page's tab", async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(2)
    await app.showStackTab('conversation')
    await app.openPr(1)
    await app.back()

    expect(app.place().kind).toBe('stack')
    expect(app.stackTab()).toBe('conversation')

    const again = await app.restart()
    expect(again.place()).toMatchObject({ kind: 'stack', prKey: 'o/r#3' })
    expect(again.stackTab()).toBe('conversation')
  })

  it('the bottom pr merging keeps the stack page', async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openStackPage(3)

    mergeFirst(world)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.place()).toMatchObject({ kind: 'stack', prKey: 'o/r#3' })
    expect(app.stackPage()?.prs).toEqual([3, 2])
  })

  it('a stack page whose pr is in no stack any more shows that pr', async () => {
    const world = await worldWithStack([me, me])
    const app = await boot(world)
    await app.openStackPage(1)

    mergeFirst(world)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#2' })
  })

  it("pr-wide keys do nothing on a stack page's prs tab", async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('conversation')
    await app.openThread('o/r#2:t:T1')
    expect(app.currentPr()).toBe(2)

    await app.showStackTab('prs')
    expect(app.currentPr()).toBeNull()

    await app.shortcut('copyPrLink')
    expect(world.copied).toEqual([])
  })
})
