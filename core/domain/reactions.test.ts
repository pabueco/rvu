import { describe, expect, it } from 'vitest'
import { reactorsLabel } from './reactions'

describe('reactorsLabel', () => {
  it('names one person', () => {
    expect(reactorsLabel(['ada'], 1)).toBe('@ada')
  })

  it('names everyone when all are known', () => {
    expect(reactorsLabel(['ada', 'grace'], 2)).toBe('@ada and @grace')
    expect(reactorsLabel(['ada', 'grace', 'linus'], 3)).toBe('@ada, @grace and @linus')
  })

  it('counts the people it doesn\'t know', () => {
    expect(reactorsLabel(['ada', 'grace'], 165)).toBe('@ada, @grace and 163 more')
  })

  it('doesn\'t claim fewer people than it can name', () => {
    expect(reactorsLabel(['ada', 'grace'], 1)).toBe('@ada and @grace')
  })

  it('has nothing to say without names', () => {
    expect(reactorsLabel([], 3)).toBeNull()
  })
})
