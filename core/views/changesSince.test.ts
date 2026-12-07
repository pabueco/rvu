import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '../testing/builders'
import type { FileChange } from '../domain/prFiles'
import type { PrPush } from '../domain/prPushes'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ConvEvent, PullSnapshot, ThreadRecord } from '../domain/types'
import { fakeHistory } from '../testing/history'
import {
  countedThreads,
  followedThreads,
  GONE_NOTE,
  loadChangesSince,
  messageHead,
  type ChangesSinceInput,
} from './changesSince'
import { savedParentHeads, type History } from './threadChanges'

const COMMENT_AT = '2026-12-01T09:00:00Z'
const REVIEW_AT = '2026-12-01T09:30:00Z'
const PUSH2_AT = '2026-12-01T10:00:00Z'
const REPLY_AT = '2026-12-01T10:30:00Z'
const PUSH3_AT = '2026-12-01T11:00:00Z'
const NOW = '2026-12-01T12:00:00Z'

const PULL = pr(1, { baseOid: 'm9', headOid: 'c3' })

const hunk = (header: string, ...lines: string[]) => [header, ...lines].join('\n')

// The thread's line 11 on c1, then rewritten, and a change far below it.
const FIRST = hunk('@@ -10,3 +10,3 @@', ' before', '-old', '+first', ' after')
const SECOND = hunk('@@ -10,3 +10,3 @@', ' before', '-old', '+second', ' after')
const FAR = hunk('@@ -80,2 +80,3 @@', ' a', '+far', ' b')

const file = (patch: string, path = 'a.ts'): FileChange => fileChange(path, { patch, blobSha: `blob:${patch}` })

/** Every head on the PR's base, `m9`, with its own changes as given. A head left out can't be diffed. */
function onBase(byHead: Record<string, FileChange[]>, extra: { gone?: string[] } = {}) {
  const heads = ['c0', 'c1', 'c2', 'c3']
  const parents = { m9: [], ...Object.fromEntries(heads.map(head => [head, ['m9']])) }
  const diffs = Object.fromEntries(Object.entries(byHead).map(([head, files]) => [`m9..${head}`, files]))
  return fakeHistory({ parents, diffs, ...extra })
}

const push = (after: string, at: string, before: string | null): PrPush => ({
  key: `push:${after}`,
  before,
  after,
  at,
  approx: false,
  actor: 'anna',
  forced: false,
})

const PUSHES = [push('c2', PUSH2_AT, 'c1'), push('c3', PUSH3_AT, 'c2')]

const asEvents = (pushes: PrPush[]) =>
  pushes.map((push): ConvEvent => ({
    id: push.key,
    kind: 'push',
    prKey: PULL.key,
    at: push.at,
    actor: anna,
    commit: push.after,
  }))

const written = (
  thread: ThreadRecord,
  at: string,
  commit: string | null,
  extra: Partial<ConvEvent> = {},
): ConvEvent => ({
  ...comment(thread.key, PULL.key, anna, at),
  ...(commit ? { commit } : {}),
  ...extra,
})

function view(thread: ThreadRecord, messages: ConvEvent[], state: ThreadState = 'waiting'): ThreadView {
  return {
    thread,
    pr: PULL,
    messages,
    lastMessage: messages.at(-1) ?? null,
    lastFromOthers: null,
    review: null,
    unread: false,
    firstUnread: null,
    overridden: false,
    state,
    reason: '',
    awaitingSince: null,
  }
}

/** A code thread on line 11, its messages in the snapshot and its view. */
function threadWith(id: string, messages: (thread: ThreadRecord) => ConvEvent[], extra: Partial<ThreadRecord> = {}) {
  const thread = codeThread(PULL, id, { originalRange: { start: 11, end: 11 }, ...extra })
  const events = messages(thread)
  return {
    thread,
    events,
    view: view(
      thread,
      events.filter(e => e.kind === 'comment'),
    ),
  }
}

