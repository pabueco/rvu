import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '../testing/builders'
import type { FileChange } from '../domain/prFiles'
import type { PrPush } from '../domain/prPushes'
import type { SinceHead } from '../domain/startingPoint'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ConvEvent, PullSnapshot, ThreadRecord } from '../domain/types'
import { HostError, type CompareResult } from '../sync/interfaces'
import { countedThreads, GONE_NOTE, loadChangesSince, messageHead, type ChangesSinceInput } from './changesSince'
import { branchHead, type CompareFn } from './threadChanges'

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
const result = (files: FileChange[], truncated = false): CompareResult => ({ mergeBase: 'mb', files, truncated })

/** Answers by head whatever the base, and records each `base...head` asked for. */
function recorder(byHead: Record<string, CompareResult | Error>) {
  const calls: string[] = []
  const compare: CompareFn = async (base, head) => {
    calls.push(`${base}...${head}`)
    const answer = byHead[head]
    if (!answer) throw new Error(`no compare for ${head}`)
    if (answer instanceof Error) throw answer
    return answer
  }
  return { calls, compare }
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
  compare: CompareFn,
  threads: Array<{ events: ConvEvent[]; view: ThreadView }> = [],
  extra: Partial<ChangesSinceInput> & { snapshot?: Partial<PullSnapshot> } = {},
): ChangesSinceInput {
  const { snapshot: snapshotExtra, ...rest } = extra
  return {
    s: snapshot(PULL, { events: threads.flatMap(t => t.events), ...snapshotExtra }),
    threads: threads.map(t => t.view),
    from: { head: 'c1', at: REVIEW_AT },
    to: { head: 'c3', at: NOW },
    pushes: PUSHES,
    compare,
    ...rest,
  }
}

const onC1 = (id = 't1') => threadWith(id, thread => [written(thread, COMMENT_AT, 'c1')])

async function changes(given: ChangesSinceInput) {
  const loaded = await loadChangesSince(given)
  if (loaded.kind !== 'ready') throw new Error(`not ready: ${loaded.kind}`)
  return loaded.changes
}

