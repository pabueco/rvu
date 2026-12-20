import type { AgentResponse, Item } from '@core/agents/reports'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, type DefineComponent } from 'vue'
import type ItemComponent from '~/components/agent/Item.vue'
import type NoteFieldComponent from '~/components/agent/NoteField.vue'
import type ReferencesComponent from '~/components/agent/References.vue'
import type ThreadLinesComponent from '~/components/agent/ThreadLines.vue'
import { CHECKOUT, claude } from './harness/commentedPr'
import { SAVE_DELAY_MS, type App } from './harness/driver'
import {
  answerOf,
  around,
  item1,
  itemOn,
  neverPushed,
  openReportedApp,
  PR_FOLDER,
  reportBy,
  reporter,
  reportTool,
} from './harness/reportedPr'

const told = (key: string, extra: Partial<Item> = {}) =>
  itemOn({ key, title: `Item ${key}`, needsYou: false, ...extra })

const agreed = { kind: 'agree', note: '', at: '2025-12-31T11:00:00Z' } as const

/** The same, with PR 1's Agent tab on screen. */
async function openTab(...args: Parameters<typeof openReportedApp>) {
  const opened = await openReportedApp(...args)
  await opened.app.openPr(1)
  await opened.app.showTab('agent')
  return opened
}

/** The newest agent run calls `answer`, and ends. */
async function answerChat(app: App) {
  const { runId } = app.world.runs.startedPiped.at(-1)!
  const reply = app.world.agents.call(runId, 'answer', { text: 'Yes, I am.' })
  await app.settle()
  app.world.runs.end(runId, 0)
  await app.settle()
  return reply
}

describe('the list', () => {
  it('the tab counts the items that need the user, and not the answered ones', async () => {
    const items = [itemOn(), itemOn({ key: 'i2', answer: agreed }), told('i3'), itemOn({ key: 'i4' })]
    const { app, waiting } = await openTab([{ report: reportBy(), items }])
    // An unread answer keeps its dot in the list, and isn't in the count.
    await app.askAgent(1, { threadKey: waiting.key }, 'Why rename it?')
    await answerChat(app)

    expect(app.agentTabCount()).toBe(2)

    await app.answerItem(1, 'i1', 'done')

    expect(app.agentTabCount()).toBe(1)
  })

  it('a PR opens on the first item that needs the user', async () => {
    const { app } = await openTab([
      { report: reportBy({ key: 'r1', at: '2026-01-01T08:00:00Z' }), items: [told('i1'), itemOn({ key: 'i2' })] },
      { report: reportBy({ key: 'r2', at: '2026-01-01T09:00:00Z' }), items: [told('i3', { reportKey: 'r2' })] },
    ])

    // r2 has nothing to decide, so it starts collapsed.
    expect(app.agentList()).toEqual(['r2', 'r1', 'i1', 'i2'])
    expect(app.agentSelection()).toBe('i2')
  })

  it('else on the first entry', async () => {
    const { app } = await openTab([{ report: reportBy(), items: [told('i1')] }])

    expect(app.agentList()).toEqual(['r1'])
    expect(app.agentSelection()).toBe('r1')
  })

  it('another PR opens on its own item, also one with the same key', async () => {
    const second = reportBy({ prKey: 'o/r#2' })
    const { app, world } = await openReportedApp([
      { report: reportBy(), items: [itemOn(), itemOn({ key: 'i2' })] },
      { report: second, items: [told('i2', { prKey: 'o/r#2' }), itemOn({ prKey: 'o/r#2', key: 'i3' })] },
    ])
    world.github.seed(snapshot(pr(2)))
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.openPr(1)
    await app.showTab('agent')
    await app.selectOnAgentTab({ kind: 'item', key: 'i2' })

    await app.openPr(2)
    await app.showTab('agent')

    expect(app.agentSelection()).toBe('i3')
  })

  it('j and k step through headings, the items of open reports, and questions', async () => {
    const { app, waiting } = await openTab([{ report: reportBy(), items: [itemOn(), told('i2')] }])
    await app.passTime(1000)
    const question = await app.askAgent(1, { threadKey: waiting.key }, 'Why rename it?')
    expect(app.agentList()).toEqual([question, 'r1', 'i1', 'i2'])
    expect(app.agentSelection()).toBe('i1')

    const seen: (string | null)[] = []
    for (const key of ['nextThread', 'previousThread', 'previousThread', 'previousThread'] as const) {
      await app.shortcut(key)
      seen.push(app.agentSelection())
    }

    expect(seen).toEqual(['i2', 'i1', 'r1', question])
  })

  it('n goes to the next item that needs the user, and opens its report', async () => {
    const { app } = await openTab([
      { report: reportBy({ key: 'r1', at: '2026-01-01T08:00:00Z' }), items: [itemOn({ key: 'i1' })] },
      {
        report: reportBy({ key: 'r2', at: '2026-01-01T09:00:00Z' }),
        items: [
          itemOn({ key: 'i2', reportKey: 'r2' }),
          told('i3', { reportKey: 'r2' }),
          itemOn({ key: 'i4', reportKey: 'r2' }),
        ],
      },
    ])
    await app.toggleReport('r1')
    expect(app.agentSelection()).toBe('i2')

    const seen: (string | null)[] = []
    for (let press = 0; press < 3; press++) {
      await app.shortcut('nextNeedingYou')
      seen.push(app.agentSelection())
    }

    expect(seen).toEqual(['i4', 'i1', 'i2'])
    expect(app.agentList()).toEqual(['r2', 'i2', 'i3', 'i4', 'r1', 'i1'])
  })

  it('n stays where it is with nothing left to decide', async () => {
    const { app } = await openTab([{ report: reportBy(), items: [itemOn({ answer: agreed }), told('i2')] }])

    await app.shortcut('nextNeedingYou')

    expect(app.agentSelection()).toBe('r1')
  })

  it('collapsing a report takes the selection from its item to its heading', async () => {
    const { app } = await openTab([{ report: reportBy(), items: [itemOn()] }])

    await app.toggleReport('r1')

    expect(app.agentList()).toEqual(['r1'])
    expect(app.agentSelection()).toBe('r1')

    await app.toggleReport('r1')

    expect(app.agentList()).toEqual(['r1', 'i1'])
    expect(app.agentSelection()).toBe('r1')
  })

  it('an agent reporting more leaves the selection where it is', async () => {
    const { app } = await openTab([{ report: reportBy(), items: [itemOn()] }])
    await app.runAction('address', 1, { fresh: true })

    await reportTool(app, 'report', { title: 'More', introduction: 'One more.' })
    await reportTool(app, 'report_item', { report: 'r2', title: 'Another', text: 'Look.', needs_you: true })

    expect(app.agentList()).toEqual(['r2', 'i2', 'r1', 'i1'])
    expect(app.agentSelection()).toBe('i1')
  })
})

