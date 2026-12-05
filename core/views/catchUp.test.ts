import { describe, expect, it } from 'vitest'
import { codeThread, comment, fileChange, me, pr } from '../testing/builders'
import type { ThreadView } from '../domain/threadView'
import type { Actor, ThreadRecord } from '../domain/types'
import { GONE_NOTE, type ChangesSince, type ChangesSinceResult } from './changesSince'
import type { ChangesState } from './summaryCard'
import {
  catchUpSteps,
  groupLabel,
  isChecked,
  roundSummary,
  stepRow,
  stepStatus,
  uncheckedCount,
  type CatchUpInput,
  type CatchUpStep,
  type StepId,
} from './catchUp'

const PULL = pr(1)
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

/** A thread whose last message is by `author`. */
function lastBy(id: string, author: Actor, thread: Partial<ThreadRecord> = {}): ThreadView {
  const message = comment(`${PULL.key}:t:${id}`, PULL.key, author, NOW)
  const fromOthers = author === me ? null : message
  return view(id, { thread, messages: [message], lastMessage: message, lastFromOthers: fromOthers })
}

const ready = (extra: Partial<ChangesSince> = {}): ChangesSinceResult => ({
  kind: 'ready',
  changes: {
    pushes: [],
    threads: [],
    files: [],
    older: { base: 'm0', files: [] },
    newer: { base: 'm0', files: [] },
    ...extra,
  },
})

const GONE: ChangesSinceResult = { kind: 'gone', note: GONE_NOTE }

/** The input, with every waiting and counted thread among the PR's threads unless they're given. */
function input(extra: Partial<CatchUpInput> = {}): CatchUpInput {
  const waiting = extra.waiting ?? []
  const counted = extra.counted ?? []
  return {
    viewer: 'me',
    end: 'review',
    reviewedHead: false,
    waiting,
    counted,
    threads: [...new Set([...waiting, ...counted])],
    changes: ready(),
    paths: null,
    seenPaths: new Set(),
    kept: [],
    ...extra,
  }
}

const steps = (extra: Partial<CatchUpInput> = {}) => catchUpSteps(input(extra))
const keys = (list: CatchUpStep[]) => list.map(step => step.key)
const threadKey = (thread: ThreadView) => `thread:${thread.thread.key}`
const kept = (thread: ThreadView, group: StepId['group']): StepId => ({ key: threadKey(thread), group })

const t1 = view('t1')
const t2 = view('t2')
const t3 = view('t3')

