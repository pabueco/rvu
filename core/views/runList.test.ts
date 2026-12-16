import { describe, expect, it } from 'vitest'
import { endRun, startRun, type ActionRun } from '../actions/run'
import type { Part } from '../agents/parts'
import { endReview, interruptReview, withFinish, type Review } from '../agents/review'
import { newRun, review as reviewOf } from '../testing/builders'
import type { PrRole } from '../domain/roles'
import {
  entryRoleCounts,
  folderEntries,
  formatElapsed,
  panelRuns,
  prNumberOf,
  reviewCard,
  runCard,
  sessionLine,
  type FolderEntry,
} from './runList'

const at = (minute: number) => `2026-11-09T10:${String(minute).padStart(2, '0')}:00.000Z`
const run = (id: string, prKey: string, minute: number): ActionRun =>
  startRun(newRun({ actionName: 'Run tests', prKey, prTitle: 'T' }), id, at(minute))
const review = (id: string, prKey: string, minute: number): Review =>
  reviewOf({ id, prKey, runId: `run-${id}`, base: 'b', head: 'h', startedAt: at(minute) })

describe('panelRuns', () => {
  it("lists the PR's runs that aren't dismissed, newest first", () => {
    const runs = [
      run('old', 'p', 1),
      run('other', 'q', 5),
      run('new', 'p', 3),
      { ...run('hidden', 'p', 4), dismissed: true },
    ]
    expect(panelRuns(runs, 'p').map(r => r.id)).toEqual(['new', 'old'])
  })
})

describe('formatElapsed', () => {
  it('reads like a clock', () => {
    expect(formatElapsed(42_000)).toBe('0:42')
    expect(formatElapsed(12 * 60_000 + 3_000)).toBe('12:03')
    expect(formatElapsed(3_723_000)).toBe('1:02:03')
    expect(formatElapsed(-5)).toBe('0:00')
  })
})

describe('runCard', () => {
  const now = new Date(at(10)).getTime()

  it('counts up while running', () => {
    expect(runCard(run('r', 'p', 9), undefined, false, now)).toEqual({
      status: 'running',
      name: 'Run tests',
      detail: null,
      message: null,
      time: '1:00',
      unread: false,
    })
  })

  it('says what a session needs the viewer for', () => {
    const blocked = { phase: 'blocked', message: 'approve Bash: touch made.txt' } as const
    expect(runCard(run('r', 'p', 9), blocked, true, now)).toMatchObject({
      status: 'needs_you',
      detail: null,
      message: 'approve Bash: touch made.txt',
      time: '1:00',
      unread: true,
    })
  })

  it('says how a failure ended, and when', () => {
    const failed = endRun(run('r', 'p', 1), { status: 'failed', at: at(5), exitCode: 1, error: null }, false)
    expect(runCard(failed, undefined, true, now)).toMatchObject({
      status: 'failed',
      detail: 'exit 1',
      time: '5m',
      unread: true,
    })
    const unstarted = endRun(
      run('r', 'p', 1),
      { status: 'failed', at: at(5), exitCode: null, error: 'no such folder' },
      false,
    )
    expect(runCard(unstarted, undefined, true, now).detail).toBe('couldn’t start')
    const silent = endRun(run('r', 'p', 1), { status: 'failed', at: at(5), exitCode: 0, error: null }, false)
    expect(runCard(silent, undefined, true, now).detail).toBe('no report')
  })
})

