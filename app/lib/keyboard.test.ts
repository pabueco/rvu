import { describe, expect, it } from 'vitest'
import { isComposing } from './keyboard'

describe('isComposing', () => {
  it('counts the key that commits a composition, which WebKit sends after it ended', () => {
    expect(isComposing({ isComposing: false, keyCode: 229 })).toBe(true)
    expect(isComposing({ isComposing: true, keyCode: 13 })).toBe(true)
  })

  it('leaves an ordinary key press alone', () => {
    expect(isComposing({ isComposing: false, keyCode: 13 })).toBe(false)
  })
})