describe('catchUpSteps', () => {
  it('lists the card’s groups in order', () => {
    const result = steps({
      waiting: [t1],
      counted: [t1, t2],
      changes: ready({ threads: [t2.thread.key], files: ['a.ts', 'x.ts'] }),
    })

    expect(result.map(step => [step.key, step.group])).toEqual([
      [threadKey(t1), 'waiting'],
      [threadKey(t2), 'code'],
      ['file:x.ts', 'files'],
      ['review', 'then'],
    ])
  })

  it('a thread in both parts is one step, in waiting', () => {
    const result = steps({ waiting: [t1], counted: [t1], changes: ready({ threads: [t1.thread.key] }) })

    expect(result.map(step => [step.key, step.group])).toEqual([
      [threadKey(t1), 'waiting'],
      ['review', 'then'],
    ])
  })

  it('the files group leaves out files under changed comments', () => {
    const a = view('a', { thread: { path: 'a.ts' } })
    const files = ['a.ts', 'b.ts']

    expect(keys(steps({ counted: [a], changes: ready({ files, threads: [a.thread.key] }) }))).toEqual([
      threadKey(a),
      'file:b.ts',
      'review',
    ])
    expect(keys(steps({ counted: [a], changes: ready({ files }) }))).toEqual(['file:a.ts', 'file:b.ts', 'review'])
  })

  it('an answered comment step still covers its file', () => {
    const resolved = view('r', { state: 'resolved', thread: { path: 'a.ts' } })
    const files = ['a.ts', 'b.ts']

    const result = steps({ threads: [resolved], kept: [kept(resolved, 'code')], changes: ready({ files }) })

    expect(keys(result)).toEqual([threadKey(resolved), 'file:b.ts', 'review'])
  })

  it('a waiting thread whose code didn’t change leaves its file a step, as on the card', () => {
    const waiting = view('w', { thread: { path: 'x.ts' } })

    const result = steps({ waiting: [waiting], counted: [waiting], changes: ready({ files: ['x.ts'] }) })

    expect(keys(result)).toEqual([threadKey(waiting), 'file:x.ts', 'review'])
  })

  it('while comparing or after a failure, only waiting and the end step', () => {
    const failures: ChangesSinceResult[] = [{ kind: 'failed', reason: 'No network' }, { kind: 'unknown_parent' }]

    for (const changes of [{ kind: 'loading' } as const, ...failures]) {
      const result = steps({ waiting: [t1], counted: [t1, t2], changes, paths: ['x.ts'] })
      expect(keys(result)).toEqual([threadKey(t1), 'review'])
    }
  })

  it('all changes lists open comments someone else spoke last on, and every path', () => {
    const theirs = lastBy('a', jonas)
    const mine = lastBy('b', me)
    const base = { counted: [theirs, mine], changes: null }

    expect(keys(steps({ ...base, paths: ['x.ts', 'y.ts'] }))).toEqual([
      threadKey(theirs),
      'file:x.ts',
      'file:y.ts',
      'review',
    ])
    expect(keys(steps({ ...base, paths: null }))).toEqual([threadKey(theirs), 'review'])
  })

  it('a gone comparison lists all changes', () => {
    const result = steps({ waiting: [t1], counted: [t1, t2], changes: GONE, paths: ['x.ts'] })

    expect(keys(result)).toEqual([threadKey(t1), threadKey(t2), 'file:x.ts', 'review'])
  })

  it('a kept step that no longer qualifies stays, as replied', () => {
    const result = steps({
      waiting: [t1],
      counted: [t1, t2, t3],
      changes: ready({ threads: [t3.thread.key] }),
      kept: [kept(t1, 'waiting'), kept(t2, 'code')],
    })

    expect(keys(result)).toEqual([threadKey(t1), threadKey(t2), threadKey(t3), 'review'])
    expect(result[1]).toMatchObject({ group: 'code', outcome: 'replied' })
    expect(result[2]).toMatchObject({ group: 'code', outcome: null })
  })

  it('a kept step keeps its group', () => {
    const result = steps({ counted: [t1], changes: ready({ threads: [t1.thread.key] }), kept: [kept(t1, 'waiting')] })

    expect(result.map(step => [step.key, step.group])).toEqual([
      [threadKey(t1), 'waiting'],
      ['review', 'then'],
    ])
    // Its code changed, so it still qualifies, if not for the group it was listed in.
    expect(result[0]).toMatchObject({ outcome: null })
  })

  it('a kept code step whose thread now waits on you stays open', () => {
    const result = steps({
      waiting: [t2],
      counted: [t2],
      changes: ready({ threads: [t2.thread.key] }),
      kept: [kept(t2, 'code')],
    })

    expect(result[0]).toMatchObject({ key: threadKey(t2), group: 'code', outcome: null })
    expect(uncheckedCount(result)).toBe(1)
  })

  it('a kept code step the author answered stays open, as it now waits on you', () => {
    // The answer is newer than the push, so the comparison no longer counts the thread as changed.
    const result = steps({ waiting: [t2], counted: [t2], changes: ready(), kept: [kept(t2, 'code')] })

    expect(result[0]).toMatchObject({ key: threadKey(t2), group: 'code', outcome: null })
    expect(uncheckedCount(result)).toBe(1)
  })

  it('a kept code step stays open while comparing or after a failure', () => {
    const resolved = view('r', { state: 'resolved' })
    const notReady: ChangesState[] = [
      { kind: 'loading' },
      { kind: 'failed', reason: 'No network' },
      { kind: 'unknown_parent' },
    ]

    for (const changes of notReady) {
      const result = steps({
        counted: [t1],
        threads: [t1, resolved],
        changes,
        kept: [kept(t1, 'code'), kept(resolved, 'code')],
      })
      expect(result.filter(step => step.kind === 'thread').map(step => step.outcome)).toEqual([null, 'resolved'])
    }
  })

  it('resolved, done and in-review threads are checked', () => {
    const resolved = view('r', { state: 'resolved' })
    const done = view('d', { state: 'done' })
    const inReview = view('i', { inReview: true })
    const result = steps({
      waiting: [inReview],
      threads: [resolved, done, inReview],
      kept: [kept(resolved, 'code'), kept(done, 'code')],
    })

    expect(result.filter(step => step.kind === 'thread').map(step => step.outcome)).toEqual([
      'replied',
      'resolved',
      'done',
    ])
    expect(result.filter(isChecked)).toHaveLength(3)
  })

  it('a kept thread that’s gone is dropped', () => {
    expect(keys(steps({ waiting: [t1], kept: [kept(t2, 'waiting'), kept(t1, 'waiting')] }))).toEqual([
      threadKey(t1),
      'review',
    ])
  })

  it('new steps follow the kept ones of their group', () => {
    const result = steps({
      counted: [t1, t2],
      changes: ready({ threads: [t1.thread.key, t2.thread.key] }),
      kept: [kept(t2, 'code')],
    })

    expect(keys(result)).toEqual([threadKey(t2), threadKey(t1), 'review'])
  })

  it('a file is checked once seen', () => {
    const result = steps({ changes: null, paths: ['x.ts', 'y.ts'], seenPaths: new Set(['x.ts']) })
    const files = result.filter(step => step.kind === 'file')

    expect(files.map(step => [step.path, step.seen, isChecked(step)])).toEqual([
      ['x.ts', true, true],
      ['y.ts', false, false],
    ])
  })

  it('the review step is checked once the head is reviewed', () => {
    expect(steps({ reviewedHead: false }).map(isChecked)).toEqual([false])
    expect(steps({ reviewedHead: true }).map(isChecked)).toEqual([true])

    const handoff = steps({ end: 'handoff', reviewedHead: true })
    expect(handoff).toEqual([{ kind: 'handoff', key: 'handoff', group: 'then' }])
    expect(isChecked(handoff[0]!)).toBe(false)

    expect(steps({ end: null })).toEqual([])
  })
})

