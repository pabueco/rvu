import { describe, expect, it } from 'vitest'
import { codeThread, comment, anna, fileChange, pr, snapshot } from '../testing/builders'
import { fakeHistory } from '../testing/history'
import type { FileChange } from '../domain/prFiles'
import type { ConvEvent, PullSnapshot } from '../domain/types'
import {
  compareSide,
  loadRegionChange,
  loadThreadChanges,
  savedParentHeads,
  UnknownParentError,
  type ParentHeads,
} from './threadChanges'

const COMMENT_AT = '2026-12-01T09:00:00Z'
const PUSH1_AT = '2026-12-01T10:00:00Z'
const PUSH2_AT = '2026-12-01T11:00:00Z'
const NOW = '2026-12-04T12:00:00Z'

const ownPush = (at: string, commit: string): ConvEvent => ({
  id: `push:${commit}`,
  kind: 'push',
  prKey: 'o/r#1',
  at,
  actor: anna,
  commit,
})

const forcePush = (at: string, before: string, after: string): ConvEvent => ({
  id: `force:${after}`,
  kind: 'force_push',
  prKey: 'o/r#2',
  at,
  actor: anna,
  commit: after,
  replacedCommit: before,
})

const parentPush = (at: string, before: string, after: string) => ({ at, before, after, actor: 'anna', forced: true })

const noParents: ParentHeads = () => []

/** The commit `compareSide` counts the head's changes from, with any base diffable. */
async function baseOf(
  s: PullSnapshot,
  side: { head: string; at: string },
  parents: Record<string, string[]>,
  parentHeads = noParents,
) {
  const diffs = Object.fromEntries(Object.keys(parents).map(commit => [`${commit}..${side.head}`, []]))
  const compared = await compareSide(s, side, fakeHistory({ parents, diffs }), parentHeads)
  return compared.base
}

