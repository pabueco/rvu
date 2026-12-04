import { describe, expect, it } from 'vitest'
import { codeThread, comment, me, pr } from '../testing/builders'
import type { PrPush } from '../domain/prPushes'
import type { ThreadView } from '../domain/threadView'
import type { Actor, ConvEvent, ThreadRecord } from '../domain/types'
import { GONE_NOTE, type ChangesSince, type ChangesSinceResult } from './changesSince'
import {
  MENU_PUSHES,
  pointLabel,
  pushDescription,
  pushMenuEntries,
  summaryCard,
  type SummaryCardInput,
} from './summaryCard'

const PULL = pr(1, { baseRef: 'main', stats: { additions: 1, deletions: 1, changedFiles: 4 } })
const jonas: Actor = { login: 'jonas', kind: 'user' }
const NOW = '2026-12-01T12:00:00Z'

function view(
  id: string,
  extra: Omit<Partial<ThreadView>, 'thread'> & { thread?: Partial<ThreadRecord> } = {},
): ThreadView {
  const { thread, ...rest } = extra
  return {
    thread: codeThread(PULL, id, thread),
    pr: PULL,
    messages: [],
    lastMessage: null,
    lastFromOthers: null,
    review: null,
    unread: true,
    firstUnread: null,
    overridden: false,
    state: 'needs_you',
    reason: '',
    awaitingSince: null,
    ...rest,
  }
}

/** A thread whose latest message from others is by `author`, and where the viewer wrote before if `viewerWrote`. */
function waitingOn(id: string, author: Actor, viewerWrote = false, thread: Partial<ThreadRecord> = {}): ThreadView {
  const key = `${PULL.key}:t:${id}`
  const theirs = comment(key, PULL.key, author, NOW)
  const messages: ConvEvent[] = viewerWrote ? [comment(key, PULL.key, me, '2026-12-01T11:00:00Z'), theirs] : [theirs]
  return view(id, { thread, messages, lastMessage: theirs, lastFromOthers: theirs })
}

const changes = (extra: Partial<ChangesSince> = {}): ChangesSince => ({
  pushes: [],
  threads: [],
  files: [],
  truncated: false,
  ...extra,
})

const ready = (extra: Partial<ChangesSince> = {}): ChangesSinceResult => ({ kind: 'ready', changes: changes(extra) })

const POINT = { kind: 'review', head: 's1', at: '2026-12-01T09:00:00Z' } as const

function input(extra: Partial<SummaryCardInput> = {}): SummaryCardInput {
  return {
    pr: PULL,
    viewer: 'me',
    own: false,
    waiting: [],
    counted: [],
    askedAgain: null,
    note: null,
    seenPaths: new Set(),
    point: POINT,
    changes: ready(),
    ...extra,
  }
}

const card = (extra: Partial<SummaryCardInput> = {}) => summaryCard(input(extra))

const push = (n: number, extra: Partial<PrPush> = {}): PrPush => ({
  key: `push:p${n}`,
  before: `p${n - 1}`,
  after: `p${n}`,
  at: `2026-12-01T0${n}:00:00Z`,
  approx: false,
  actor: 'jonas',
  forced: false,
  ...extra,
})

