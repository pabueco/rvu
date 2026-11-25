import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { describe, expect, it } from 'vitest'
import { fileChange, pr, snapshot } from './harness/builders'
import { boot } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'

/** PR 1 on GitHub, with its head `h1` and these files. */
async function worldWithPr(files = [fileChange('a.ts'), fileChange('b.ts'), fileChange('c.ts')]) {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login' })
  world.github.seed(snapshot(pullRequest))
  world.github.setFiles(pullRequest.key, files)
  await addRepoToDb(world, 'o/r')
  return { world, pullRequest }
}

/** PR 1's branch in the checkout: one commit past GitHub's head, which changes `a.ts` again. */
function localBranch(world: ReturnType<typeof createWorld>, files = [fileChange('a.ts', { blobSha: 'local-a' })]) {
  world.git.setBranch(CHECKOUT, 'b1', { tip: 'l1', mergeBase: 'm1', files })
}

const paths = (app: { files(): { path: string }[] }) => app.files().map(file => file.path)

describe('remote files', () => {
  it("remote files list with GitHub's viewed state", async () => {
    const { world, pullRequest } = await worldWithPr()
    world.github.setFiles(pullRequest.key, [fileChange('a.ts'), fileChange('b.ts'), fileChange('c.ts')], {
      'a.ts': 'viewed',
      'b.ts': 'dismissed',
    })
    const app = await boot(world)

    await app.openFiles(1)

    expect(app.fileSource()).toBe('remote')
    // Dismissed is GitHub saying the file changed since it was viewed.
    expect(app.files()).toEqual([
      { path: 'a.ts', seen: 'seen' },
      { path: 'b.ts', seen: 'changed' },
      { path: 'c.ts', seen: 'unseen' },
    ])
  })

  it('marking a remote file seen tells GitHub', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.openFiles(1)

    await app.toggleSeen('b.ts')

    expect(app.files()).toContainEqual({ path: 'b.ts', seen: 'seen' })
    expect(world.github.writes).toEqual([{ method: 'setFileViewed', args: ['n1', 'b.ts', true] }])
  })

  it('a failed viewed mark reverts and shows a toast', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.openFiles(1)
    world.github.failNext('setFileViewed', new Error('GitHub is down'))

    await app.toggleSeen('b.ts')

    expect(app.files()).toContainEqual({ path: 'b.ts', seen: 'unseen' })
    expect(world.toasts).toEqual([{ title: 'GitHub is down', color: 'error' }])
    expect(world.github.writes).toEqual([])
  })

  it('marking seen with advance selects the next unseen file', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.openFiles(1)
    expect(app.selectedFile()).toBe('a.ts')
    await app.nextUnseen()
    expect(app.selectedFile()).toBe('b.ts')

    await app.toggleSeen('b.ts', { advance: true })

    expect(app.selectedFile()).toBe('c.ts')
    expect(app.files()).toContainEqual({ path: 'b.ts', seen: 'seen' })
  })
})

describe('local files', () => {
  it('with a checkout, local files load and the source can switch', async () => {
    const { world } = await worldWithPr()
    localBranch(world)
    const app = await boot(world)
    await app.openFiles(1)

    await app.setCheckout('o/r', CHECKOUT)
    await app.setFileSource('local')

    expect(app.fileSource()).toBe('local')
    expect(paths(app)).toEqual(['a.ts'])

    await app.setFileSource('remote')

    expect(app.fileSource()).toBe('remote')
    expect(paths(app)).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })

  it('without a checkout, local is unavailable and remote shows', async () => {
    const { world } = await worldWithPr()
    localBranch(world)
    const app = await boot(world)
    await app.openFiles(1)

    await app.setFileSource('local')

    expect(app.fileSource()).toBe('remote')
    expect(paths(app)).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })

  it('a local-only seen mark is handed to GitHub once a push puts that content there', async () => {
    const { world, pullRequest } = await worldWithPr([fileChange('a.ts')])
    localBranch(world)
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)
    await app.setFileSource('local')

    // GitHub doesn't have this content, so the mark stays on this machine.
    await app.toggleSeen('a.ts')
    expect(app.files()).toEqual([{ path: 'a.ts', seen: 'seen' }])
    expect(world.github.writes).toEqual([])

    const pushed = [fileChange('a.ts', { blobSha: 'local-a' })]
    world.github.push(pullRequest.key, 'l1', pushed)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.github.writes).toEqual([{ method: 'setFileViewed', args: ['n1', 'a.ts', true] }])
    expect(app.files()).toEqual([{ path: 'a.ts', seen: 'seen' }])

    // Unticked in the browser. With no mark left on this machine, nothing else says seen.
    world.github.setFiles(pullRequest.key, pushed, { 'a.ts': 'unviewed' })
    const restarted = await app.restart()
    await restarted.openFiles(1)
    expect(restarted.files()).toEqual([{ path: 'a.ts', seen: 'unseen' }])
  })

  it('the chosen source is remembered across restarts', async () => {
    const { world } = await worldWithPr()
    localBranch(world)
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)
    await app.setFileSource('local')

    const restarted = await app.restart()
    await restarted.openFiles(1)

    expect(restarted.fileSource()).toBe('local')
    expect(paths(restarted)).toEqual(['a.ts'])
  })
})

describe('file contents', () => {
  it('file contents come from the right versions', async () => {
    const { world } = await worldWithPr([
      fileChange('a.ts'),
      fileChange('new.ts', { previousPath: 'old.ts', status: 'renamed' }),
    ])
    localBranch(world)
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    // GitHub's patches compare its head with where it parts from the base branch, `main`.
    expect(await app.fileContents('a.ts')).toEqual({
      old: 'a.ts at merge-base:main..h1, from GitHub',
      new: 'a.ts at h1, from GitHub',
    })
    expect(await app.fileContents('new.ts')).toEqual({
      old: 'old.ts at merge-base:main..h1, from GitHub',
      new: 'new.ts at h1, from GitHub',
    })

    await app.setFileSource('local')

    expect(await app.fileContents('a.ts')).toEqual({
      old: `a.ts at m1, from ${CHECKOUT}`,
      new: `a.ts at l1, from ${CHECKOUT}`,
    })
  })
})

describe('switching PRs', () => {
  it('a slow load for a PR left behind does not overwrite the PR on screen', async () => {
    const world = createWorld()
    const one = pr(1)
    const two = pr(2)
    world.github.seed(snapshot(one), snapshot(two))
    world.github.setFiles(one.key, [fileChange('one.ts')])
    world.github.setFiles(two.key, [fileChange('two.ts')])
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)

    const releasePrOne = world.github.holdNext('fetchPrFiles')
    await app.openFiles(1)
    await app.openFiles(2)
    expect(paths(app)).toEqual(['two.ts'])

    releasePrOne()
    await app.settle()

    expect(paths(app)).toEqual(['two.ts'])
  })
})
