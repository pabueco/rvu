import { describe, expect, it } from 'vitest'
import type { PrPush } from '../domain/prPushes'
import type { ChangesSince, ChangesState } from './changesSince'
import { pillLabel, pillPushes } from './sincePill'

const pushBy = (actor: string): PrPush => ({
  key: `push:${actor}`,
  before: 'h1',
  after: 'h2',
  at: '2026-12-01T11:00:00Z',
  approx: false,
  actor,
  forced: false,
})

const none = { base: 'h1', files: [] }

const ready = (...pushes: ChangesSince['pushes']): ChangesState => ({
  kind: 'ready',
  changes: { pushes, threads: [], files: [], older: none, newer: none },
})

describe('pillPushes', () => {
  it("counts someone else's push that changed code", () => {
    expect(pillPushes(ready({ push: pushBy('anna'), restacked: false }), 'me')).toBe(1)
  })

  it('leaves out your own pushes', () => {
    expect(pillPushes(ready({ push: pushBy('me'), restacked: false }), 'me')).toBe(0)
  })

  it('leaves out restacks', () => {
    expect(pillPushes(ready({ push: pushBy('anna'), restacked: true }), 'me')).toBe(0)
  })

  it('is 0 until the comparison is ready', () => {
    expect(pillPushes({ kind: 'loading' }, 'me')).toBe(0)
    expect(pillPushes({ kind: 'failed', reason: 'git broke' }, 'me')).toBe(0)
    expect(pillPushes(null, 'me')).toBe(0)
  })
})

describe('pillLabel', () => {
  it('counts the pushes since the reference', () => {
    expect(pillLabel(2, { kind: 'review', login: 'me' }, { pushes: [], viewer: 'me' })).toBe(
      '2 pushes since your review',
    )
    expect(pillLabel(1, { kind: 'looked' }, { pushes: [], viewer: 'me' })).toBe('1 push since you looked')
  })
})