describe('answering an item', () => {
  it('answering the last open item leaves its report open, with the item selected', async () => {
    const { app } = await openTab([{ report: reportBy(), items: [itemOn(), told('i2')] }])

    await app.shortcut('agree')

    expect(app.agentTabCount()).toBe(0)
    expect(app.agentList()).toEqual(['r1', 'i1', 'i2'])
    expect(app.agentSelection()).toBe('i1')
  })

  it('so does an agent that responds done to it', async () => {
    const { app } = await openTab()
    await app.runAction('address', 1, { fresh: true })

    await reportTool(app, 'respond_to_item', { item: 'i1', response: 'done', note: 'Fixed.' })

    expect(item1(app).responses).toMatchObject([{ kind: 'done', agent: { name: 'Claude Code' } }])
    expect(app.agentSelection()).toBe('i1')
    expect(app.agentList()).toEqual(['r1', 'i1'])
  })

  it('A, D and X answer the item, and again take it back', async () => {
    const { app } = await openTab()

    for (const [key, kind] of [
      ['agree', 'agree'],
      ['markDone', 'done'],
      ['toggleSelecting', 'dismiss'],
    ] as const) {
      await app.shortcut(key)
      expect(answerOf(app)).toBe(kind)

      await app.shortcut(key)
      expect(answerOf(app)).toBeNull()
    }
  })

  it('they leave the item alone away from the tab, and with a heading selected', async () => {
    const { app, answered } = await openTab()
    await app.selectOnAgentTab({ kind: 'report', key: 'r1' })
    const press = async () => {
      for (const key of ['agree', 'markDone', 'toggleSelecting', 'reply', 'copyForAgent'] as const) {
        await app.shortcut(key)
      }
    }

    await press()
    await app.selectOnAgentTab({ kind: 'item', key: 'i1' })
    await app.openThread(answered.key)
    await app.showTab('conversation')
    const state = app.threadState(answered.key)
    await press()

    expect(item1(app)).toMatchObject({ answer: null, draft: null })
    expect(state).not.toBe('done')
    expect(app.threadState(answered.key)).toBe('done')
  })

  it('X still selects PRs on the Overview', async () => {
    const { app } = await openTab()
    await app.select('overview')
    expect(app.selectingPrs()).toBe(false)

    await app.shortcut('toggleSelecting')

    expect(app.selectingPrs()).toBe(true)
    expect(answerOf(app)).toBeNull()
  })

  it('C A copies the item, without agreeing', async () => {
    const { app, world } = await openTab()

    await app.shortcut('copyForAgent')

    expect(world.copied).toHaveLength(1)
    expect(world.copied[0]).toContain('i1: Drops rows (PR #1, read at h1)')
    expect(answerOf(app)).toBeNull()
  })
})