function input(
  history: History,
  threads: Array<{ events: ConvEvent[]; view: ThreadView }> = [],
  extra: Partial<ChangesSinceInput> & { snapshot?: Partial<PullSnapshot> } = {},
): ChangesSinceInput {
  const { snapshot: snapshotExtra, ...rest } = extra
  return {
    s: snapshot(PULL, { events: threads.flatMap(t => t.events), ...snapshotExtra }),
    threads: threads.map(t => t.view),
    viewer: me.login,
    from: { head: 'c1', at: REVIEW_AT },
    to: { head: 'c3', at: NOW },
    pushes: PUSHES,
    history,
    parentHeads: () => [],
    ...rest,
  }
}

/** A resolved thread on line 11, written on c1 by the given actor. */
const resolvedOnC1 = (author: typeof me) => {
  const { events, view: open } = threadWith('t1', thread => [written(thread, COMMENT_AT, 'c1', { actor: author })])
  return { events, view: { ...open, state: 'resolved' as const } }
}

const onC1 = (id = 't1') => threadWith(id, thread => [written(thread, COMMENT_AT, 'c1')])

async function changes(given: ChangesSinceInput) {
  const loaded = await loadChangesSince(given)
  if (loaded.kind !== 'ready') throw new Error(`not ready: ${loaded.kind}`)
  return loaded.changes
}

/** The diffs asked for, in order of their heads. */
const diffsOf = (history: { calls: string[] }) => history.calls.filter(call => call.startsWith('diff')).sort()

