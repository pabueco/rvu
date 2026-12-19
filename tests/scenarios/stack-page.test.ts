import { SqliteStore } from '@adapters/store/sqliteStore'
import type { FileChange } from '@core/domain/prFiles'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { CHECKOUT } from './harness/reviewedPr'
import { addRepoToDb, addSeenHeadsToDb, addSettingToDb, createWorld, type World } from './harness/world'

/** PRs 1, 2 and 3, each based on the branch of the one before. */
const chain = (authors: (typeof me)[], extra: (number: number) => Parameters<typeof pr>[1] = () => ({})) =>
  authors.map((author, i) => {
    const number = i + 1
    return pr(number, {
      title: `Step ${number}`,
      author,
      baseRef: number === 1 ? 'main' : `b${number - 1}`,
      baseOid: number === 1 ? 'base' : `h${number - 1}`,
      headRef: `b${number}`,
      url: `https://github.com/o/r/pull/${number}`,
      ...extra(number),
    })
  })

async function worldWithStack(authors = [me, me, me], extra?: Parameters<typeof chain>[1]) {
  const world = createWorld()
  world.github.seed(
    ...chain(authors, extra).map(pullRequest => {
      if (pullRequest.number === 3) {
        const main = codeThread(pullRequest, 'main', {
          key: 'o/r#3:main',
          kind: 'main',
          remoteId: pullRequest.nodeId,
          path: null,
          lineRange: null,
        })
        const events = [comment(main.key, pullRequest.key, anna, '2025-12-31T09:00:00Z')]
        return snapshot(pullRequest, { threads: [main], events })
      }
      if (pullRequest.number !== 2) return snapshot(pullRequest)
      const thread = codeThread(pullRequest, 'T1')
      const events = [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z')]
      return snapshot(pullRequest, { threads: [thread], events })
    }),
  )
  await addRepoToDb(world, 'o/r')
  return world
}

/** Commits and diffs to add to the stack's history. */
interface MoreHistory {
  parents?: Record<string, string[]>
  diffs?: Record<string, FileChange[]>
}

/**
 * A checkout with the stack's heads, `base ← h1 ← h2 ← h3`: PR 1 changes a.ts, PR 2 a.ts and b.ts, PR 3 c.ts.
 * `more` adds commits and diffs to it.
 */
async function withStackHistory(world: World, more: MoreHistory = {}) {
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { base: [], h1: ['base'], h2: ['h1'], h3: ['h2'], ...more.parents },
    diffs: {
      'base..h1': [fileChange('a.ts')],
      'h1..h2': [fileChange('a.ts'), fileChange('b.ts')],
      'h2..h3': [fileChange('c.ts')],
      'base..h3': [fileChange('a.ts'), fileChange('b.ts'), fileChange('c.ts')],
      ...more.diffs,
    },
  })
  await addSettingToDb(world, 'checkouts', { 'o/r': CHECKOUT })
}

/**
 * anna's stack, which asks the viewer for a review. The viewer last looked at it on `g3`, PR 3's head
 * before anna pushed `h3` to it, which added c.ts.
 */
async function lookedStackWorld(more: MoreHistory = {}) {
  const world = await worldWithStack([anna, anna, anna], () => ({ reviewRequests: [{ kind: 'user', login: 'me' }] }))
  await withStackHistory(world, {
    parents: { g3: ['h2'], ...more.parents },
    diffs: { 'base..g3': [fileChange('a.ts'), fileChange('b.ts')], ...more.diffs },
  })
  world.github.updatePullRequest('o/r#3', {}, [
    {
      id: 'P3-h3',
      kind: 'push',
      prKey: 'o/r#3',
      at: '2025-12-31T11:00:00Z',
      actor: anna,
      commit: 'h3',
      replacedCommit: 'g3',
    },
  ])
  for (const n of [1, 2, 3]) {
    await addSeenHeadsToDb(world, `stack:o/r#${n}`, { last: { head: 'g3', at: '2025-12-31T09:30:00Z' }, before: null })
  }
  return world
}

