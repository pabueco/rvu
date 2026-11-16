import { describe, expect, it } from 'vitest'
import { move, startHistory, visit, type History } from './history'

const pushAll = (entries: string[]) =>
  entries.slice(1).reduce((h, e) => visit(h, e, 'push'), startHistory(entries[0]!))

const always = () => true

describe('visit', () => {
  it('pushes onto the end', () => {
    expect(pushAll(['a', 'b', 'c'])).toEqual({ entries: ['a', 'b', 'c'], index: 2 })
  })

  it('drops what was ahead when going somewhere new', () => {
    const back: History<string> = { entries: ['a', 'b', 'c'], index: 0 }
    expect(visit(back, 'd', 'push')).toEqual({ entries: ['a', 'd'], index: 1 })
  })

  it('replaces the current entry and keeps what is ahead', () => {
    const back: History<string> = { entries: ['a', 'b', 'c'], index: 1 }
    expect(visit(back, 'x', 'replace')).toEqual({ entries: ['a', 'x', 'c'], index: 1 })
  })

  it('keeps only the most recent entries', () => {
    const history = pushAll(Array.from({ length: 150 }, (_, i) => String(i)))
    expect(history.entries).toHaveLength(100)
    expect(history.entries[0]).toBe('50')
    expect(history.index).toBe(99)
  })
})

describe('move', () => {
  it('goes back and forward', () => {
    const history = pushAll(['a', 'b', 'c'])
    const back = move(history, -1, always)!
    expect(back.entry).toBe('b')
    expect(move(back.history, 1, always)!.entry).toBe('c')
  })

  it('stops at both ends', () => {
    expect(move(startHistory('a'), -1, always)).toBeNull()
    expect(move(startHistory('a'), 1, always)).toBeNull()
  })

  it('skips and drops entries that can no longer be shown, going back', () => {
    const back = move(pushAll(['a', 'gone', 'gone', 'b']), -1, e => e !== 'gone')!
    expect(back).toEqual({ entry: 'a', history: { entries: ['a', 'b'], index: 0 } })
  })

  it('skips and drops entries that can no longer be shown, going forward', () => {
    const start: History<string> = { entries: ['a', 'gone', 'b'], index: 0 }
    expect(move(start, 1, e => e !== 'gone')).toEqual({ entry: 'b', history: { entries: ['a', 'b'], index: 1 } })
  })

  it('finds nothing when no entry that way can be shown', () => {
    expect(move(pushAll(['gone', 'a']), -1, e => e !== 'gone')).toBeNull()
  })
})