describe('loadChangesSince', () => {
  it('the same head on both sides costs nothing', async () => {
    const git = onBase({})

    const loaded = await loadChangesSince(input(git, [onC1()], { to: { head: 'c1', at: NOW } }))

    expect(loaded).toMatchObject({ kind: 'ready', changes: { pushes: [], threads: [], files: [] } })
    expect(git.calls).toEqual([])
  })

  it('follows a resolved code thread the viewer wrote in', async () => {
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [file(SECOND)] })

    const since = await changes(input(git, [resolvedOnC1(me)]))

    expect(since.threads).toEqual(['o/r#1:t:t1'])
  })

  it("doesn't follow a resolved thread the viewer never wrote in", async () => {
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [file(SECOND)] })

    const since = await changes(input(git, [resolvedOnC1(anna)]))

    expect(since.threads).toEqual([])
  })

  it('each head is diffed once', async () => {
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [file(SECOND)] })

    await loadChangesSince(input(git, [onC1('t1'), onC1('t2')]))

    expect(diffsOf(git)).toEqual(['diff m9..c1', 'diff m9..c2', 'diff m9..c3'])
  })

  it('ensure is asked once, for every head and the base tip', async () => {
    // Only fetching brings the heads, so nothing could be diffed before it.
    const git = fakeHistory({
      parents: { m9: [], c1: ['m9'], c2: ['m9'], c3: ['m9'] },
      diffs: { 'm9..c1': [file(FIRST)], 'm9..c2': [file(FIRST)], 'm9..c3': [file(SECOND)] },
      unfetched: ['c1', 'c2', 'c3'],
    })

    const since = await changes(input(git, [onC1()]))

    expect(git.calls.filter(call => call.startsWith('ensure'))).toEqual(['ensure m9 c1 c3 c2'])
    expect(since.files).toEqual(['a.ts'])
  })

  it('keeps both sides’ own changes', async () => {
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [file(SECOND)] })

    const since = await changes(input(git))

    expect(since.older).toEqual({ base: 'm9', files: [file(FIRST)] })
    expect(since.newer).toEqual({ base: 'm9', files: [file(SECOND)] })
  })

  it('a restack whose parent touched the same file changes nothing', async () => {
    const restacked = hunk('@@ -14,3 +14,3 @@', ' other before', '-old', '+first', ' other after')
    const git = onBase({ c1: [file(FIRST)], c2: [file(restacked)] })

    const since = await changes(input(git, [onC1()], { to: { head: 'c2', at: NOW }, pushes: [PUSHES[0]!] }))

    expect(since).toMatchObject({ pushes: [{ push: PUSHES[0], restacked: true }], threads: [], files: [] })
  })

  it('a file whose own changes differ is changed', async () => {
    const git = onBase({
      c1: [file(FIRST)],
      c2: [file(FIRST), file(FAR, 'b.ts')],
      c3: [file(FIRST), file(FAR, 'b.ts')],
    })

    const since = await changes(input(git, [onC1()]))

    expect(since.files).toEqual(['b.ts'])
    expect(since.threads).toEqual([])
    expect(since.pushes.map(p => p.restacked)).toEqual([false, true])
  })

  it('a file renamed since counts once, by its new name', async () => {
    const renamed = (patch: string): FileChange => ({
      ...file(patch, 'new.ts'),
      previousPath: 'old.ts',
      status: 'renamed',
    })
    const since = (newer: FileChange) =>
      changes(input(onBase({ c1: [file(FIRST, 'old.ts')], c2: [file(FIRST, 'old.ts')], c3: [newer] })))

    expect((await since(renamed(SECOND))).files).toEqual(['new.ts'])
    expect((await since(renamed(FIRST))).files).toEqual(['new.ts'])
  })

  it('a thread counts when a push after its latest message changed its lines', async () => {
    const thread = onC1()
    const git = onBase({ c1: [file(FIRST)], c2: [file(SECOND)] })

    const since = await changes(input(git, [thread], { to: { head: 'c2', at: NOW }, pushes: [PUSHES[0]!] }))

    expect(since.threads).toEqual([thread.thread.key])
    expect(since.files).toEqual(['a.ts'])
  })

  it('a reply after the push leaves the thread unchanged', async () => {
    // Written before the starting point, so a diff of c0 would be the thread's.
    const thread = threadWith('t1', t => [
      written(t, '2026-12-01T08:00:00Z', 'c0'),
      { id: 'rv2', kind: 'review', prKey: PULL.key, at: REPLY_AT, actor: me, commit: 'c2' },
      written(t, REPLY_AT, 'c1', { actor: me, reviewId: 'rv2' }),
    ])
    const git = onBase({ c1: [file(FIRST)], c2: [file(SECOND)] })

    const since = await changes(input(git, [thread], { to: { head: 'c2', at: NOW }, pushes: [PUSHES[0]!] }))

    expect(since.threads).toEqual([])
    expect(diffsOf(git)).toEqual(['diff m9..c1', 'diff m9..c2'])
  })

  it('a bot comment counts only if a later push touched its code', async () => {
    const bot = threadWith('t1', t => [written(t, REPLY_AT, 'c2', { actor: { login: 'coderabbit', kind: 'bot' } })])
    const c1: FileChange[] = []
    const c2 = [file(FIRST)]

    const far = onBase({ c1, c2, c3: [file(`${FIRST}\n${FAR}`)] })
    expect((await changes(input(far, [bot]))).threads).toEqual([])

    const near = onBase({ c1, c2, c3: [file(SECOND)] })
    expect((await changes(input(near, [bot]))).threads).toEqual([bot.thread.key])
  })

  it("a push the thread answered later didn't change it, for that push", async () => {
    const thread = threadWith('t1', t => [
      written(t, '2026-12-01T08:00:00Z', 'c0'),
      written(t, '2026-12-01T11:30:00Z', 'c3'),
    ])
    const git = onBase({ c1: [file(FIRST)], c2: [file(SECOND)] })

    const since = await changes(input(git, [thread], { to: { head: 'c2', at: PUSH2_AT }, pushes: [PUSHES[0]!] }))

    expect(since.threads).toEqual([])
    expect(diffsOf(git)).toEqual(['diff m9..c1', 'diff m9..c2'])
  })

  it('the latest message before the starting point leaves the starting point as the side', async () => {
    // c2 adds five lines above, which moves the thread's line to 16, and c3 rewrites that line.
    const inserted = hunk('@@ -1,1 +1,6 @@', ' top', '+i1', '+i2', '+i3', '+i4', '+i5')
    const moved = hunk('@@ -10,3 +15,3 @@', ' before', '-old', '+first', ' after')
    const rewritten = hunk('@@ -10,3 +15,3 @@', ' before', '-old', '+third', ' after')
    const thread = onC1()
    const git = onBase({
      c1: [file(FIRST)],
      c2: [file(`${inserted}\n${moved}`)],
      c3: [file(`${inserted}\n${rewritten}`)],
    })

    const since = await changes(input(git, [thread], { from: { head: 'c2', at: '2026-12-01T10:15:00Z' } }))

    expect(since.threads).toEqual([thread.thread.key])
    expect(diffsOf(git)).toEqual(['diff m9..c1', 'diff m9..c2', 'diff m9..c3'])
  })

  it('a reply in a review on c1 after a starting point at c2 leaves the thread unchanged', async () => {
    // A review begun on c1 and submitted after the starting point, as a bot's lagging review is.
    const thread = threadWith('t1', t => [
      written(t, COMMENT_AT, 'c1'),
      { id: 'rv1', kind: 'review', prKey: PULL.key, at: '2026-12-01T10:40:00Z', actor: me, commit: 'c1' },
      written(t, '2026-12-01T10:40:00Z', 'c1', { actor: me, reviewId: 'rv1' }),
    ])
    const git = onBase({ c1: [file(FIRST)], c2: [file(SECOND)], c3: [file(`${SECOND}\n${FAR}`)] })

    const since = await changes(input(git, [thread], { from: { head: 'c2', at: '2026-12-01T10:15:00Z' } }))

    expect(since.threads).toEqual([])
  })

  it("a thread without its comment's commit isn't counted", async () => {
    const thread = threadWith('t1', t => [written(t, COMMENT_AT, null)])
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [file(SECOND)] })

    expect((await changes(input(git, [thread]))).threads).toEqual([])
  })

  it("threads on old-side lines or whole files aren't counted", async () => {
    const oldSide = threadWith('t1', t => [written(t, COMMENT_AT, 'c1')], { originalRange: null })
    const wholeFile = threadWith('t2', t => [written(t, COMMENT_AT, 'c1')], { path: null })
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [file(SECOND)] })

    expect((await changes(input(git, [oldSide, wholeFile]))).threads).toEqual([])
  })

  it('a failed thread compare leaves that thread out', async () => {
    const lost = threadWith('t1', t => [written(t, '2026-12-01T08:00:00Z', 'c0')])
    const kept = onC1('t2')
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [file(SECOND)] })

    expect((await changes(input(git, [lost, kept]))).threads).toEqual([kept.thread.key])
  })

  describe('#17797, whose parent’s push at 18:49 never reached its timeline', () => {
    // Its timeline names only the parent's force push from a7108da to 515088c at 17:51, which 1c7be80 sits on,
    // and the one from 368be21 to 4a748cd the next month. 8acf943 sits on 011a702, which only the parent's own pushes name.
    const BASE = 'fix-chart-core-shared-annotation-types'
    const pushes = [
      push('1c7be80', '2026-11-17T17:51:10Z', '5f4eb44'),
      push('8acf943', '2026-11-17T18:49:06Z', '1c7be80'),
    ]
    const child: Partial<PullSnapshot> = {
      pr: { ...PULL, baseRef: BASE, baseOid: '4a748cd', headOid: '8acf943' },
      events: asEvents(pushes),
      baseChanges: [
        { kind: 'force_push', at: '2026-11-17T17:51:12Z', before: 'a7108da', after: '515088c' },
        { kind: 'force_push', at: '2026-12-01T10:30:34Z', before: '368be21', after: '4a748cd' },
      ],
    }
    const git = () =>
      fakeHistory({
        parents: {
          m0: [],
          a7108da: ['m0'],
          '515088c': ['m0'],
          '011a702': ['m0'],
          '368be21': ['m0'],
          '4a748cd': ['m0'],
          '1c7be80': ['515088c'],
          '8acf943': ['011a702'],
        },
        diffs: { '515088c..1c7be80': [file(FIRST)], '011a702..8acf943': [file(SECOND)] },
      })
    const parent = snapshot(pr(2, { headRef: BASE, headOid: '4a748cd' }), {
      pushActivity: [
        { at: '2026-11-17T17:51:10Z', before: 'a7108da', after: '515088c', actor: 'anna', forced: true },
        { at: '2026-11-17T18:49:06Z', before: '515088c', after: '011a702', actor: 'anna', forced: true },
        { at: '2026-11-18T21:22:04Z', before: '011a702', after: '368be21', actor: 'anna', forced: true },
        { at: '2026-12-01T10:30:30Z', before: '368be21', after: '4a748cd', actor: 'anna', forced: true },
      ],
      pushActivityHead: '4a748cd',
    })
    const between = (extra: Partial<ChangesSinceInput> = {}) =>
      input(git(), [], {
        snapshot: child,
        pushes,
        from: { head: '1c7be80', at: '2026-11-17T17:51:10Z' },
        to: { head: '8acf943', at: '2026-11-17T18:49:06Z' },
        ...extra,
      })

    it("can't tell what changed when the parent isn't saved", async () => {
      expect(await loadChangesSince(between())).toEqual({ kind: 'unknown_parent' })
    })

    it("counts only the PR's own changes with the parent saved", async () => {
      const parentHeads = (ref: string) => savedParentHeads([parent], PULL.repo, ref)

      expect((await changes(between({ parentHeads }))).files).toEqual(['a.ts'])
    })
  })

  it("a starting head that can't be fetched falls back to all changes", async () => {
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)], c3: [] }, { gone: ['c1'] })

    expect(await loadChangesSince(input(git))).toEqual({ kind: 'gone', note: GONE_NOTE })
  })

  it("a head now that can't be fetched fails the whole", async () => {
    const git = onBase({ c1: [file(FIRST)], c2: [file(FIRST)] }, { gone: ['c3'] })

    expect(await loadChangesSince(input(git))).toEqual({
      kind: 'failed',
      reason: 'GitHub doesn’t serve this push’s commit',
    })
  })

  it("a failing ensure fails the whole with git's message", async () => {
    const git: History = {
      ...onBase({ c1: [file(FIRST)], c3: [] }),
      ensure: () => Promise.reject(new Error('fatal: unable to access the remote')),
    }

    expect(await loadChangesSince(input(git))).toEqual({ kind: 'failed', reason: 'fatal: unable to access the remote' })
  })
})

