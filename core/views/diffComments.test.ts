import { describe, expect, it } from 'vitest'
import { deriveThreadViews, emptyLocalState } from '../domain/threadView'
import type { Actor, ConvEvent, NewCommentAnchor, PullSnapshot, ThreadRecord, Viewer } from '../domain/types'
import { newCommentDraft } from '../drafts/drafts'
import { item } from '../testing/builders'
import {
  commentItems,
  commentMenu,
  diffThreadsOf,
  drawnComments,
  isOutdated,
  shownItems,
  shownThreads,
  countsByPath,
  type CommentOptions,
  type DiffThread,
} from './diffComments'
import type { DiffItem } from './diffItems'

const viewer: Viewer = { login: 'me', teams: [] }
const me: Actor = { login: 'me', kind: 'user' }
const jade: Actor = { login: 'jade', kind: 'user' }
const anna: Actor = { login: 'anna', kind: 'user' }
const ciBot: Actor = { login: 'ci-bot', kind: 'bot' }

const prKey = 'o/r#1'

function thread(id: string, extra: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    key: `${prKey}:t:${id}`,
    prKey,
    kind: 'code',
    remoteId: id,
    isResolved: false,
    isOutdated: false,
    path: 'a.ts',
    lineRange: { start: 1, end: 1 },
    diffHunk: null,
    can: { reply: true, resolve: true, unresolve: false },
    url: '',
    ...extra,
  }
}

let commentCount = 0
function comment(threadKey: string, actor: Actor, extra: Partial<ConvEvent> = {}): ConvEvent {
  const at = `2026-01-01T00:00:${String(commentCount).padStart(2, '0')}Z`
  return { id: `c${commentCount++}`, kind: 'comment', prKey, threadKey, at, actor, body: 'b', ...extra }
}

function snapshot(threads: ThreadRecord[], events: ConvEvent[]): PullSnapshot {
  return {
    pr: {
      key: prKey,
      nodeId: 'n1',
      repo: 'o/r',
      number: 1,
      title: '',
      url: '',
      author: anna,
      isDraft: false,
      isCrossRepository: false,
      baseRef: 'main',
      baseOid: 'base',
      headRef: 'b1',
      headOid: 'h1',
      createdAt: '2025-12-30T00:00:00Z',
      updatedAt: '2025-12-31T00:00:00Z',
      assignees: [],
      labels: [],
      reviewRequests: [],
      status: 'open',
      merged: false,
      stats: null,
      signals: null,
    },
    threads,
    events,
    detailUpdatedAt: '2025-12-31T00:00:00Z',
    pushActivity: [],
    pushActivityHead: null,
    pendingReview: null,
  }
}

function threadsOf(s: PullSnapshot, ignoredLogins: string[] = [], local = emptyLocalState()): DiffThread[] {
  const views = deriveThreadViews({ snapshots: [s], viewer, local })
  return diffThreadsOf(s, views, ignoredLogins)
}