describe('summaryCard', () => {
  it('asked again gives the why line', () => {
    const at = '2026-12-01T11:50:00Z'

    expect(card({ askedAgain: { by: 'jonas', again: true, at } }).why).toEqual({
      text: 'jonas asked you to review again',
      at,
    })
    expect(card({ askedAgain: { by: null, again: true, at } }).why?.text).toBe('You were asked to review again')
    expect(card({ askedAgain: { by: 'jonas', again: false, at } }).why).toBeNull()
    expect(card({ own: true, askedAgain: { by: 'jonas', again: true, at } }).why).toBeNull()
  })

  it('names the one thread waiting on you', () => {
    const place = { path: 'server/limit.ts', lineRange: { start: 4, end: 4 } }

    expect(card({ waiting: [waitingOn('a', jonas, true, place)] }).waiting).toBe('jonas replied on limit.ts:4')
    expect(card({ waiting: [waitingOn('a', jonas, false, place)] }).waiting).toBe('jonas commented on limit.ts:4')

    const review = waitingOn('r', jonas, false, { kind: 'review_summary', path: null, lineRange: null })
    expect(card({ waiting: [review] }).waiting).toBe('jonas reviewed')
  })

  it('counts several waiting threads', () => {
    const coderabbit: Actor = { login: 'coderabbit', kind: 'bot' }
    const waiting = [waitingOn('a', coderabbit), waitingOn('b', jonas), waitingOn('c', coderabbit)]

    expect(card({ waiting }).waiting).toBe('3 new comments · coderabbit, jonas')
    expect(card().waiting).toBeNull()
  })

  it('code row on someone else’s PR', () => {
    const counted = ['a', 'b', 'c', 'd'].map(id => view(id))
    const result = ready({ threads: counted.slice(0, 2).map(view => view.thread.key) })

    expect(card({ counted, changes: result }).rows).toEqual([
      { kind: 'code', text: 'Code changed under 2 of your comments' },
    ])
    expect(card({ counted, changes: result, own: true }).rows).toEqual([
      { kind: 'code', text: 'Code changed under 2 comments' },
    ])
  })

  it('files row leaves out the changed threads’ files', () => {
    const a = view('a', { thread: { path: 'a.ts' } })
    const files = ['a.ts', 'b.ts', 'c.ts']

    const withThread = card({ counted: [a], changes: ready({ files, threads: [a.thread.key] }) })
    expect(withThread.rows.find(row => row.kind === 'files')?.text).toBe('2 other files changed')

    const without = card({ counted: [a], changes: ready({ files }) })
    expect(without.rows.find(row => row.kind === 'files')?.text).toBe('3 files changed')

    const truncated = card({ changes: ready({ files, truncated: true }) })
    expect(truncated.rows.find(row => row.kind === 'files')?.text).toBe(
      '3 files changed · GitHub listed only the first 300',
    )
  })

  it('restack line', () => {
    const restacked = (...pushes: PrPush[]) =>
      ready({ files: ['a.ts'], pushes: pushes.map(p => ({ push: p, restacked: true })) })

    expect(card({ changes: restacked(push(1)) }).restacked).toBe('1 push only restacked onto main, left out')
    expect(card({ changes: restacked(push(1), push(2)) }).restacked).toBe('2 pushes only restacked onto main, left out')
    expect(card().restacked).toBeNull()
  })

  it('nothing new', () => {
    const nothing = { kind: 'nothing', text: 'Nothing new' }

    expect(card().status).toEqual(nothing)
    expect(card({ waiting: [waitingOn('a', jonas)] }).status).toEqual(nothing)
    expect(card({ changes: ready({ files: ['a.ts'] }) }).status).toBeNull()
  })

  it('loading and failed', () => {
    expect(card({ changes: { kind: 'loading' } }).status).toEqual({ kind: 'loading', text: 'Comparing…' })
    expect(card({ changes: { kind: 'failed', reason: 'No network' } }).status).toEqual({
      kind: 'failed',
      text: 'Couldn’t compare: No network',
    })
  })

  it("can't tell what changed when a side's parent head is missing, in place of the counts", () => {
    const unknown = card({ changes: { kind: 'unknown_parent' }, waiting: [waitingOn('a', jonas)] })

    expect(unknown.status).toEqual({
      kind: 'failed',
      text: 'Can’t tell what changed: GitHub is missing the parent’s push from then',
    })
    expect(unknown.rows).toEqual([])
    expect(unknown.restacked).toBeNull()
    expect(unknown.catchUp).toBe(1)
  })

  it('nothing new and nothing waiting shows only the starting point and Nothing new', () => {
    const onlyRestacked = ready({ pushes: [{ push: push(1), restacked: true }] })

    const quiet = card({ changes: onlyRestacked })
    expect(quiet.actions).toBe(false)
    expect(quiet.restacked).toBeNull()

    const waiting = card({ changes: onlyRestacked, waiting: [waitingOn('a', jonas)] })
    expect(waiting.actions).toBe(true)
    expect(waiting.restacked).toBe('1 push only restacked onto main, left out')

    expect(card({ changes: ready({ files: ['a.ts'] }) }).actions).toBe(true)
  })

  it('catch up counts a thread in both parts once', () => {
    const t1 = view('t1')
    const t2 = view('t2')
    const result = ready({ threads: [t1.thread.key, t2.thread.key], files: ['x.ts', 'y.ts'] })

    expect(card({ waiting: [t1], counted: [t1, t2], changes: result }).catchUp).toBe(4)
  })

  it('catch up leaves out files marked seen', () => {
    const t1 = view('t1')
    const t2 = view('t2')
    const result = ready({ threads: [t1.thread.key, t2.thread.key], files: ['x.ts', 'y.ts'] })
    const base = { waiting: [t1], counted: [t1, t2] }

    expect(card({ ...base, changes: result, seenPaths: new Set(['x.ts']) }).catchUp).toBe(3)
    expect(card({ changes: null, seenPaths: new Set(['x.ts']) }).catchUp).toBe(3)
  })

  it('all changes gives the PR’s size and every open comment', () => {
    const counted = ['a', 'b', 'c'].map(id => view(id))
    const waiting = counted.slice(0, 1)
    const result = card({ point: { kind: 'all' }, changes: null, counted, waiting })

    expect(result.rows).toEqual([{ kind: 'size', text: '4 files · 3 open comments' }])
    expect(result.catchUp).toBe(1 + 2 + 4)
    expect(result.note).toBeNull()
  })

  it('the earlier version gone shows all changes with a note', () => {
    const result = card({ point: { kind: 'all' }, changes: null, note: GONE_NOTE })

    expect(result.rows).toEqual([{ kind: 'size', text: '4 files · 0 open comments' }])
    expect(result.note).toBe(GONE_NOTE)
  })

  it('a gone result counts the all-changes steps', () => {
    const counted = ['a', 'b'].map(id => view(id))
    const gone: ChangesSinceResult = { kind: 'gone', note: GONE_NOTE }
    const result = card({ changes: gone, counted, waiting: counted.slice(0, 1) })

    expect(result.rows).toEqual([{ kind: 'size', text: '4 files · 2 open comments' }])
    expect(result.catchUp).toBe(1 + 1 + 4)
  })

  it('copy for agent takes open comments whose code didn’t change', () => {
    const t1 = view('t1')
    const t2 = view('t2')
    const result = ready({ threads: [t1.thread.key] })

    expect(card({ own: true, counted: [t1, t2], changes: result }).forAgent).toEqual([t2])
    expect(card({ own: false, counted: [t1, t2], changes: result }).forAgent).toEqual([])
  })
})