describe('countedThreads', () => {
  it("countedThreads keeps open code threads you're part of", () => {
    const states: ThreadState[] = ['needs_you', 'waiting', 'addressed', 'resolved', 'done', 'quiet']
    const code = states.map(state => view(codeThread(PULL, state), [], state))
    const main = view({ ...codeThread(PULL, 'main'), kind: 'main' }, [])
    const review = view({ ...codeThread(PULL, 'review'), kind: 'review_summary' }, [])

    expect(countedThreads([...code, main, review]).map(v => v.state)).toEqual(['needs_you', 'waiting', 'addressed'])
  })
})

describe('followedThreads', () => {
  it('keeps counted threads and resolved code threads the viewer wrote in', () => {
    const open = onC1('open').view
    const mine = resolvedOnC1(me).view
    const theirs = { ...resolvedOnC1(anna).view, thread: codeThread(PULL, 'theirs') }

    expect(followedThreads([open, mine, theirs], me.login)).toEqual([open, mine])
  })

  it('knows the viewer’s resolved threads whatever case their login is in', () => {
    const mine = resolvedOnC1(me).view

    expect(followedThreads([mine], me.login.toUpperCase())).toEqual([mine])
  })
})

describe('messageHead', () => {
  it("messageHead prefers the review's commit", () => {
    const thread = codeThread(PULL, 't1')
    const review: ConvEvent = { id: 'rv2', kind: 'review', prKey: PULL.key, at: REPLY_AT, actor: me, commit: 'r2' }
    const s = snapshot(PULL, { events: [review] })

    expect(messageHead(s, written(thread, REPLY_AT, 'c1', { reviewId: 'rv2' }))).toBe('r2')
    expect(messageHead(s, written(thread, REPLY_AT, 'c1'))).toBe('c1')
    expect(messageHead(s, written(thread, REPLY_AT, null))).toBeNull()
  })
})