describe('diffThreadsOf', () => {
  it('takes only code threads', () => {
    const main: ThreadRecord = { ...thread('m'), key: `${prKey}:main`, kind: 'main', path: null, lineRange: null }
    const t1 = thread('t1')
    const s = snapshot([main, t1], [comment(main.key, jade), comment(t1.key, jade)])
    expect(threadsOf(s).map(t => t.key)).toEqual([t1.key])
  })

  it('says when the viewer marked a thread done', () => {
    const t1 = thread('t1')
    const s = snapshot([t1], [comment(t1.key, jade, { at: '2026-01-01T00:00:00Z' })])
    const local = emptyLocalState()
    local.overrides[t1.key] = { state: 'done', at: '2026-01-02T00:00:00Z' }
    expect(threadsOf(s)[0]!.done).toBe(false)
    expect(threadsOf(s, [], local)[0]!.done).toBe(true)
  })

  it("counts the viewer's pending reply among the authors", () => {
    const t1 = thread('t1')
    const s = snapshot([t1], [comment(t1.key, jade), comment(t1.key, me, { pending: true })])
    expect(threadsOf(s)[0]!.authors).toEqual([jade, me])
  })

  it('leaves out logins the viewer ignores, keeping their threads', () => {
    const t1 = thread('t1')
    const s = snapshot([t1], [comment(t1.key, ciBot), comment(t1.key, jade)])
    expect(threadsOf(s, ['CI-bot'])[0]!.authors).toEqual([jade])
    expect(threadsOf(snapshot([t1], [comment(t1.key, ciBot)]), ['ci-bot'])).toHaveLength(1)
  })

  it('takes a thread that so far exists only in the pending review', () => {
    const t1 = thread('t1')
    const s = snapshot([t1], [comment(t1.key, me, { pending: true })])
    expect(threadsOf(s)).toMatchObject([{ key: t1.key, authors: [me], needsYou: false, view: { state: 'pending' } }])
  })
})

describe('isOutdated', () => {
  it("an unmapped thread isn't outdated", () => {
    const t1 = thread('t1')
    const [onItsLine] = threadsOf(snapshot([t1], [comment(t1.key, jade)]))
    // As a stack's diff leaves a thread whose line it can't find: above the first hunk.
    expect(isOutdated({ ...onItsLine!, place: null })).toBe(false)

    const t2 = thread('t2', { isOutdated: true })
    const [outdated] = threadsOf(snapshot([t2], [comment(t2.key, jade)]))
    expect(isOutdated(outdated!)).toBe(true)
  })
})

describe('shownThreads', () => {
  const t1 = thread('t1')
  const t2 = thread('t2', { isResolved: true })
  const t3 = thread('t3')
  const threads = threadsOf(
    snapshot(
      [t1, t2, t3],
      [comment(t1.key, anna), comment(t1.key, jade), comment(t2.key, anna), comment(t3.key, ciBot)],
    ),
  )
  const options = { filter: null, hideResolved: false, countedBots: [], viewerLogin: 'me' }
  const keys = (shown: DiffThread[]) => shown.map(t => t.key)

  it('shows all without a filter, and for files with comments', () => {
    expect(keys(shownThreads(threads, options))).toEqual([t1.key, t2.key, t3.key])
    expect(keys(shownThreads(threads, { ...options, filter: { kind: 'commented' } }))).toEqual([t1.key, t2.key, t3.key])
  })

  it('keeps threads a person wrote in, ignoring case', () => {
    expect(keys(shownThreads(threads, { ...options, filter: { kind: 'person', login: 'JADE' } }))).toEqual([t1.key])
  })

  it('tells bots from people, unless a bot counts as a person', () => {
    expect(keys(shownThreads(threads, { ...options, filter: { kind: 'bots' } }))).toEqual([t3.key])
    expect(keys(shownThreads(threads, { ...options, filter: { kind: 'people' } }))).toEqual([t1.key, t2.key])
    const counted = { ...options, countedBots: ['CI-bot'] }
    expect(keys(shownThreads(threads, { ...counted, filter: { kind: 'bots' } }))).toEqual([])
    expect(keys(shownThreads(threads, { ...counted, filter: { kind: 'people' } }))).toEqual([t1.key, t2.key, t3.key])
  })

  it('hides resolved threads when asked', () => {
    expect(keys(shownThreads(threads, { ...options, hideResolved: true }))).toEqual([t1.key, t3.key])
  })
})

const onLine3 = { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 3 } as const

const placedItem = (key: string, answer: 'agree' | 'done' | 'dismiss' | null, extra: Partial<DiffItem> = {}) => {
  const at = '2026-01-01T00:00:00Z'
  const placed: DiffItem = {
    key: `item:${prKey}:${key}:0`,
    item: item({
      key,
      answer:
        answer === null
          ? null
          : answer === 'done'
            ? { kind: answer, note: '', at, by: null }
            : { kind: answer, note: '', at },
    }),
    path: 'a.ts',
    place: onLine3,
    ...extra,
  }
  return placed
}

