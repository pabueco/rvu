import { describe, expect, it } from 'vitest'
import { localBranchesFromGtState } from './state'

describe('localBranchesFromGtState', () => {
  it('lists branches, leaving out trunk, sorted', () => {
    const raw = JSON.stringify({
      main: { trunk: true },
      'feat/b': { trunk: false, needs_restack: false, parents: [{ ref: 'main', sha: 'x' }] },
      'feat/a': { trunk: false, needs_restack: true, parents: [{ ref: 'feat/b', sha: 'y' }] },
    })
    expect(localBranchesFromGtState(raw).map(b => b.name)).toEqual(['feat/a', 'feat/b'])
  })

  it('reads the commit each branch sits on', () => {
    const raw = JSON.stringify({ 'feat/a': { trunk: false, parents: [{ ref: 'main', sha: 'abc' }] } })
    expect(localBranchesFromGtState(raw)).toEqual([{ name: 'feat/a', base: 'abc' }])
  })

  it.each([
    ['no parents', {}],
    ['empty parents', { parents: [] }],
    ['parents of the wrong shape', { parents: [null] }],
    ['a sha of the wrong type', { parents: [{ ref: 'main', sha: 1 }] }],
  ])('still lists a branch with %s', (_name, info) => {
    const raw = JSON.stringify({ 'feat/a': { trunk: false, ...info } })
    expect(localBranchesFromGtState(raw)).toEqual([{ name: 'feat/a', base: null }])
  })

  it.each([
    ['nothing', null],
    ['empty', ''],
    ['text output', 'ERROR: not a repo'],
    ['an array', '[1,2]'],
    ['a number', '5'],
    ['the wrong shape', '{"a": 1}'],
  ])('means no information for %s', (_name, raw) => {
    expect(localBranchesFromGtState(raw)).toEqual([])
  })
})
