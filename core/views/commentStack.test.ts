import { describe, expect, it } from 'vitest'
import { stackCards } from './commentStack'

const tops = (cards: Parameters<typeof stackCards>[0], gap = 8) => Object.fromEntries(stackCards(cards, gap))

describe('stackCards', () => {
  it('leaves cards that fit where they want to be', () => {
    expect(
      tops([
        { key: 'a', top: 0, height: 100 },
        { key: 'b', top: 300, height: 50 },
      ]),
    ).toEqual({ a: 0, b: 300 })
  })

  it('pushes a card down below the one above it', () => {
    expect(
      tops([
        { key: 'a', top: 104, height: 200 },
        { key: 'b', top: 130, height: 80 },
      ]),
    ).toEqual({ a: 104, b: 312 })
  })

  it('pushes a chain of cards down one after another', () => {
    expect(
      tops([
        { key: 'a', top: 0, height: 50 },
        { key: 'b', top: 10, height: 50 },
        { key: 'c', top: 20, height: 50 },
      ]),
    ).toEqual({ a: 0, b: 58, c: 116 })
  })
})