describe('Comment on the PR', () => {
  const text = 'Drops rows.\n\nThe last page is never sent [1].\n\n[1] `a.ts:1-5`'
  const onLine3 = { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 3 }

  it("drafts it on the item's lines and agrees", async () => {
    const { app } = await openTab()

    await app.shortcut('reply')

    expect(app.newComments(1, 'a.ts')).toEqual([{ place: onLine3, body: text, commit: 'h1' }])
    expect(answerOf(app)).toBe('agree')
    expect(app.agentTabCount()).toBe(0)

    // Taking the answer back leaves what was drafted.
    await app.shortcut('agree')
    expect(answerOf(app)).toBeNull()
    expect(app.newComments(1, 'a.ts')).toHaveLength(1)
  })

  it('keeps the note of an item already agreed with', async () => {
    const { app } = await openTab()
    await app.answerItem(1, 'i1', 'agree', 'But keep it short')

    await app.commentOnItem(1, 'i1')

    expect(item1(app).answer).toMatchObject({ kind: 'agree', note: 'But keep it short' })
  })

  it('replies if the item references a comment', async () => {
    const about = (threadKey: string) => itemOn({ references: [around, { kind: 'comment', threadKey }] })
    const { app, answered } = await openTab([{ report: reportBy(), items: [about('o/r#1:t:T1')] }])

    await app.commentOnItem(1, 'i1')

    expect(app.draftText(answered.key)).toContain('Drops rows.')
    expect(app.newComments(1, 'a.ts')).toEqual([])
    expect(app.itemDraft(1, 'i1')).toBe(answered.key)
    expect(answerOf(app)).toBe('agree')
  })

  it('is disabled for a comment in the user’s own review, which takes no reply', async () => {
    const own = codeThread(pr(1), 'own', { path: 'a.ts', can: { reply: false, resolve: false, unresolve: false } })
    const references = [{ kind: 'comment', threadKey: own.key }] as const
    const { app, world, seeded } = await openTab([
      { report: reportBy(), items: [itemOn({ references: [...references] })] },
    ])
    const rename = { ...comment(own.key, own.prKey, me, '2025-12-31T10:20:00Z', 'Rename'), pending: true }
    world.github.seed({
      ...seeded,
      pr: { ...seeded.pr, updatedAt: new Date().toISOString() },
      threads: [...seeded.threads, own],
      events: [...seeded.events, rename],
      pendingReview: { id: 'rv1' },
    })
    await app.passTime(FOCUSED_INTERVAL_MS)
    const sentence = 'That comment is in your review, which isn’t submitted yet.'

    expect(app.commentBlocker(1, 'i1')).toBe(sentence)
    await app.shortcut('reply')

    expect(world.toasts.map(toast => toast.title)).toEqual([sentence])
    expect(app.draftText(own.key)).toBeNull()
    expect(app.itemDraft(1, 'i1')).toBeNull()
    expect(answerOf(app)).toBeNull()
  })

  it('goes after a reply already being written', async () => {
    const references = [{ kind: 'comment', threadKey: 'o/r#1:t:T1' }] as const
    const { app, answered } = await openTab([{ report: reportBy(), items: [itemOn({ references: [...references] })] }])
    app.type(answered.key, 'One thing:')

    await app.commentOnItem(1, 'i1')

    expect(app.draftText(answered.key)).toMatch(/^One thing:\n\nDrops rows\./)
    expect(app.itemDraft(1, 'i1')).toBe(answered.key)
  })

  it('takes a reply that waits for the next push out of the queue', async () => {
    const references = [{ kind: 'comment', threadKey: 'o/r#1:t:T1' }] as const
    const { app, answered } = await openTab([{ report: reportBy(), items: [itemOn({ references: [...references] })] }])
    app.type(answered.key, 'Fixed in {commit}')
    await app.queueForPush(answered.key)
    expect(app.draftStatus(answered.key)).toMatchObject({ status: 'queued' })

    await app.commentOnItem(1, 'i1')

    expect(app.draftText(answered.key)).toMatch(/^Fixed in \{commit\}\n\nDrops rows\./)
    expect(app.draftStatus(answered.key)).toMatchObject({ status: 'held' })
  })

  it('names another item by its title', async () => {
    const references = [around, { kind: 'item', itemKey: 'i2' }] as const
    const { app } = await openTab([
      { report: reportBy(), items: [itemOn({ references: [...references] }), told('i2')] },
    ])

    await app.commentOnItem(1, 'i1')

    expect(app.newComments(1, 'a.ts')[0]!.body).toMatch(/\n\[2\] Item i2$/)
  })

  it('says so when that comment is gone, and leaves the item as it is', async () => {
    const references = [{ kind: 'comment', threadKey: 'o/r#1:t:gone' }] as const
    const { app, world } = await openTab([{ report: reportBy(), items: [itemOn({ references: [...references] })] }])

    await app.shortcut('reply')

    expect(world.toasts.map(toast => toast.title)).toEqual(['That comment isn’t there any more.'])
    expect(answerOf(app)).toBeNull()
  })

  it("is placed on the PR's lines when the agent read them below uncommitted ones", async () => {
    const changed = { ...around, start: 5, end: 5 }
    const unchanged = { ...around, start: 2, end: 3 }
    const { app } = await openTab([
      { report: reportBy(), items: [itemOn({ references: [changed, unchanged], code: neverPushed })] },
    ])

    await app.commentOnItem(1, 'i1')

    const body = 'Drops rows.\n\nThe last page is never sent [1].\n\n[1] `a.ts:3`\n[2] `a.ts:1-2`'
    expect(app.newComments(1, 'a.ts')).toEqual([{ place: onLine3, body, commit: 'h1' }])
  })

  it('goes on the whole file, and names no lines, when some of them were never pushed', async () => {
    const { app } = await openTab([{ report: reportBy(), items: [itemOn({ code: neverPushed })] }])

    await app.commentOnItem(1, 'i1')

    const body = 'Drops rows.\n\nThe last page is never sent [1].\n\n[1] `a.ts`'
    expect(app.newComments(1, 'a.ts')).toEqual([{ place: { subject: 'file' }, body, commit: 'h1' }])
  })

  it('does the same when the code that was read is gone', async () => {
    const gone = { base: 'older', head: 'collected', snapshot: true }
    const { app } = await openTab([{ report: reportBy(), items: [itemOn({ code: gone })] }])

    await app.commentOnItem(1, 'i1')

    expect(app.newComments(1, 'a.ts')).toMatchObject([{ place: { subject: 'file' }, commit: 'h1' }])
    expect(app.newComments(1, 'a.ts')[0]!.body).toMatch(/\[1\] `a\.ts`$/)
  })

  it('follows a file renamed since the agent read it, with its lines or without', async () => {
    const inOld = { ...around, path: 'old.ts' }
    const { app, world } = await openTab([
      {
        report: reportBy(),
        items: [
          itemOn({ references: [{ ...inOld, start: 3, end: 3 }], code: neverPushed }),
          told('i2', { references: [inOld], code: { ...neverPushed, head: 'snap2' } }),
        ],
      },
    ])
    const renamed = { previousPath: 'old.ts', status: 'renamed' } as const
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { older: [], base: ['older'], h1: ['base'], snap1: ['h1'], snap2: ['h1'] },
      diffs: {
        'base..h1': [fileChange('a.ts', { patch: '@@ -3 +3 @@\n-const answer = 41\n+const answer = 42' })],
        'snap1..h1': [fileChange('a.ts', { ...renamed, patch: null })],
        'snap2..h1': [fileChange('a.ts', { ...renamed, patch: '@@ -1 +1 @@\n-// Mine\n+one' })],
      },
    })

    await app.commentOnItem(1, 'i1')
    await app.commentOnItem(1, 'i2')

    const [onLines, onFile] = app.newComments(1, 'a.ts')
    expect(onLines).toMatchObject({ place: onLine3, body: expect.stringMatching(/\[1\] `a\.ts:3`$/) as string })
    expect(onFile).toMatchObject({
      place: { subject: 'file' },
      body: expect.stringMatching(/\[1\] `a\.ts`$/) as string,
    })
  })

  it("is a reply also when git can't be asked about the lines it names, which go by their file then", async () => {
    const references = [{ kind: 'comment', threadKey: 'o/r#1:t:T1' }, around] as const
    const { app, world, answered } = await openReportedApp([
      { report: reportBy(), items: [itemOn({ references: [...references], code: neverPushed })] },
    ])
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'] },
      diffs: {},
      gone: ['base', 'h1'],
    })
    await app.openPr(1)

    await app.commentOnItem(1, 'i1')

    expect(app.draftText(answered.key)).toMatch(/\n\[2\] `a\.ts`$/)
  })

  it("after a push, is written on the head the item's lines are from", async () => {
    const { app, world } = await openTab()
    world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.commentOnItem(1, 'i1')

    expect(app.newComments(1, 'a.ts')).toEqual([{ place: onLine3, body: text, commit: 'h1' }])
  })

  it("goes on the whole file when its lines aren't in the PR's diff", async () => {
    const elsewhere = { ...around, start: 40, end: 42 }
    const { app } = await openTab([
      { report: reportBy(), items: [itemOn({ references: [elsewhere], code: neverPushed })] },
    ])

    await app.commentOnItem(1, 'i1')

    expect(app.newComments(1, 'a.ts')).toMatchObject([{ place: { subject: 'file' }, commit: 'h1' }])
  })

  it('says so when the PR doesn’t change the file', async () => {
    const { app, world } = await openTab([
      { report: reportBy(), items: [itemOn({ references: [{ kind: 'file', path: 'other.ts' }] })] },
    ])

    await app.shortcut('reply')

    expect(world.toasts.map(toast => toast.title)).toEqual(['This PR doesn’t change other.ts, so it can’t go there.'])
    expect(answerOf(app)).toBeNull()
  })

  it('does nothing for an item that points at nothing', async () => {
    const { app, world } = await openTab([{ report: reportBy(), items: [itemOn({ references: [] })] }])

    await app.shortcut('reply')

    expect(answerOf(app)).toBeNull()
    expect(world.toasts).toEqual([])
  })

  it('pressing it again opens the draft, and once that was sent it starts another', async () => {
    const { app } = await openTab()
    await app.commentOnItem(1, 'i1')
    const first = app.itemDraft(1, 'i1')!

    await app.commentOnItem(1, 'i1')

    expect(app.prTab()).toBe('files')
    expect(app.newComments(1, 'a.ts')).toHaveLength(1)
    expect(app.itemDraft(1, 'i1')).toBe(first)

    await app.sendComment(first)
    expect(app.itemDraft(1, 'i1')).toBeNull()
    await app.commentOnItem(1, 'i1')

    expect(app.newComments(1, 'a.ts')).toHaveLength(1)
    expect(app.itemDraft(1, 'i1')).not.toBe(first)
  })

  it('a later reply in the same thread isn’t the item’s', async () => {
    const references = [{ kind: 'comment', threadKey: 'o/r#1:t:T1' }] as const
    const { app, answered } = await openTab([{ report: reportBy(), items: [itemOn({ references: [...references] })] }])
    await app.commentOnItem(1, 'i1')
    await app.send(answered.key)
    expect(app.itemDraft(1, 'i1')).toBeNull()

    app.type(answered.key, 'Something else')
    await app.passTime(SAVE_DELAY_MS)

    expect(app.draftText(answered.key)).toBe('Something else')
    expect(app.itemDraft(1, 'i1')).toBeNull()
  })

  it('on lines from before the PR, goes on the old side of the file under its new name', async () => {
    const before = { ...around, path: 'old.ts', at: 'base' } as const
    const { app, world } = await openTab([{ report: reportBy(), items: [itemOn({ references: [before] })] }])
    const renamed = fileChange('a.ts', { previousPath: 'old.ts', status: 'renamed', patch: '@@ -3 +4 @@\n-old\n+new' })
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'] },
      diffs: { 'base..h1': [renamed] },
    })

    await app.commentOnItem(1, 'i1')

    expect(app.newComments(1, 'a.ts')).toMatchObject([
      { place: { subject: 'lines', side: 'old', startSide: 'old', start: 3, end: 3 }, commit: 'h1' },
    ])
  })

  it('answered differently while the commits are fetched, the item keeps that answer and the draft', async () => {
    const { app, world } = await openTab()
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'] },
      diffs: { 'base..h1': [fileChange('a.ts', { patch: '@@ -3 +3 @@\n-41\n+42' })] },
      unfetched: ['h1'],
    })
    const release = world.git.holdFetch()
    const commenting = app.commentOnItem(1, 'i1')
    await app.settle()
    expect(app.newComments(1, 'a.ts')).toEqual([])

    await app.answerItem(1, 'i1', 'dismiss')
    release()
    await commenting

    expect(answerOf(app)).toBe('dismiss')
    expect(app.newComments(1, 'a.ts')).toHaveLength(1)
    expect(app.itemDraft(1, 'i1')).not.toBeNull()
  })

  it('pressed twice at once, it drafts one comment', async () => {
    const { app } = await openTab()

    await Promise.all([app.commentOnItem(1, 'i1'), app.commentOnItem(1, 'i1')])

    expect(app.newComments(1, 'a.ts')).toHaveLength(1)
    expect(answerOf(app)).toBe('agree')
  })
})