describe('shownItems', () => {
  const [open, agreed, done, dismissed] = [
    placedItem('i1', null),
    placedItem('i2', 'agree'),
    placedItem('i3', 'done'),
    placedItem('i4', 'dismiss'),
  ]
  const items = [open, agreed, done, dismissed]

  it('the agent filter shows items and no threads, and any other filter no items', () => {
    const options: CommentOptions = {
      filter: { kind: 'agent' },
      hideResolved: false,
      countedBots: [],
      viewerLogin: 'me',
    }
    const threads = threadsOf(snapshot([thread('t1')], []))

    expect(shownThreads(threads, options)).toEqual([])
    expect(shownItems(items, options)).toEqual(items)
    expect(shownItems(items, { ...options, filter: null })).toEqual(items)
    for (const filter of [
      { kind: 'commented' },
      { kind: 'person', login: 'me' },
      { kind: 'people' },
      { kind: 'bots' },
    ] as const)
      expect(shownItems(items, { ...options, filter })).toEqual([])
  })

  it('hide resolved drops done and dismissed items, and keeps agreed ones', () => {
    expect(shownItems(items, { filter: null, hideResolved: true })).toEqual([open, agreed])
  })
})

describe('commentMenu', () => {
  const t1 = thread('t1')
  const t2 = thread('t2')
  const t3 = thread('t3', { path: 'b.ts' })
  const s = snapshot(
    [t1, t2, t3],
    [comment(t1.key, jade), comment(t1.key, me), comment(t2.key, jade), comment(t3.key, ciBot)],
  )
  const options = { hideResolved: false, countedBots: [], viewerLogin: 'me' }

  it('counts files, and the comments of the viewer, each person and each kind', () => {
    expect(commentMenu(threadsOf(s), [], options)).toEqual({
      files: 2,
      items: 0,
      viewer: 1,
      people: [
        { actor: jade, count: 2 },
        { actor: ciBot, count: 1 },
      ],
      peopleTotal: 2,
      botsTotal: 1,
    })
  })

  it('leaves out resolved threads when they are hidden', () => {
    const resolved = snapshot(
      [{ ...t1, isResolved: true }, { ...t2, isResolved: true }, t3],
      [comment(t1.key, jade), comment(t2.key, jade), comment(t3.key, ciBot)],
    )
    expect(commentMenu(threadsOf(resolved), [], { ...options, hideResolved: true })).toMatchObject({
      files: 1,
      people: [{ actor: ciBot, count: 1 }],
    })
  })

  it('counts the items the menu can show, one with two cards once', () => {
    const onTwo = placedItem('i1', null)
    const items = [onTwo, { ...onTwo, key: `item:${prKey}:i1:1`, path: 'b.ts' }, placedItem('i2', 'dismiss')]

    expect(commentMenu([], items, options).items).toBe(2)
    expect(commentMenu([], items, { ...options, hideResolved: true })).toMatchObject({ items: 1, files: 0 })
  })
})

describe('countsByPath', () => {
  it('counts threads per path, under the path GitHub reports for a renamed file', () => {
    const t1 = thread('t1', { path: 'new-name.ts' })
    const t2 = thread('t2', { path: 'new-name.ts' })
    const t3 = thread('t3', { path: 'b.ts' })
    const counts = countsByPath(
      threadsOf(snapshot([t1, t2, t3], [comment(t1.key, jade), comment(t2.key, jade), comment(t3.key, jade)])),
    )
    expect(counts.get('new-name.ts')).toEqual({ count: 2, needsYou: 0 })
    expect(counts.get('b.ts')).toEqual({ count: 1, needsYou: 0 })
  })

  it('says a file needs the viewer when one of its threads does', () => {
    const t1 = thread('t1')
    const mention = comment(t1.key, jade, { body: '@me what do you think?' })
    const threads = threadsOf(snapshot([t1], [mention]))
    expect(threads[0]!.needsYou).toBe(true)
    expect(countsByPath(threads).get('a.ts')).toEqual({ count: 1, needsYou: 1 })
  })
})