describe('pointLabel', () => {
  it('names each starting point', () => {
    const pushes = [push(1, { actor: 'jonas' }), push(2, { actor: null })]

    expect(pointLabel({ kind: 'all' }, pushes)).toBe('All changes')
    expect(pointLabel({ kind: 'review' }, pushes)).toBe('Since your review')
    expect(pointLabel({ kind: 'looked' }, pushes)).toBe('Since you looked')
    expect(pointLabel({ kind: 'push', key: 'push:p1' }, pushes)).toBe('From jonas’s push')
    expect(pointLabel({ kind: 'push', key: 'push:p2' }, pushes)).toBe('From a push')
  })
})

describe('pushDescription', () => {
  it('says what the push did', () => {
    const restacked = ready({ pushes: [{ push: push(1), restacked: true }] })
    expect(pushDescription(restacked, PULL, false, [])).toBe('Restacked onto main · no changes of its own')

    const threads = ready({ threads: ['a', 'b'], files: ['x.ts'] })
    expect(pushDescription(threads, PULL, false, [])).toBe('changed code under 2 of your comments · 1 other file')
    expect(pushDescription(threads, PULL, true, [])).toBe('changed code under 2 comments · 1 other file')

    expect(pushDescription(ready({ files: ['a', 'b', 'c'] }), PULL, false, [])).toBe('3 files')
  })

  it('says when the push couldn’t be compared, and nothing while it loads', () => {
    const failed: ChangesSinceResult = { kind: 'failed', reason: 'No network' }
    const gone: ChangesSinceResult = { kind: 'gone', note: GONE_NOTE }

    expect(pushDescription(failed, PULL, false, [])).toBe('Couldn’t compare')
    expect(pushDescription(gone, PULL, false, [])).toBe('Couldn’t compare')
    expect(pushDescription(undefined, PULL, false, [])).toBeUndefined()
  })

  it("says it can't tell when GitHub is missing the parent's push", () => {
    expect(pushDescription({ kind: 'unknown_parent' }, PULL, false, [])).toBe(
      'Can’t tell: GitHub is missing the parent’s push',
    )
  })

  it('counts other files as the card does', () => {
    const a = view('a', { thread: { path: 'a.ts' } })
    const result = changes({ threads: [a.thread.key], files: ['a.ts', 'b.ts'] })

    const cardFiles = card({ counted: [a], changes: { kind: 'ready', changes: result } }).rows.find(
      row => row.kind === 'files',
    )
    expect(cardFiles?.text).toBe('1 other file changed')
    expect(pushDescription({ kind: 'ready', changes: result }, PULL, false, [a])).toBe(
      'changed code under 1 of your comments · 1 other file',
    )
  })
})