describe('code changed since the report', () => {
  const push = async (app: App) => {
    app.world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)
  }

  it("says that the item's lines changed", async () => {
    const { app } = await openTab()
    expect(await app.itemChanged(1, 'i1')).toBe(false)

    await push(app)

    expect(await app.itemChanged(1, 'i1')).toBe(true)
  })

  it('says nothing about code that was never pushed', async () => {
    const { app } = await openTab([{ report: reportBy(), items: [itemOn({ code: neverPushed })] }])

    await push(app)

    expect(await app.itemChanged(1, 'i1')).toBe(false)
  })

  it("says nothing when git can't compare", async () => {
    const { app, world } = await openTab()
    world.git.setHistory(CHECKOUT, { repo: 'o/r', parents: { base: [], h1: ['base'] }, diffs: {}, gone: ['h2'] })

    await push(app)

    expect(await app.itemChanged(1, 'i1')).toBe(false)
    expect(world.git.fetches).toContainEqual(['h2'])
  })

  it('says nothing after a rebase that only moved the lines', async () => {
    const rewritten = { ...around, start: 20, end: 20 }
    const items = [itemOn(), itemOn({ key: 'i2', references: [rewritten] })]
    const { app, world } = await openTab([{ report: reportBy(), items }])
    // The new base has a line on top, and another line 20.
    const fromBase = fileChange('a.ts', { patch: '@@ -0,0 +1 @@\n+// New\n@@ -20 +21 @@\n-old\n+new' })
    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], newBase: ['base'], h1: ['base'], h2: ['newBase'] },
      diffs: { 'h1..h2': [fromBase] },
    })

    await push(app)

    expect(await app.itemChanged(1, 'i1')).toBe(false)
    expect(await app.itemChanged(1, 'i2')).toBe(true)
  })
})

