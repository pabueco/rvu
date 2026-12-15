interface Card {
  key: string
  top: number
  height: number
}

/** Tops for cards that want to sit at `top`, pushed down so none overlap. Input in document order. */
export function stackCards(cards: Card[], gap: number): Map<string, number> {
  const tops = new Map<string, number>()
  let nextFree = -Infinity
  for (const card of cards) {
    const top = Math.max(card.top, nextFree)
    tops.set(card.key, top)
    nextFree = top + card.height + gap
  }
  return tops
}

/**
 * The same around one card, which keeps its top: the cards before it are pushed up instead. Without enough
 * room above, it moves down below them.
 */
export function stackCardsAround(cards: Card[], gap: number, pinned: string | null): Map<string, number> {
  const pinnedAt = cards.findIndex(card => card.key === pinned)
  if (pinnedAt === -1) return stackCards(cards, gap)

  let nextTop = cards[pinnedAt]!.top
  const above = cards
    .slice(0, pinnedAt)
    .reverse()
    .map(card => {
      nextTop = Math.min(card.top, nextTop - gap - card.height)
      return { ...card, top: Math.max(0, nextTop) }
    })
    .reverse()

  return stackCards([...above, ...cards.slice(pinnedAt)], gap)
}
