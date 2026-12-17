import type { ItemReference } from '@core/agents/references'
import type { Item } from '@core/agents/reports'
import type { FileChange } from '@core/domain/prFiles'
import type { CommentPlace } from '@core/domain/types'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { fileChange, pr, snapshot } from '@core/testing/builders'
import { describe, expect, it } from 'vitest'
import { address, CHECKOUT } from './harness/commentedPr'
import { boot } from './harness/driver'
import { answerOf, itemOn, openReportedApp, reportBy, reportTool } from './harness/reportedPr'
import { addReportToDb, addRepoToDb, addSettingToDb, createWorld } from './harness/world'

const linesShown = (start: number, end = start, path = 'a.ts'): ItemReference => ({
  kind: 'lines',
  path,
  at: 'head',
  start,
  end,
  showHere: true,
})

/** An item marked to show at a line of `a.ts`. Line 3 is the one PR 1 changes. */
const shownAt = (start: number, extra: Partial<Item> = {}) => itemOn({ references: [linesShown(start)], ...extra })

const onLine = (line: number): CommentPlace => ({
  subject: 'lines',
  side: 'new',
  startSide: 'new',
  start: line,
  end: line,
})

const ofA = (patch: string, extra: Partial<FileChange> = {}) => fileChange('a.ts', { patch, ...extra })

const CHANGED = ofA('@@ -3 +3 @@\n-const answer = 41\n+const answer = 42')
/** The same change, below a line added on top. */
const CHANGED_BELOW = ofA('@@ -1,3 +1,4 @@\n+// New\n one\n two\n-const answer = 41\n+const answer = 42')
const LINE_ON_TOP = ofA('@@ -0,0 +1 @@\n+// New')

/** What a checkout knows of PR 1: `h1`, then `h2` on it, a snapshot of a folder at `h1`, and a local commit `l1`. */
const history = (diffs: Record<string, FileChange[]> = {}, unfetched: string[] = []) => ({
  repo: 'o/r',
  parents: { base: [], h1: ['base'], h2: ['h1'], snap1: ['h1'], l1: ['h1'] },
  diffs: { 'base..h1': [CHANGED], ...diffs },
  unfetched,
})

/** PR 1's Files tab, with a report that has these items. */
async function openFiles(items: Item[], diffs: Record<string, FileChange[]> = {}, changed = CHANGED) {
  const opened = await openReportedApp([{ report: reportBy(), items }])
  opened.world.git.setHistory(CHECKOUT, history({ 'base..h1': [changed], ...diffs }))
  opened.world.github.setFiles('o/r#1', [changed])
  await opened.app.openFiles(1)

  async function push(head: string, files: FileChange[]) {
    opened.world.github.push('o/r#1', head, files)
    await opened.app.passTime(FOCUSED_INTERVAL_MS)
  }
  return { ...opened, push }
}

