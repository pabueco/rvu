import { SqliteStore } from '@adapters/store/sqliteStore'
import { BASE_CHANGES_NOTE } from '@core/domain/diffSince'
import type { FileChange } from '@core/domain/prFiles'
import type { Actor, CommentPlace, ConvEvent, PullSnapshot, ThreadRecord } from '@core/domain/types'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { addFileSeenToDb, addRepoToDb, createWorld } from './harness/world'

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

/** The checkout has PR 1's head `h1` on the base `base`, and the local branch's `m1` and `l1`. */
function checkoutHistory(world: ReturnType<typeof createWorld>, unfetched: string[] = []) {
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'], m1: ['base'], l1: ['m1'] },
    diffs: {},
    unfetched,
  })
}

describe('file contents', () => {
  it('the remote whole file reads both versions from the checkout', async () => {
    const { world } = await worldWithPr([
      fileChange('a.ts'),
      fileChange('new.ts', { previousPath: 'old.ts', status: 'renamed' }),
    ])
    localBranch(world)
    checkoutHistory(world)
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    // The PR's patches compare its head with where it parts from the base, which here is `base` itself.
    expect(await app.fileContents('a.ts')).toEqual({
      old: `a.ts at base, from ${CHECKOUT}`,
      new: `a.ts at h1, from ${CHECKOUT}`,
    })
    expect(await app.fileContents('new.ts')).toEqual({
      old: `old.ts at base, from ${CHECKOUT}`,
      new: `new.ts at h1, from ${CHECKOUT}`,
    })
    expect(world.git.calls('showFile')).toBe(4)
    expect(world.github.calls('fetchPrFiles')).toBe(1)

    await app.setFileSource('local')

    expect(await app.fileContents('a.ts')).toEqual({
      old: `a.ts at m1, from ${CHECKOUT}`,
      new: `a.ts at l1, from ${CHECKOUT}`,
    })
  })

  it('brings the head and base into the checkout before reading them', async () => {
    const { world } = await worldWithPr([fileChange('a.ts')])
    checkoutHistory(world, ['base', 'h1'])
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    expect(await app.fileContents('a.ts')).toEqual({
      old: `a.ts at base, from ${CHECKOUT}`,
      new: `a.ts at h1, from ${CHECKOUT}`,
    })
    expect(world.git.fetches).toEqual([['base', 'h1']])
  })

  it('reads each version of a file from git once', async () => {
    const { world } = await worldWithPr([fileChange('a.ts')])
    checkoutHistory(world)
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    await app.fileContents('a.ts')
    await app.fileContents('a.ts')

    expect(world.git.calls('showFile')).toBe(2)
  })

  it('a read git failed is tried again, not remembered as missing', async () => {
    const { world } = await worldWithPr([fileChange('a.ts')])
    checkoutHistory(world)
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    world.git.failNextShowFile()
    await expect(app.fileContents('a.ts')).rejects.toThrow('isn’t at')

    expect(await app.fileContents('a.ts')).toEqual({
      old: `a.ts at base, from ${CHECKOUT}`,
      new: `a.ts at h1, from ${CHECKOUT}`,
    })
  })

  it('a repo without a checkout says so instead of reading from GitHub', async () => {
    const { world } = await worldWithPr([fileChange('a.ts')])
    const app = await boot(world)
    await app.openFiles(1)

    await expect(app.fileContents('a.ts')).rejects.toThrow('No local checkout set for this repo')
  })
})

describe('the local branch behind GitHub’s head', () => {
  it('fetches GitHub’s head once, then compares', async () => {
    const { world } = await worldWithPr([fileChange('a.ts')])
    localBranch(world)
    checkoutHistory(world, ['h1'])
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    await app.setFileSource('local')
    await app.settle()

    expect(paths(app)).toEqual(['a.ts'])
    expect(world.git.fetches).toEqual([['h1']])
  })
})