describe('uncheckedCount', () => {
  it('uncheckedCount leaves out the last step', () => {
    const both = ready({ threads: [t1.thread.key, t2.thread.key], files: ['x.ts', 'y.ts'] })
    const base = { waiting: [t1], counted: [t1, t2], changes: both }
    expect(uncheckedCount(steps(base))).toBe(4)
    expect(uncheckedCount(steps({ ...base, seenPaths: new Set(['x.ts']) }))).toBe(3)

    const paths = ['w.ts', 'x.ts', 'y.ts', 'z.ts']
    expect(uncheckedCount(steps({ changes: null, paths, seenPaths: new Set(['x.ts']) }))).toBe(3)

    const counted = ['a', 'b', 'c'].map(id => view(id))
    const allChanges = steps({ changes: null, counted, waiting: counted.slice(0, 1), paths })
    expect(uncheckedCount(allChanges)).toBe(1 + 2 + 4)

    expect(uncheckedCount(steps({ changes: { kind: 'unknown_parent' }, waiting: [t1], paths }))).toBe(1)
  })
})

describe('stepStatus', () => {
  it('checked beats read, and read needs a visit', () => {
    const [waiting, file] = steps({ waiting: [t1], changes: null, paths: ['x.ts'], seenPaths: new Set(['x.ts']) })
    const visited = new Set([waiting!.key, file!.key])

    expect(stepStatus(file!, visited)).toBe('checked')
    expect(stepStatus(waiting!, visited)).toBe('read')
    expect(stepStatus(waiting!, new Set())).toBe('todo')
  })
})

describe('groupLabel', () => {
  const all = { kind: 'all' } as const
  const review = { kind: 'review' } as const

  it('names each group', () => {
    expect(groupLabel('waiting', review, [], true)).toBe('Waiting on you')
    expect(groupLabel('code', all, [], true)).toBe('Open comments')
    expect(groupLabel('code', review, [], true)).toBe('Code changed since your review')
    expect(groupLabel('files', all, [], true)).toBe('Files')
    expect(groupLabel('files', review, [], true)).toBe('Other files changed since your review')
    expect(groupLabel('files', review, [], false)).toBe('Files changed since your review')
    expect(groupLabel('then', review, [], true)).toBe('Then')
  })
})

