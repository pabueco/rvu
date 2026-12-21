import { describe, expect, it } from 'vitest'
import { avatarUrl } from './avatars'

describe('avatarUrl', () => {
  it('links a person to their GitHub picture', () => {
    expect(avatarUrl({ login: 'sam', kind: 'user' })).toBe('https://avatars.githubusercontent.com/sam?s=48')
  })

  it("links an app to its bot account's picture", () => {
    expect(avatarUrl({ login: 'coderabbitai', kind: 'bot' })).toBe(
      'https://avatars.githubusercontent.com/coderabbitai%5Bbot%5D?s=48',
    )
  })
})
