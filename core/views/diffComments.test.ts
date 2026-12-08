import { describe, expect, it } from 'vitest'
import { deriveThreadViews, emptyLocalState } from '../domain/threadView'
import type {
  Actor,
  ConvEvent,
  NewCommentAnchor,
  PendingReviewComment,
  PullSnapshot,
  ThreadRecord,
  Viewer,
} from '../domain/types'
import { newCommentDraft } from '../drafts/drafts'
import {
  commentItems,
  commentMenu,
  diffThreadsOf,
  isOutdated,
  shownThreads,
  threadCountsByPath,
  type DiffThread,
} from './diffComments'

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

function snapshot(threads: ThreadRecord[], events: ConvEvent[], pending: PendingReviewComment[] = []): PullSnapshot {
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
    pendingReview: pending.length ? { id: 'R1', comments: pending } : null,
  }
}

function threadsOf(s: PullSnapshot, ignoredLogins: string[] = [], local = emptyLocalState()): DiffThread[] {
  const views = deriveThreadViews({ snapshots: [s], viewer, local })
  return diffThreadsOf(s, views, viewer, ignoredLogins)
}

const pendingComment = (id: string, threadKey: string | null): PendingReviewComment => ({
  id,
  threadKey,
  path: 'b.ts',
  line: 3,
  place: { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 3 },
  body: 'pending',
  bodyHtml: '<p>pending</p>',
  url: 'u',
})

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

  it('turns a comment that exists only in the pending review into a thread of its own', () => {
    const t1 = thread('t1')
    const s = snapshot([t1], [comment(t1.key, jade)], [pendingComment('p1', null), pendingComment('p2', t1.key)])
    const threads = threadsOf(s)
    expect(threads.map(t => t.key)).toEqual([t1.key, 'pending:p1'])
    expect(threads[1]).toMatchObject({ path: 'b.ts', view: null, authors: [me], pending: { id: 'p1' } })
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

  it('says a pending comment is not outdated', () => {
    const [pending] = threadsOf(snapshot([], [], [pendingComment('p1', null)]))
    expect(isOutdated({ ...pending!, place: null })).toBe(false)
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
    expect(commentMenu(threadsOf(s), options)).toEqual({
      files: 2,
      viewer: 1,
      people: [
        { actor: jade, comments: 2 },
        { actor: ciBot, comments: 1 },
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
    expect(commentMenu(threadsOf(resolved), { ...options, hideResolved: true })).toMatchObject({
      files: 1,
      people: [{ actor: ciBot, comments: 1 }],
    })
  })
})

describe('threadCountsByPath', () => {
  it('counts threads per path, under the path GitHub reports for a renamed file', () => {
    const t1 = thread('t1', { path: 'new-name.ts' })
    const t2 = thread('t2', { path: 'new-name.ts' })
    const t3 = thread('t3', { path: 'b.ts' })
    const counts = threadCountsByPath(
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
    expect(threadCountsByPath(threads).get('a.ts')).toEqual({ count: 1, needsYou: 1 })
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

    const { above, onLines } = commentItems(threads, [older, fileDraft, lineDraft], 'h1')

    expect(above.map(item => item.key)).toEqual([onFile.key, fileDraft.threadKey, outdated.key, older.threadKey])
    expect(onLines.map(item => [item.key, item.lines])).toEqual([
      [onLine.key, { side: 'old', start: 26, end: 26 }],
      [lineDraft.threadKey, { side: 'new', start: 64, end: 65 }],
    ])
  })
})