describe('stepRow', () => {
  const thread = (group: 'waiting' | 'code', outcome: 'resolved' | 'done' | 'replied' | null = null): CatchUpStep => ({
    kind: 'thread',
    key: 'thread:k',
    group,
    threadKey: 'k',
    outcome,
  })
  const file = (seen = false): CatchUpStep => ({ kind: 'file', key: 'file:x.ts', group: 'files', path: 'x.ts', seen })
  const context = { view: null, file: null, viewer: 'me', status: 'todo', allChanges: false } as const
  const row = (step: CatchUpStep, extra: Partial<Parameters<typeof stepRow>[1]> = {}) =>
    stepRow(step, { ...context, ...extra })

  it('titles each step', () => {
    const placed = lastBy('p', jonas, { path: 'server/limit.ts', lineRange: { start: 4, end: 4 } })
    const main = lastBy('m', jonas, { kind: 'main', path: null, lineRange: null })
    const summary = view('s', {
      thread: { kind: 'review_summary', path: null, lineRange: null },
      review: { ...comment('s', PULL.key, jonas, NOW), kind: 'review' },
    })

    expect(row(thread('code'), { view: placed })).toMatchObject({ title: 'limit.ts:4', mono: true })
    expect(row(thread('code'), { view: main })).toMatchObject({ title: 'Conversation', mono: false })
    expect(row(thread('code'), { view: summary })).toMatchObject({ title: 'jonas’s review', mono: false })
    expect(row(file())).toMatchObject({ title: 'x.ts', mono: true })
    expect(row({ kind: 'review', key: 'review', group: 'then', reviewed: false })).toMatchObject({
      title: 'Your review',
      mono: false,
    })
    expect(row({ kind: 'handoff', key: 'handoff', group: 'then' })).toMatchObject({
      title: 'Hand back to the agent',
      mono: false,
    })
  })

  it('notes what happened, then what’s read, then why the step is there', () => {
    const waiting = lastBy('w', jonas, { path: 'server/limit.ts', lineRange: { start: 4, end: 4 } })

    expect(row(thread('code', 'resolved')).note).toBe('Resolved')
    expect(row(thread('code', 'done')).note).toBe('Done')
    expect(row(thread('waiting', 'replied'), { status: 'checked' }).note).toBe('Replied')
    expect(row(file(true), { status: 'checked' }).note).toBe('Seen')

    expect(row(thread('waiting'), { view: waiting, status: 'read' }).note).toBe('Read · still open')
    expect(row(file(), { status: 'read' }).note).toBe('Read · not marked seen')

    expect(row(thread('waiting'), { view: waiting }).note).toBe('jonas commented')
    expect(row(thread('code'), { view: waiting }).note).toBe('Code changed')
    expect(row(thread('code'), { view: waiting, allChanges: true }).note).toBe('jonas commented')
    // The whole PR's count, which the diff only shows on All changes.
    const changed = fileChange('x.ts', { additions: 3, deletions: 2 })
    expect(row(file(), { file: changed, allChanges: true }).note).toBe('+3 −2')
    expect(row(file(), { file: changed }).note).toBe('')
    expect(row(file(), { allChanges: true }).note).toBe('')

    expect(row({ kind: 'review', key: 'review', group: 'then', reviewed: false }).note).toBe(
      'Approve, comment or request changes',
    )
    expect(row({ kind: 'review', key: 'review', group: 'then', reviewed: true }).note).toBe('Reviewed')
    expect(row({ kind: 'handoff', key: 'handoff', group: 'then' }).note).toBe('Copy what’s still open for an agent')
  })
})

describe('roundSummary', () => {
  it('sums up the round', () => {
    const resolved = view('r1', { state: 'resolved' })
    const resolvedToo = view('r2', { state: 'resolved' })
    const replied = view('i', { inReview: true })
    const open = view('o')
    const result = steps({
      waiting: [replied, open],
      threads: [resolved, resolvedToo, replied, open],
      kept: [kept(resolved, 'code'), kept(resolvedToo, 'code')],
      changes: null,
      paths: ['x.ts', 'y.ts'],
      seenPaths: new Set(['y.ts']),
    })

    expect(roundSummary(result)).toBe('2 resolved · 1 replied · 1 still open · 1 of 2 files seen')
    expect(roundSummary(steps())).toBe('Nothing to go through')
  })
})
