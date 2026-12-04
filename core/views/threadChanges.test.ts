import { describe, expect, it } from 'vitest'
import { codeThread, comment, anna, pr, snapshot } from '../testing/builders'
import type { ConvEvent, PullSnapshot } from '../domain/types'
import { HostError, type CompareResult } from '../sync/interfaces'
import { baseAt, branchHead, loadThreadChanges } from './threadChanges'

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

/** A head the PR's pushes don't name, seen at `at`. */
const seenAt = (at: string, head = 'h0') => ({ head, at })

/** The commit or branch `baseAt` compares against. */
const refAt = (...args: Parameters<typeof baseAt>) => baseAt(...args).ref

const withBaseChanges = (baseChanges: PullSnapshot['baseChanges']) =>
  snapshot(pr(1, { baseRef: 'main', baseOid: 'm9' }), { baseChanges })

describe('baseAt', () => {
  it('uses the base branch when it never moved', () => {
    expect(refAt(withBaseChanges(undefined), seenAt(COMMENT_AT))).toBe('m9')
  })

  it("takes the base's head at that time after a force push", () => {
    const s = withBaseChanges([{ kind: 'force_push', at: '2026-12-01T10:00Z', before: 'p1', after: 'p2' }])

    expect(refAt(s, seenAt('2026-12-01T09:00Z'))).toBe('p1')
    expect(refAt(s, seenAt('2026-12-01T11:00Z'))).toBe('m9')
  })

  it('takes the head before the next force push, past plain pushes since the last', () => {
    const s = withBaseChanges([
      { kind: 'force_push', at: '2026-12-01T10:00Z', before: 'p1', after: 'p2' },
      // p4 is p2 fast-forwarded.
      { kind: 'force_push', at: '2026-12-01T12:00Z', before: 'p4', after: 'p5' },
    ])

    expect(refAt(s, seenAt('2026-12-01T11:00Z'))).toBe('p4')
  })

  it('leaves force pushes to the branch the PR left behind', () => {
    const s = withBaseChanges([
      { kind: 'force_push', at: '2026-12-01T10:00Z', before: 'a1', after: 'a2' },
      { kind: 'retarget', at: '2026-12-01T11:00Z', from: 'feat-a', to: 'main' },
    ])

    expect(refAt(s, seenAt('2026-12-01T09:00Z'))).toBe('a1')
    // feat-a is usually deleted by then, and its force push names the commit it held.
    expect(refAt(s, seenAt('2026-12-01T10:30Z'))).toBe('a2')
    expect(refAt(s, seenAt('2026-12-01T12:00Z'))).toBe('m9')
  })

  it('follows a retarget', () => {
    const s = withBaseChanges([{ kind: 'retarget', at: PUSH1_AT, from: 'feat-a', to: 'main' }])

    expect(refAt(s, seenAt(COMMENT_AT))).toBe('feat-a')
    expect(refAt(s, seenAt(PUSH2_AT))).toBe('m9')
  })

  it("a branch the PR left resolves to that PR's head", () => {
    const s = withBaseChanges([{ kind: 'retarget', at: PUSH1_AT, from: 'feat-a', to: 'main' }])
    const headOf = (ref: string) => (ref === 'feat-a' ? 'pa9' : null)

    expect(refAt(s, seenAt(COMMENT_AT), headOf)).toBe('pa9')
    expect(refAt(s, seenAt(COMMENT_AT), () => null)).toBe('feat-a')
    expect(refAt(s, seenAt(PUSH2_AT), headOf)).toBe('m9')
  })

  it("asks for the branch the PR left as it was until the end of its own push's stack push", () => {
    const s = {
      ...withBaseChanges([{ kind: 'retarget', at: '2026-12-03T16:00:00Z', from: 'parent', to: 'main' }]),
      events: [ownPush('2026-12-03T14:31:21Z', 'b59a120')],
    }
    const asked: Array<[string, string]> = []
    const headOf = (ref: string, at: string) => {
      asked.push([ref, at])
      return 'p1'
    }

    expect(refAt(s, seenAt('2026-12-03T14:31:21Z', 'b59a120'), headOf)).toBe('p1')
    expect(asked).toEqual([['parent', '2026-12-03T14:33:21.000Z']])
  })

  it('names the parent heads of the time the head holds, and none for the base tip or a branch name', () => {
    const s = withBaseChanges([
      { kind: 'force_push', at: '2026-12-01T10:00Z', before: 'a1', after: 'a2' },
      { kind: 'retarget', at: '2026-12-01T11:00Z', from: 'feat-a', to: 'main' },
    ])
    const parentHeads = (...args: Parameters<typeof baseAt>) => baseAt(...args).parentHeads
    const retargeted = withBaseChanges([{ kind: 'retarget', at: PUSH1_AT, from: 'feat-a', to: 'main' }])

    expect(parentHeads(s, seenAt('2026-12-01T09:00Z'))).toEqual(['a1'])
    expect(parentHeads(s, seenAt('2026-12-01T10:30Z'))).toEqual(['a2'])
    // a2 is feat-a's last force push by then: pa9 may be a2 moved forward.
    expect(parentHeads(s, seenAt('2026-12-01T10:30Z'), () => 'pa9')).toEqual(['pa9', 'a2'])
    expect(parentHeads(s, seenAt('2026-12-01T12:00Z'))).toEqual([])
    expect(parentHeads(retargeted, seenAt(COMMENT_AT))).toEqual([])
  })

  describe('a branch the PR left that no saved PR has', () => {
    // #17690: parked on graphite-base/17690, then on its parent, parked again and retargeted onto main.
    const parked = snapshot(pr(1, { baseRef: 'main', baseOid: 'ff4651b' }), {
      events: [
        ownPush('2026-11-16T18:35:44Z', '9a1498a'),
        ownPush('2026-11-18T08:21:21Z', '15d6d5a'),
        ownPush('2026-11-18T14:37:49Z', '3bf330b'),
        ownPush('2026-11-18T14:38:26Z', '05a3f56'),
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

    it("takes the branch's last force push by the end of the head's stack push", () => {
      expect(refAt(parked, seenAt('2026-11-18T14:37:49Z', '3bf330b'))).toBe('ff4651b')
      expect(refAt(parked, seenAt('2026-11-18T08:21:21Z', '15d6d5a'))).toBe('9b76d7b')
    })

    it("takes the head the branch's next force push replaced when it had none since the PR moved onto it", () => {
      expect(refAt(parked, seenAt('2026-11-16T18:35:44Z', '9a1498a'))).toBe('bab6b3b')
    })

    it('takes the force push from the same stack push on a branch parked for a retarget', () => {
      // #17767: pushed 54c9b6f at 15:36:44, and its parked base was force pushed to 1703413 3 s later.
      const s = snapshot(pr(1, { baseRef: 'main', baseOid: '249fef0' }), {
        events: [ownPush('2026-12-03T15:36:44Z', '54c9b6f'), ownPush('2026-12-03T15:37:20Z', 'e723a7d')],
        baseChanges: [
          { kind: 'force_push', at: '2026-12-02T13:56:06Z', before: '4720cd7', after: '6c5c5bd' },
          {
            kind: 'retarget',
            at: '2026-12-03T15:34:04Z',
            from: 'fix-svelte-5-interop-types',
            to: 'graphite-base/17767',
          },
          { kind: 'force_push', at: '2026-12-03T15:36:47Z', before: '17a8641', after: '1703413' },
          { kind: 'retarget', at: '2026-12-03T15:37:17Z', from: 'graphite-base/17767', to: 'main' },
        ],
      })

      expect(refAt(s, seenAt('2026-12-03T15:36:44Z', '54c9b6f'))).toBe('1703413')
      expect(refAt(s, seenAt('2026-12-03T15:37:20Z', 'e723a7d'))).toBe('249fef0')
    })
  })

  describe("a saved parent's own pushes", () => {
    // #17797 on its parent #17796: the parent's pushes at 18:49:06 and the next day 21:22:04 never reached the child's timeline.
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
    const parentPush = (at: string, before: string, after: string) => ({
      at,
      before,
      after,
      actor: 'anna',
      forced: true,
    })
    const activity = [
      parentPush('2026-11-17T17:51:10Z', 'a7108da', '515088c'),
      parentPush('2026-11-17T18:49:06Z', '515088c', '011a702'),
      parentPush('2026-11-18T21:22:04Z', '011a702', '368be21'),
      parentPush('2026-12-01T10:30:30Z', '368be21', '4a748cd'),
    ]
    const parentWith = (pushActivity: typeof activity) => {
      const head = pushActivity.at(-1)!.after
      return snapshot(pr(2, { headRef: BASE, headOid: head }), { pushActivity, pushActivityHead: head })
    }
    const headOfIn = (parent: PullSnapshot) => (ref: string, at: string) => branchHead([parent], 'o/r', ref, at)

    it("takes the parent's head from its push the child's timeline is missing", () => {
      const headOf = headOfIn(parentWith(activity))

      expect(refAt(child, seenAt('2026-11-17T18:49:06Z', '8acf943'), headOf)).toBe('011a702')
      expect(refAt(child, seenAt('2026-11-18T21:22:04Z', '80fa85e'), headOf)).toBe('368be21')
    })

    it("falls back to the child's timeline when the parent isn't saved", () => {
      expect(refAt(child, seenAt('2026-11-17T18:49:06Z', '8acf943'), () => null)).toBe('368be21')
    })

    it('reads the head a push replaced just before that push, not in its stack push', () => {
      // 5f4eb44 sat on a7108da until 1c7be80 replaced it at 17:51:10, three seconds before the parent's restack.
      const replaced = snapshot(pr(1, { baseRef: BASE, baseOid: '4a748cd', headOid: '1c7be80' }), {
        pushActivity: [
          { at: '2026-11-17T17:51:10Z', before: '5f4eb44', after: '1c7be80', actor: 'anna', forced: true },
        ],
        pushActivityHead: '1c7be80',
        baseChanges: child.baseChanges,
      })
      const replacedAt = seenAt('2026-11-17T17:51:10Z', '5f4eb44')

      expect(refAt(replaced, replacedAt)).toBe('a7108da')
      expect(refAt(replaced, replacedAt, headOfIn(parentWith(activity)))).toBe('a7108da')
      expect(refAt(replaced, seenAt('2026-11-17T17:51:10Z', '1c7be80'), headOfIn(parentWith(activity)))).toBe('515088c')
    })

    it('a base never force pushed under the PR is no parent, even with a saved PR from it', () => {
      // A release PR from main, merged into production, would otherwise be every PR's parent.
      const release = snapshot(pr(9, { headRef: 'main', headOid: 'r2', status: 'closed', merged: true }), {
        pushActivity: [parentPush('2026-11-01T10:00:00Z', 'r0', 'r1'), parentPush('2026-12-02T10:00:00Z', 'r1', 'r2')],
        pushActivityHead: 'r2',
      })
      const intoMain = snapshot(pr(1, { baseRef: 'main', baseOid: 'm9' }), {
        events: [ownPush('2026-12-01T10:00:00Z', 'c1')],
      })

      expect(baseAt(intoMain, seenAt('2026-12-01T10:00:00Z', 'c1'), headOfIn(release)).ref).toBe('m9')
    })

    it("leaves a head pushed after the parent's saved pushes end to the child's timeline", () => {
      // The parent was saved before its push on 12-01, so its pushes can't tell where it was then.
      const headOf = headOfIn(parentWith(activity.slice(0, 3)))

      expect(refAt(child, seenAt('2026-12-01T10:30:30Z', 'a3127fe'), headOf)).toBe('4a748cd')
      expect(refAt(child, seenAt(NOW, 'a3127fe'), headOf)).toBe('4a748cd')
    })
  })

  describe('in a Graphite stack push', () => {
    // #17797: the PR's push at 11:24:51, then its parent's force push reached the PR's timeline at 11:24:54.
    const pushedAt = (...times: string[]) =>
      snapshot(pr(1, { baseRef: 'parent', baseOid: '58cf647' }), {
        events: times.map((at, i) => ownPush(at, `c${i + 2}`)),
        baseChanges: [{ kind: 'force_push', at: '2026-12-04T11:24:54Z', before: '826050b', after: '58cf647' }],
      })
    const restacked = pushedAt('2026-12-04T11:24:51Z')

    it("a base force push seconds after the PR's own push came before it", () => {
      expect(refAt(restacked, seenAt('2026-12-04T11:24:51Z', 'c2'))).toBe('58cf647')
    })

    it("a base force push minutes after the PR's own push came after it", () => {
      expect(refAt(restacked, seenAt('2026-12-04T11:19:54Z', 'c1'))).toBe('826050b')
    })

    it('the head now is compared against the base now', () => {
      expect(refAt(restacked, seenAt('2026-12-04T13:00:00Z', 'c2'))).toBe('58cf647')
    })

    it("a stack push lasts two minutes from the PR's own push", () => {
      expect(refAt(pushedAt('2026-12-04T11:22:55Z'), seenAt('2026-12-04T11:22:55Z', 'c2'))).toBe('58cf647')
      expect(refAt(pushedAt('2026-12-04T11:22:53Z'), seenAt('2026-12-04T11:22:53Z', 'c2'))).toBe('826050b')
    })

    it("a review seconds before the PR's own push belongs before that push's stack push", () => {
      // Reviewed c1 on 826050b, then `gt submit` pushed c2 30 s later and restacked the parent 3 s after that.
      expect(refAt(restacked, seenAt('2026-12-04T11:24:21Z', 'c1'))).toBe('826050b')
    })

    it("a review seconds after the PR's own push saw it on its restacked parent", () => {
      expect(refAt(pushedAt('2026-12-04T11:24:41Z'), seenAt('2026-12-04T11:24:51Z', 'c2'))).toBe('58cf647')
    })

    it('a parent pushed on its own leaves the PR on its old head', () => {
      // Only the parent was submitted, so the PR stayed on 826050b, reviewed 30 s before.
      expect(refAt(pushedAt(), seenAt('2026-12-04T11:24:24Z', 'c1'))).toBe('826050b')
      expect(refAt(pushedAt('2026-12-04T10:00:00Z'), seenAt('2026-12-04T11:24:24Z', 'c2'))).toBe('826050b')
    })

    it("each push of a restacked stack takes its parent's force push from the same stack push", () => {
      // #13150's pairs: the PR pushed 2–3 s before each base force push.
      const s = {
        ...withBaseChanges([
          { kind: 'force_push', at: '2026-12-01T12:00:24Z', before: 'p0', after: 'p1' },
          { kind: 'force_push', at: '2026-12-01T13:37:18Z', before: 'p1', after: 'p2' },
          { kind: 'force_push', at: '2026-12-01T14:29:27Z', before: 'p2', after: 'p3' },
        ]),
        events: [
          ownPush('2026-12-01T12:00:22Z', 'c2'),
          ownPush('2026-12-01T13:37:15Z', 'c3'),
          ownPush('2026-12-01T14:29:25Z', 'c4'),
        ],
      }

      expect(refAt(s, seenAt('2026-12-01T12:00:22Z', 'c2'))).toBe('p1')
      expect(refAt(s, seenAt('2026-12-01T13:37:15Z', 'c3'))).toBe('p2')
      expect(refAt(s, seenAt('2026-12-01T14:29:25Z', 'c4'))).toBe('m9')
      expect(refAt(s, seenAt('2026-12-01T13:00:00Z', 'c2'))).toBe('p1')
    })

    it.each([
      [
        'a force push on its timeline',
        {
          events: [
            {
              id: 'force:c2',
              kind: 'force_push',
              prKey: 'o/r#1',
              at: '2026-12-04T11:24:51Z',
              actor: anna,
              commit: 'c2',
              replacedCommit: 'c1',
            } satisfies ConvEvent,
          ],
        },
      ],
      [
        'a forced push in its push activity',
        {
          pushActivity: [{ at: '2026-12-04T11:24:51Z', after: 'c2', before: 'c1', actor: 'anna', forced: true }],
          pushActivityHead: 'c2',
        },
      ],
    ])("the PR's own restack as %s takes the parent's force push seconds after it", (_shape, extra) => {
      const s = snapshot(pr(1, { baseRef: 'parent', baseOid: '58cf647', headOid: 'c2' }), {
        ...extra,
        baseChanges: [{ kind: 'force_push', at: '2026-12-04T11:24:54Z', before: '826050b', after: '58cf647' }],
      })

      expect(refAt(s, seenAt('2026-12-04T11:24:51Z', 'c2'))).toBe('58cf647')
      expect(refAt(s, seenAt('2026-12-04T11:24:21Z', 'c1'))).toBe('826050b')
    })

    it('a look after the parent alone was pushed again keeps the parent the head was pushed onto', () => {
      // c1 went onto p1 at 10:00, only the parent was submitted at 11:00, then c2 came at 13:00.
      const s = snapshot(pr(1, { baseRef: 'parent', baseOid: 'p2' }), {
        events: [ownPush('2026-12-04T10:00:00Z', 'c1'), ownPush('2026-12-04T13:00:00Z', 'c2')],
        baseChanges: [{ kind: 'force_push', at: '2026-12-04T11:00:00Z', before: 'p1', after: 'p2' }],
      })

      expect(refAt(s, seenAt('2026-12-04T12:00:00Z', 'c1'))).toBe('p1')
      expect(refAt(s, seenAt('2026-12-04T14:00:00Z', 'c2'))).toBe('p2')
    })

    it("a stack push ends at the PR's next own push", () => {
      // Reviewed c1 at 11:24:30; c2 came at 11:25:00 and its parent's force push 3 s after.
      const s = snapshot(pr(1, { baseRef: 'parent', baseOid: 'p2' }), {
        events: [ownPush('2026-12-04T11:24:00Z', 'c1'), ownPush('2026-12-04T11:25:00Z', 'c2')],
        baseChanges: [{ kind: 'force_push', at: '2026-12-04T11:25:03Z', before: 'p1', after: 'p2' }],
      })

      expect(refAt(s, seenAt('2026-12-04T11:24:30Z', 'c1'))).toBe('p1')
      expect(refAt(s, seenAt('2026-12-04T11:25:00Z', 'c2'))).toBe('p2')
    })

    it("a time that doesn't parse shifts nothing and doesn't throw", () => {
      const retargeted = {
        ...withBaseChanges([{ kind: 'retarget', at: '2026-12-03T16:00:00Z', from: 'parent', to: 'main' }]),
        events: [ownPush('not a time', 'c2')],
      }
      const headOf = (_ref: string, at: string) => `parent@${at}`

      expect(refAt(retargeted, seenAt('2026-12-03T14:31:21Z'), headOf)).toBe('parent@2026-12-03T14:31:21Z')
      expect(refAt(retargeted, seenAt('not a time'), headOf)).toBe('parent@not a time')
      expect(refAt(retargeted, seenAt('2026-12-03T14:31:21Z', 'c2'), headOf)).toBe('parent@2026-12-03T14:31:21Z')
      expect(refAt(pushedAt('not a time'), seenAt('2026-12-04T11:24:51Z', 'c2'))).toBe('826050b')
    })
  })
})

describe('branchHead', () => {
  it('takes the head of the newest PR from the branch in the repo', () => {
    const merged = { headRef: 'feat-a', status: 'closed', merged: true } as const
    const older = snapshot(pr(1, { ...merged, headOid: 'a1', createdAt: '2026-11-01T00:00:00Z' }))
    const newer = snapshot(pr(2, { ...merged, headOid: 'a2', createdAt: '2026-11-20T00:00:00Z' }))
    const elsewhere = snapshot(pr(3, { ...merged, repo: 'o/other', headOid: 'x9', createdAt: '2026-12-01T00:00:00Z' }))

    expect(branchHead([older, newer, elsewhere], 'o/r', 'feat-a', NOW)).toBe('a2')
    expect(branchHead([older, newer, elsewhere], 'o/r', 'feat-b', NOW)).toBeNull()
  })

  describe("a merged parent's head at the time", () => {
    // #17766, the parent of #17767: Graphite restacked it at 14:31:27 and again onto main before it merged.
    const forcePush = (at: string, before: string, after: string): ConvEvent => ({
      id: `force:${after}`,
      kind: 'force_push',
      prKey: 'o/r#1',
      at,
      actor: anna,
      commit: after,
      replacedCommit: before,
    })
    const parent = snapshot(pr(1, { headRef: 'parent', headOid: '1a31dab', status: 'closed', merged: true }), {
      events: [
        forcePush('2026-12-03T14:31:27Z', '0c1d2e3', '17a8641'),
        forcePush('2026-12-03T15:34:09Z', '17a8641', '1a31dab'),
      ],
    })

    // #17767 pushed b59a120 at 14:31:21, and #17766 was restacked at 14:31:27.
    const child = (...pushes: ConvEvent[]) => ({
      ...withBaseChanges([{ kind: 'retarget', at: '2026-12-03T16:00:00Z', from: 'parent', to: 'main' }]),
      events: pushes,
    })
    const headOf = (ref: string, at: string) => branchHead([parent], 'o/r', ref, at)

    it("a push seconds before its parent's restack compares against the parent's head from the same stack push", () => {
      const pushed = child(ownPush('2026-12-03T14:31:21Z', 'b59a120'))

      expect(refAt(pushed, seenAt('2026-12-03T14:31:21Z', 'b59a120'), headOf)).toBe('17a8641')
    })

    it("a review seconds before the parent's restack, with no push of the PR's, compares against the parent's head before it", () => {
      const reviewed = child(ownPush('2026-12-03T13:00:00Z', 'a0'))

      expect(refAt(reviewed, seenAt('2026-12-03T14:31:21Z', 'a0'), headOf)).toBe('0c1d2e3')
    })

    it('leaves out a commit known only by its commit date, which may have been pushed later', () => {
      const committed: ConvEvent = { ...ownPush('2026-12-03T14:00:00Z', 'x1'), atApprox: true }
      const withCommit = { ...parent, events: [committed, ...parent.events] }

      expect(branchHead([withCommit], 'o/r', 'parent', '2026-12-03T14:10:00Z')).toBe('0c1d2e3')
    })

    it('takes the head its first known push replaced before it', () => {
      expect(branchHead([parent], 'o/r', 'parent', '2026-12-03T14:00:00Z')).toBe('0c1d2e3')
    })

    it('takes its head between its pushes', () => {
      expect(branchHead([parent], 'o/r', 'parent', '2026-12-03T15:00:00Z')).toBe('17a8641')
      expect(branchHead([parent], 'o/r', 'parent', '2026-12-03T16:00:00Z')).toBe('1a31dab')
    })

    it('says nothing while it is open and its pushes end before the time, since it may have been pushed since', () => {
      const open = { ...parent, pr: { ...parent.pr, status: 'open' as const, merged: false } }

      expect(branchHead([open], 'o/r', 'parent', '2026-12-03T15:00:00Z')).toBe('17a8641')
      expect(branchHead([open], 'o/r', 'parent', '2026-12-03T16:00:00Z')).toBeNull()
    })

    it('takes its last head without its push history', () => {
      const unread = { ...parent, events: [] }

      expect(branchHead([unread], 'o/r', 'parent', '2026-12-03T15:00:00Z')).toBe('1a31dab')
    })
  })
})

describe('loadThreadChanges', () => {
  const patch = (line: string) => `@@ -1,1 +1,1 @@\n+${line}`
  const result = (line: string): CompareResult => ({
    mergeBase: 'b',
    truncated: false,
    files: [
      {
        path: 'a.ts',
        previousPath: null,
        status: 'modified',
        additions: 1,
        deletions: 0,
        blobSha: line,
        patch: patch(line),
      },
    ],
  })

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

  const recorder = (failing: string[] = []) => {
    const calls: Array<[string, string]> = []
    const compare = async (base: string, head: string) => {
      calls.push([base, head])
      if (failing.includes(head)) throw new Error(`no ${head}`)
      return result(head)
    }
    return { calls, compare }
  }

  it('compares each head against its base once', async () => {
    const { s, thread } = setup()
    const { calls, compare } = recorder()

    const verdicts = await loadThreadChanges(s, thread, compare)

    expect(calls).toEqual([
      [refAt(s, seenAt(COMMENT_AT, 'c1')), 'c1'],
      [refAt(s, seenAt(PUSH1_AT, 'h2')), 'h2'],
      [refAt(s, seenAt(PUSH2_AT, 'h3')), 'h3'],
    ])
    expect([...verdicts.keys()]).toEqual(['pushes:p1', 'pushes:p2'])
  })

  it('a compare that fails marks only its step unavailable', async () => {
    const { s, thread } = setup()
    const { compare } = recorder(['h2'])

    const verdicts = await loadThreadChanges(s, thread, compare)

    expect(verdicts.get('pushes:p1')).toEqual({ kind: 'unavailable', reason: 'no h2' })
    expect(verdicts.get('pushes:p2')).toEqual({ kind: 'unavailable', reason: 'no h2' })
  })

  it('says a commit GitHub no longer has is gone, rather than "Not Found"', async () => {
    const { s, thread } = setup()
    const compare = async (_base: string, head: string) => {
      if (head === 'h2') throw new HostError('not_found', 'Not Found')
      return result(head)
    }

    const verdicts = await loadThreadChanges(s, thread, compare)

    expect(verdicts.get('pushes:p1')).toEqual({
      kind: 'unavailable',
      reason: 'This push’s earlier version is gone from GitHub',
    })
  })

  it('steps that did not need the failed head keep their verdicts', async () => {
    const { s, thread } = setup()
    const { compare } = recorder(['h3'])

    const verdicts = await loadThreadChanges(s, thread, compare)

    expect(verdicts.get('pushes:p1')?.kind).toBe('changed')
    expect(verdicts.get('pushes:p2')).toEqual({ kind: 'unavailable', reason: 'no h3' })
  })

  it('a thread without its comment commit gets no verdicts', async () => {
    const { s, thread } = setup(null)
    const { calls, compare } = recorder()

    expect(await loadThreadChanges(s, thread, compare)).toEqual(new Map())
    expect(calls).toEqual([])
  })

  it('threads on old-side lines or whole files get no verdicts', async () => {
    const { s, thread } = setup()
    const { calls, compare } = recorder()

    expect(await loadThreadChanges(s, { ...thread, originalRange: null }, compare)).toEqual(new Map())
    expect(calls).toEqual([])
  })
})