describe("a report's session", () => {
  it("Continue goes on with the report's session, also after its run was trimmed", async () => {
    const { app, world } = await openTab()
    expect(app.runs()).toEqual([])
    expect(app.reportSession(1, 'r1')).toBe('Continue in terminal')

    await app.openReportSession(1, 'r1')

    expect(app.runs()).toMatchObject([{ status: 'running', agent: { id: 'claude', sessionId: 's1' } }])
    expect(world.runs.started.at(-1)).toMatchObject({ command: reporter.terminalContinueCommand, cwd: PR_FOLDER })
  })

  it('Show session shows it while it’s open', async () => {
    const { app, world } = await openTab()
    await app.openReportSession(1, 'r1')
    const [open] = app.runs()
    const started = world.runs.started.length

    expect(app.reportSession(1, 'r1')).toBe('Show session')
    await app.openReportSession(1, 'r1')

    expect(app.runPanel().shown).toBe(open!.id)
    expect(world.runs.started).toHaveLength(started)
  })

  it('there’s nothing to go on with once its worktree is gone', async () => {
    const { app, world } = await openTab()
    expect(app.reportSession(1, 'r1')).toBe('Continue in terminal')

    world.git.setWorktrees(CHECKOUT, [{ path: CHECKOUT, head: 'base', branch: 'main' }])
    await app.refreshWorktrees()

    expect(app.reportSession(1, 'r1')).toBeNull()
  })

  it('there’s nothing to go on with when the agent is gone, can’t continue, or its session isn’t known', async () => {
    const { app } = await openTab([
      { report: reportBy(), items: [itemOn()] },
      { report: reportBy({ key: 'r2', agent: null }), items: [told('i2', { reportKey: 'r2' })] },
      {
        report: reportBy({ key: 'r3', agent: { id: 'claude', name: 'Claude Code', sessionId: null } }),
        items: [told('i3', { reportKey: 'r3' })],
      },
    ])

    expect(app.reportSession(1, 'r2')).toBeNull()
    expect(app.reportSession(1, 'r3')).toBeNull()

    await app.defineAgents([claude])
    expect(app.reportSession(1, 'r1')).toBeNull()

    await app.defineAgents([])
    expect(app.reportSession(1, 'r1')).toBeNull()
  })
})