describe('compareSide', () => {
  it('a head on today’s base counts from it', async () => {
    const s = snapshot(pr(1, { baseOid: 'b9' }))

    expect(await baseOf(s, { head: 'c2', at: NOW }, { b9: [], c2: ['b9'] })).toBe('b9')
  })

  it('a head on main counts from where it forked', async () => {
    // main moved on to m9 since c1 forked from m5: c1 → m5 → m4, m9 → m8 → m5.
    const s = snapshot(pr(1, { baseOid: 'm9' }))
    const parents = { m4: [], m5: ['m4'], m8: ['m5'], m9: ['m8'], c1: ['m5'] }
    const history = fakeHistory({ parents, diffs: { 'm5..c1': [fileChange('a.ts')] } })

    const compared = await compareSide(s, { head: 'c1', at: NOW }, history, noParents)

    expect(compared).toEqual({ base: 'm5', files: [fileChange('a.ts')] })
    // No parent is asked for: a head's ancestors come with it.
    expect(history.calls).toEqual(['diff m5..c1'])
  })

  describe('#17797, a push in a Graphite stack push', () => {
    // The PR pushed c2 at 11:24:51, and its parent's force push reached the PR's timeline at 11:24:54.
    const s = snapshot(pr(1, { baseRef: 'parent', baseOid: '58cf647' }), {
      events: [ownPush('2026-12-04T11:24:51Z', 'c2')],
      baseChanges: [{ kind: 'force_push', at: '2026-12-04T11:24:54Z', before: '826050b', after: '58cf647' }],
    })
    // c2 → 58cf647 → m1 → m0, and c1 → 826050b → m0.
    const parents = {
      m0: [],
      m1: ['m0'],
      '58cf647': ['m1'],
      '826050b': ['m0'],
      c1: ['826050b'],
      c2: ['58cf647'],
    }

    it('a push seconds before its parent’s force push sits on the parent’s new head', async () => {
      expect(await baseOf(s, { head: 'c2', at: '2026-12-04T11:24:51Z' }, parents)).toBe('58cf647')
    })

    it('an earlier head sits on the parent’s old head, from the force push record', async () => {
      expect(await baseOf(s, { head: 'c1', at: '2026-12-04T11:19:54Z' }, parents)).toBe('826050b')
    })
  })

  it('#13150: each push of a restacked stack finds its own parent head', async () => {
    // The PR pushed 2–3 s before each of its parent's force pushes: c2 → p1, c3 → p2, c4 → m9.
    const s = snapshot(pr(1, { baseRef: 'parent', baseOid: 'm9' }), {
      events: [
        ownPush('2026-12-01T12:00:22Z', 'c2'),
        ownPush('2026-12-01T13:37:15Z', 'c3'),
        ownPush('2026-12-01T14:29:25Z', 'c4'),
      ],
      baseChanges: [
        { kind: 'force_push', at: '2026-12-01T12:00:24Z', before: 'p0', after: 'p1' },
        { kind: 'force_push', at: '2026-12-01T13:37:18Z', before: 'p1', after: 'p2' },
        { kind: 'force_push', at: '2026-12-01T14:29:27Z', before: 'p2', after: 'm9' },
      ],
    })
    const parents = {
      m0: [],
      p0: ['m0'],
      p1: ['m0'],
      p2: ['m0'],
      m9: ['m0'],
      c2: ['p1'],
      c3: ['p2'],
      c4: ['m9'],
    }

    expect(await baseOf(s, { head: 'c2', at: '2026-12-01T12:00:22Z' }, parents)).toBe('p1')
    expect(await baseOf(s, { head: 'c3', at: '2026-12-01T13:37:15Z' }, parents)).toBe('p2')
    expect(await baseOf(s, { head: 'c4', at: '2026-12-01T14:29:25Z' }, parents)).toBe('m9')
  })

  describe('#17797 on #17796, a parent head only the saved parent’s pushes name', () => {
    // The parent's push at 18:49:06 never reached the child's timeline, which names only 368be21 from the next day.
    const BASE = 'fix-chart-core-shared-annotation-types'
    const child = snapshot(pr(1, { baseRef: BASE, baseOid: '4a748cd' }), {
      events: [
        ownPush('2026-11-17T17:51:10Z', '1c7be80'),
        ownPush('2026-11-17T18:49:06Z', '8acf943'),
        ownPush('2026-11-18T21:22:04Z', '80fa85e'),
        ownPush('2026-12-01T10:30:30Z', 'a3127fe'),
      ],
      baseChanges: [
        { kind: 'force_push', at: '2026-11-17T17:51:12Z', before: 'a7108da', after: '515088c' },
        { kind: 'force_push', at: '2026-12-01T10:30:34Z', before: '368be21', after: '4a748cd' },
      ],
    })
    const parent = snapshot(pr(2, { headRef: BASE, headOid: '4a748cd' }), {
      pushActivity: [
        parentPush('2026-11-17T17:51:10Z', 'a7108da', '515088c'),
        parentPush('2026-11-17T18:49:06Z', '515088c', '011a702'),
        parentPush('2026-11-18T21:22:04Z', '011a702', '368be21'),
        parentPush('2026-12-01T10:30:30Z', '368be21', '4a748cd'),
      ],
      pushActivityHead: '4a748cd',
    })
    // 8acf943 → 011a702 → m0, and every other parent head on m0.
    const parents = {
      m0: [],
      a7108da: ['m0'],
      '515088c': ['m0'],
      '011a702': ['m0'],
      '368be21': ['m0'],
      '4a748cd': ['m0'],
      '8acf943': ['011a702'],
    }
    const pushed = { head: '8acf943', at: '2026-11-17T18:49:06Z' }

    it('finds it with the parent saved', async () => {
      const saved: ParentHeads = ref => savedParentHeads([parent], 'o/r', ref)

      expect(await baseOf(child, pushed, parents, saved)).toBe('011a702')
    })

    it('can’t tell without it, as the parent was force pushed after the head', async () => {
      await expect(baseOf(child, pushed, parents)).rejects.toThrow(UnknownParentError)
    })
  })

  it('#17766/#17767: a retargeted child’s old head sits on its merged parent’s head', async () => {
    // #17767 pushed b59a120 at 14:31:21, #17766 was restacked onto pa3 seconds later, and merged later on.
    const parent = snapshot(pr(2, { headRef: 'parent', headOid: 'pa4', status: 'closed', merged: true }), {
      events: [forcePush('2026-12-03T14:31:27Z', 'pa2', 'pa3'), forcePush('2026-12-03T15:34:09Z', 'pa3', 'pa4')],
    })
    const child = snapshot(pr(1, { baseRef: 'main', baseOid: 'm9' }), {
      events: [ownPush('2026-12-03T14:31:21Z', 'b59a120')],
      baseChanges: [{ kind: 'retarget', at: '2026-12-03T16:00:00Z', from: 'parent', to: 'main' }],
    })
    const parents = { m0: [], pa2: ['m0'], pa3: ['m0'], pa4: ['m0'], m9: ['m0'], b59a120: ['pa3'] }
    const saved: ParentHeads = ref => savedParentHeads([parent], 'o/r', ref)

    expect(await baseOf(child, { head: 'b59a120', at: '2026-12-03T14:31:21Z' }, parents, saved)).toBe('pa3')
  })

  it('#17767: a head on a recorded parent head that main later merged counts from it', async () => {
    // 54c9b6f went onto pa3 at 15:36:44, the parent was force pushed to pa3 at 15:36:47, then merged into main as pa3.
    const s = snapshot(pr(1, { baseRef: 'main', baseOid: 'm9' }), {
      events: [ownPush('2026-12-03T15:36:44Z', '54c9b6f')],
      baseChanges: [
        { kind: 'force_push', at: '2026-12-03T15:36:47Z', before: 'pa2', after: 'pa3' },
        { kind: 'retarget', at: '2026-12-03T15:37:17Z', from: 'parent', to: 'main' },
      ],
    })
    const parents = { m0: [], pa2: ['m0'], pa3: ['m0'], m9: ['pa3'], '54c9b6f': ['pa3'] }

    expect(await baseOf(s, { head: '54c9b6f', at: '2026-12-03T15:36:44Z' }, parents)).toBe('pa3')
  })

  it('#17690: a head parked on graphite-base finds its base among that branch’s force push records', async () => {
    // Parked on graphite-base/17690, then on its parent, parked again and retargeted onto main.
    const parked = snapshot(pr(1, { baseRef: 'main', baseOid: 'ff4651b' }), {
      events: [
        ownPush('2026-11-16T18:35:44Z', '9a1498a'),
        ownPush('2026-11-18T08:21:21Z', '15d6d5a'),
        ownPush('2026-11-18T14:37:49Z', '3bf330b'),
      ],
      baseChanges: [
        { kind: 'retarget', at: '2026-11-16T16:43:11Z', from: 'main', to: 'graphite-base/17690' },
        { kind: 'retarget', at: '2026-11-16T16:43:28Z', from: 'graphite-base/17690', to: 'marker-label-fonts' },
        { kind: 'force_push', at: '2026-11-16T22:25:37Z', before: 'bab6b3b', after: '13713b2' },
        { kind: 'force_push', at: '2026-11-17T21:29:37Z', before: 'db164c1', after: '9b76d7b' },
        { kind: 'retarget', at: '2026-11-18T14:37:15Z', from: 'marker-label-fonts', to: 'graphite-base/17690' },
        { kind: 'force_push', at: '2026-11-18T14:37:52Z', before: '9b76d7b', after: 'ff4651b' },
        { kind: 'retarget', at: '2026-11-18T14:38:23Z', from: 'graphite-base/17690', to: 'main' },
      ],
    })
    // 9a1498a → bab6b3b, 15d6d5a → 9b76d7b and 3bf330b → ff4651b, each parent head on m0.
    const parents = {
      m0: [],
      bab6b3b: ['m0'],
      '13713b2': ['m0'],
      db164c1: ['13713b2'],
      '9b76d7b': ['m0'],
      ff4651b: ['m0'],
      '9a1498a': ['bab6b3b'],
      '15d6d5a': ['9b76d7b'],
      '3bf330b': ['ff4651b'],
    }

    expect(await baseOf(parked, { head: '9a1498a', at: '2026-11-16T18:35:44Z' }, parents)).toBe('bab6b3b')
    expect(await baseOf(parked, { head: '15d6d5a', at: '2026-11-18T08:21:21Z' }, parents)).toBe('9b76d7b')
    expect(await baseOf(parked, { head: '3bf330b', at: '2026-11-18T14:37:49Z' }, parents)).toBe('ff4651b')
  })

  it('a child not restacked after its parent was rewritten still counts only its own changes', async () => {
    // c5 was pushed onto p1 after the parent was force pushed from p1 to p2: c5 → p1 → m0.
    const s = snapshot(pr(1, { baseRef: 'parent', baseOid: 'p2' }), {
      events: [ownPush('2026-12-01T11:00:00Z', 'c5')],
      baseChanges: [{ kind: 'force_push', at: '2026-12-01T10:00:00Z', before: 'p1', after: 'p2' }],
    })
    const parents = { m0: [], p1: ['m0'], p2: ['m0'], c5: ['p1'] }

    expect(await baseOf(s, { head: 'c5', at: '2026-12-01T11:00:00Z' }, parents)).toBe('p1')
  })

  it('a parent that only moved forward counts from the head it sits on', async () => {
    // No records: the parent's tip p3 descends from p2, which c2 sits on.
    const s = snapshot(pr(1, { baseRef: 'parent', baseOid: 'p3' }))
    const parents = { m0: [], p2: ['m0'], p3: ['p2'], c2: ['p2'] }

    expect(await baseOf(s, { head: 'c2', at: NOW }, parents)).toBe('p2')
  })

  it('a saved release PR from main is no parent', async () => {
    // A release PR from main names main's heads, which are older than where c1 forked at m5.
    const release = snapshot(pr(9, { headRef: 'main', headOid: 'm4', status: 'closed', merged: true }), {
      pushActivity: [parentPush('2026-11-01T10:00:00Z', 'm3', 'm4')],
      pushActivityHead: 'm4',
    })
    const s = snapshot(pr(1, { baseRef: 'main', baseOid: 'm9' }))
    const parents = { m3: [], m4: ['m3'], m5: ['m4'], m8: ['m5'], m9: ['m8'], c1: ['m5'] }
    const saved: ParentHeads = ref => savedParentHeads([release], 'o/r', ref)

    expect(saved('main')).toEqual(['m3', 'm4'])
    expect(await baseOf(s, { head: 'c1', at: NOW }, parents, saved)).toBe('m5')
  })

  it('a parent that only moved forward since its force push counts from the head it sits on', async () => {
    // The parent was force pushed from p1 to p2 at 10:00, then moved on to p3 and p4. c3 went onto p3 at 11:00.
    const s = snapshot(pr(1, { baseRef: 'parent', baseOid: 'p4' }), {
      events: [ownPush('2026-12-01T11:00:00Z', 'c3')],
      baseChanges: [{ kind: 'force_push', at: '2026-12-01T10:00:00Z', before: 'p1', after: 'p2' }],
    })
    const parents = { m0: [], p1: ['m0'], p2: ['m0'], p3: ['p2'], p4: ['p3'], c3: ['p3'] }

    expect(await baseOf(s, { head: 'c3', at: '2026-12-01T11:00:00Z' }, parents)).toBe('p3')
  })

  it('a look after the parent’s force push can’t tell for a head pushed before it', async () => {
    // c1 went onto q0 at 09:00, a parent head no record names; the parent was force pushed at 10:00 and c1 looked at 12:00.
    const s = snapshot(pr(1, { baseRef: 'parent', baseOid: 'p2' }), {
      events: [ownPush('2026-12-01T09:00:00Z', 'c1')],
      baseChanges: [{ kind: 'force_push', at: '2026-12-01T10:00:00Z', before: 'p1', after: 'p2' }],
    })
    const parents = { m0: [], q0: ['m0'], p1: ['m0'], p2: ['m0'], c1: ['q0'] }

    await expect(baseOf(s, { head: 'c1', at: '2026-12-01T12:00:00Z' }, parents)).rejects.toThrow(UnknownParentError)
  })
})

