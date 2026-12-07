import { describe, expect, it } from 'vitest'
import { pr, snapshot } from '../testing/builders'
import { prPushes, pushesAfter, type PrPush } from './prPushes'
import type { ConvEvent } from './types'

const T1 = '2026-12-01T10:00:00Z'
const T2 = '2026-12-01T11:00:00Z'
const T3 = '2026-12-01T12:00:00Z'

const commit = (sha: string, at: string, atApprox = false): ConvEvent => ({
  id: `commit:${sha}`,
  kind: 'push',
  prKey: 'o/r#1',
  at,
  atApprox,
  actor: null,
  commit: sha,
})

const forcePush = (sha: string, replaced: string, at: string): ConvEvent => ({
  id: `force:${sha}`,
  kind: 'force_push',
  prKey: 'o/r#1',
  at,
  actor: { login: 'anna', kind: 'user' },
  commit: sha,
  replacedCommit: replaced,
})

const push = (after: string, at: string, extra: Partial<PrPush> = {}): PrPush => ({
  key: `push:${after}`,
  before: null,
  after,
  at,
  approx: false,
  actor: null,
  forced: false,
  ...extra,
})

describe('prPushes', () => {
  it("pushes come from the head's activity, oldest first", () => {
    const s = snapshot(pr(1, { headOid: 'h3' }), {
      pushActivityHead: 'h3',
      pushActivity: [
        { at: T3, before: 'h2', after: 'h3', forced: true, actor: 'bot' },
        { at: T2, before: 'h1', after: 'h2', forced: false, actor: 'jonas' },
      ],
    })

    expect(prPushes(s)).toEqual([
      push('h2', T2, { before: 'h1', actor: 'jonas' }),
      push('h3', T3, { before: 'h2', actor: 'bot', forced: true }),
    ])
  })

  it('stored activity without before takes the previous after', () => {
    const s = snapshot(pr(1, { headOid: 'h3' }), {
      pushActivityHead: 'h3',
      pushActivity: [
        { at: T3, after: 'h3', forced: false, actor: 'jonas' },
        { at: T2, after: 'h2', forced: false, actor: 'jonas' },
      ],
    })

    expect(prPushes(s).map(p => p.before)).toEqual([null, 'h2'])
  })

  it('without activity for the head, force pushes and commits sharing a time make the pushes', () => {
    const s = snapshot(pr(1, { headOid: 'c4' }), {
      pushActivityHead: 'old',
      pushActivity: [{ at: T1, before: null, after: 'old', forced: false, actor: 'jonas' }],
      events: [commit('c1', T1), commit('c2', T1), forcePush('c3', 'c2', T2), commit('c4', T3, true)],
    })

    expect(prPushes(s)).toEqual([
      push('c2', T1),
      push('c3', T2, { before: 'c2', actor: 'anna', forced: true }),
      push('c4', T3, { before: 'c3', approx: true }),
    ])
  })
})

describe('pushesAfter', () => {
  it('pushesAfter keeps the pushes after a time', () => {
    const pushes = [push('h1', T1), push('h2', T2), push('h3', T3)]

    expect(pushesAfter(pushes, T2)).toEqual([push('h3', T3)])
  })
})