describe('deleting a report', () => {
  const two = [
    { report: reportBy({ at: '2026-01-01T09:00:00Z' }), items: [itemOn(), itemOn({ key: 'i2' })] },
    {
      report: reportBy({ key: 'r2', at: '2026-01-01T08:00:00Z' }),
      items: [told('i3', { reportKey: 'r2' }), itemOn({ key: 'i4', reportKey: 'r2' })],
    },
  ]

  it('takes its items and their chats', async () => {
    const { app, waiting } = await openTab(two)
    await app.askAgent(1, { itemKey: 'i1' }, 'Are you sure?')
    await answerChat(app)
    const other = await app.askAgent(1, { itemKey: 'i4' }, 'And here?')
    const question = await app.askAgent(1, { threadKey: waiting.key }, 'Why rename it?')

    await app.deleteReport(1, 'r1')

    const expectGone = (shown: App) => {
      expect(shown.reports(1).map(({ key }) => key)).toEqual(['r2'])
      expect(shown.items(1).map(({ key }) => key)).toEqual(['i3', 'i4'])
      expect(shown.questions(1).map(({ id }) => id)).toEqual([other, question])
    }
    expectGone(app)
    // Like any list that loses what it shows.
    expect(app.agentSelection()).toBe('i4')
    expectGone(await app.restart())
  })

  it('stops a chat being answered, and nothing it does later brings it back', async () => {
    const { app, world } = await openTab(two)
    await app.askAgent(1, { itemKey: 'i1' }, 'Are you sure?')
    const { runId } = world.runs.startedPiped[0]!

    await app.deleteReport(1, 'r1')
    expect(world.runs.cancelled).toEqual([runId])
    world.runs.end(runId, 0)
    await app.settle()

    expect(app.questions(1)).toEqual([])
    const again = await app.restart()
    expect(again.questions(1)).toEqual([])
    expect(again.items(1).map(({ key }) => key)).toEqual(['i3', 'i4'])
  })

  it('a chat whose answer is being prepared never starts', async () => {
    const { app, world } = await openTab(two)
    const release = world.agents.holdSnapshot()
    await app.askAgent(1, { itemKey: 'i1' }, 'Are you sure?')

    await app.deleteReport(1, 'r1')
    release()
    await app.settle()

    expect(world.runs.startedPiped).toEqual([])
    expect(world.agents.open.size).toBe(0)
    expect(app.questions(1)).toEqual([])
    expect((await app.restart()).questions(1)).toEqual([])
  })
})

