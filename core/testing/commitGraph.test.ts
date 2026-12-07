import { describe, expect, it } from 'vitest'
import { commitGraph } from './commitGraph'

// main:  a - b - c
// topic:      \ d - e
// merged:  f has parents e and c
const graph = commitGraph({ a: [], b: ['a'], c: ['b'], d: ['b'], e: ['d'], f: ['e', 'c'] })

describe('commitGraph', () => {
  it('finds where two branches part', () => {
    expect(graph.mergeBase('c', 'e')).toBe('b')
    expect(graph.mergeBase('e', 'c')).toBe('b')
    expect(graph.mergeBase('c', 'b')).toBe('b')
  })

  it('lists what a head has over a base, descendants first', () => {
    expect(graph.commitsSince('b', 'e')).toEqual(['e', 'd'])
    expect(graph.commitsSince('a', 'f')).toHaveLength(5)

    const merged = graph.commitsSince('a', 'f')
    expect(merged[0]).toBe('f')
    expect(merged.indexOf('e')).toBeLessThan(merged.indexOf('d'))
    expect(merged.indexOf('c')).toBeLessThan(merged.indexOf('b'))
    expect(merged.indexOf('d')).toBeLessThan(merged.indexOf('b'))
  })

  it('has nothing to say about a commit it does not know', () => {
    expect(graph.has('z')).toBe(false)
    expect(graph.has('c')).toBe(true)
    expect(graph.mergeBase('c', 'z')).toBeNull()
    expect(graph.commitsSince('z', 'c')).toEqual([])
    expect(graph.commitsSince('c', 'z')).toEqual([])
  })

  it('has no merge base for unrelated histories', () => {
    expect(commitGraph({ x: [], y: [] }).mergeBase('x', 'y')).toBeNull()
  })
})
