import { describe, expect, it } from 'vitest'
import { collapseKeys, collapseOwner, pruneCollapsed } from './collapseKeys'

describe('collapseOwner', () => {
  it('reads the PR a key belongs to', () => {
    expect(collapseOwner(collapseKeys.sidebarStack('mine', 'o/r.js#12'))).toEqual({ repo: 'o/r.js', prKey: 'o/r.js#12' })
    expect(collapseOwner(collapseKeys.threadGroup('pr', 'o/r#3'))).toEqual({ repo: 'o/r', prKey: 'o/r#3' })
    expect(collapseOwner(collapseKeys.fileFolder('o/r#3', 'app/components'))).toEqual({ repo: 'o/r', prKey: 'o/r#3' })
    expect(collapseOwner(collapseKeys.dashboardStack('o/r#4'))).toEqual({ repo: 'o/r', prKey: 'o/r#4' })
  })

  it('reads the repo of a repo’s own sections', () => {
    expect(collapseOwner(collapseKeys.repo('o/r'))).toEqual({ repo: 'o/r', prKey: null })
    expect(collapseOwner(collapseKeys.role('o/r', 'other'))).toEqual({ repo: 'o/r', prKey: null })
    expect(collapseOwner(collapseKeys.branches('o/r'))).toEqual({ repo: 'o/r', prKey: null })
    expect(collapseOwner(collapseKeys.dashboardGroup('o/r', 'draft'))).toEqual({ repo: 'o/r', prKey: null })
  })

  it('leaves keys that are the same everywhere alone', () => {
    expect(collapseOwner(collapseKeys.links('linear'))).toBeNull()
    expect(collapseOwner(collapseKeys.threadSection('resolved'))).toBeNull()
    expect(collapseOwner(collapseKeys.checks('passed'))).toBeNull()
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
    const pruned = pruneCollapsed(state, { repos: ['o/r', 'o/other'], openPrKeys: new Map([['o/r', new Set(['o/r#2'])]]) })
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