describe("an item's chat", () => {
  it('an answer while away opens the item, in its report', async () => {
    const { app, world } = await openReportedApp([{ report: reportBy(), items: [told('i1'), told('i2')] }])
    await app.focus(false)
    await app.askAgent(1, { itemKey: 'i2' }, 'Are you sure?')
    await answerChat(app)
    expect(world.notifications).toMatchObject([{ title: 'Agent answered · Item i2' }])

    await app.clickNotification(0)

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.prTab()).toBe('agent')
    expect(app.agentSelection()).toBe('i2')
    expect(app.agentList()).toEqual(['r1', 'i1', 'i2'])
  })

  it('an answer on the item on screen is read at once, and doesn’t notify', async () => {
    const { app, world } = await openTab()
    await app.focus(true)
    await app.askAgent(1, { itemKey: 'i1' }, 'Are you sure?')
    const shown = await app.showAgentDetail()

    await answerChat(app)

    expect(app.questions(1)[0]!.readAt).not.toBeNull()
    expect(world.notifications).toEqual([])
    shown?.unmount()
  })
})

describe('the note', () => {
  const Slots = defineComponent((_, { slots }) => () => [slots.default?.(), slots.footer?.()])
  const Textarea = defineComponent({
    props: { modelValue: { type: String, default: '' } },
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        h('textarea', {
          value: props.modelValue,
          onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLTextAreaElement).value),
        }),
  })

  async function mountNote(app: App) {
    const module = (await import('~/components/agent/NoteField.vue')) as { default: typeof NoteFieldComponent }
    return mount(module.default, {
      props: { item: item1(app) },
      shallow: true,
      global: { stubs: { UTextarea: Textarea } },
    })
  }

  it('goes on being typed when an agent responds done to the item meanwhile', async () => {
    const noted = { ...agreed, note: 'Only the last page' }
    const { app } = await openTab([{ report: reportBy(), items: [itemOn({ answer: noted })] }])
    const note = await mountNote(app)
    await note.get('textarea').setValue('Only the last page, with a test')
    await app.runAction('address', 1, { fresh: true })

    await reportTool(app, 'respond_to_item', { item: 'i1', response: 'done', note: 'Fixed.' })
    await note.setProps({ item: item1(app) })
    await note.get('textarea').trigger('blur')
    await app.settle()

    expect(item1(app)).toMatchObject({
      answer: { kind: 'agree', note: 'Only the last page, with a test' },
      responses: [{ kind: 'done', note: 'Fixed.' }],
    })
    note.unmount()
  })

  it('is saved on its own item as the user goes to another one, or leaves', async () => {
    const items = [itemOn({ answer: agreed }), itemOn({ key: 'i2', answer: agreed })]
    const { app } = await openTab([{ report: reportBy(), items }])
    const module = (await import('~/components/agent/Item.vue')) as { default: typeof ItemComponent }
    const pane = mount(module.default, {
      props: { item: item1(app) },
      shallow: true,
      global: {
        stubs: { AgentConversation: Slots, AgentItemAnswers: false, AgentNoteField: false, UTextarea: Textarea },
      },
    })

    await pane.get('textarea').setValue('Only the last page')
    await pane.setProps({ item: item1(app, 'i2') })
    await app.settle()
    expect(pane.get('textarea').element.value).toBe('')

    await pane.get('textarea').setValue('With a test')
    pane.unmount()
    await app.settle()

    expect(item1(app).answer).toMatchObject({ note: 'Only the last page' })
    expect(item1(app, 'i2').answer).toMatchObject({ note: 'With a test' })
  })
})

