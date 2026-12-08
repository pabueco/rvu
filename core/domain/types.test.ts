import { describe, expect, it } from 'vitest'
import { canResolve, keysByRepo, prKeyOfThread } from './types'

const can = { reply: true, resolve: true, unresolve: false }

describe('canResolve', () => {
  it('needs an open thread on the host that the viewer may resolve', () => {
    expect(canResolve({ can, isResolved: false, remoteId: 'T' })).toBe(true)
    expect(canResolve({ can, isResolved: true, remoteId: 'T' })).toBe(false)
    expect(canResolve({ can: { ...can, resolve: false }, isResolved: false, remoteId: 'T' })).toBe(false)
    expect(canResolve({ can, isResolved: false, remoteId: null })).toBe(false)
  })
})

describe('keysByRepo', () => {
  it('groups the keys under their repo, in the order given', () => {
    const prs = [
      { repo: 'a/x', key: 'a/x#1' },
      { repo: 'b/y', key: 'b/y#7' },
      { repo: 'a/x', key: 'a/x#2' },
    ]
    expect(keysByRepo(prs)).toEqual(
      new Map([
        ['a/x', ['a/x#1', 'a/x#2']],
        ['b/y', ['b/y#7']],
      ]),
    )
  })

  it('has nothing for no PRs', () => {
    expect(keysByRepo([]).size).toBe(0)
  })
})

describe('prKeyOfThread', () => {
  it("is the PR's key that starts every thread key", () => {
    expect(prKeyOfThread('o/r#12:main')).toBe('o/r#12')
    expect(prKeyOfThread('o/r#12:t:PRRT_kw')).toBe('o/r#12')
    expect(prKeyOfThread('o/r#12:description')).toBe('o/r#12')
  })
})
