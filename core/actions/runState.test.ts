import { describe, expect, it } from 'vitest'
import { newRun } from '../testing/builders'
import { endRun, startRun } from './run'
import {
  hasNews,
  isBusy,
  isGoing,
  newsAfter,
  readRunState,
  runStatus,
  stateNotification,
  type RunState,
} from './runState'

const T0 = '2026-11-09T10:00:00.000Z'
const run = startRun(newRun({ actionName: 'Address comments', prTitle: 'Fix login' }), 'r1', T0)
const ended = endRun(run, { status: 'succeeded', at: T0 }, true)

const at = (phase: RunState['phase'], message: string | null = null): RunState => ({ phase, message })

describe('readRunState', () => {
  const b64 = (text: string) => Buffer.from(text).toString('base64')

  it('reads a state with its message', () => {
    expect(readRunState(`state=blocked:app=x:kind=permission:msg=${b64('approve Bash: touch für-😀.txt')}`)).toEqual({
      phase: 'blocked',
      message: 'approve Bash: touch für-😀.txt',
    })
    expect(readRunState('state=done:app=x:kind=turn')).toEqual({ phase: 'done', message: null })
    expect(readRunState('state=blocked:msg=%%%')).toEqual({ phase: 'blocked', message: null })
    expect(readRunState('state=thinking')).toBeNull()
  })
})

describe('runStatus and isBusy', () => {
  it('says working until a program says otherwise', () => {
    expect(runStatus(run, undefined)).toBe('running')
    expect(runStatus(run, at('working'))).toBe('running')
    expect(isBusy(run, undefined)).toBe(true)
    expect(isBusy(run, at('working'))).toBe(true)
  })

  it('tells a session that needs the viewer from one that rests', () => {
    expect(runStatus(run, at('blocked'))).toBe('needs_you')
    expect(runStatus(run, at('done'))).toBe('idle')
    expect(runStatus(run, at('idle'))).toBe('idle')
    for (const phase of ['blocked', 'done', 'idle'] as const) expect(isBusy(run, at(phase))).toBe(false)
  })

  it('goes by how it ended once it has', () => {
    expect(runStatus(ended, at('working'))).toBe('succeeded')
    expect(isBusy(ended, undefined)).toBe(false)
  })
})

describe('isGoing', () => {
  it('is working or needing the viewer, not resting or over', () => {
    expect(isGoing(run, undefined)).toBe(true)
    expect(isGoing(run, at('working'))).toBe(true)
    expect(isGoing(run, at('blocked'))).toBe(true)
    expect(isGoing(run, at('done'))).toBe(false)
    expect(isGoing(run, at('idle'))).toBe(false)
    expect(isGoing(ended, undefined)).toBe(false)
  })
})

describe('newsAfter', () => {
  it('is news when it needs you or finished, until you look or it works again', () => {
    expect(newsAfter(false, at('working'), at('blocked'), false)).toBe(true)
    expect(newsAfter(false, at('working'), at('done'), false)).toBe(true)
    expect(newsAfter(false, at('working'), at('done'), true)).toBe(false)
    expect(newsAfter(true, at('blocked'), at('working'), false)).toBe(false)
    expect(newsAfter(false, undefined, at('idle'), false)).toBe(false)
    expect(newsAfter(false, at('done'), at('done'), false)).toBe(false) // read, then said again
    expect(newsAfter(true, at('done'), at('idle'), false)).toBe(true)
  })
})

describe('hasNews', () => {
  it('is an unseen end, or a running session with news', () => {
    expect(hasNews(run, new Set())).toBe(false)
    expect(hasNews(run, new Set(['r1']))).toBe(true)
    expect(hasNews(ended, new Set())).toBe(false)
    expect(hasNews({ ...ended, readAt: null }, new Set())).toBe(true)
  })
})

describe('stateNotification', () => {
  it('says a session needs you, and what for', () => {
    expect(stateNotification(run, at('blocked', 'approve Bash: touch made.txt'), 1, 'always')).toEqual({
      title: 'Address comments needs you',
      body: '#1 Fix login · approve Bash: touch made.txt',
      target: { kind: 'run', runId: 'r1' },
    })
    expect(stateNotification(run, at('blocked'), 1, 'failures')!.body).toBe('#1 Fix login')
    expect(stateNotification(run, at('blocked'), 1, 'never')).toBeNull()
  })

  it('counts a finished turn as a success', () => {
    expect(stateNotification(run, at('done'), 1, 'always')).toEqual({
      title: '✓ Address comments',
      body: '#1 Fix login',
      target: { kind: 'run', runId: 'r1' },
    })
    expect(stateNotification(run, at('done'), 1, 'failures')).toBeNull()
    expect(stateNotification(run, at('done'), 1, 'never')).toBeNull()
  })

  it('says nothing while it works or idles', () => {
    expect(stateNotification(run, at('working'), 1, 'always')).toBeNull()
    expect(stateNotification(run, at('idle'), 1, 'always')).toBeNull()
  })
})
