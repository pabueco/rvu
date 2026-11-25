import { describe, expect, it } from 'vitest'
import type { FileChange } from '../domain/prFiles'
import { dirOf, fileTree, filesOf, nameOf, seenProgress, treeRows, type FileTreeNode } from './fileTree'

const file = (path: string): FileChange => ({
  path,
  previousPath: null,
  status: 'modified',
  additions: 0,
  deletions: 0,
  blobSha: 'x',
  patch: '',
})
const options = { filter: '', hideSeen: false, seenOf: () => 'unseen' as const, keepPath: null, onlyPaths: null }

/** A tree as indented lines: folders end in `/` with their file count. */
function outline(nodes: FileTreeNode[], indent = ''): string[] {
  return nodes.flatMap(node =>
    node.kind === 'file'
      ? [`${indent}${nameOf(node.file.path)}`]
      : [`${indent}${node.name}/ ${node.fileCount}`, ...outline(node.children, `${indent}  `)],
  )
}

describe('fileTree', () => {
  it('keeps only the paths asked for, even leaving out the one kept while seen files are hidden', () => {
    const files = ['a.ts', 'b.ts', 'c.ts'].map(file)
    expect(outline(fileTree(files, { ...options, onlyPaths: new Set(['a.ts']) }))).toEqual(['a.ts'])
    expect(outline(fileTree(files, { ...options, onlyPaths: new Set(['a.ts']), keepPath: 'c.ts' }))).toEqual(['a.ts'])
  })

  it('nests folders, folders before files, each in name order', () => {
    const files = ['README.md', 'core/b.ts', 'app/z.vue', 'core/a.ts', 'app/components/x.vue'].map(file)
    expect(outline(fileTree(files, options))).toEqual([
      'app/ 2',
      '  components/ 1',
      '    x.vue',
      '  z.vue',
      'core/ 2',
      '  a.ts',
      '  b.ts',
      'README.md',
    ])
  })

  it('shows a chain of folders with nothing else in them as one', () => {
    const files = [
      'services/app/src/routes/(app)/a/+page.svelte',
      'services/app/src/routes/(app)/b/+page.svelte',
      'services/app/src/lib/types/edit.ts',
    ].map(file)
    expect(outline(fileTree(files, options))).toEqual([
      'services/app/src/ 3',
      '  lib/types/ 1',
      '    edit.ts',
      '  routes/(app)/ 2',
      '    a/ 1',
      '      +page.svelte',
      '    b/ 1',
      '      +page.svelte',
    ])
  })

  it("doesn't merge a folder that holds files of its own", () => {
    expect(outline(fileTree(['a/one.ts', 'a/b/two.ts'].map(file), options))).toEqual([
      'a/ 2',
      '  b/ 1',
      '    two.ts',
      '  one.ts',
    ])
  })

  it('names a merged folder by its whole path', () => {
    const [folder] = fileTree([file('a/b/c/x.ts')], options)
    expect(folder).toMatchObject({ kind: 'folder', name: 'a/b/c', path: 'a/b/c' })
  })

  it('filters by path, ignoring case', () => {
    expect(outline(fileTree(['core/a.ts', 'app/a.ts'].map(file), { ...options, filter: 'CORE/' }))).toEqual([
      'core/ 1',
      '  a.ts',
    ])
  })

  it('hides seen files, except the one kept', () => {
    const seenOf = (f: FileChange) => (f.path.startsWith('core') ? ('seen' as const) : ('unseen' as const))
    const tree = fileTree(['core/a.ts', 'core/b.ts', 'app/z.vue'].map(file), {
      ...options,
      hideSeen: true,
      seenOf,
      keepPath: 'core/b.ts',
    })
    expect(outline(tree)).toEqual(['app/ 1', '  z.vue', 'core/ 1', '  b.ts'])
  })
})

describe('treeRows', () => {
  const tree = fileTree(['app/components/x.vue', 'app/z.vue', 'README.md'].map(file), options)

  it('lists every row with its depth', () => {
    expect(
      treeRows(tree, () => false).map(
        ({ node, depth }) => `${depth}:${node.kind === 'file' ? node.file.path : node.path}`,
      ),
    ).toEqual(['0:app', '1:app/components', '2:app/components/x.vue', '1:app/z.vue', '0:README.md'])
  })

  it("leaves out what's inside a collapsed folder, and its files from the keyboard's order", () => {
    const rows = treeRows(tree, path => path === 'app/components')
    expect(filesOf(rows).map(f => f.path)).toEqual(['app/z.vue', 'README.md'])
    expect(rows).toHaveLength(4)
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
    const files = ['a', 'b', 'c'].map(file)
    const seenOf = (f: FileChange) => (f.path === 'a' ? ('seen' as const) : ('changed' as const))
    expect(seenProgress(files, seenOf)).toEqual({ seen: 1, total: 3 })
  })
})
