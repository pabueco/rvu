import { describe, expect, it } from 'vitest'
import { localBranchesFromGtState } from './state'

describe('localBranchesFromGtState', () => {
  it('lists branches, leaving out trunk, sorted', () => {
    const raw = JSON.stringify({
      main: { trunk: true },
      'feat/b': { trunk: false, needs_restack: false, parents: [{ ref: 'main', sha: 'x' }] },
      'feat/a': { trunk: false, needs_restack: true, parents: [{ ref: 'feat/b', sha: 'y' }] },
    })
    expect(localBranchesFromGtState(raw)).toEqual(['feat/a', 'feat/b'])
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
