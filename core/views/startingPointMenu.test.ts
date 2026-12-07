import { describe, expect, it } from 'vitest'
import { codeThread, pr } from '../testing/builders'
import type { PrPush } from '../domain/prPushes'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'
import { GONE_NOTE, type ChangesSince, type ChangesSinceResult } from './changesSince'
import { MENU_PUSHES, pointLabel, pushDescription, pushMenuEntries } from './startingPointMenu'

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