describe('items in the diff', () => {
  it('shows a marked item on its lines, and an unmarked one not at all', async () => {
    const { app } = await openFiles([
      shownAt(3),
      itemOn({ key: 'i2', references: [{ kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 }] }),
    ])

    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(3) }])
  })

  it('moves with its lines when a push adds a line above them', async () => {
    const { app, push } = await openFiles([shownAt(3)], { 'base..h2': [CHANGED_BELOW], 'h1..h2': [LINE_ON_TOP] })

    await push('h2', [CHANGED_BELOW])

    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(4) }])
  })

  it('leaves the diff when a push changes its lines, and keeps its answer', async () => {
    const rewritten = ofA('@@ -3 +3 @@\n-const answer = 41\n+const answer = 43')
    const { app, push } = await openFiles([shownAt(3)], {
      'base..h2': [rewritten],
      'h1..h2': [ofA('@@ -3 +3 @@\n-const answer = 42\n+const answer = 43')],
    })
    await app.answerItem(1, 'i1', 'agree')
    expect(app.fileItems('a.ts')).toHaveLength(1)

    await push('h2', [rewritten])

    expect(app.fileItems('a.ts')).toEqual([])
    expect(answerOf(app)).toBe('agree')
  })

  it('keeps its panel beside the file when a push takes it out of the diff', async () => {
    const rewritten = ofA('@@ -3 +3 @@\n-const answer = 41\n+const answer = 43')
    const { app, push } = await openFiles([shownAt(3)], { 'base..h2': [rewritten], 'h1..h2': [rewritten] })

    await push('h2', [rewritten])

    expect(app.fileItems('a.ts')).toEqual([])
    expect(app.itemPaths(1, 'i1')).toEqual(['a.ts'])
  })

  it('counts once in a file it shows at twice', async () => {
    const { app } = await openFiles([
      itemOn({ references: [linesShown(3), { kind: 'file', path: 'a.ts', showHere: true }] }),
    ])

    expect(app.fileItems('a.ts')).toHaveLength(2)
    expect(app.itemCount('a.ts')).toEqual({ count: 1, needsYou: 1 })
  })

  it('read in the viewer’s folder, shows once its lines are pushed', async () => {
    const uncommitted = { base: 'base', head: 'snap1', snapshot: true }
    const { app, push } = await openFiles([shownAt(1, { code: uncommitted })], {
      'snap1..h1': [ofA('@@ -1 +0,0 @@\n-// New')],
      'snap1..h2': [],
      'base..h2': [CHANGED_BELOW],
    })
    expect(app.fileItems('a.ts')).toEqual([])

    await push('h2', [CHANGED_BELOW])

    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(1) }])
  })

  it('follows the references an agent changes, with the answer kept', async () => {
    const twoHunks = ofA(`${CHANGED.patch}\n@@ -19,2 +19,2 @@\n nineteen\n-old\n+new`)
    const { app } = await openFiles([], {}, twoHunks)
    await app.runAction(address.id, 1, { fresh: true })
    await reportTool(app, 'report', { title: 'Review', introduction: 'One thing.' })
    const at = (start: number) => ({ references: [{ path: 'a.ts', start, show_here: true }] })
    await reportTool(app, 'report_item', { report: 'r1', title: 'Drops rows', text: 'Look.', ...at(3) })
    await app.openPr(1)
    await app.openFiles(1)
    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(3) }])
    await app.answerItem(1, 'i1', 'agree', 'With a test')

    await reportTool(app, 'report_item', { id: 'i1', ...at(20) })

    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(20) }])
    expect(app.items(1)[0]!.answer).toMatchObject({ kind: 'agree', note: 'With a test' })
  })

  it('never shows the last PR’s place while lines are still being followed', async () => {
    const second = { prKey: 'o/r#2', code: { base: 'base', head: 'k2', snapshot: false } }
    const { app, world } = await openReportedApp([
      { report: reportBy(), items: [shownAt(3)] },
      { report: reportBy({ prKey: 'o/r#2' }), items: [shownAt(9, second)] },
    ])
    const onLine9 = ofA('@@ -9 +9 @@\n-old\n+new')
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'], k2: ['base'] },
      diffs: { 'base..h1': [CHANGED], 'base..k2': [onLine9] },
      unfetched: ['k2'],
    })
    world.github.seed(snapshot(pr(2, { headOid: 'k2' })))
    world.github.setFiles('o/r#1', [CHANGED])
    world.github.setFiles('o/r#2', [onLine9])
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.openFiles(1)
    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(3) }])

    const release = world.git.holdFetch()
    await app.openFiles(2)
    expect(app.fileItems('a.ts')).toEqual([])

    await app.openFiles(1)
    release()
    await app.settle()
    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(3) }])

    await app.openFiles(2)
    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(9) }])
  })

  it('shows nothing, and no error, without a checkout or when git fails', async () => {
    const { app, world } = await openFiles([shownAt(3)])
    await app.setCheckout('o/r', null)
    expect(app.fileItems('a.ts')).toEqual([])

    world.git.setHistory('/src/other', {
      ...history(),
      gone: ['base', 'h1'],
    })
    await app.setCheckout('o/r', '/src/other')
    expect(app.fileItems('a.ts')).toEqual([])
    expect(world.toasts).toEqual([])

    await app.setCheckout('o/r', CHECKOUT)
    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(3) }])
  })

  it('Local agent lists only files with items, and hide resolved drops the dismissed one from the count', async () => {
    const { app, world } = await openReportedApp([
      { report: reportBy(), items: [shownAt(3), shownAt(3, { key: 'i2' }), itemOn({ key: 'i3' })] },
    ])
    world.git.setHistory(CHECKOUT, history())
    world.github.setFiles('o/r#1', [CHANGED, fileChange('b.ts')])
    await app.openFiles(1)
    expect(app.commentMenu().items).toBe(2)

    await app.setCommentFilter({ kind: 'agent' })

    expect(app.files().map(({ path }) => path)).toEqual(['a.ts'])
    expect(app.fileThreads('a.ts')).toEqual([])

    await app.answerItem(1, 'i1', 'dismiss')
    await app.setHideResolved(true)

    expect(app.commentMenu().items).toBe(1)
    expect(app.fileItems('a.ts').map(({ key }) => key)).toEqual(['i2'])
    await app.setCommentFilter({ kind: 'commented' })
    expect(app.fileItems('a.ts')).toEqual([])
  })
})

