import { describe, expect, it } from 'vitest'
import { codeThread, pr } from '../testing/builders'
import type { PrPush } from '../domain/prPushes'
import type { ThreadView } from '../domain/threadView'
import type { ConvEvent, ThreadRecord } from '../domain/types'
import { GONE_NOTE, type ChangesSince, type ChangesSinceResult } from './changesSince'
import {
  filesChangedSince,
  MENU_PUSHES,
  pointLabel,
  pushCompares,
  pushDescription,
  pushesLoading,
  pushMenuEntries,
  reviewCompares,
  reviewRow,
} from './startingPointMenu'

const PULL = pr(1, { baseRef: 'main', stats: { additions: 1, deletions: 1, changedFiles: 4 } })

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

const changes = (extra: Partial<ChangesSince> = {}): ChangesSince => ({
  pushes: [],
  threads: [],
  files: [],
  older: { base: 'm0', files: [] },
  newer: { base: 'm0', files: [] },
  ...extra,
})

const ready = (extra: Partial<ChangesSince> = {}): ChangesSinceResult => ({ kind: 'ready', changes: changes(extra) })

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

const review = (login: string, extra: Partial<ConvEvent> = {}): ConvEvent => ({
  id: `r-${login}`,
  kind: 'review',
  prKey: PULL.key,
  at: '2026-12-01T05:00:00Z',
  actor: { login, kind: 'user' },
  reviewState: 'APPROVED',
  commit: `h-${login}`,
  ...extra,
})

describe('pointLabel', () => {
  it('names each starting point', () => {
    const words = { pushes: [push(1, { actor: 'jonas' }), push(2, { actor: null })], viewer: 'me' }

    expect(pointLabel({ kind: 'all' }, words)).toBe('All changes')
    expect(pointLabel({ kind: 'review', login: 'me' }, words)).toBe('Since your review')
    expect(pointLabel({ kind: 'review', login: 'linus' }, words)).toBe('Since linus’s review')
    expect(pointLabel({ kind: 'looked' }, words)).toBe('Since you looked')
    expect(pointLabel({ kind: 'push', key: 'push:p1' }, words)).toBe('From jonas’s push')
    expect(pointLabel({ kind: 'push', key: 'push:p2' }, words)).toBe('From a push')
  })
})

describe('reviewRow', () => {
  it('names the reviewer, you as You, and the verdict', () => {
    expect(reviewRow(review('me', { reviewState: 'CHANGES_REQUESTED' }), 'me')).toBe('You · requested changes')
    expect(reviewRow(review('linus'), 'me')).toBe('linus · approved')
  })

  it('reads any other review as commented', () => {
    expect(reviewRow(review('coderabbit', { reviewState: 'COMMENTED' }), 'me')).toBe('coderabbit · commented')
    expect(reviewRow(review('linus', { reviewState: 'DISMISSED' }), 'me')).toBe('linus · commented')
  })
})

describe('filesChangedSince', () => {
  it('counts the files changed since the review', () => {
    expect(filesChangedSince(ready({ files: ['a.ts', 'b.ts', 'c.ts'] }))).toBe('3 files changed since')
    expect(filesChangedSince(ready())).toBe('Nothing new')
  })

  it('says why it couldn’t compare, and nothing while it loads', () => {
    expect(filesChangedSince({ kind: 'failed', reason: 'git broke' })).toBe('Couldn’t compare')
    expect(filesChangedSince({ kind: 'unknown_parent' })).toBe('Can’t tell: GitHub is missing the parent’s push')
    expect(filesChangedSince({ kind: 'gone', note: GONE_NOTE })).toBe('Earlier version gone')
    expect(filesChangedSince(undefined)).toBeUndefined()
  })
})