describe('references of an item', () => {
  const LinkButton = defineComponent({
    props: { label: { type: String, required: true } },
    setup: props => () => h('button', props.label),
  })

  async function mountReferences(app: App, { references, code }: Item) {
    const module = (await import('~/components/agent/References.vue')) as { default: typeof ReferencesComponent }
    const list = mount(module.default, {
      props: { references, prKey: 'o/r#1', code },
      shallow: true,
      global: { stubs: { UButton: LinkButton } },
    })
    await app.settle()
    return list
  }

  it('a file links to Files while the PR changes it, also with no lines beside it', async () => {
    const { app, world } = await openTab()
    await app.runAction('address', 1, { fresh: true })
    await reportTool(app, 'report', { title: 'More', introduction: 'One more.' })
    const references = [{ path: 'a.ts' }]
    await reportTool(app, 'report_item', {
      report: 'r2',
      title: 'Split it',
      text: 'It does two things [1].',
      references,
    })
    const list = await mountReferences(app, item1(app, 'i2'))

    expect(list.findAll('button').map(link => link.text())).toEqual(['a.ts'])

    world.git.setHistory(CHECKOUT, {
      repo: 'o/r',
      parents: { base: [], h1: ['base'], h2: ['h1'] },
      diffs: { 'base..h2': [fileChange('b.ts')] },
    })
    world.github.push('o/r#1', 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(list.findAll('button')).toEqual([])
    expect(list.text()).toBe('[1]a.ts')
  })

  it('an item opens, also from another tab', async () => {
    const about = told('i1', { references: [{ kind: 'item', itemKey: 'i2' }] })
    const { app } = await openReportedApp([{ report: reportBy(), items: [about, told('i2')] }])
    await app.openPr(1)
    const list = await mountReferences(app, item1(app))
    expect(list.text()).toBe('[1]Item i2')

    await list.find('button').trigger('click')
    await app.settle()

    expect(app.prTab()).toBe('agent')
    expect(app.agentSelection()).toBe('i2')
  })
})

describe('the lines under an item', () => {
  it('an item marked on another item is a line under it, with its newest response', async () => {
    const disagreement: AgentResponse = {
      agent: { id: null, name: 'Codex' },
      kind: 'disagree',
      note: 'It saves fine.',
      references: [],
      code: null,
      runId: 'run-check',
      at: '2025-12-31T11:00:00Z',
    }
    const marked = told('i5', {
      title: 'Pasting a table row style stops the chart from saving',
      references: [{ kind: 'item', itemKey: 'i1', showHere: true }],
      responses: [disagreement],
    })
    const { app } = await openReportedApp([{ report: reportBy({ actionName: 'Problems' }), items: [itemOn(), marked] }])

    expect(await app.itemLines(1, 'i1')).toEqual([
      'Problems · Pasting a table row style stops the chart from saving · Codex disagrees',
    ])
  })
})

describe('the lines under a comment', () => {
  async function mountLines(threadKey: string) {
    const module = (await import('~/components/agent/ThreadLines.vue')) as { default: typeof ThreadLinesComponent }
    const list = mount(module.default, {
      props: { threadKey },
      shallow: true,
      // The items' lines are its own component's, which stays real.
      global: { stubs: { AgentMarkedItemLines: false } },
    })
    const lines = () =>
      list.findAllComponents<DefineComponent<{ lead: string; text: string }>>({ name: 'AgentThreadLine' })
    return { list, lines, texts: () => lines().map(line => [line.props('lead'), line.props('text')]) }
  }

  const itemOnComment = (threadKey: string, extra: Partial<Item> = {}) =>
    itemOn({ references: [{ kind: 'comment', threadKey, showHere: true }], title: 'The limit holds', ...extra })

  it('a thread has a line for each item marked on it, with the answer, and the question’s line stays', async () => {
    const items = [
      itemOnComment('o/r#1:t:T2'),
      itemOnComment('o/r#1:t:T2', { key: 'i2', title: 'It is tested' }),
      itemOnComment('o/r#1:t:T2', { key: 'i3', references: [{ kind: 'comment', threadKey: 'o/r#1:t:T2' }] }),
    ]
    const { app, waiting } = await openReportedApp([{ report: reportBy({ actionName: 'Review' }), items }])
    expect(waiting.key).toBe('o/r#1:t:T2')
    const { list, texts } = await mountLines(waiting.key)
    expect(texts()).toEqual([
      ['Review', 'The limit holds'],
      ['Review', 'It is tested'],
    ])

    await app.askAgent(1, { threadKey: waiting.key }, 'Why rename it?')
    await app.answerItem(1, 'i1', 'agree')

    expect(texts()).toEqual([
      ['You asked the agent', ''],
      ['Review', 'The limit holds · Agreed'],
      ['Review', 'It is tested'],
    ])
    list.unmount()
  })

  it('the line opens the item on its PR’s Agent tab', async () => {
    const items = [itemOn({ key: 'i1' }), itemOnComment('o/r#1:t:T2', { key: 'i2' })]
    const { app } = await openReportedApp([{ report: reportBy(), items }])
    const { list, lines } = await mountLines('o/r#1:t:T2')

    lines()[0]!.vm.$emit('open')
    await app.settle()

    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1' })
    expect(app.prTab()).toBe('agent')
    expect(app.agentSelection()).toBe('i2')
    list.unmount()
  })
})
