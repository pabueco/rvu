import { describe, expect, it } from 'vitest'
import type { SyncProgress, SyncStage } from '../sync/engine'
import { stageRows, syncPercent } from './syncProgress'

const p = (stage: SyncStage, done = 0, total: number | null = null): SyncProgress => ({
  repo: 'o/r',
  stage,
  done,
  total,
})

describe('syncPercent', () => {
  it('maps stages onto the bar', () => {
    expect(syncPercent([p('listing', 40)])).toBe(0)
    expect(syncPercent([p('threads', 0, 10)])).toBe(10)
    expect(syncPercent([p('threads', 5, 10)])).toBe(45)
    expect(syncPercent([p('checks', 10, 10)])).toBe(100)
    expect(syncPercent([p('done', 0, 0)])).toBe(100)
    expect(syncPercent([p('threads', 0, 0)])).toBe(80)
  })

  it('averages repos, counting one without progress as 0', () => {
    expect(syncPercent([p('done', 0, 0), null])).toBe(50)
  })
})

describe('stageRows', () => {
  it('marks stages and counts the one in progress', () => {
    expect(stageRows([p('threads', 25, 61)])).toEqual([
      { stage: 'listing', status: 'done', count: null },
      { stage: 'threads', status: 'now', count: '25 of 61' },
      { stage: 'checks', status: 'later', count: null },
    ])
    expect(stageRows([p('listing', 120)])[0]).toEqual({ stage: 'listing', status: 'now', count: '120 open' })
  })

  it('sums counts across repos in the same stage, and lets the slowest repo set the status', () => {
    const rows = stageRows([p('threads', 5, 10), { repo: 'o/s', stage: 'done', done: 0, total: 0 }])
    expect(rows.map(r => r.status)).toEqual(['done', 'now', 'later'])
    expect(rows[1]!.count).toBe('5 of 10')
  })
})
