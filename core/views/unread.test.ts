import { describe, expect, it } from 'vitest'
import { unreadMarks } from './unread'

describe('unreadMarks', () => {
  it('marks the inbox when one of its threads is unread', () => {
    expect([...unreadMarks([{ unread: false }, { unread: true }]).folders]).toEqual(['inbox'])
  })

  it('marks nothing when everything is read', () => {
    expect(unreadMarks([{ unread: false }]).folders.size).toBe(0)
    expect(unreadMarks([]).folders.size).toBe(0)
  })
})
