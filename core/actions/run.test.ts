import { describe, expect, it } from 'vitest'
import {
  endRun,
  failedToStart,
  isUnread,
  outcomeOf,
  reconcile,
  runNotification,
  runsToPrune,
  staleRuns,
  startRun,
  type ActionRun,
} from './run'
import { newRun } from '../testing/builders'

const input = newRun({ actionId: 'a', actionName: 'Run tests', prTitle: 'Fix it' })
const T0 = '2026-11-09T10:00:00.000Z'
const T1 = '2026-11-09T10:01:00.000Z'

const running = (id = 'r1', startedAt = T0) => startRun(input, id, startedAt)

describe('startRun', () => {
  it('keeps the action as it was, running and unread', () => {
    expect(running()).toEqual({
      id: 'r1',
      actionId: 'a',
      actionName: 'Run tests',
      command: 'pnpm test',
      mode: 'background',
      prKey: 'o/r#1',
      prTitle: 'Fix it',
      folder: '/src/r',
      agent: null,
      note: '',
      items: [],
      startedAt: T0,
      end: null,
      readAt: null,
      dismissed: false,
      code: null,
      reported: false,
    })
  })
})

describe('outcomeOf', () => {
  it('reads the exit', () => {
    expect(outcomeOf({ exitCode: 0, signal: null }, false, T1)).toEqual({ status: 'succeeded', at: T1 })
    expect(outcomeOf({ exitCode: 2, signal: null }, false, T1)).toEqual({
      status: 'failed',
      at: T1,
      exitCode: 2,
      error: null,
    })
    expect(outcomeOf({ exitCode: null, signal: 'Killed: 9' }, false, T1)).toEqual({
      status: 'failed',
      at: T1,
      exitCode: null,
      error: null,
    })
  })

  it('calls Ctrl+C cancelled, whether the program caught it or not', () => {
    expect(outcomeOf({ exitCode: 130, signal: null }, false, T1)).toEqual({ status: 'cancelled', at: T1 })
    expect(outcomeOf({ exitCode: null, signal: 'Interrupt: 2' }, false, T1)).toEqual({ status: 'cancelled', at: T1 })
  })

  it('calls a run the viewer stopped cancelled, whatever it exited with', () => {
    expect(outcomeOf({ exitCode: null, signal: 'Terminated: 15' }, true, T1)).toEqual({ status: 'cancelled', at: T1 })
  })
})

describe('endRun and isUnread', () => {
  it('is unread when nobody watched it end', () => {
    const ended = endRun(running(), { status: 'succeeded', at: T1 }, false)
    expect(isUnread(ended)).toBe(true)
  })

  it('is read when it ended in front of the viewer', () => {
    const ended = endRun(running(), { status: 'succeeded', at: T1 }, true)
    expect(isUnread(ended)).toBe(false)
    expect(ended.readAt).toBe(T1)
  })

  it('is never news when the viewer cancelled it, or quitting cut it off', () => {
    expect(isUnread(endRun(running(), { status: 'cancelled', at: T1 }, false))).toBe(false)
    expect(isUnread(endRun(running(), { status: 'interrupted', at: T1 }, false))).toBe(false)
  })

  it("isn't unread while running", () => {
    expect(isUnread(running())).toBe(false)
  })

  it("says why a run couldn't start", () => {
    expect(failedToStart(running(), 'no checkout', T1, false).end).toEqual({
      status: 'failed',
      at: T1,
      exitCode: null,
      error: 'no checkout',
    })
  })
})

describe('reconcile', () => {
  it("marks a running run the host doesn't know as interrupted", () => {
    expect(reconcile([running()], [], T1)).toEqual([
      { ...running(), end: { status: 'interrupted', at: T1 }, readAt: T1 },
    ])
  })

  it('gives a run the host saw end its real outcome, as news', () => {
    const [changed] = reconcile(
      [running()],
      [{ runId: 'r1', running: false, exitCode: 1, signal: null, state: null }],
      T1,
    )
    expect(changed!.end).toEqual({ status: 'failed', at: T1, exitCode: 1, error: null })
    expect(isUnread(changed!)).toBe(true)
  })

  it('leaves runs that are still going, and finished ones, alone', () => {
    const done = endRun(running('r2'), { status: 'succeeded', at: T1 }, true)
    expect(
      reconcile([running(), done], [{ runId: 'r1', running: true, exitCode: null, signal: null, state: null }], T1),
    ).toEqual([])
  })
})

describe('staleRuns', () => {
  it('finds finished runs that were read and still show', () => {
    const read = endRun(running('read'), { status: 'succeeded', at: T1 }, true)
    const unread = endRun(running('unread'), { status: 'succeeded', at: T1 }, false)
    const hidden = { ...read, id: 'hidden', dismissed: true }
    expect(staleRuns([running(), read, unread, hidden]).map(r => r.id)).toEqual(['read'])
  })
})

describe('runsToPrune', () => {
  const at = (minute: number) => `2026-11-09T10:${String(minute).padStart(2, '0')}:00.000Z`
  const finished = (id: string, minute: number): ActionRun =>
    endRun(running(id, at(minute)), { status: 'succeeded', at: at(minute) }, true)

  it('drops the oldest past the limit', () => {
    const runs = [finished('a', 1), finished('b', 3), finished('c', 2)]
    expect(runsToPrune(runs, 2)).toEqual(['a'])
  })

  it('never drops a running run', () => {
    expect(runsToPrune([running('old', at(0)), finished('new', 5)], 1)).toEqual([])
  })

  it('drops nothing under the limit', () => {
    expect(runsToPrune([finished('a', 1)], 2)).toEqual([])
  })
})

describe('runNotification', () => {
  it('says it worked', () => {
    expect(runNotification(endRun(running(), { status: 'succeeded', at: T1 }, false), 1234, 'always')).toEqual({
      title: '✓ Run tests',
      body: '#1234 Fix it',
      target: { kind: 'run', runId: 'r1' },
    })
  })

  it('says how it failed', () => {
    const failed = endRun(running(), { status: 'failed', at: T1, exitCode: 1, error: null }, false)
    expect(runNotification(failed, 1, 'always')!.title).toBe('✗ Run tests failed (exit 1)')
    const killed = endRun(running(), { status: 'failed', at: T1, exitCode: null, error: null }, false)
    expect(runNotification(killed, 1, 'always')!.title).toBe('✗ Run tests failed')
  })

  it('keeps quiet as Settings asks', () => {
    const succeeded = endRun(running(), { status: 'succeeded', at: T1 }, false)
    const failed = endRun(running(), { status: 'failed', at: T1, exitCode: 1, error: null }, false)
    expect(runNotification(succeeded, 1, 'failures')).toBeNull()
    expect(runNotification(failed, 1, 'failures')).not.toBeNull()
    expect(runNotification(failed, 1, 'never')).toBeNull()
  })

  it('says nothing about a run the viewer cancelled, or one still going', () => {
    expect(runNotification(endRun(running(), { status: 'cancelled', at: T1 }, false), 1, 'always')).toBeNull()
    expect(runNotification(running(), 1, 'always')).toBeNull()
  })
})
