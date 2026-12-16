import { describe, expect, it } from 'vitest'
import { stackCards, stackCardsAround } from './commentStack'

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

describe('stackCardsAround', () => {
  const first = { key: 'a', top: 200, height: 100 }
  const second = { key: 'b', top: 220, height: 50 }
  const third = { key: 'c', top: 230, height: 50 }
  const around = (cards: Parameters<typeof stackCards>[0], pinned: string | null) =>
    Object.fromEntries(stackCardsAround(cards, 8, pinned))

  it('stacks as usual with no card pinned, or one that has none', () => {
    expect(around([first, second], null)).toEqual({ a: 200, b: 308 })
    expect(around([first, second], 'gone')).toEqual({ a: 200, b: 308 })
  })

  it('keeps the pinned card at its top, the ones before it above and the ones after it below', () => {
    expect(around([first, second, third], 'b')).toEqual({ a: 112, b: 220, c: 278 })
  })

  it('leaves the cards before it where they fit', () => {
    expect(around([{ ...first, top: 0 }, second], 'b')).toEqual({ a: 0, b: 220 })
  })

  it('moves the pinned card down when there is no room above it', () => {
    expect(
      around(
        [
          { ...first, top: 10 },
          { ...second, top: 30 },
        ],
        'b',
      ),
    ).toEqual({ a: 0, b: 108 })
  })
})
