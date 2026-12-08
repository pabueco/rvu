import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, me, pr } from '../testing/builders'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'
import type { ChangesState } from './changesSince'
import type { PrPush } from '../domain/prPushes'
import type { TimelineItem } from '../domain/threadTimeline'
import {
  filterGroups,
  forAgentThreads,
  isListed,
  quietLine,
  sinceLineBefore,
  sinceTime,
  stackForAgentThreads,
  waitedOn,
} from './conversationSince'
import { OVERVIEW_GROUP, prView, runView, type ViewGroup } from './threadViews'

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

const ready = (threads: string[]): ChangesState => ({
  kind: 'ready',
  changes: { pushes: [], threads, files: [], older: { base: 'm0', files: [] }, newer: { base: 'm0', files: [] } },
})

describe('forAgentThreads', () => {
  const t1 = view('t1')
  const t2 = view('t2')
  const main = view('main', { thread: { kind: 'main' } })
  const waiting = view('w1')
  const groups: ViewGroup[] = [
    { key: 'needs_you', label: 'Needs you', threads: [t1, main, t2] },
    { key: 'waiting', label: 'Waiting', threads: [waiting] },
  ]

  it('takes Needs you’s code threads whose code didn’t change since', () => {
    expect(forAgentThreads(groups, ready([t1.thread.key]))).toEqual([t2])
  })

  it('takes every one of them on All changes and when the starting head is gone', () => {
    expect(forAgentThreads(groups, null)).toEqual([t1, t2])
    expect(forAgentThreads(groups, { kind: 'gone', note: 'x' })).toEqual([t1, t2])
  })

  it('takes none while comparing or after a failure', () => {
    expect(forAgentThreads(groups, { kind: 'loading' })).toEqual([])
    expect(forAgentThreads(groups, { kind: 'failed', reason: 'x' })).toEqual([])
  })

  it('takes none without a Needs you section', () => {
    expect(forAgentThreads(groups.slice(1), null)).toEqual([])
  })
})

describe('stackForAgentThreads', () => {
  const mine = view('mine')
  const changed = view('changed')
  const theirs: ThreadView = { ...view('theirs'), pr: pr(2, { author: me }) }
  const mainOnMine = view('main', { thread: { kind: 'main' } })
  const groups: ViewGroup[] = [{ key: 'needs_you', label: 'Needs you', threads: [mine, changed, theirs, mainOnMine] }]
  const viewer = { login: anna.login }

  it('takes the code threads on PRs the viewer wrote', () => {
    expect(stackForAgentThreads(groups, null, viewer)).toEqual([mine, changed])
  })

  it('leaves out those whose code changed since the starting point', () => {
    expect(stackForAgentThreads(groups, ready([changed.thread.key]), viewer)).toEqual([mine])
  })
})

const SINCE = '2026-12-01T10:00:00Z'
const AFTER = '2026-12-01T11:00:00Z'
const BEFORE = '2026-12-01T09:00:00Z'
const jonas = { login: 'jonas', kind: 'user' as const }

const said = (id: string, at: string, actor = anna) => comment(`o/r#1:${id}`, PULL.key, actor, at)
const filter = (changed: string[] | null = []) => ({
  since: SINCE,
  changedThreads: changed && new Set(changed),
})

describe('sinceTime', () => {
  const push: PrPush = { key: 'p1', before: 'a', after: 'b', at: AFTER, approx: false, actor: 'anna', forced: false }

  it('is the point’s time for a review', () => {
    expect(sinceTime({ kind: 'review', login: 'me' }, { head: 'h', at: SINCE }, [push])).toBe(SINCE)
  })

  it('is the push’s own time for a push', () => {
    expect(sinceTime({ kind: 'push', key: 'p1' }, { head: 'b', at: SINCE }, [push])).toBe(AFTER)
  })
})

describe('isListed', () => {
  it('lists a thread with a message after since, by anyone', () => {
    expect(isListed(view('t', { messages: [said('t', AFTER)] }), filter())).toBe(true)
    expect(isListed(view('t', { messages: [said('t', AFTER, me)] }), filter())).toBe(true)
  })

  it('doesn’t list a message at since exactly', () => {
    expect(isListed(view('t', { messages: [said('t', SINCE)] }), filter())).toBe(false)
  })

  it('lists a thread whose code changed, resolved or not', () => {
    const open = view('t')
    const resolved = view('r', { state: 'resolved' })

    expect(isListed(open, filter([open.thread.key]))).toBe(true)
    expect(isListed(resolved, filter([resolved.thread.key]))).toBe(true)
  })

  it('doesn’t list a quiet thread while the comparison isn’t in', () => {
    expect(isListed(view('t'), filter(null))).toBe(false)
  })
})