/** Merges a PR on GitHub. The app finds out at its next sync. */
function merge(world: World, prKey: string) {
  const at = '2026-01-02T00:00:00Z'
  world.github.updatePullRequest(prKey, { status: 'closed', merged: true, closedAt: at, updatedAt: at })
}

const mergeFirst = (world: World) => merge(world, 'o/r#1')

describe('stack pages', () => {
  it('opening a stack page from any of its PRs names it by the top one', async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)

    expect(app.place()).toEqual({ kind: 'stack', prKey: 'o/r#3', threadKey: null })
    expect(app.stackTab()).toBe('prs')
    expect(app.stackPage()).toEqual({ title: 'Stack #1', prs: [3, 2, 1] })
  })

  it("picking a thread on the stack's search loads no pr's files, as the stack shows its own", async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openStackPage(1)
    await app.search('comment')
    await app.pickThreadFound('o/r#2:t:T1')

    expect(app.currentPr()).toBe(2)
    expect(world.github.calls('fetchPrFiles')).toBe(0)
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

  it('back goes past a stack page whose stack is gone', async () => {
    const world = await worldWithStack([me, me])
    world.github.seed(snapshot(pr(9, { title: 'Elsewhere', author: me, baseRef: 'main', headRef: 'other' })))
    const app = await boot(world)
    await app.openPr(9)
    await app.openStackPage(1)
    await app.openPr(1)

    mergeFirst(world)
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.back()

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#9' })
  })

  it('back returns to a stack page whose top pr merged, as the rest of the stack', async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openStackPage(1)
    await app.openPr(2)

    merge(world, 'o/r#3')
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.back()

    expect(app.place()).toMatchObject({ kind: 'stack', prKey: 'o/r#2' })
    expect(app.stackPage()?.prs).toEqual([2, 1])
  })

  it('the top pr merging keeps the stack page, without a step back to the same page', async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openPr(1)
    await app.openStackPage(1)

    merge(world, 'o/r#3')
    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(app.place()).toMatchObject({ kind: 'stack', prKey: 'o/r#2' })

    await app.back()
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
  })

  it('opening a stack again after a pr was added on top is no second step', async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openPr(1)
    await app.openStackPage(1)

    world.github.seed(snapshot(pr(4, { title: 'Step 4', author: me, baseRef: 'b3', baseOid: 'h3', headRef: 'b4' })))
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.openStackPage(1)
    expect(app.stackPage()?.prs).toEqual([4, 3, 2, 1])

    await app.back()
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
  })

  it('a restart on a stack page whose stack is gone shows its pr', async () => {
    const world = await worldWithStack([me, me])
    const first = await boot(world)
    await first.openStackPage(1)
    mergeFirst(world)
    await first.passTime(FOCUSED_INTERVAL_MS)
    first.shutdown()
    // Saved before the sync that ended the stack.
    await addSettingToDb(world, 'lastView', {
      selection: { kind: 'stack', prKey: 'o/r#2' },
      threadKey: null,
      prTab: 'conversation',
      stackTab: 'prs',
    })

    const app = await boot(world)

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
    await app.shortcut('resolve')
    await app.shortcut('goPrView')
    expect(world.copied).toEqual([])
    expect(world.github.writes).toEqual([])
    expect(app.place()).toMatchObject({ kind: 'stack', prKey: 'o/r#3' })
  })

  it("a stack's conversation lists every member's threads", async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)
    await app.showStackTab('conversation')

    expect(app.conversationTab().listed).toEqual(expect.arrayContaining(['o/r#2:t:T1', 'o/r#3:main']))
  })

  it("a reply on a stack page goes to that thread's pr", async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    const thread = codeThread(chain([me, me, me])[1]!, 'T1')
    await app.openStackPage(1)
    await app.showStackTab('conversation')
    await app.openThread(thread.key)
    app.type(thread.key, 'On it')

    await app.send(thread.key)

    expect(world.github.writes).toEqual([{ method: 'replyToThread', args: [thread.remoteId, 'On it', null] }])
    expect(app.place().kind).toBe('stack')
  })

  it("j, k and n move a cursor through the stack page's prs, and enter opens one", async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)
    await app.shortcut('nextThread')
    expect(app.stackCursor()).toBe(3)
    await app.shortcut('nextThread')
    expect(app.stackCursor()).toBe(2)
    await app.shortcut('previousThread')
    expect(app.stackCursor()).toBe(3)
    await app.shortcut('openHighlighted')
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#3' })
    expect(app.prTab()).toBe('conversation')
  })

  it('g s from a pr puts the cursor on that pr', async () => {
    const app = await boot(await worldWithStack())
    await app.openPr(2)
    await app.shortcut('goStack')
    expect(app.stackCursor()).toBe(2)
    await app.shortcut('nextThread')
    expect(app.stackCursor()).toBe(1)
  })

  it('n moves the cursor to the next pr that is yours', async () => {
    // Anna asks the viewer to review the PRs above the bottom one, which is the viewer's draft.
    const world = await worldWithStack([me, anna, anna], number => ({
      isDraft: number === 1,
      reviewRequests: number > 1 ? [{ kind: 'user', login: 'me' }] : [],
    }))
    const app = await boot(world)
    await app.openStackPage(1)

    // It goes by the stack's order, top first, and wraps past the draft.
    await app.shortcut('nextNeedingYou')
    expect(app.stackCursor()).toBe(3)
    await app.shortcut('nextNeedingYou')
    expect(app.stackCursor()).toBe(2)
    await app.shortcut('nextNeedingYou')
    expect(app.stackCursor()).toBe(3)
  })

  it("t c, t s and t p switch the stack page's tabs", async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)
    await app.shortcut('goConversation')
    expect(app.stackTab()).toBe('conversation')
    await app.shortcut('goSearch')
    expect(app.stackTab()).toBe('search')
    await app.shortcut('goStackPrs')
    expect(app.stackTab()).toBe('prs')
    expect(app.place().kind).toBe('stack')
  })

  it('g s on the stack page leaves its tab, as t p shows the prs', async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)
    await app.shortcut('goConversation')
    await app.shortcut('goStack')
    expect(app.stackTab()).toBe('conversation')
  })

  it('g s on a thread of a stacked pr in the inbox opens its stack page', async () => {
    const app = await boot(await worldWithStack())
    await app.openThread(codeThread(chain([me, me, me])[1]!, 'T1').key)
    expect(app.place()).toMatchObject({ kind: 'folder', id: 'inbox' })

    await app.shortcut('goStack')

    expect(app.place()).toMatchObject({ kind: 'stack', prKey: 'o/r#3' })
  })

  it("the stack's menu copies its links bottom first, its top's checkouts and its name", async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openStackPage(2)
    await app.stackMenu('copy links')
    await app.stackMenu('copy checkout')
    await app.stackMenu('copy local checkout')
    await app.stackMenu('copy name')
    expect(world.copied).toEqual([
      [1, 2, 3].map(n => `https://github.com/o/r/pull/${n}`).join('\n'),
      'gh pr checkout 3',
      'git switch b3',
      'Stack #1',
    ])
  })

  it("c t, c c and c o on a stack page copy its name and its top's checkouts, even with a member's thread open", async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('conversation')
    await app.openThread('o/r#2:t:T1')

    await app.shortcut('copyTitle')
    await app.shortcut('copyCheckout')
    await app.shortcut('copyLocalCheckout')

    expect(world.copied).toEqual(['Stack #1', 'gh pr checkout 3', 'git switch b3'])
  })

  it("mod+r on a stack page reads every pr of the stack again, not only the open thread's", async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('conversation')
    await app.openThread('o/r#2:t:T1')
    world.github.updatePullRequest('o/r#1', { title: 'Step one', updatedAt: '2025-12-31T13:00:00Z' })
    world.github.updatePullRequest('o/r#3', { title: 'Step three', updatedAt: '2025-12-31T13:00:00Z' })

    await app.shortcut('refreshPr')

    expect(app.prInfo(1).title).toBe('Step one')
    expect(app.prInfo(3).title).toBe('Step three')
  })

  it('stepping stops at the ends and only works on a pr page', async () => {
    const app = await boot(await worldWithStack())
    await app.openPr(2)
    await app.shortcut('stackUp')
    expect(app.place().prKey).toBe('o/r#3')
    await app.shortcut('stackUp')
    expect(app.place().prKey).toBe('o/r#3') // the top: nothing above
    await app.showTab('files')
    await app.shortcut('stackDown')
    expect(app.place().prKey).toBe('o/r#2')
    expect(app.prTab()).toBe('files') // the tab stays
    await app.shortcut('stackDown')
    await app.shortcut('stackDown')
    expect(app.place().prKey).toBe('o/r#1') // the bottom
    await app.openStackPage(1)
    await app.shortcut('stackDown')
    expect(app.place().kind).toBe('stack')
  })

  it("the combined diff lists the stack's files with badges", async () => {
    const world = await worldWithStack()
    await withStackHistory(world)
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')

    expect(app.files().map(f => f.path)).toEqual(['a.ts', 'b.ts', 'c.ts'])
    expect(app.files().every(f => f.seen === null)).toBe(true)
    expect(app.fileBadges('a.ts')).toEqual([1, 2])
    expect(app.fileBadges('c.ts')).toEqual([3])
    expect(app.tabCounts().files).toBe('3')
    // PR-wide keys have no PR here either.
    expect(app.currentPr()).toBeNull()
  })

  it("the stack's files don't show the pr's files it came from", async () => {
    const world = await worldWithStack()
    await withStackHistory(world)
    world.github.setFiles('o/r#2', [fileChange('only-in-pr-2.ts')])
    const app = await boot(world)
    await app.openFiles(2)
    await app.shortcut('goStack')
    await app.shortcut('goFiles')

    expect(app.stackTab()).toBe('files')
    expect(app.files().map(f => f.path)).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })

  it('a stack without a checkout says so on its files tab', async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)
    await app.showStackTab('files')
    expect(app.files()).toEqual([])
    expect(app.needsCheckout()).toBe(true)
  })

  it('a stack load that failed is tried again when the window is focused', async () => {
    const world = await worldWithStack()
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'], h2: ['h1'], h3: ['h2'] },
      unfetched: ['h3'],
      diffs: {
        'base..h1': [fileChange('a.ts')],
        'h1..h2': [fileChange('b.ts')],
        'h2..h3': [fileChange('c.ts')],
        'base..h3': [fileChange('a.ts'), fileChange('b.ts'), fileChange('c.ts')],
      },
    })
    await addSettingToDb(world, 'checkouts', { 'o/r': CHECKOUT })
    world.git.failFetch('Could not resolve host')
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')
    expect(app.files()).toEqual([])

    await app.focus(false)
    await app.focus(true)

    expect(app.files().map(f => f.path)).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })

  it("clearing the checkout on the stack's files tab clears its files", async () => {
    const world = await worldWithStack()
    await withStackHistory(world)
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')

    await app.setCheckout('o/r', null)

    expect(app.files()).toEqual([])
    expect(app.needsCheckout()).toBe(true)
  })

  it('"open in #1" opens that pr\'s files tab at the file', async () => {
    const world = await worldWithStack()
    await withStackHistory(world)
    world.github.setFiles('o/r#1', [fileChange('a.ts')])
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')

    await app.openFileIn('a.ts', 1)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.prTab()).toBe('files')
    expect(app.selectedFile()).toBe('a.ts')
  })

  it("a main-line thread shows in the stack's diff, and can't take a new comment", async () => {
    const world = await worldWithStack()
    await withStackHistory(world)
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')

    expect(app.fileThreads('a.ts')).toEqual(['o/r#2:t:T1'])
    expect(app.canCommentOn('a.ts')).toBe(false)
  })

  it("seen and comment keys do nothing on the stack's files", async () => {
    const world = await worldWithStack()
    await withStackHistory(world)
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')

    await app.shortcut('nextThread')
    expect(app.selectedFile()).toBe('b.ts')
    await app.shortcut('toggleSeen')
    await app.shortcut('openInEditor')
    await app.shortcut('openOnGitHub')

    expect(app.fileOnScreen()).toEqual({ path: 'b.ts', seen: null })
    expect(world.github.writes).toEqual([])
    expect(world.opened).toEqual([])
  })

  it("whole file reads a stack's file at its base and its top's head", async () => {
    const world = await worldWithStack()
    await withStackHistory(world)
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')

    expect(await app.fileContents('a.ts')).toEqual({
      old: `a.ts at base, from ${CHECKOUT}`,
      new: `a.ts at h3, from ${CHECKOUT}`,
    })
  })

  it("a thread in someone else's stack's diff offers to start a review on its own pr", async () => {
    const world = await worldWithStack([anna, anna, anna])
    await withStackHistory(world)
    const app = await boot(world)
    await app.openStackPage(1)
    await app.showStackTab('files')

    expect(app.replyActions('o/r#2:t:T1')).toEqual(['Send now', 'Start review'])
  })

  it('the pill shows on a stack someone else pushed to', async () => {
    const app = await boot(await lookedStackWorld())
    await app.openStackPage(1)
    await app.settle()

    expect(app.pill()).toEqual({ label: '1 push since you looked', color: 'primary' })
    expect(app.startingPoint()).toEqual({ kind: 'all' })
  })

  it('since you looked filters both tabs', async () => {
    const app = await boot(await lookedStackWorld())
    await app.openStackPage(1)
    await app.takePill()

    expect(app.startingPoint()).toEqual({ kind: 'looked' })
    await app.showStackTab('conversation')
    expect(app.conversationTab().listed).toEqual(['o/r#2:t:T1']) // anna's 10:00 comment, after the 09:30 look
    // Anna's 09:00 comment, before it, and the main threads of PRs 1 and 2, which have none.
    expect(app.conversationTab().quiet).toEqual(['o/r#3:main', 'o/r#1:main', 'o/r#2:main'])
    await app.showStackTab('files')
    expect(app.tabCounts().files).toBe('1') // only c.ts changed since g3
  })

  it('since you looked lists a side branch’s thread with news, but not one whose code only looks changed', async () => {
    // PR 4 branches off PR 1, beside the main line's PR 2, so its code isn't in the stack's heads.
    const world = await lookedStackWorld({ parents: { h4: ['h1'] }, diffs: { 'base..h4': [fileChange('a.ts')] } })
    const side = pr(4, { author: anna, baseRef: 'b1', baseOid: 'h1', headRef: 'b4', headOid: 'h4' })
    const news = codeThread(side, 'T4')
    // The viewer's question on c.ts, before the look. PR 3 changed c.ts since, but not PR 4's c.ts.
    const asked = codeThread(side, 'T5', { path: 'c.ts', originalRange: { start: 1, end: 1 } })
    world.github.seed(
      snapshot(side, {
        threads: [news, asked],
        events: [
          comment(news.key, side.key, anna, '2025-12-31T10:30:00Z'),
          { ...comment(asked.key, side.key, me, '2025-12-31T09:00:00Z'), commit: 'h4' },
        ],
      }),
    )
    const app = await boot(world)
    await app.openStackPage(1)
    await app.takePill()
    await app.showStackTab('conversation')

    expect(app.stackPage()?.prs).toEqual([3, 2, 4, 1])
    expect(app.startingPoint()).toEqual({ kind: 'looked' })
    expect(app.conversationTab().listed).toEqual(['o/r#4:t:T4', 'o/r#2:t:T1'])
    expect(app.conversationTab().quiet).toContain(asked.key)
  })

  it('arriving at a stack page records its look under every member', async () => {
    const world = await lookedStackWorld()
    const app = await boot(world)
    await app.openStackPage(2)
    expect(app.arrivedAt()).toBeNull()
    const stored = await new SqliteStore(world.db).loadSeenHeads()
    for (const n of [1, 2, 3]) expect(stored[`stack:o/r#${n}`]?.last.head).toBe('h3')
  })

  it('stepping does nothing on a thread open in a folder', async () => {
    const app = await boot(await worldWithStack())
    await app.openThread(codeThread(chain([me, me, me])[1]!, 'T1').key)
    const before = app.place()

    await app.shortcut('stackDown')
    await app.shortcut('stackUp')

    expect(app.place()).toEqual(before)
  })
})
