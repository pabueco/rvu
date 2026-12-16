import { describe, expect, it } from 'vitest'
import { endRun, startRun } from '../actions/run'
import { endReview } from '../agents/review'
import { newRun, review as reviewOf } from '../testing/builders'
import { unreadMarks } from './unread'

const run = (id: string, prKey: string) => startRun(newRun({ prKey, prTitle: 'T' }), id, '2026-11-09T10:00:00Z')
const ended = (id: string, prKey: string, watched: boolean) =>
  endRun(run(id, prKey), { status: 'succeeded', at: '2026-11-09T10:01:00Z' }, watched)
const review = (id: string, prKey: string) =>
  reviewOf({ id, prKey, runId: `run-${id}`, base: 'b', head: 'h', startedAt: '2026-11-09T10:00:00Z' })
const endedReview = (id: string, prKey: string) =>
  endReview(review(id, prKey), { exitCode: 0, stopped: false }, '2026-11-09T10:01:00Z')
const NO_NEWS = new Set<string>()

describe('unreadMarks', () => {
  it('marks the inbox when one of its threads is unread', () => {
    expect([...unreadMarks([{ unread: false }, { unread: true }], [], [], NO_NEWS).folders]).toEqual(['inbox'])
  })

  it('marks Actions and the PR of an unread run', () => {
    const marks = unreadMarks(
      [],
      [ended('a', 'o/r#1', false), ended('b', 'o/r#2', true), run('c', 'o/r#3')],
      [],
      NO_NEWS,
    )
    expect([...marks.folders]).toEqual(['actions'])
    expect([...marks.prs]).toEqual(['o/r#1'])
  })

  it('marks the PR of a running session with news', () => {
    const marks = unreadMarks([], [run('a', 'o/r#1'), run('b', 'o/r#2')], [], new Set(['b']))
    expect([...marks.folders]).toEqual(['actions'])
    expect([...marks.prs]).toEqual(['o/r#2'])
  })

  it('an unread review marks Actions and its PR', () => {
    const read = { ...endedReview('r2', 'o/r#2'), readAt: '2026-11-09T10:02:00Z' }
    const marks = unreadMarks([], [], [endedReview('r1', 'o/r#1'), read, review('r3', 'o/r#3')], NO_NEWS)

    expect([...marks.folders]).toEqual(['actions'])
    expect([...marks.prs]).toEqual(['o/r#1'])
  })

  it('marks nothing when everything is read', () => {
    const marks = unreadMarks([{ unread: false }], [ended('b', 'o/r#2', true)], [], NO_NEWS)
    expect(marks.folders.size).toBe(0)
    expect(marks.prs.size).toBe(0)
  })
})
