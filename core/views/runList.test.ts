import { describe, expect, it } from 'vitest'
import { endRun, startRun, type ActionRun } from '../actions/run'
import { finishedRun, newRun, report } from '../testing/builders'
import type { PrRole } from '../domain/roles'
import {
  folderRuns,
  formatElapsed,
  panelRuns,
  prNumberOf,
  runCard,
  runRoleCounts,
  sessionLine,
  statusText,
} from './runList'

const at = (minute: number) => `2026-11-09T10:${String(minute).padStart(2, '0')}:00.000Z`
const run = (id: string, prKey: string, minute: number): ActionRun =>
  startRun(newRun({ actionName: 'Run tests', prKey, prTitle: 'T' }), id, at(minute))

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

/** A prompt in the background that succeeded. */
const prompt = finishedRun('prompt', at(1), { agent: { id: 'claude', name: 'Claude Code', sessionId: 's1' } })

describe('runCard', () => {
  const now = new Date(at(10)).getTime()

  it('counts up while running', () => {
    expect(runCard(run('r', 'p', 9), undefined, null, false, now)).toEqual({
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
    expect(runCard(run('r', 'p', 9), blocked, null, true, now)).toMatchObject({
      status: 'needs_you',
      detail: null,
      message: 'approve Bash: touch made.txt',
      time: '1:00',
      unread: true,
    })
  })

  it('says how a failure ended, and when', () => {
    const failed = endRun(run('r', 'p', 1), { status: 'failed', at: at(5), exitCode: 1, error: null }, false)
    expect(runCard(failed, undefined, null, true, now)).toMatchObject({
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
    expect(runCard(unstarted, undefined, null, true, now).detail).toBe('couldn’t start')
  })

  it('says when a prompt in the background succeeded without a report', () => {
    expect(runCard(prompt, undefined, null, true, now)).toMatchObject({ status: 'succeeded', detail: 'no report' })
    expect(runCard(prompt, undefined, report(), true, now).detail).toBeNull()
  })
})

describe('statusText', () => {
  it('is the status, with how a failure ended', () => {
    const failed = endRun(run('r', 'p', 1), { status: 'failed', at: at(5), exitCode: 1, error: null }, false)

    expect(statusText(run('r', 'p', 1), undefined, null)).toBe('Running')
    expect(statusText(failed, undefined, null)).toBe('Failed · exit 1')
  })

  it('says when a prompt reported nothing', () => {
    expect(statusText(prompt, undefined, null)).toBe('Succeeded · no report')
  })
})

describe('folderRuns and runRoleCounts', () => {
  const roles: Record<string, PrRole> = { m: 'mine', r: 'reviewing', o: 'other' }
  const roleOf = (prKey: string) => roles[prKey]!
  const runs = [run('a', 'm', 1), run('b', 'r', 3), { ...run('c', 'm', 2), dismissed: true }, run('d', 'o', 4)]
  const ids = (listed: ActionRun[]) => listed.map(({ id }) => id)

  it('keeps every run, dismissed or not, newest first', () => {
    expect(ids(folderRuns(runs, 'all', roleOf))).toEqual(['d', 'b', 'c', 'a'])
  })

  it('filters by role', () => {
    expect(ids(folderRuns(runs, 'mine', roleOf))).toEqual(['c', 'a'])
    expect(ids(folderRuns(runs, 'reviewing', roleOf))).toEqual(['b'])
  })

  it('counts each tab', () => {
    expect(runRoleCounts(runs, roleOf)).toEqual({ all: 4, mine: 2, reviewing: 1 })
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
