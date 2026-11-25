/** Tops for cards that want to sit at `top`, pushed down so none overlap. Input in document order. */
export function stackCards(cards: { key: string; top: number; height: number }[], gap: number): Map<string, number> {
  const tops = new Map<string, number>()
  let nextFree = -Infinity
  for (const card of cards) {
    const top = Math.max(card.top, nextFree)
    tops.set(card.key, top)
    nextFree = top + card.height + gap
  }
  return tops
}