describe('items in the viewer’s own version', () => {
  const removed: ItemReference = { ...linesShown(3), at: 'base' } as ItemReference

  async function openWithLocal() {
    const { app, world } = await openReportedApp([
      { report: reportBy(), items: [shownAt(3), itemOn({ key: 'i2', references: [removed] })] },
    ])
    world.git.setHistory(CHECKOUT, history({ 'h1..l1': [LINE_ON_TOP] }))
    world.git.setBranch(CHECKOUT, 'b1', {
      tip: 'l1',
      mergeBase: 'base',
      files: [{ ...CHANGED_BELOW, blobSha: 'local-a' }],
    })
    world.github.setFiles('o/r#1', [CHANGED])
    await app.openFiles(1)
    return app
  }

  it('in Local, sits where the local branch has its lines, also in a file that differs from GitHub’s', async () => {
    const app = await openWithLocal()
    expect(app.fileItems('a.ts')).toEqual([
      { key: 'i1', place: onLine(3) },
      { key: 'i2', place: { ...onLine(3), side: 'old', startSide: 'old' } },
    ])

    await app.setFileSource('local')

    // Its diff takes the new side only, so what's on removed lines has no card there.
    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(4) }])
  })

  it('isn’t in the difference', async () => {
    const app = await openWithLocal()

    await app.setFileSource('difference')

    expect(app.fileItems('a.ts')).toEqual([])
  })
})

describe('items in a stack’s diff', () => {
  /** PR 1 changes lines 3 and 20 of `a.ts`. PR 2, on top of it, adds a line above them and rewrites the second. */
  async function openStackFiles() {
    const world = createWorld()
    const stacked = pr(2, { baseRef: 'b1', baseOid: 'h1', headOid: 'h2' })
    world.github.seed(snapshot(pr(1)), snapshot(stacked))
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'], h2: ['h1'] },
      diffs: {
        'base..h1': [ofA(`${CHANGED.patch}\n@@ -19,2 +19,2 @@\n nineteen\n-old\n+first`)],
        'h1..h2': [ofA(`${LINE_ON_TOP.patch}\n@@ -19,2 +20,2 @@\n nineteen\n-first\n+second`)],
        'base..h2': [
          ofA(
            `${LINE_ON_TOP.patch}\n@@ -2,2 +3,2 @@\n two\n-const answer = 41\n+const answer = 42\n@@ -19,2 +20,2 @@\n nineteen\n-old\n+second`,
          ),
        ],
      },
    })
    await addRepoToDb(world, 'o/r')
    await addSettingToDb(world, 'checkouts', { 'o/r': CHECKOUT })
    await addReportToDb(world, reportBy(), shownAt(3))
    await addReportToDb(world, reportBy(), shownAt(20, { key: 'i2' }))
    const onSecond = { prKey: 'o/r#2', code: { base: 'h1', head: 'h2', snapshot: false } }
    await addReportToDb(world, reportBy({ prKey: 'o/r#2' }), shownAt(1, onSecond))

    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')
    return app
  }

  it('sits where the top has its lines, and leaves if a PR above changed them', async () => {
    const app = await openStackFiles()

    expect(app.fileItems('a.ts')).toHaveLength(2)
    expect(app.fileItems('a.ts')).toContainEqual({ key: 'i1', place: onLine(4) })
    expect(app.fileItems('a.ts').map(({ key }) => key)).not.toContain('i2')
  })

  it('keeps two PRs’ i1 apart', async () => {
    const app = await openStackFiles()

    await app.answerItem(1, 'i1', 'dismiss')

    expect(app.items(2)[0]!.answer).toBeNull()
    await app.setHideResolved(true)
    expect(app.fileItems('a.ts')).toEqual([{ key: 'i1', place: onLine(1) }])
  })
})
