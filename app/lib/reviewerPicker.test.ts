import { describe, expect, it } from 'vitest'
import { spellLogins } from './reviewerPicker'

describe('spellLogins', () => {
  it('spells each login as it was asked, else as the user list has it', () => {
    expect(spellLogins(['bob', 'carol', 'dave'], ['Bob'], ['bob', 'Carol'])).toEqual(['Bob', 'Carol', 'dave'])
  })
})