describe('a push', () => {
  /** PR 1's Files tab at `b.ts`, which isn't the first file left to see. */
  async function openAtB() {
    const { world, pullRequest } = await worldWithPr()
    const app = await boot(world)
    await app.openFiles(1)
    await app.openFileIn('b.ts', 1)

    async function push(files: FileChange[]) {
      world.github.push(pullRequest.key, 'h2', files)
      await app.passTime(FOCUSED_INTERVAL_MS)
    }
    return { app, push }
  }

  it('keeps the open file while the Files tab is on screen', async () => {
    const { app, push } = await openAtB()

    await push([fileChange('a.ts', { blobSha: 'a2' }), fileChange('b.ts'), fileChange('c.ts')])

    expect(app.selectedFile()).toBe('b.ts')
  })

  it('goes to the first file left to see when it took the open one out of the PR', async () => {
    const { app, push } = await openAtB()

    await push([fileChange('a.ts'), fileChange('c.ts')])

    expect(app.selectedFile()).toBe('a.ts')
  })

  it('starts over at the first file left to see when it came in while the tab was closed', async () => {
    const { app, push } = await openAtB()
    await app.showTab('conversation')

    await push([fileChange('a.ts'), fileChange('b.ts'), fileChange('c.ts')])
    await app.showTab('files')

    expect(app.selectedFile()).toBe('a.ts')
  })

  it('starts over when it came in while the viewer was elsewhere', async () => {
    const { app, push } = await openAtB()
    await app.select('inbox')

    await push([fileChange('a.ts'), fileChange('b.ts'), fileChange('c.ts')])
    await app.openFiles(1)

    expect(app.selectedFile()).toBe('a.ts')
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

  it("a load for a PR left behind hands none of the PR on screen's seen marks to the one left", async () => {
    const world = createWorld()
    const one = pr(1)
    const two = pr(2)
    world.github.seed(snapshot(one), snapshot(two))
    world.github.setFiles(one.key, [fileChange('one.ts')])
    world.github.setFiles(two.key, [fileChange('two.ts')])
    await addRepoToDb(world, 'o/r')
    // Marked on this machine, on content GitHub has now, so opening PR 2 hands it over.
    await addFileSeenToDb(world, two.key, 'two.ts', 'blob:two.ts')
    const app = await boot(world)

    const releasePrOne = world.github.holdNext('fetchPrFiles')
    await app.openFiles(1)
    // PR 2's own hand-over fails, so its mark stays while PR 1's load finishes.
    world.github.failNext('setFileViewed', new Error('GitHub is down'))
    await app.openFiles(2)

    releasePrOne()
    await app.settle()

    expect(world.github.writes.filter(write => write.args[0] === one.nodeId)).toEqual([])
    expect(app.files()).toEqual([{ path: 'two.ts', seen: 'seen' }])
  })
})

describe('comments', () => {
  const jade: Actor = { login: 'jade', kind: 'user' }
  const lines = (side: 'old' | 'new', line: number): CommentPlace => ({
    subject: 'lines',
    side,
    startSide: side,
    start: line,
    end: line,
  })

  /** PR 1 with a.ts, b.ts and c.ts, and these threads, each with one comment by its author. */
  async function worldWithThreads(threads: { record: ThreadRecord; by: Actor }[], extraPrs: PullSnapshot[] = []) {
    const world = createWorld()
    const pullRequest = pr(1)
    world.github.seed(
      snapshot(pullRequest, {
        threads: threads.map(t => t.record),
        events: threads.map(t => comment(t.record.key, pullRequest.key, t.by, '2026-01-01T00:00:00Z')),
      }),
      ...extraPrs,
    )
    world.github.setFiles(pullRequest.key, [fileChange('a.ts'), fileChange('b.ts'), fileChange('c.ts')])
    for (const extra of extraPrs) world.github.setFiles(extra.pr.key, [fileChange('a.ts'), fileChange('b.ts')])
    await addRepoToDb(world, 'o/r')
    return { world, pullRequest }
  }

  const one = pr(1)

  it('files with comments lists only commented files', async () => {
    const { world } = await worldWithThreads([{ record: codeThread(one, 't1', { path: 'a.ts' }), by: anna }])
    const app = await boot(world)
    await app.openFiles(1)

    await app.setCommentFilter({ kind: 'commented' })

    expect(paths(app)).toEqual(['a.ts'])
  })

  it('a person filter narrows the files and the threads', async () => {
    const t1 = codeThread(one, 't1', { path: 'a.ts' })
    const t2 = codeThread(one, 't2', { path: 'a.ts' })
    const { world } = await worldWithThreads([
      { record: t1, by: jade },
      { record: t2, by: anna },
    ])
    const app = await boot(world)
    await app.openFiles(1)
    expect(app.fileThreads('a.ts')).toEqual([t1.key, t2.key])

    await app.setCommentFilter({ kind: 'person', login: 'jade' })

    expect(paths(app)).toEqual(['a.ts'])
    expect(app.fileThreads('a.ts')).toEqual([t1.key])
  })

  it('a person filter on a PR without them says so', async () => {
    const { world } = await worldWithThreads(
      [{ record: codeThread(one, 't1', { path: 'a.ts' }), by: jade }],
      [snapshot(pr(2))],
    )
    const app = await boot(world)
    await app.openFiles(1)
    await app.setCommentFilter({ kind: 'person', login: 'jade' })
    expect(app.commentFilterMisses()).toBe(false)

    await app.openFiles(2)

    expect(paths(app)).toEqual([])
    expect(app.commentFilterMisses()).toBe(true)
  })

  it('a person filter leaves out a file picked there before', async () => {
    const { world } = await worldWithThreads(
      [{ record: codeThread(one, 't1', { path: 'a.ts' }), by: jade }],
      [snapshot(pr(2))],
    )
    const app = await boot(world)
    await app.openFiles(2)
    await app.nextUnseen()
    expect(app.selectedFile()).toBe('b.ts')
    await app.setCommentFilter({ kind: 'person', login: 'jade' })

    expect(paths(app)).toEqual([])
    expect(app.commentFilterMisses()).toBe(true)
  })

  it('hide resolved threads drops them, also from the counts', async () => {
    const t1 = codeThread(one, 't1', { path: 'a.ts', isResolved: true })
    const { world } = await worldWithThreads([{ record: t1, by: anna }])
    const app = await boot(world)
    await app.openFiles(1)
    expect(app.commentMenu().files).toBe(1)

    await app.setHideResolved(true)

    expect(app.fileThreads('a.ts')).toEqual([])
    expect(app.commentMenu().files).toBe(0)
  })

  it('Local shows new-side threads only on files matching GitHub', async () => {
    const onA = codeThread(one, 'a', { path: 'a.ts', place: lines('new', 1) })
    const newSide = codeThread(one, 'new', { path: 'b.ts', place: lines('new', 1) })
    const oldSide = codeThread(one, 'old', { path: 'b.ts', place: lines('old', 1) })
    const { world } = await worldWithThreads([
      { record: onA, by: anna },
      { record: newSide, by: anna },
      { record: oldSide, by: anna },
    ])
    localBranch(world, [fileChange('a.ts', { blobSha: 'local-a' }), fileChange('b.ts')])
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    await app.setFileSource('local')

    expect(app.fileThreads('a.ts')).toEqual([])
    expect(app.fileThreads('b.ts')).toEqual([newSide.key])
    expect(app.hiddenThreadCount('a.ts')).toBe(1)
    expect(app.hiddenThreadCount('b.ts')).toBe(1)
  })

  it('Local offers commenting only on files matching GitHub', async () => {
    const { world } = await worldWithThreads([])
    localBranch(world, [fileChange('a.ts', { blobSha: 'local-a' }), fileChange('b.ts')])
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)
    expect(app.canCommentOn('a.ts')).toBe(true)

    await app.setFileSource('local')

    expect(app.canCommentOn('a.ts')).toBe(false)
    expect(app.canCommentOn('b.ts')).toBe(true)
  })
})

describe('the diff since the starting point', () => {
  const lettersWith = (changed: Record<number, string>) =>
    ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((line, i) => changed[i + 1] ?? line).join('\n') + '\n'

  // The viewer reviewed h1, which changed line 2 of a.ts. anna then pushed h2, which also changed line 7.
  const BASE_A = lettersWith({})
  const H1_A = lettersWith({ 2: 'B' })
  const H2_A = lettersWith({ 2: 'B', 7: 'G' })
  const atH1 = fileChange('a.ts', { patch: '@@ -2 +2 @@\n-b\n+B' })
  const atH2 = fileChange('a.ts', { patch: '@@ -2 +2 @@\n-b\n+B\n@@ -7 +7 @@\n-g\n+G' })
  // h1's own changes laid onto h2's base, which is h1's too.
  const H1_ON_BASE = 'base:a.ts base:a.ts h1:a.ts'

  /** anna's PR 1 with a.ts and b.ts, which the viewer reviewed on h1 before anna pushed h2. */
  async function reviewedThenPushed({
    diffs = { 'base..h1': [atH1, fileChange('b.ts')], 'base..h2': [atH2, fileChange('b.ts')] },
    merged = { text: H1_A, conflicts: 0 },
    listed = [fileChange('a.ts'), fileChange('b.ts')],
    parents = { base: [], h1: ['base'], h2: ['base'] },
    baseChanges = [],
    baseOid = 'base',
    files = { 'base:a.ts': BASE_A, 'h1:a.ts': H1_A, 'h2:a.ts': H2_A },
    mergedSides = H1_ON_BASE,
  }: {
    diffs?: Record<string, FileChange[]>
    merged?: { text: string; conflicts: number }
    listed?: FileChange[]
    parents?: Record<string, string[]>
    baseChanges?: PullSnapshot['baseChanges']
    baseOid?: string
    files?: Record<string, string>
    /** The sides `merged` answers, as `${newBase} ${oldBase} ${oldHead}`. */
    mergedSides?: string
  } = {}) {
    const world = createWorld()
    const theirs = pr(1, { author: anna, headOid: 'h2', baseOid })
    const review: ConvEvent = {
      id: 'R1',
      kind: 'review',
      prKey: theirs.key,
      at: '2025-12-31T10:00:00Z',
      actor: me,
      body: 'Looks good',
      reviewState: 'COMMENTED',
      commit: 'h1',
    }
    const push: ConvEvent = {
      id: 'P1',
      kind: 'push',
      prKey: theirs.key,
      at: '2025-12-31T11:00:00Z',
      actor: anna,
      commit: 'h2',
    }
    world.github.seed(snapshot(theirs, { events: [review, push], baseChanges }))
    world.github.setFiles(theirs.key, listed)
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents,
      diffs,
      files,
      merges: { [mergedSides]: merged },
    })
    await addRepoToDb(world, 'o/r')
    await new SqliteStore(world.db).setSetting('checkouts', { 'o/r': CHECKOUT })

    const app = await boot(world)
    await app.openFiles(1)
    return app
  }

  /** What the diff shows once `path` is picked, as the Files tab's diff asks for it. */
  async function diffOf(app: Awaited<ReturnType<typeof boot>>, path: string) {
    // After boot, so they're the booted app's own modules.
    const { useFiles } = await import('~/composables/useFiles')
    const { useDiffSince } = await import('~/composables/useDiffSince')
    const files = useFiles()
    // Picked before the list splits, so an unchanged file's group opens for it.
    files.select(path)
    await app.pickStartingPoint({ kind: 'review', login: 'me' })
    const { shown } = useDiffSince(files.selectedFile)
    await app.settle()
    return shown.value
  }

  const WHOLE = 'This is the PR’s whole change.'

  it('a changed file shows only its changes since the review', async () => {
    const app = await reviewedThenPushed()

    const shown = await diffOf(app, 'a.ts')

    expect(shown).toMatchObject({
      kind: 'since',
      file: { path: 'a.ts', additions: 1, deletions: 1, patch: '@@ -4,5 +4,5 @@\n d\n e\n f\n-g\n+G\n h' },
      note: null,
    })
    expect(shown?.kind === 'since' && (await shown.loadContents())).toEqual({ old: H1_A, new: H2_A })
  })

  it('a base that moved shows only the changes since the review laid onto it', async () => {
    // main changed line 1 since the review, and anna moved the PR onto it with h2.
    const BASE2_A = lettersWith({ 1: 'A' })
    const MERGED_A = lettersWith({ 1: 'A', 2: 'B' })
    const H2_ON_BASE2_A = lettersWith({ 1: 'A', 2: 'B', 7: 'G' })
    const app = await reviewedThenPushed({
      baseOid: 'base2',
      parents: { base: [], base2: ['base'], h1: ['base'], h2: ['base2'] },
      diffs: { 'base..h1': [atH1, fileChange('b.ts')], 'base2..h2': [atH2, fileChange('b.ts')] },
      files: { 'base:a.ts': BASE_A, 'base2:a.ts': BASE2_A, 'h1:a.ts': H1_A, 'h2:a.ts': H2_ON_BASE2_A },
      mergedSides: 'base2:a.ts base:a.ts h1:a.ts',
      merged: { text: MERGED_A, conflicts: 0 },
    })

    const shown = await diffOf(app, 'a.ts')

    // Against the old head's text, line 1 would show too.
    expect(shown).toMatchObject({
      kind: 'since',
      file: { patch: '@@ -4,5 +4,5 @@\n d\n e\n f\n-g\n+G\n h' },
      note: null,
    })
    expect(shown?.kind === 'since' && (await shown.loadContents())).toEqual({ old: MERGED_A, new: H2_ON_BASE2_A })
    expect(app.world.git.mergedFiles).toEqual([['base2:a.ts', 'base:a.ts', 'h1:a.ts']])
  })

  it('an unchanged file shows its whole change with a note', async () => {
    const app = await reviewedThenPushed()

    expect(await diffOf(app, 'b.ts')).toEqual({ kind: 'whole', note: `Unchanged since your review. ${WHOLE}` })
  })

  it('the diff says why it shows the whole change', async () => {
    const failed = await reviewedThenPushed({ diffs: { 'base..h1': [atH1] } })
    expect(await diffOf(failed, 'a.ts')).toEqual({
      kind: 'whole',
      note: `Can’t show only what changed since your review: couldn’t compare. ${WHOLE}`,
    })

    // h1 sits on q0, a head of the parent PR no record names, and the parent was force pushed since.
    const unknownParent = await reviewedThenPushed({
      parents: { m0: [], base: ['m0'], q0: ['m0'], h1: ['q0'], h2: ['base'] },
      baseChanges: [{ kind: 'force_push', at: '2025-12-31T10:30:00Z', before: 'q1', after: 'base' }],
    })
    expect(await diffOf(unknownParent, 'a.ts')).toEqual({
      kind: 'whole',
      note: `Can’t show only what changed since your review: can’t tell what changed. ${WHOLE}`,
    })
  })

  it('a file that can’t be read shows its whole change with the reason', async () => {
    const app = await reviewedThenPushed()
    app.world.git.failNextShowFile()

    const shown = await diffOf(app, 'a.ts')

    expect(shown?.kind).toBe('whole')
    expect(shown?.kind === 'whole' && shown.note).toMatch(
      /^Can’t show only what changed since your review: git couldn’t read a\.ts at h[12]\. This is the PR’s whole change\.$/,
    )
  })

  it("old changes that don't apply show the plain diff with a note", async () => {
    const app = await reviewedThenPushed({ merged: { text: 'conflicted', conflicts: 1 } })

    expect(await diffOf(app, 'a.ts')).toMatchObject({
      kind: 'since',
      file: { patch: '@@ -4,5 +4,5 @@\n d\n e\n f\n-g\n+G\n h' },
      note: BASE_CHANGES_NOTE,
    })
  })

  it("a deleted file's diff since has no new side", async () => {
    const removed = fileChange('a.ts', { status: 'removed', blobSha: null, patch: '@@ -1,8 +0,0 @@' })
    const app = await reviewedThenPushed({
      diffs: { 'base..h1': [atH1, fileChange('b.ts')], 'base..h2': [removed, fileChange('b.ts')] },
      listed: [removed, fileChange('b.ts')],
    })

    const shown = await diffOf(app, 'a.ts')

    expect(shown).toMatchObject({ kind: 'since', file: { status: 'removed', additions: 0, deletions: 8 } })
    expect(shown?.kind === 'since' && (await shown.loadContents())).toEqual({ old: H1_A, new: '' })
  })
})
