import { describe, expect, it } from 'vitest'
import { endRun, startRun, type ActionRun } from '../actions/run'
import { formatElapsed, panelRuns, runCard } from './runList'

const action = { id: 'a', name: 'Run tests', command: 'pnpm test', mode: 'background' as const }
const at = (minute: number) => `2026-11-09T10:${String(minute).padStart(2, '0')}:00.000Z`
const run = (id: string, prKey: string, minute: number): ActionRun => startRun(action, { key: prKey, title: 'T' }, id, at(minute))

describe('panelRuns', () => {
  it('lists the PR\'s runs that aren\'t dismissed, newest first', () => {
    const runs = [run('old', 'p', 1), run('other', 'q', 5), run('new', 'p', 3), { ...run('hidden', 'p', 4), dismissed: true }]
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
    expect(runCard(run('r', 'p', 9), now)).toEqual({ status: 'running', name: 'Run tests', detail: null, time: '1:00', unread: false })
  })

  it('says how a failure ended, and when', () => {
    const failed = endRun(run('r', 'p', 1), { status: 'failed', at: at(5), exitCode: 1, error: null }, false)
    expect(runCard(failed, now)).toMatchObject({ status: 'failed', detail: 'exit 1', time: '5m', unread: true })
    const unstarted = endRun(run('r', 'p', 1), { status: 'failed', at: at(5), exitCode: null, error: 'no such folder' }, false)
    expect(runCard(unstarted, now).detail).toBe('couldn’t start')
  })
})
