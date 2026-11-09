import { describe, expect, it } from 'vitest'
import { canResolve } from './types'

const can = { reply: true, resolve: true, unresolve: false }

describe('canResolve', () => {
  it('needs an open thread on the host that the viewer may resolve', () => {
    expect(canResolve({ can, isResolved: false, remoteId: 'T' })).toBe(true)
    expect(canResolve({ can, isResolved: true, remoteId: 'T' })).toBe(false)
    expect(canResolve({ can: { ...can, resolve: false }, isResolved: false, remoteId: 'T' })).toBe(false)
    expect(canResolve({ can, isResolved: false, remoteId: null })).toBe(false)
  })
})