describe('savedParentHeads', () => {
  it('takes every head of the newest PR from the branch in the repo', () => {
    const merged = { headRef: 'feat-a', status: 'closed', merged: true } as const
    const older = snapshot(pr(1, { ...merged, headOid: 'a1', createdAt: '2026-11-01T00:00:00Z' }))
    const newer = snapshot(pr(2, { ...merged, headOid: 'a3', createdAt: '2026-11-20T00:00:00Z' }), {
      events: [forcePush('2026-11-21T00:00:00Z', 'a2', 'a3')],
    })
    const elsewhere = snapshot(pr(3, { ...merged, repo: 'o/other', headOid: 'x9', createdAt: '2026-12-01T00:00:00Z' }))
    const fork = snapshot(
      pr(4, { ...merged, isCrossRepository: true, headOid: 'f9', createdAt: '2026-12-01T00:00:00Z' }),
    )
    const saved = [older, newer, elsewhere, fork]

    expect(savedParentHeads(saved, 'o/r', 'feat-a')).toEqual(['a2', 'a3'])
    expect(savedParentHeads(saved, 'o/r', 'feat-b')).toEqual([])
  })

  it('takes the head of one whose pushes aren’t read', () => {
    const unread = snapshot(pr(1, { headRef: 'feat-a', headOid: 'a1' }))

    expect(savedParentHeads([unread], 'o/r', 'feat-a')).toEqual(['a1'])
  })
})