describe('filterGroups', () => {
  const description = view('d', { thread: { kind: 'description' } })
  const main = view('m', { thread: { kind: 'main' }, messages: [said('m', AFTER)] })
  const needs = ['n1', 'n2', 'n3'].map(id => view(id, { messages: [said(id, id === 'n1' ? AFTER : BEFORE)] }))
  const waiting = view('w', { state: 'waiting', messages: [said('w', BEFORE)] })
  const resolved = view('r', { state: 'resolved', messages: [said('r', AFTER)] })
  const done = view('dn', { state: 'done', messages: [said('dn', BEFORE)] })
  const groups = runView(prView(PULL.key, 'PR'), [description, main, ...needs, waiting, resolved, done])
  const result = filterGroups(groups, filter())

  it('keeps the overview and main with their threads', () => {
    expect(result.groups.slice(0, 2).map(g => g.threads)).toEqual([[description], [main]])
  })

  it('keeps listed threads in their sections and drops emptied ones', () => {
    const needsYou = result.groups.find(g => g.key === 'needs_you')

    expect(needsYou?.threads).toEqual([needs[0]])
    expect(result.groups.find(g => g.key === 'waiting')).toBeUndefined()
  })

  it('opens a settled section that keeps threads', () => {
    expect(result.groups.find(g => g.key === 'resolved')?.collapsedByDefault).toBe(false)
  })

  it('keeps the rest in their sections, in section order, a settled one too', () => {
    expect(result.quietGroups.map(g => [g.key, g.threads])).toEqual([
      ['needs_you', [needs[1], needs[2]]],
      ['waiting', [waiting]],
      ['done', [done]],
    ])
  })

  it('leaves out sections with nothing quiet, and the overview, which stays above', () => {
    expect(result.quietGroups.map(g => g.key)).not.toContain('resolved')
    expect(result.quietGroups.map(g => g.key)).not.toContain(OVERVIEW_GROUP)
  })

  it('counts listed threads, the description left out', () => {
    expect(result.listed).toBe(3)
  })
})

describe('quietLine', () => {
  const quiet = [view('a'), view('b'), view('c', { state: 'waiting' })]
  const input = { when: 'since your review', viewer: 'me', status: 'ready' as const }

  it('counts the quiet threads', () => {
    expect(quietLine(quiet.slice(0, 2).concat(view('x')), input)).toBe('3 threads quiet since your review')
  })

  it('says who the waiting ones wait on', () => {
    expect(quietLine(quiet, input)).toBe('3 threads quiet since your review · 1 waiting on anna')
  })

  it('says it’s comparing', () => {
    expect(quietLine(quiet, { ...input, status: 'loading' })).toBe('Comparing…')
  })

  it('is empty with nothing to fold', () => {
    expect(quietLine([], input)).toBeNull()
  })

  it('says it couldn’t tell, alone or after the count', () => {
    expect(quietLine([], { ...input, status: 'failed' })).toBe('Couldn’t tell whose code changed')
    expect(quietLine(quiet.slice(0, 1), { ...input, status: 'failed' })).toBe(
      '1 thread quiet since your review · couldn’t tell whose code changed',
    )
  })

  it('names no one when nobody is known', () => {
    const own = view('o', { state: 'waiting', pr: pr(1, { author: me }) })

    expect(quietLine([own], input)).toBe('1 thread quiet since your review · 1 waiting')
  })
})

describe('waitedOn', () => {
  it('is the author on someone else’s PR', () => {
    expect(waitedOn(view('t', { state: 'waiting' }), 'me')).toEqual(['anna'])
  })

  it('is the others in the thread on your own PR', () => {
    const own = view('t', {
      state: 'waiting',
      pr: pr(1, { author: me }),
      messages: [said('t', BEFORE, me), said('t', BEFORE, jonas), said('t', BEFORE, me)],
    })

    expect(waitedOn(own, 'me')).toEqual(['jonas'])
  })
})

describe('sinceLineBefore', () => {
  const item = (key: string, at: string): TimelineItem => ({
    kind: 'message',
    key,
    event: said(key, at),
    counted: true,
  })
  const items = [item('a', BEFORE), item('b', AFTER), item('c', '2026-12-01T12:00:00Z')]

  it('is the first item after since', () => {
    expect(sinceLineBefore(items, SINCE)).toBe('b')
  })

  it('is null when nothing came after', () => {
    expect(sinceLineBefore(items, '2026-12-01T13:00:00Z')).toBeNull()
  })

  it('leaves out an item at since itself', () => {
    expect(sinceLineBefore(items, AFTER)).toBe('c')
  })

  it('takes an item at since itself when inclusive, as a push starts at its own marker', () => {
    expect(sinceLineBefore(items, AFTER, { inclusive: true })).toBe('b')
  })
})
