import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { describe, expect, it } from 'vitest'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'

describe('suggesting a change in a reply', () => {
  it("offers the lines a moved thread is at now, from the PR's head in the checkout", async () => {
    const pullRequest = pr(1, { author: me, headOid: 'h2' })
    const thread = codeThread(pullRequest, 'T1', {
      path: 'a.ts',
      lineRange: { start: 3, end: 4 },
      originalRange: { start: 1, end: 1 },
      diffHunk: '@@ -0,0 +1,1 @@\n+return user',
    })
    const asked = comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z')
    const world = createWorld()
    world.github.seed(snapshot(pullRequest, { threads: [thread], events: [asked] }))
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { h1: [], h2: ['h1'] },
      diffs: {},
      unfetched: ['h2'],
      files: { 'h2:a.ts': 'import x\n\nif (!user) return null\nreturn user\n' },
    })
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)

    expect(await app.suggestion(thread.key)).toBe('```suggestion\nif (!user) return null\nreturn user\n```\n')
  })
})