describe('loadThreadChanges', () => {
  const patch = (line: string) => `@@ -1,1 +1,1 @@\n+${line}`
  const changing = (line: string) => [fileChange('a.ts', { additions: 1, blobSha: line, patch: patch(line) })]

  const setup = (commit: string | null = 'c1') => {
    const pullRequest = pr(1)
    const thread = codeThread(pullRequest, 't1', { originalRange: { start: 1, end: 1 } })
    const first: ConvEvent = {
      ...comment(thread.key, pullRequest.key, anna, COMMENT_AT),
      ...(commit ? { commit } : {}),
    }
    const push = (id: string, at: string, commit: string): ConvEvent => ({
      id,
      kind: 'push',
      prKey: pullRequest.key,
      at,
      actor: anna,
      commit,
    })
    // A comment between the pushes keeps them from collapsing into one marker.
    const reply = comment(thread.key, pullRequest.key, anna, '2026-12-01T10:30:00Z')
    const s = snapshot(pullRequest, {
      threads: [thread],
      events: [first, push('p1', PUSH1_AT, 'h2'), reply, push('p2', PUSH2_AT, 'h3')],
    })
    return { s, thread }
  }

  /** Every head on the PR's base, each diffable from it unless it's left out. */
  const history = ({ undiffable = [] as string[], gone = [] as string[] } = {}) => {
    const heads = ['c1', 'h2', 'h3']
    const diffs = Object.fromEntries(
      heads.filter(head => !undiffable.includes(head)).map(head => [`base..${head}`, changing(head)]),
    )
    return fakeHistory({ parents: { base: [], ...Object.fromEntries(heads.map(h => [h, ['base']])) }, diffs, gone })
  }

  it('compares each head against its base once', async () => {
    const { s, thread } = setup()
    const git = history()

    const verdicts = await loadThreadChanges(s, thread, git, noParents)

    expect(git.calls).toEqual(['ensure base c1 h2 h3', 'diff base..c1', 'diff base..h2', 'diff base..h3'])
    expect([...verdicts.keys()]).toEqual(['pushes:p1', 'pushes:p2'])
  })

  it('a compare that fails marks only its step unavailable', async () => {
    const { s, thread } = setup()

    const verdicts = await loadThreadChanges(s, thread, history({ undiffable: ['h2'] }), noParents)

    expect(verdicts.get('pushes:p1')).toEqual({ kind: 'unavailable', reason: 'no diff for base..h2' })
    expect(verdicts.get('pushes:p2')).toEqual({ kind: 'unavailable', reason: 'no diff for base..h2' })
  })

  it('says which of a step’s commits GitHub no longer has', async () => {
    const { s, thread } = setup()

    // h2 is what p1 pushed, and what p2 pushed over.
    const verdicts = await loadThreadChanges(s, thread, history({ gone: ['h2'] }), noParents)

    expect(verdicts.get('pushes:p1')).toEqual({
      kind: 'unavailable',
      reason: 'GitHub doesn’t serve this push’s commit',
    })
    expect(verdicts.get('pushes:p2')).toEqual({
      kind: 'unavailable',
      reason: 'This push’s earlier version is gone from GitHub',
    })
  })

  it('steps that did not need the failed head keep their verdicts', async () => {
    const { s, thread } = setup()

    const verdicts = await loadThreadChanges(s, thread, history({ undiffable: ['h3'] }), noParents)

    expect(verdicts.get('pushes:p1')?.kind).toBe('changed')
    expect(verdicts.get('pushes:p2')).toEqual({ kind: 'unavailable', reason: 'no diff for base..h3' })
  })

  it('a thread without its comment commit gets no verdicts', async () => {
    const { s, thread } = setup(null)
    const git = history()

    expect(await loadThreadChanges(s, thread, git, noParents)).toEqual(new Map())
    expect(git.calls).toEqual([])
  })

  it('threads on old-side lines or whole files get no verdicts', async () => {
    const { s, thread } = setup()
    const git = history()

    expect(await loadThreadChanges(s, { ...thread, originalRange: null }, git, noParents)).toEqual(new Map())
    expect(git.calls).toEqual([])
  })
})

