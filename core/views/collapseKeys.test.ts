import { describe, expect, it } from 'vitest'
import { collapseKeys, collapseOwner, pruneCollapsed } from './collapseKeys'

describe('collapseOwner', () => {
  it('reads the PR a key belongs to', () => {
    expect(collapseOwner(collapseKeys.sidebarStack('mine', 'o/r.js#12'))).toEqual({
      repo: 'o/r.js',
      prKey: 'o/r.js#12',
    })
    expect(collapseOwner(collapseKeys.threadGroup('pr', 'o/r#3'))).toEqual({ repo: 'o/r', prKey: 'o/r#3' })
    expect(collapseOwner(collapseKeys.fileFolder('o/r#3', 'app/components'))).toEqual({ repo: 'o/r', prKey: 'o/r#3' })
    expect(collapseOwner(collapseKeys.overviewStack('o/r#4'))).toEqual({ repo: 'o/r', prKey: 'o/r#4' })
    expect(collapseOwner(collapseKeys.findingSection('dismissed', 'o/r#5'))).toEqual({ repo: 'o/r', prKey: 'o/r#5' })
    expect(collapseOwner(collapseKeys.report('r1', 'o/r#5'))).toEqual({ repo: 'o/r', prKey: 'o/r#5' })
  })

  it('reads the repo of a repo’s own sections', () => {
    expect(collapseOwner(collapseKeys.repo('o/r'))).toEqual({ repo: 'o/r', prKey: null })
    expect(collapseOwner(collapseKeys.role('o/r', 'other'))).toEqual({ repo: 'o/r', prKey: null })
    expect(collapseOwner(collapseKeys.branches('o/r'))).toEqual({ repo: 'o/r', prKey: null })
  })

  it('leaves keys that are the same everywhere alone', () => {
    expect(collapseOwner(collapseKeys.links('linear'))).toBeNull()
    expect(collapseOwner(collapseKeys.threadSection('resolved'))).toBeNull()
    expect(collapseOwner(collapseKeys.checks('passed'))).toBeNull()
    expect(collapseOwner(collapseKeys.overviewGroup('draft'))).toBeNull()
  })
})

describe('pruneCollapsed', () => {
  const state = {
    'repo:o/r': true,
    'stack:mine:o/r#1': true,
    'threads:pr:o/r#2': false,
    'threads:pr:o/other#9': true,
    'repo:gone/repo': true,
    'links:linear': true,
  }

  it('forgets closed PRs of a synced repo and repos that were removed', () => {
    const pruned = pruneCollapsed(state, {
      repos: ['o/r', 'o/other'],
      openPrKeys: new Map([['o/r', new Set(['o/r#2'])]]),
    })
    expect(pruned).toEqual({
      'repo:o/r': true,
      'threads:pr:o/r#2': false,
      // Not synced yet, so nothing is known about its PRs.
      'threads:pr:o/other#9': true,
      'links:linear': true,
    })
  })

  it('returns the same object when nothing goes', () => {
    const kept = { 'links:linear': true, 'repo:o/r': false }
    expect(pruneCollapsed(kept, { repos: ['o/r'], openPrKeys: new Map() })).toBe(kept)
  })
})

describe('unchangedFiles', () => {
  it('is no folder’s key, even for a folder named unchanged', () => {
    expect(collapseKeys.unchangedFiles('o/r#1')).not.toBe(collapseKeys.fileFolder('o/r#1', 'unchanged'))
  })

  it('goes with its PR', () => {
    const state = { [collapseKeys.unchangedFiles('o/r#1')]: false, [collapseKeys.unchangedFiles('o/r#2')]: false }
    const pruned = pruneCollapsed(state, { repos: ['o/r'], openPrKeys: new Map([['o/r', new Set(['o/r#2'])]]) })
    expect(pruned).toEqual({ [collapseKeys.unchangedFiles('o/r#2')]: false })
  })
})