describe('the menu’s compares', () => {
  it('compares each listed push from the head it replaced to the head it made', () => {
    const pushes = [push(1, { before: null }), push(2), push(3)]

    expect(pushCompares(pushes)).toEqual([
      { key: 'push:p2', from: { head: 'p1', at: pushes[0]?.at }, to: { head: 'p2', at: pushes[1]?.at } },
      { key: 'push:p3', from: { head: 'p2', at: pushes[1]?.at }, to: { head: 'p3', at: pushes[2]?.at } },
    ])
  })

  it('compares only the newest pushes the menu lists', () => {
    const many = Array.from({ length: MENU_PUSHES + 3 }, (_, i) => push(i + 1))

    expect(pushCompares(many).map(compare => compare.key)).toEqual(many.slice(-MENU_PUSHES).map(p => p.key))
  })

  it('compares each review from the head it was made on, keyed by its reviewer', () => {
    const head = { head: 'h9', at: '2026-12-02T00:00:00Z' }
    const linus = review('linus')

    expect(reviewCompares([linus], head)).toEqual([
      { key: 'review:linus', from: { head: 'h-linus', at: linus.at }, to: head },
    ])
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

  it('counts a resolved thread’s file as covered', () => {
    const resolved = view('a', { state: 'resolved', thread: { path: 'a.ts' } })
    const result = changes({ threads: [resolved.thread.key], files: ['a.ts', 'b.ts'] })

    expect(pushDescription({ kind: 'ready', changes: result }, PULL, false, [resolved])).toBe(
      'changed code under 1 of your comments · 1 other file',
    )
  })

  it('leaves out the files of the changed threads', () => {
    const a = view('a', { thread: { path: 'a.ts' } })
    const result = changes({ threads: [a.thread.key], files: ['a.ts', 'b.ts'] })

    expect(pushDescription({ kind: 'ready', changes: result }, PULL, false, [a])).toBe(
      'changed code under 1 of your comments · 1 other file',
    )
  })
})

describe('pushesLoading', () => {
  const pushes = [1, 2, 3].map(n => push(n))
  const answers = (...keys: string[]) => new Map<string, ChangesSinceResult>(keys.map(key => [key, ready()]))

  it('is loading while a push has no answer', () => {
    expect(pushesLoading(pushes, answers('push:p1', 'push:p2'))).toBe(true)
  })

  it('is done once every push has one, failed or not', () => {
    const changes = answers('push:p1', 'push:p2')
    changes.set('push:p3', { kind: 'failed' } as ChangesSinceResult)

    expect(pushesLoading(pushes, changes)).toBe(false)
  })

  it('is done when there are no pushes to compare', () => {
    expect(pushesLoading([], new Map())).toBe(false)
  })

  it("doesn't wait for a push that has no compare", () => {
    expect(pushesLoading([push(1, { before: null })], new Map())).toBe(false)
  })
})

describe('pushMenuEntries', () => {
  const pushes = [1, 2, 3, 4].map(n => push(n))
  const restackedAt = (...keys: string[]) =>
    new Map<string, ChangesSinceResult>(
      pushes.map(p => [p.key, ready({ pushes: [{ push: p, restacked: keys.includes(p.key) }] })]),
    )

  it('folds restacks between pushes', () => {
    expect(pushMenuEntries(pushes, restackedAt('push:p3'), 'main', null)).toEqual([
      { kind: 'push', push: pushes[3] },
      { kind: 'restacks', count: 1, text: 'Restacked onto main · no changes of its own' },
      { kind: 'push', push: pushes[1] },
      { kind: 'push', push: pushes[0] },
    ])
  })

  it('keeps the picked push on its own row, though it only restacked', () => {
    expect(pushMenuEntries(pushes, restackedAt('push:p2', 'push:p3'), 'main', 'push:p3')).toEqual([
      { kind: 'push', push: pushes[3] },
      { kind: 'push', push: pushes[2] },
      { kind: 'restacks', count: 1, text: 'Restacked onto main · no changes of its own' },
      { kind: 'push', push: pushes[0] },
    ])
  })

  it('folds a run of restacks into one entry', () => {
    const entries = pushMenuEntries(pushes, restackedAt('push:p2', 'push:p3'), 'main', null)

    expect(entries[1]).toEqual({
      kind: 'restacks',
      count: 2,
      text: 'Restacked 2 times onto main · no changes of their own',
    })
    expect(entries).toHaveLength(3)
  })

  it("keeps a push it can't tell about, not as a restack", () => {
    const changes = restackedAt('push:p2', 'push:p3').set('push:p3', { kind: 'unknown_parent' })

    expect(pushMenuEntries(pushes, changes, 'main', null)).toEqual([
      { kind: 'push', push: pushes[3] },
      { kind: 'push', push: pushes[2] },
      { kind: 'restacks', count: 1, text: 'Restacked onto main · no changes of its own' },
      { kind: 'push', push: pushes[0] },
    ])
  })

  it('keeps a push whose changes aren’t loaded', () => {
    const entries = pushMenuEntries(pushes, new Map(), 'main', null)

    expect(entries.map(entry => entry.kind)).toEqual(['push', 'push', 'push', 'push'])
  })

  it('leaves out the push that made the branch and those past the limit', () => {
    const many = Array.from({ length: MENU_PUSHES + 3 }, (_, i) => push(i + 1, i === 0 ? { before: null } : {}))
    const entries = pushMenuEntries(many, new Map(), 'main', null)

    expect(entries).toHaveLength(MENU_PUSHES)
    expect(entries.some(entry => entry.kind === 'push' && entry.push.before === null)).toBe(false)
  })
})