describe('loadRegionChange', () => {
  const FROM = { head: 'h1', at: COMMENT_AT }
  const lines = { start: 1, end: 3 }
  const edit = (...hunks: string[]) => [fileChange('a.ts', { blobSha: hunks.join(), patch: hunks.join('\n') })]
  const nearby = '@@ -1,0 +2,1 @@\n+near'
  const faraway = '@@ -40,0 +41,1 @@\n+far'

  /** A PR at h2, pushed once over h1, with each head diffable from the base. */
  const setup = (headOid = 'h2') => {
    const s = snapshot(pr(1, { headOid }), { events: [ownPush(PUSH1_AT, headOid)] })
    const git = (files: Record<string, FileChange[]>, gone: string[] = []) =>
      fakeHistory({
        parents: { base: [], h1: ['base'], h2: ['base'] },
        diffs: Object.fromEntries(Object.entries(files).map(([head, changes]) => [`base..${head}`, changes])),
        gone,
      })
    return { s, git }
  }

  it('a push that edits the region’s lines says changed', async () => {
    const { s, git } = setup()
    const history = git({ h1: edit(faraway), h2: edit(faraway, nearby) })

    const verdict = await loadRegionChange(s, 'a.ts', lines, FROM, history, noParents)

    expect(verdict?.kind).toBe('changed')
  })

  it('a push that edits lines 40 away says unchanged', async () => {
    const { s, git } = setup()
    const history = git({ h1: edit(nearby), h2: edit(nearby, faraway) })

    expect(await loadRegionChange(s, 'a.ts', lines, FROM, history, noParents)).toEqual({ kind: 'unchanged' })
  })

  it('is null when the head is still the one compared from', async () => {
    const { s, git } = setup('h1')
    const history = git({ h1: edit(nearby) })

    expect(await loadRegionChange(s, 'a.ts', lines, FROM, history, noParents)).toBeNull()
    expect(history.calls).toEqual([])
  })

  it('is unavailable when a head can’t be fetched', async () => {
    const { s, git } = setup()
    const history = git({ h1: edit(nearby), h2: edit(nearby) }, ['h2'])

    expect(await loadRegionChange(s, 'a.ts', lines, FROM, history, noParents)).toEqual({
      kind: 'unavailable',
      reason: 'GitHub doesn’t serve this push’s commit',
    })
  })
})
