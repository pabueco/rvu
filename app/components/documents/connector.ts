/** An SVG path from the text's edge at each place's height, joined beside the text and led into the card. */
export function connectorPath(places: number[], card: { x: number; y: number }, fromX: number, joinX: number): string {
  if (places.length === 0) return ''

  const fromPlaces = places.map(y => `M ${fromX} ${y} H ${joinX} V ${card.y}`)
  return [...fromPlaces, `M ${joinX} ${card.y} H ${card.x}`].join(' ')
}