describe('folderEntries and entryRoleCounts', () => {
  const roles: Record<string, PrRole> = { m: 'mine', r: 'reviewing', o: 'other' }
  const roleOf = (prKey: string) => roles[prKey]!
  const runs = [run('a', 'm', 1), run('b', 'r', 3), { ...run('c', 'm', 2), dismissed: true }, run('d', 'o', 4)]
  const reviews = [review('x', 'm', 5), review('y', 'r', 0)]
  const ids = (entries: FolderEntry[]) => entries.map(entry => (entry.kind === 'run' ? entry.run.id : entry.review.id))

  it('keeps every run, dismissed or not, newest first', () => {
    expect(ids(folderEntries(runs, [], 'all', roleOf))).toEqual(['d', 'b', 'c', 'a'])
  })

  it('reviews list with runs, newest first, filtered by role', () => {
    expect(ids(folderEntries(runs, reviews, 'all', roleOf))).toEqual(['x', 'd', 'b', 'c', 'a', 'y'])
    expect(ids(folderEntries(runs, reviews, 'mine', roleOf))).toEqual(['x', 'c', 'a'])
    expect(folderEntries(runs, reviews, 'reviewing', roleOf).map(entry => entry.kind)).toEqual(['run', 'review'])
  })

  it('counts each tab, reviews included', () => {
    expect(entryRoleCounts(runs, reviews, roleOf)).toEqual({ all: 6, mine: 3, reviewing: 2 })
  })
})

describe('reviewCard', () => {
  const now = new Date(at(10)).getTime()

  it('counts up while running, as a run does', () => {
    expect(reviewCard(review('r', 'p', 9), 0, now)).toEqual({
      status: 'running',
      name: 'Review · Thorough',
      detail: null,
      message: null,
      time: '1:00',
      unread: false,
    })
  })

  it('reviewCard says what a done review left to check', () => {
    const done = endReview(
      withFinish(review('r', 'p', 1), { summary: 'S', notCovered: '' }),
      { exitCode: 0, stopped: false },
      at(5),
    )

    expect(reviewCard(done, 3, now)).toEqual({
      status: 'succeeded',
      name: 'Review · Thorough',
      detail: '3 findings to check',
      message: null,
      time: '5m',
      unread: true,
    })
    expect(reviewCard(done, 1, now).detail).toBe('1 finding to check')
    expect(reviewCard(done, 0, now).detail).toBe('nothing to check')
  })

  it("says a done map review's parts", () => {
    const part: Part = { id: 'p1', kind: 'unmentioned', title: 'T', summary: '', changes: [], moves: [] }
    const map = endReview(
      withFinish(
        { ...review('r', 'p', 1), scope: 'map', parts: [part, { ...part, id: 'p2' }] },
        { summary: 'S', notCovered: '' },
      ),
      { exitCode: 0, stopped: false },
      at(5),
    )

    expect(reviewCard(map, 0, now).detail).toBe('2 parts')
  })

  it('says a failed review stopped without finishing; stopped and interrupted ones say nothing more', () => {
    const ended = (stopped: boolean) => endReview(review('r', 'p', 1), { exitCode: 1, stopped }, at(5))

    expect(reviewCard(ended(false), 2, now)).toMatchObject({ status: 'failed', detail: 'stopped without finishing' })
    expect(reviewCard(ended(true), 2, now)).toMatchObject({ status: 'cancelled', detail: null })
    expect(reviewCard(interruptReview(review('r', 'p', 1), at(5)), 2, now)).toMatchObject({
      status: 'interrupted',
      detail: null,
      time: '5m',
      unread: false,
    })
  })
})

describe('prNumberOf', () => {
  it('reads the number from a PR key', () => {
    expect(prNumberOf('acme/web#1234')).toBe(1234)
  })
})

describe('sessionLine', () => {
  const agent = { id: 'a', name: 'Claude Code', sessionId: null }
  const items = ['T1', 'T2', 'T3'].map(key => ({ kind: 'comment' as const, key }))

  it('names the agent and what it got', () => {
    expect(sessionLine(newRun({ agent, items, note: 'Be quick' }))).toBe('Claude Code · 3 items · note')
    expect(sessionLine(newRun({ agent, items: items.slice(0, 1) }))).toBe('Claude Code · 1 item')
    expect(sessionLine(newRun({ agent }))).toBe('Claude Code')
  })

  it('is null for a command', () => {
    expect(sessionLine(newRun({ note: 'Be quick' }))).toBeNull()
  })
})