describe('pushMenuEntries', () => {
  const pushes = [1, 2, 3, 4].map(n => push(n))
  const restackedAt = (...keys: string[]) =>
    new Map<string, ChangesSinceResult>(
      pushes.map(p => [p.key, ready({ pushes: [{ push: p, restacked: keys.includes(p.key) }] })]),
    )

  it('numbers pushes past restacks and folds them', () => {
    expect(pushMenuEntries(pushes, restackedAt('push:p3'), 'main')).toEqual([
      { kind: 'push', push: pushes[3], label: 'Last push' },
      { kind: 'restacks', count: 1, text: 'Restacked onto main · no changes of its own' },
      { kind: 'push', push: pushes[1], label: 'Last 2 pushes' },
      { kind: 'push', push: pushes[0], label: 'Last 3 pushes' },
    ])
  })

  it('folds a run of restacks into one entry', () => {
    const entries = pushMenuEntries(pushes, restackedAt('push:p2', 'push:p3'), 'main')

    expect(entries[1]).toEqual({
      kind: 'restacks',
      count: 2,
      text: 'Restacked 2 times onto main · no changes of their own',
    })
    expect(entries).toHaveLength(3)
  })

  it("counts a push it can't tell about as a step, not a restack", () => {
    const changes = restackedAt('push:p2', 'push:p3').set('push:p3', { kind: 'unknown_parent' })

    expect(pushMenuEntries(pushes, changes, 'main')).toEqual([
      { kind: 'push', push: pushes[3], label: 'Last push' },
      { kind: 'push', push: pushes[2], label: 'Last 2 pushes' },
      { kind: 'restacks', count: 1, text: 'Restacked onto main · no changes of its own' },
      { kind: 'push', push: pushes[0], label: 'Last 3 pushes' },
    ])
  })

  it('counts a push whose changes aren’t loaded as a step', () => {
    const entries = pushMenuEntries(pushes, new Map(), 'main')

    expect(entries.map(entry => (entry.kind === 'push' ? entry.label : 'restacks'))).toEqual([
      'Last push',
      'Last 2 pushes',
      'Last 3 pushes',
      'Last 4 pushes',
    ])
  })

  it('leaves out the push that made the branch and those past the limit', () => {
    const many = Array.from({ length: MENU_PUSHES + 3 }, (_, i) => push(i + 1, i === 0 ? { before: null } : {}))
    const entries = pushMenuEntries(many, new Map(), 'main')

    expect(entries).toHaveLength(MENU_PUSHES)
    expect(entries.some(entry => entry.kind === 'push' && entry.push.before === null)).toBe(false)
  })
})
