import { describe, expect, it } from 'vitest'
import type { ConvEvent, PullSnapshot } from '../domain/types'
import { anna, codeThread, stackSnapshot } from '../testing/builders'
import { stackComparison } from './stackReferences'

const event = (number: number, kind: ConvEvent['kind']): ConvEvent => ({
  id: `${kind}:${number}`,
  kind,
  prKey: `o/r#${number}`,
  at: '2025-12-02T00:00:00Z',
  actor: anna,
})

const member = (snapshot: PullSnapshot, events: ConvEvent[], extra: Partial<PullSnapshot> = {}): PullSnapshot => ({
  ...snapshot,
  events,
  ...extra,
})

const one = member(
  stackSnapshot(1, 'b1', 'main', { headOid: 'h1', baseOid: 'base0', createdAt: '2025-12-01T00:00:00Z' }),
  [event(1, 'comment'), event(1, 'push')],
  { baseChanges: [{ kind: 'retarget', at: '2025-12-01T12:00:00Z', from: 'dev', to: 'main' }] },
)
const two = member(stackSnapshot(2, 'b2', 'b1', { headOid: 'h2' }), [event(2, 'comment'), event(2, 'review')])
const three = member(stackSnapshot(3, 'b3', 'b2', { headOid: 'h3' }), [event(3, 'comment'), event(3, 'push')], {
  pushActivity: [{ at: '2025-12-03T00:00:00Z', after: 'h3', actor: 'anna', forced: false }],
  pushActivityHead: 'h3',
  pendingReview: { id: 'r3', comments: [] },
})

/** A side branch off PR 1, older than the stack and on another base. */
const sideSnapshot = stackSnapshot(4, 'b4', 'b1', {
  headOid: 'h4',
  baseOid: 'side-base',
  createdAt: '2025-11-01T00:00:00Z',
})
const sideThread = codeThread(sideSnapshot.pr, 's1')
const side = member(sideSnapshot, [event(4, 'comment'), event(4, 'push')], { threads: [sideThread] })

describe('stackComparison', () => {
  it('takes the base from the bottom and the head and pushes from the top', () => {
    const s = stackComparison([three, two, one])

    expect(s.pr).toMatchObject({
      key: 'o/r#3',
      headOid: three.pr.headOid,
      baseOid: 'base0',
      baseRef: 'main',
      createdAt: one.pr.createdAt,
      stats: null,
    })
    expect(s.baseChanges).toBe(one.baseChanges)
    expect(s.pushActivity).toBe(three.pushActivity)
    expect(s.pushActivityHead).toBe(three.pushActivityHead)
  })

  it('takes comment and review events from every member, and pushes only from the top', () => {
    const kinds = stackComparison([three, two, one]).events.map(e => `${e.prKey}:${e.kind}`)

    expect(kinds).toEqual(
      expect.arrayContaining(['o/r#1:comment', 'o/r#2:comment', 'o/r#2:review', 'o/r#3:comment', 'o/r#3:push']),
    )
    expect(kinds).not.toContain('o/r#1:push')
  })

  it('keeps a side branch’s threads and comments, but not its push, base or head', () => {
    // As StackView.members orders them: the main line's top first and its bottom last.
    const s = stackComparison([three, two, side, one])
    const kinds = s.events.map(e => `${e.prKey}:${e.kind}`)

    expect(s.threads).toContain(sideThread)
    expect(kinds).toContain('o/r#4:comment')
    expect(kinds).not.toContain('o/r#4:push')
    expect(s.pr).toMatchObject({ headOid: 'h3', baseOid: 'base0', createdAt: one.pr.createdAt })
  })

  it('has no pending review', () => {
    expect(stackComparison([three, two, one]).pendingReview).toBeUndefined()
  })
})
