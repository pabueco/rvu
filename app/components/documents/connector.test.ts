import { describe, expect, it } from 'vitest'
import { connectorPath } from './connector'

describe('connectorPath', () => {
  it('joins a line from each place and leads them into the card', () => {
    const path = connectorPath([100, 140], { x: 600, y: 90 }, 560, 580)

    expect(path).toBe('M 560 100 H 580 V 90 M 560 140 H 580 V 90 M 580 90 H 600')
  })

  it('draws nothing for a comment without places', () => {
    expect(connectorPath([], { x: 600, y: 90 }, 560, 580)).toBe('')
  })
})
