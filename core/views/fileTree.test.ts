import { describe, expect, it } from 'vitest'
import type { FileChange } from '../domain/prFiles'
import { dirOf, fileGroups, nameOf, seenProgress, visibleFiles } from './fileTree'

const file = (path: string): FileChange =>
  ({ path, previousPath: null, status: 'modified', additions: 0, deletions: 0, blobSha: 'x', patch: '' })
const files = ['README.md', 'core/b.ts', 'app/z.vue', 'core/a.ts', 'app/components/x.vue'].map(file)
const paths = (groups: ReturnType<typeof fileGroups>) => groups.map(g => [g.dir, g.files.map(f => nameOf(f.path))])
const options = { filter: '', hideSeen: false, seenOf: () => 'unseen' as const, keepPath: null }

describe('fileGroups', () => {
  it('groups by folder in path order, with root files last', () => {
    expect(paths(fileGroups(files, options))).toEqual([
      ['app', ['z.vue']],
      ['app/components', ['x.vue']],
      ['core', ['a.ts', 'b.ts']],
      ['', ['README.md']],
    ])
  })

  it('filters by path, ignoring case', () => {
    expect(paths(fileGroups(files, { ...options, filter: 'CORE/a' }))).toEqual([['core', ['a.ts']]])
  })

  it('hides seen files, except the one kept', () => {
    const seenOf = (f: FileChange) => f.path.startsWith('core') ? 'seen' as const : 'unseen' as const
    const groups = fileGroups(files, { ...options, hideSeen: true, seenOf, keepPath: 'core/b.ts' })
    expect(paths(groups)).toEqual([['app', ['z.vue']], ['app/components', ['x.vue']], ['core', ['b.ts']], ['', ['README.md']]])
  })
})

describe('visibleFiles', () => {
  it('leaves out collapsed folders, but never root files', () => {
    const groups = fileGroups(files, options)
    expect(visibleFiles(groups, dir => dir === 'app' || dir === '').map(f => f.path))
      .toEqual(['app/components/x.vue', 'core/a.ts', 'core/b.ts', 'README.md'])
  })
})

describe('paths', () => {
  it('splits folder and name', () => {
    expect([dirOf('a/b/c.ts'), nameOf('a/b/c.ts')]).toEqual(['a/b', 'c.ts'])
    expect([dirOf('c.ts'), nameOf('c.ts')]).toEqual(['', 'c.ts'])
  })
})

describe('seenProgress', () => {
  it('counts seen files only', () => {
    const seenOf = (f: FileChange) => f.path === 'README.md' ? 'seen' as const : 'changed' as const
    expect(seenProgress(files, seenOf)).toEqual({ seen: 1, total: 5 })
  })
})