describe('loadChangesSince', () => {
  it('the same head on both sides costs nothing', async () => {
    const { calls, compare } = recorder({})

    const loaded = await loadChangesSince(input(compare, [onC1()], { to: { head: 'c1', at: NOW } }))

    expect(loaded).toEqual({ kind: 'ready', changes: { pushes: [], threads: [], files: [], truncated: false } })
    expect(calls).toEqual([])
  })

  it('each head is compared once against its base', async () => {
    const { calls, compare } = recorder({
      c1: result([file(FIRST)]),
      c2: result([file(FIRST)]),
      c3: result([file(SECOND)]),
    })

    await loadChangesSince(input(compare, [onC1('t1'), onC1('t2')]))

    expect(calls.sort()).toEqual(['m9...c1', 'm9...c2', 'm9...c3'])
  })

  it('a restack whose parent touched the same file changes nothing', async () => {
    const restacked = hunk('@@ -14,3 +14,3 @@', ' other before', '-old', '+first', ' other after')
    const { compare } = recorder({ c1: result([file(FIRST)]), c2: result([file(restacked)]) })

    const since = await changes(input(compare, [onC1()], { to: { head: 'c2', at: NOW }, pushes: [PUSHES[0]!] }))

    expect(since).toEqual({
      pushes: [{ push: PUSHES[0], restacked: true }],
      threads: [],
      files: [],
      truncated: false,
    })
  })

  it('a file whose own changes differ is changed', async () => {
    const { compare } = recorder({
      c1: result([file(FIRST)]),
      c2: result([file(FIRST), file(FAR, 'b.ts')]),
      c3: result([file(FIRST), file(FAR, 'b.ts')]),
    })

    const since = await changes(input(compare, [onC1()]))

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
      changes(
        input(
          recorder({ c1: result([file(FIRST, 'old.ts')]), c2: result([file(FIRST, 'old.ts')]), c3: result([newer]) })
            .compare,
        ),
      )

    expect((await since(renamed(SECOND))).files).toEqual(['new.ts'])
    expect((await since(renamed(FIRST))).files).toEqual(['new.ts'])
  })

  it('a truncated compare says so', async () => {
    const { compare } = recorder({
      c1: result([file(FIRST)]),
      c2: result([file(FIRST)], true),
      c3: result([file(FIRST)], true),
    })

    const since = await changes(input(compare))

    expect(since.truncated).toBe(true)
    expect(since.pushes.map(p => p.restacked)).toEqual([false, false])
  })

  it('a thread counts when a push after its latest message changed its lines', async () => {
    const thread = onC1()
    const { compare } = recorder({ c1: result([file(FIRST)]), c2: result([file(SECOND)]) })

    const since = await changes(input(compare, [thread], { to: { head: 'c2', at: NOW }, pushes: [PUSHES[0]!] }))

    expect(since.threads).toEqual([thread.thread.key])
    expect(since.files).toEqual(['a.ts'])
  })

  it('a reply after the push leaves the thread unchanged', async () => {
    // Written before the starting point, so a compare of c0 would be the thread's.
    const thread = threadWith('t1', t => [
      written(t, '2026-12-01T08:00:00Z', 'c0'),
      { id: 'rv2', kind: 'review', prKey: PULL.key, at: REPLY_AT, actor: me, commit: 'c2' },
      written(t, REPLY_AT, 'c1', { actor: me, reviewId: 'rv2' }),
    ])
    const { calls, compare } = recorder({ c1: result([file(FIRST)]), c2: result([file(SECOND)]) })

    const since = await changes(input(compare, [thread], { to: { head: 'c2', at: NOW }, pushes: [PUSHES[0]!] }))

    expect(since.threads).toEqual([])
    expect(calls.sort()).toEqual(['m9...c1', 'm9...c2'])
  })

  it('a bot comment counts only if a later push touched its code', async () => {
    const bot = threadWith('t1', t => [written(t, REPLY_AT, 'c2', { actor: { login: 'coderabbit', kind: 'bot' } })])
    const c1 = result([])
    const c2 = result([file(FIRST)])

    const far = recorder({ c1, c2, c3: result([file(`${FIRST}\n${FAR}`)]) })
    expect((await changes(input(far.compare, [bot]))).threads).toEqual([])

    const near = recorder({ c1, c2, c3: result([file(SECOND)]) })
    expect((await changes(input(near.compare, [bot]))).threads).toEqual([bot.thread.key])
  })

  it("a push the thread answered later didn't change it, for that push", async () => {
    const thread = threadWith('t1', t => [
      written(t, '2026-12-01T08:00:00Z', 'c0'),
      written(t, '2026-12-01T11:30:00Z', 'c3'),
    ])
    const { calls, compare } = recorder({ c1: result([file(FIRST)]), c2: result([file(SECOND)]) })

    const since = await changes(input(compare, [thread], { to: { head: 'c2', at: PUSH2_AT }, pushes: [PUSHES[0]!] }))

    expect(since.threads).toEqual([])
    expect(calls.sort()).toEqual(['m9...c1', 'm9...c2'])
  })

  it('the latest message before the starting point leaves the starting point as the side', async () => {
    // c2 adds five lines above, which moves the thread's line to 16, and c3 rewrites that line.
    const inserted = hunk('@@ -1,1 +1,6 @@', ' top', '+i1', '+i2', '+i3', '+i4', '+i5')
    const moved = hunk('@@ -10,3 +15,3 @@', ' before', '-old', '+first', ' after')
    const rewritten = hunk('@@ -10,3 +15,3 @@', ' before', '-old', '+third', ' after')
    const thread = onC1()
    const { calls, compare } = recorder({
      c1: result([file(FIRST)]),
      c2: result([file(`${inserted}\n${moved}`)]),
      c3: result([file(`${inserted}\n${rewritten}`)]),
    })

    const since = await changes(input(compare, [thread], { from: { head: 'c2', at: '2026-12-01T10:15:00Z' } }))

    expect(since.threads).toEqual([thread.thread.key])
    expect(calls.sort()).toEqual(['m9...c1', 'm9...c2', 'm9...c3'])
  })

  it('a reply in a review on c1 after a starting point at c2 leaves the thread unchanged', async () => {
    // A review begun on c1 and submitted after the starting point, as a bot's lagging review is.
    const thread = threadWith('t1', t => [
      written(t, COMMENT_AT, 'c1'),
      { id: 'rv1', kind: 'review', prKey: PULL.key, at: '2026-12-01T10:40:00Z', actor: me, commit: 'c1' },
      written(t, '2026-12-01T10:40:00Z', 'c1', { actor: me, reviewId: 'rv1' }),
    ])
    const { compare } = recorder({
      c1: result([file(FIRST)]),
      c2: result([file(SECOND)]),
      c3: result([file(`${SECOND}\n${FAR}`)]),
    })

    const since = await changes(input(compare, [thread], { from: { head: 'c2', at: '2026-12-01T10:15:00Z' } }))

    expect(since.threads).toEqual([])
  })

  it("a thread without its comment's commit isn't counted", async () => {
    const thread = threadWith('t1', t => [written(t, COMMENT_AT, null)])
    const { compare } = recorder({ c1: result([file(FIRST)]), c3: result([file(SECOND)]) })

    expect((await changes(input(compare, [thread]))).threads).toEqual([])
  })

  it("threads on old-side lines or whole files aren't counted", async () => {
    const oldSide = threadWith('t1', t => [written(t, COMMENT_AT, 'c1')], { originalRange: null })
    const wholeFile = threadWith('t2', t => [written(t, COMMENT_AT, 'c1')], { path: null })
    const { compare } = recorder({ c1: result([file(FIRST)]), c3: result([file(SECOND)]) })

    expect((await changes(input(compare, [oldSide, wholeFile]))).threads).toEqual([])
  })

  it('a failed thread compare leaves that thread out', async () => {
    const lost = threadWith('t1', t => [written(t, '2026-12-01T08:00:00Z', 'c0')])
    const kept = onC1('t2')
    const { compare } = recorder({
      c0: new Error('gone'),
      c1: result([file(FIRST)]),
      c2: result([file(FIRST)]),
      c3: result([file(SECOND)]),
    })

    expect((await changes(input(compare, [lost, kept]))).threads).toEqual([kept.thread.key])
  })

  describe('bases', () => {
    const answers = { c1: result([file(FIRST)]), c2: result([file(FIRST)]), c3: result([file(FIRST)]) }

    it('a base that only moved forward compares against its tip now', async () => {
      const { calls, compare } = recorder(answers)

      await loadChangesSince(input(compare))

      expect(calls).toContain('m9...c1')
    })

    it('a restacked parent compares against its tip before the force push', async () => {
      const { calls, compare } = recorder(answers)
      const baseChanges = [{ kind: 'force_push' as const, at: REPLY_AT, before: 'p1', after: 'p2' }]

      await loadChangesSince(input(compare, [], { snapshot: { baseChanges } }))

      expect(calls).toContain('p1...c1')
      expect(calls).toContain('m9...c3')
    })

    it("a push seconds before its parent's force push compares against the parent's new head", async () => {
      const { calls, compare } = recorder(answers)
      // Graphite pushes the child, and the parent's force push reaches the child's timeline 3 s later.
      const baseChanges = [{ kind: 'force_push' as const, at: '2026-12-01T11:00:03Z', before: 'p1', after: 'm9' }]

      await loadChangesSince(input(compare, [], { snapshot: { baseChanges, events: asEvents(PUSHES) } }))

      expect(calls.sort()).toEqual(['m9...c3', 'p1...c1', 'p1...c2'])
    })

    it('a look after its parent alone was restacked compares the head against the parent it was pushed onto', async () => {
      const { calls, compare } = recorder(answers)
      // c1 went onto p1 at 10:00, only the parent was submitted at 11:00, and c2 came onto it at 13:00.
      const pushes = [push('c1', '2026-12-01T10:00:00Z', null), push('c2', '2026-12-01T13:00:00Z', 'c1')]
      const baseChanges = [{ kind: 'force_push' as const, at: '2026-12-01T11:00:00Z', before: 'p1', after: 'm9' }]

      await loadChangesSince(
        input(compare, [], {
          snapshot: { baseChanges, events: asEvents(pushes) },
          pushes,
          from: { head: 'c1', at: '2026-12-01T12:00:00Z' },
          to: { head: 'c2', at: '2026-12-01T14:00:00Z' },
        }),
      )

      expect(calls.sort()).toEqual(['m9...c2', 'p1...c1'])
    })

    it("a review between two of the PR's own pushes keeps the parent from before the second one's restack", async () => {
      const { calls, compare } = recorder(answers)
      // Reviewed c1 at 11:24:30; c2 came at 11:25:00 and its parent's force push 3 s after.
      const pushes = [push('c1', '2026-12-01T11:24:00Z', null), push('c2', '2026-12-01T11:25:00Z', 'c1')]
      const baseChanges = [{ kind: 'force_push' as const, at: '2026-12-01T11:25:03Z', before: 'p1', after: 'm9' }]

      await loadChangesSince(
        input(compare, [], {
          snapshot: { baseChanges, events: asEvents(pushes) },
          pushes,
          from: { head: 'c1', at: '2026-12-01T11:24:30Z' },
          to: { head: 'c2', at: NOW },
        }),
      )

      expect(calls.sort()).toEqual(['m9...c2', 'p1...c1'])
    })

    it("a retargeted child compares against the merged parent's head", async () => {
      const { calls, compare } = recorder(answers)
      const baseChanges = [{ kind: 'retarget' as const, at: REPLY_AT, from: 'feat-a', to: 'main' }]
      const headOf = (ref: string) => (ref === 'feat-a' ? 'pa9' : null)

      await loadChangesSince(input(compare, [], { snapshot: { baseChanges }, headOf }))

      expect(calls).toContain('pa9...c1')
      expect(calls).toContain('m9...c3')
    })
  })

  describe("a parent's head a side wasn't pushed onto", () => {
    // #17797: its pushes of 11-17 went onto parent heads that never reached its timeline, which names only 368be21
    // from the next day. Neither head contains 368be21, so comparing against it counts the parent's changes: 300 files, not 19.
    const BASE = 'fix-chart-core-shared-annotation-types'
    const pushes = [
      push('1c7be80', '2026-11-17T17:51:10Z', '5f4eb44'),
      push('8acf943', '2026-11-17T18:49:06Z', '1c7be80'),
      push('80fa85e', '2026-11-18T21:22:04Z', '8acf943'),
    ]
    const child: Partial<PullSnapshot> = {
      pr: { ...PULL, baseRef: BASE, baseOid: '4a748cd', headOid: '80fa85e' },
      events: asEvents(pushes),
      baseChanges: [
        { kind: 'force_push', at: '2026-11-17T17:51:12Z', before: 'a7108da', after: '515088c' },
        { kind: 'force_push', at: '2026-12-01T10:30:34Z', before: '368be21', after: '4a748cd' },
      ],
    }
    const pushOf = (key: string): SinceHead => {
      const found = pushes.find(p => p.after === key)!
      return { head: found.after, at: found.at }
    }

    const ownChanges = (mergeBase: string, files: FileChange[]): CompareResult => ({
      mergeBase,
      files,
      truncated: false,
    })
    const compares: Record<string, CompareResult> = {
      '368be21...1c7be80': ownChanges('d26551c', [file(FIRST), file(FAR, 'parent.ts')]),
      '368be21...8acf943': ownChanges('d26551c', [file(SECOND), file(FAR, 'parent.ts')]),
      '515088c...1c7be80': ownChanges('515088c', [file(FIRST)]),
      '011a702...8acf943': ownChanges('011a702', [file(SECOND)]),
    }
    const compare: CompareFn = async (base, head) => {
      const answer = compares[`${base}...${head}`]
      if (!answer) throw new Error(`no compare for ${base}...${head}`)
      return answer
    }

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
      input(compare, [], { snapshot: child, pushes, from: pushOf('1c7be80'), to: pushOf('8acf943'), ...extra })

    it("can't tell what changed when the parent isn't saved", async () => {
      expect(await loadChangesSince(between())).toEqual({ kind: 'unknown_parent' })
    })

    it("counts the push's own changes when the parent's pushes are saved", async () => {
      const headOf = (ref: string, at: string) => branchHead([parent], PULL.repo, ref, at)

      expect((await changes(between({ headOf }))).files).toEqual(['a.ts'])
    })

    it("compares against the base branch's tip as GitHub shows the PR, whatever it forked from", async () => {
      const { compare: anyBase } = recorder({ c1: result([file(FIRST)]), c3: result([file(SECOND)]) })

      expect((await changes(input(anyBase))).files).toEqual(['a.ts'])
    })

    it('counts the changes of heads on a parent that only moved forward before its next force push', async () => {
      // c1 to c3 went onto p1, the parent's force push at 09:00. A plain push then moved it on to p2,
      // which its force push at 12:00 replaced, so c1 to c3 are compared against p2 and fork from p1.
      const { compare: forward } = recorder({
        c1: { ...result([file(FIRST)]), mergeBase: 'p1' },
        c2: { ...result([file(FIRST)]), mergeBase: 'p1' },
        c3: { ...result([file(SECOND)]), mergeBase: 'p1' },
      })
      const baseChanges = [
        { kind: 'force_push' as const, at: '2026-12-01T09:00:00Z', before: 'p0', after: 'p1' },
        { kind: 'force_push' as const, at: '2026-12-01T12:30:00Z', before: 'p2', after: 'm9' },
      ]

      const loaded = await changes(input(forward, [], { snapshot: { baseChanges, events: asEvents(PUSHES) } }))

      expect(loaded.files).toEqual(['a.ts'])
    })

    it('a saved release PR from main changes nothing for a PR into main', async () => {
      const { calls, compare: anyBase } = recorder({
        c1: result([file(FIRST)]),
        c2: result([file(FIRST)]),
        c3: result([file(SECOND)]),
      })
      const release = snapshot(pr(9, { headRef: 'main', headOid: 'r1', status: 'closed', merged: true }), {
        pushActivity: [{ at: '2026-12-02T10:00:00Z', before: 'r0', after: 'r1', actor: 'anna', forced: false }],
        pushActivityHead: 'r1',
      })
      const headOf = (ref: string, at: string) => branchHead([release], PULL.repo, ref, at)

      expect((await changes(input(anyBase, [], { headOf }))).files).toEqual(['a.ts'])
      expect(calls.sort()).toEqual(['m9...c1', 'm9...c2', 'm9...c3'])
    })

    it("doesn't count a push compared against such a head as a restack", async () => {
      const { compare: onParent } = recorder({
        c1: { ...result([file(FIRST)]), mergeBase: 'p1' },
        c2: result([file(FIRST)]),
        c3: result([file(FIRST)]),
      })
      // c1 and c2 went onto p1, which c2's compare doesn't find: the parent's push that made p1 is missing.
      const baseChanges = [{ kind: 'force_push' as const, at: REPLY_AT, before: 'p1', after: 'p2' }]

      const loaded = await changes(input(onParent, [], { snapshot: { baseChanges, events: asEvents(PUSHES) } }))

      expect(loaded.pushes.map(entry => entry.restacked)).toEqual([false, false])
    })
  })

  it('a starting head GitHub no longer has falls back to all changes', async () => {
    const { compare } = recorder({ c1: new HostError('not_found', 'Not Found'), c3: result([]) })

    expect(await loadChangesSince(input(compare))).toEqual({ kind: 'gone', note: GONE_NOTE })
  })

  it('another failed compare of the starting head fails the whole', async () => {
    const { compare } = recorder({ c1: new HostError('server', 'Bad gateway'), c3: result([]) })

    expect(await loadChangesSince(input(compare))).toEqual({ kind: 'failed', reason: 'Bad gateway' })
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