describe('commentItems', () => {
  const lines = (side: 'old' | 'new', start: number, end = start) =>
    ({ subject: 'lines', side, startSide: side, start, end }) as const
  const draftAt = (id: string, place: NewCommentAnchor['place'], commit = 'h1') =>
    newCommentDraft(prKey, id, { path: 'a.ts', place, commit }, '2026-01-01T00:00:00Z')

  it('puts file comments, then outdated threads, then drafts from an earlier version above the first hunk', () => {
    const onLine = thread('line', { place: lines('old', 26) })
    const outdated = thread('outdated', { place: null })
    const onFile = thread('file', { place: { subject: 'file' } })
    const threads = threadsOf(snapshot([onLine, outdated, onFile], []))
    const older = draftAt('older', lines('new', 3), 'h0')
    const fileDraft = draftAt('file', { subject: 'file' })
    const lineDraft = draftAt('line', lines('new', 64, 65))

    const { above, onLines } = commentItems(
      { threads, items: [], drafts: [older, fileDraft, lineDraft] },
      { headOid: 'h1', newSideOnly: false },
    )

    expect(above.map(item => item.key)).toEqual([onFile.key, fileDraft.threadKey, outdated.key, older.threadKey])
    expect(onLines.map(item => [item.key, item.lines])).toEqual([
      [onLine.key, { side: 'old', start: 26, end: 26 }],
      [lineDraft.threadKey, { side: 'new', start: 64, end: 65 }],
    ])
  })

  it('an item on a whole file goes above the first hunk', () => {
    const onFile = placedItem('i1', null, { place: { subject: 'file' } })
    const onLine = placedItem('i2', null)
    const outdated = threadsOf(snapshot([thread('outdated', { place: null })], []))

    const { above, onLines } = commentItems(
      { threads: outdated, items: [onFile, onLine], drafts: [] },
      { headOid: 'h1', newSideOnly: false },
    )

    expect(above.map(({ key }) => key)).toEqual([onFile.key, outdated[0]!.key])
    expect(onLines).toEqual([
      { kind: 'agent', key: onLine.key, placed: onLine, lines: { side: 'new', start: 3, end: 3 } },
    ])
  })

  it('with the new side only, threads on the old side go above and items there are left out', () => {
    const threads = threadsOf(
      snapshot([thread('old', { place: lines('old', 3) }), thread('new', { place: lines('new', 3) })], []),
    )
    const items = [placedItem('i1', null, { place: lines('old', 3) }), placedItem('i2', null)]

    const { above, onLines } = commentItems({ threads, items, drafts: [] }, { headOid: 'h1', newSideOnly: true })

    expect(above).toMatchObject([{ key: threads[0]!.key, lines: null }])
    expect(onLines.map(({ key }) => key)).toEqual([threads[1]!.key, items[1]!.key])
  })
})

describe('drawnComments', () => {
  it('undrawn threads go above, undrawn items nowhere', () => {
    const threads = threadsOf(snapshot([thread('t1', { place: onLine3 }), thread('t2', { place: onLine3 })], []))
    const items = [placedItem('i1', null), placedItem('i2', null)]
    const { onLines } = commentItems({ threads, items, drafts: [] }, { headOid: 'h1', newSideOnly: false })

    const { above, atLines } = drawnComments(onLines, new Set([threads[0]!.key, items[0]!.key]))

    expect(above.map(({ key }) => key)).toEqual([threads[0]!.key])
    expect(atLines.map(({ key }) => key)).toEqual([threads[1]!.key, items[1]!.key])
  })
})
